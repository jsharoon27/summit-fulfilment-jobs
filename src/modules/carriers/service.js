'use strict';

/**
 * Business rules for the carriers module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { Carrier, CarrierStatus, ID_PREFIX } = require('./model');
const { CarrierRepository } = require('./repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  evaluating: ['active', 'retired'],
  active: ['suspended', 'retired'],
  suspended: ['active', 'retired'],
  retired: [],
});

const MACHINE = new StateMachine('Carrier', 'evaluating', TRANSITIONS);

/** Owns every rule that governs a carrier. */
class CarrierService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new CarrierRepository(connection);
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
    if (!found) throw new NotFound('carrier', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** A carrier code appears on every label and must be unique. */
  checkCarrierCodesAreUnique(merged, current = null) {
    const value = merged.code;
    if (value === null || value === undefined) return;
    const existing = this.repository.findByCode(value);
    if (existing && (!current || existing.id !== current.id)) {
      throw new RuleViolation(
        'carrier_code_taken',
        'A carrier code appears on every label and must be unique', [{ field: 'code', conflicts_with: existing.id }],
      );
    }
  }

  /** A carrier that accepts no weight cannot be rated against. */
  checkCarrierWeightLimitMustBePositive(merged) {
    const value = merged.max_weight_grams;
    if (value !== null && value !== undefined && value <= 0) {
      throw new RuleViolation(
        'invalid_weight_limit',
        'A carrier that accepts no weight cannot be rated against', [{ field: 'max_weight_grams', value }],
      );
    }
  }

  /** A parcel limit above a tonne is freight, not parcel. */
  checkCarrierWeightLimitIsBounded(merged) {
    const value = merged.max_weight_grams;
    if (value !== null && value !== undefined && value > 1000000) {
      throw new RuleViolation(
        'weight_limit_above_ceiling',
        'A parcel limit above a tonne is freight, not parcel', [{ field: 'max_weight_grams', limit: 1000000 }],
      );
    }
  }

  /** A carrier with no service target cannot be held to one. */
  checkServiceTargetMustBePositive(merged) {
    const value = merged.sla_hours;
    if (value !== null && value !== undefined && value <= 0) {
      throw new RuleViolation(
        'invalid_sla',
        'A carrier with no service target cannot be held to one', [{ field: 'sla_hours', value }],
      );
    }
  }

  /** A service target beyond thirty days is not a target. */
  checkServiceTargetIsBounded(merged) {
    const value = merged.sla_hours;
    if (value !== null && value !== undefined && value > 720) {
      throw new RuleViolation(
        'sla_too_long',
        'A service target beyond thirty days is not a target', [{ field: 'sla_hours', limit: 720 }],
      );
    }
  }

  /** A manually booked carrier must record how a booking is placed. */
  checkManualCarriersRecordTheirProcess(merged) {
    if (merged.integration === 'manual' && !merged.contract_note) {
      throw new RuleViolation(
        'contract_note_required',
        'A manually booked carrier must record how a booking is placed', [{ field: 'contract_note', because: 'integration' }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkCarrierCodesAreUnique(merged, current);
    this.checkCarrierWeightLimitMustBePositive(merged, current);
    this.checkCarrierWeightLimitIsBounded(merged, current);
    this.checkServiceTargetMustBePositive(merged, current);
    this.checkServiceTargetIsBounded(merged, current);
    this.checkManualCarriersRecordTheirProcess(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new carrier. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = CarrierStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new Carrier({
      id: this.newId(),
      code: merged.code ?? null,
      name: merged.name ?? null,
      status: merged.status ?? null,
      integration: merged.integration ?? null,
      tracking_url_template: merged.tracking_url_template ?? null,
      max_weight_grams: merged.max_weight_grams ?? null,
      max_parcel_value_cents: merged.max_parcel_value_cents ?? null,
      sla_hours: merged.sla_hours ?? null,
      supports_signature: merged.supports_signature ?? null,
      supports_insurance: merged.supports_insurance ?? null,
      contract_note: merged.contract_note ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing carrier. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(CarrierService.merge(current, cleaned), current);
    const encoded = new Carrier(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a carrier to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this carrier may legally move to right now. */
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
    payload['by_integration'] = this.repository.countBy('integration', selected);
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || CarrierStatus.INITIAL, limit);
  }
}

module.exports = { CarrierService, MACHINE, TRANSITIONS };
