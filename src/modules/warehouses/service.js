'use strict';

/**
 * Business rules for the warehouses module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, Warehouse, WarehouseStatus } = require('./model');
const { WarehouseRepository } = require('./repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  planned: ['active', 'closed'],
  active: ['paused', 'closed'],
  paused: ['active', 'closed'],
  closed: [],
});

const MACHINE = new StateMachine('Warehouse', 'planned', TRANSITIONS);

/** Owns every rule that governs a warehous. */
class WarehouseService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new WarehouseRepository(connection);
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
    if (!found) throw new NotFound('warehous', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** A warehouse code appears on every shipment and must be unique. */
  checkWarehouseCodesAreUnique(merged, current = null) {
    const value = merged.code;
    if (value === null || value === undefined) return;
    const existing = this.repository.findByCode(value);
    if (existing && (!current || existing.id !== current.id)) {
      throw new RuleViolation(
        'warehouse_code_taken',
        'A warehouse code appears on every shipment and must be unique', [{ field: 'code', conflicts_with: existing.id }],
      );
    }
  }

  /** A warehouse with no daily capacity cannot be routed to. */
  checkCapacityMustBePositive(merged) {
    const value = merged.capacity_per_day;
    if (value !== null && value !== undefined && value <= 0) {
      throw new RuleViolation(
        'invalid_capacity',
        'A warehouse with no daily capacity cannot be routed to', [{ field: 'capacity_per_day', value }],
      );
    }
  }

  /** A declared capacity above one hundred thousand a day is a typo. */
  checkCapacityIsBounded(merged) {
    const value = merged.capacity_per_day;
    if (value !== null && value !== undefined && value > 100000) {
      throw new RuleViolation(
        'capacity_above_ceiling',
        'A declared capacity above one hundred thousand a day is a typo', [{ field: 'capacity_per_day', limit: 100000 }],
      );
    }
  }

  /** A partner-operated site must record the terms it runs under. */
  checkPartnerSitesRecordTheirTerms(merged) {
    if (merged.tier === 'partner' && !merged.notes) {
      throw new RuleViolation(
        'notes_required',
        'A partner-operated site must record the terms it runs under', [{ field: 'notes', because: 'tier' }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkWarehouseCodesAreUnique(merged, current);
    this.checkCapacityMustBePositive(merged, current);
    this.checkCapacityIsBounded(merged, current);
    this.checkPartnerSitesRecordTheirTerms(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new warehous. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = WarehouseStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new Warehouse({
      id: this.newId(),
      code: merged.code ?? null,
      name: merged.name ?? null,
      status: merged.status ?? null,
      tier: merged.tier ?? null,
      region: merged.region ?? null,
      timezone: merged.timezone ?? null,
      cutoff_hour: merged.cutoff_hour ?? null,
      capacity_per_day: merged.capacity_per_day ?? null,
      staff_count: merged.staff_count ?? null,
      supports_hazmat: merged.supports_hazmat ?? null,
      supports_freight: merged.supports_freight ?? null,
      notes: merged.notes ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing warehous. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(WarehouseService.merge(current, cleaned), current);
    const encoded = new Warehouse(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a warehous to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this warehous may legally move to right now. */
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
    payload['by_tier'] = this.repository.countBy('tier', selected);
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || WarehouseStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, TRANSITIONS, WarehouseService };
