'use strict';

/**
 * Business rules for the returns module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { parse, timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, Return, ReturnStatus } = require('./model');
const { ReturnRepository } = require('./repository');
const { ShipmentRepository } = require('../shipments/repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  requested: ['approved', 'rejected'],
  approved: ['in_transit', 'rejected'],
  in_transit: ['received'],
  received: ['inspected'],
  inspected: ['refunded', 'rejected'],
  refunded: [],
  rejected: [],
});

const MACHINE = new StateMachine('Return', 'requested', TRANSITIONS);

/** Owns every rule that governs a return. */
class ReturnService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new ReturnRepository(connection);
    this.shipmentRepository = new ShipmentRepository(connection);
    this.clock = clock;
    this.ids = ids;
  }

  now() {
    return this.clock ? this.clock.timestamp() : timestamp();
  }

  newId() {
    return this.ids ? this.ids.generate(ID_PREFIX) : generate(ID_PREFIX);
  }

  /** Load an entity or raise the 404 the transport layer expects. */
  requireOne(identifier) {
    const found = this.repository.get(identifier);
    if (!found) throw new NotFound('return', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** The shipment a return refers to must exist. */
  checkReturnShipmentMustExist(merged) {
    const value = merged.shipment_id;
    if (value === null || value === undefined) return;
    if (!this.shipmentRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_shipment',
        'The shipment a return refers to must exist', [{ field: 'shipment_id', missing: value }],
      );
    }
  }

  /** An RMA reference is printed on the label and must be unique. */
  checkRmaReferencesAreUnique(merged, current = null) {
    const value = merged.rma_reference;
    if (value === null || value === undefined) return;
    const existing = this.repository.findByRmaReference(value);
    if (existing && (!current || existing.id !== current.id)) {
      throw new RuleViolation(
        'rma_reference_taken',
        'An RMA reference is printed on the label and must be unique', [{ field: 'rma_reference', conflicts_with: existing.id }],
      );
    }
  }

  /** More units cannot be restocked than were returned. */
  checkRestockedUnitsCannotExceedTheReturn(merged) {
    const low = merged.restock_units;
    const high = merged.units;
    if (low !== null && low !== undefined && high !== null && high !== undefined && low > high) {
      throw new RuleViolation(
        'restock_above_units',
        'More units cannot be restocked than were returned', [{ low, high }],
      );
    }
  }

  /** A single return is capped at five hundred units. */
  checkReturnSizeIsBounded(merged) {
    const value = merged.units;
    if (value !== null && value !== undefined && value > 500) {
      throw new RuleViolation(
        'units_above_ceiling',
        'A single return is capped at five hundred units', [{ field: 'units', limit: 500 }],
      );
    }
  }

  /** A return cannot be received before it was requested. */
  checkAReturnCannotArriveBeforeItIsRaised(merged) {
    const earlier = parse(merged.requested_at);
    const later = parse(merged.received_at);
    if (!earlier || !later) return;
    if (earlier.getTime() > later.getTime()) {
      throw new RuleViolation(
        'return_time_inverted',
        'A return cannot be received before it was requested', [{ earlier: merged.requested_at, later: merged.received_at }],
      );
    }
  }

  /** A damage return must record what the inspection found. */
  checkDamageClaimsRecordTheInspection(merged) {
    if (merged.reason === 'damaged' && !merged.inspection_note) {
      throw new RuleViolation(
        'inspection_note_required',
        'A damage return must record what the inspection found', [{ field: 'inspection_note', because: 'reason' }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkReturnShipmentMustExist(merged, current);
    this.checkRmaReferencesAreUnique(merged, current);
    this.checkRestockedUnitsCannotExceedTheReturn(merged, current);
    this.checkReturnSizeIsBounded(merged, current);
    this.checkAReturnCannotArriveBeforeItIsRaised(merged, current);
    this.checkDamageClaimsRecordTheInspection(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new return. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = ReturnStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new Return({
      id: this.newId(),
      shipment_id: merged.shipment_id ?? null,
      rma_reference: merged.rma_reference ?? null,
      status: merged.status ?? null,
      reason: merged.reason ?? null,
      units: merged.units ?? null,
      restock_units: merged.restock_units ?? null,
      refund_cents: merged.refund_cents ?? null,
      requested_at: merged.requested_at ?? null,
      received_at: merged.received_at ?? null,
      inspection_note: merged.inspection_note ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing return. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(ReturnService.merge(current, cleaned), current);
    const encoded = new Return(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a return to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this return may legally move to right now. */
  allowedTransitions(identifier) {
    const current = this.requireOne(identifier);
    return Array.from(MACHINE.allowedFrom(current.status));
  }

  remove(identifier) {
    this.requireOne(identifier);
    return this.repository.remove(identifier);
  }

  get(identifier) {
    return this.requireOne(identifier);
  }

  list({ filters = {}, limit = 50, cursor = null, sort = null } = {}) {
    return this.repository.list({
      filters: schemas.validateFilters(filters),
      limit,
      cursor,
      sort: schemas.normaliseSort(sort),
    });
  }

  /** Counts used by the operational dashboards. */
  summary(filters = {}) {
    const selected = schemas.validateFilters(filters);
    const payload = { total: this.repository.count(selected) };
    payload['by_status'] = this.repository.countBy('status', selected);
    payload['by_reason'] = this.repository.countBy('reason', selected);
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || ReturnStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, ReturnService, TRANSITIONS };
