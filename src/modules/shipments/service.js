'use strict';

/**
 * Business rules for the shipments module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, Shipment, ShipmentStatus } = require('./model');
const { ShipmentRepository } = require('./repository');
const { WarehouseRepository } = require('../warehouses/repository');
const { CarrierRepository } = require('../carriers/repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  draft: ['awaiting_pick', 'cancelled'],
  awaiting_pick: ['picked', 'exception', 'cancelled'],
  picked: ['packed', 'exception'],
  packed: ['manifested', 'exception'],
  manifested: ['in_transit', 'exception'],
  in_transit: ['delivered', 'exception'],
  exception: ['awaiting_pick', 'cancelled'],
  delivered: [],
  cancelled: [],
});

const MACHINE = new StateMachine('Shipment', 'draft', TRANSITIONS);

/** Owns every rule that governs a shipment. */
class ShipmentService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new ShipmentRepository(connection);
    this.warehousRepository = new WarehouseRepository(connection);
    this.carrierRepository = new CarrierRepository(connection);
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
    if (!found) throw new NotFound('shipment', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** The warehouse a shipment leaves from must exist. */
  checkShipmentWarehouseMustExist(merged) {
    const value = merged.warehouse_id;
    if (value === null || value === undefined) return;
    if (!this.warehousRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_warehouse',
        'The warehouse a shipment leaves from must exist', [{ field: 'warehouse_id', missing: value }],
      );
    }
  }

  /** The carrier a shipment is booked with must exist. */
  checkShipmentCarrierMustExist(merged) {
    const value = merged.carrier_id;
    if (value === null || value === undefined) return;
    if (!this.carrierRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_carrier',
        'The carrier a shipment is booked with must exist', [{ field: 'carrier_id', missing: value }],
      );
    }
  }

  /** A closed warehouse cannot be assigned new shipments. */
  checkAClosedWarehouseShipsNothing(merged) {
    const value = merged.warehouse_id;
    if (value === null || value === undefined) return;
    const referenced = this.warehousRepository.get(value);
    if (!referenced) {
      throw new RuleViolation(
        'warehouse_closed',
        'A closed warehouse cannot be assigned new shipments', [{ field: 'warehouse_id', missing: value }],
      );
    }
    if (!['planned', 'active', 'paused'].includes(referenced.status)) {
      throw new RuleViolation(
        'warehouse_closed',
        'A closed warehouse cannot be assigned new shipments', [{ field: 'warehouse_id', state: referenced.status, allowed: ['planned', 'active', 'paused'] }],
      );
    }
  }

  /** A shipment reference is quoted to the customer and must be unique. */
  checkShipmentReferencesAreUnique(merged, current = null) {
    const value = merged.reference;
    if (value === null || value === undefined) return;
    const existing = this.repository.findByReference(value);
    if (existing && (!current || existing.id !== current.id)) {
      throw new RuleViolation(
        'shipment_reference_taken',
        'A shipment reference is quoted to the customer and must be unique', [{ field: 'reference', conflicts_with: existing.id }],
      );
    }
  }

  /** A shipment must have a weight before it can be rated. */
  checkShipmentWeightMustBePositive(merged) {
    const value = merged.weight_grams;
    if (value !== null && value !== undefined && value <= 0) {
      throw new RuleViolation(
        'invalid_weight',
        'A shipment must have a weight before it can be rated', [{ field: 'weight_grams', value }],
      );
    }
  }

  /** A parcel above a tonne must be booked as freight. */
  checkShipmentWeightIsBounded(merged) {
    const value = merged.weight_grams;
    if (value !== null && value !== undefined && value > 1000000) {
      throw new RuleViolation(
        'weight_above_ceiling',
        'A parcel above a tonne must be booked as freight', [{ field: 'weight_grams', limit: 1000000 }],
      );
    }
  }

  /** A shipment in exception must record what went wrong. */
  checkAnExceptionRecordsItsReason(merged) {
    if (merged.status === 'exception' && !merged.exception_reason) {
      throw new RuleViolation(
        'exception_reason_required',
        'A shipment in exception must record what went wrong', [{ field: 'exception_reason', because: 'status' }],
      );
    }
  }

  /** An overnight shipment must carry a tracking number. */
  checkOvernightShipmentsAreTracked(merged) {
    if (merged.service_level === 'overnight' && !merged.tracking_number) {
      throw new RuleViolation(
        'tracking_required',
        'An overnight shipment must carry a tracking number', [{ field: 'tracking_number', because: 'service_level' }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkShipmentWarehouseMustExist(merged, current);
    this.checkShipmentCarrierMustExist(merged, current);
    this.checkAClosedWarehouseShipsNothing(merged, current);
    this.checkShipmentReferencesAreUnique(merged, current);
    this.checkShipmentWeightMustBePositive(merged, current);
    this.checkShipmentWeightIsBounded(merged, current);
    this.checkAnExceptionRecordsItsReason(merged, current);
    this.checkOvernightShipmentsAreTracked(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new shipment. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = ShipmentStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new Shipment({
      id: this.newId(),
      warehouse_id: merged.warehouse_id ?? null,
      carrier_id: merged.carrier_id ?? null,
      reference: merged.reference ?? null,
      order_reference: merged.order_reference ?? null,
      status: merged.status ?? null,
      service_level: merged.service_level ?? null,
      weight_grams: merged.weight_grams ?? null,
      declared_value_cents: merged.declared_value_cents ?? null,
      ship_by: merged.ship_by ?? null,
      shipped_at: merged.shipped_at ?? null,
      tracking_number: merged.tracking_number ?? null,
      exception_reason: merged.exception_reason ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing shipment. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(ShipmentService.merge(current, cleaned), current);
    const encoded = new Shipment(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a shipment to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this shipment may legally move to right now. */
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
    payload['by_service_level'] = this.repository.countBy('service_level', selected);
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || ShipmentStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, ShipmentService, TRANSITIONS };
