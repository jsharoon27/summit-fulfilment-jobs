'use strict';

/**
 * Business rules for the pick_tasks module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { parse, timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, PickTask, PickTaskStatus } = require('./model');
const { PickTaskRepository } = require('./repository');
const { ShipmentRepository } = require('../shipments/repository');
const { WarehouseRepository } = require('../warehouses/repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  queued: ['assigned', 'cancelled'],
  assigned: ['picking', 'cancelled'],
  picking: ['picked', 'short'],
  short: ['assigned', 'cancelled'],
  picked: [],
  cancelled: [],
});

const MACHINE = new StateMachine('PickTask', 'queued', TRANSITIONS);

/** Owns every rule that governs a pick task. */
class PickTaskService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new PickTaskRepository(connection);
    this.shipmentRepository = new ShipmentRepository(connection);
    this.warehousRepository = new WarehouseRepository(connection);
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
    if (!found) throw new NotFound('pick_task', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** The shipment a pick task serves must exist. */
  checkTaskShipmentMustExist(merged) {
    const value = merged.shipment_id;
    if (value === null || value === undefined) return;
    if (!this.shipmentRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_shipment',
        'The shipment a pick task serves must exist', [{ field: 'shipment_id', missing: value }],
      );
    }
  }

  /** The warehouse a pick task runs in must exist. */
  checkTaskWarehouseMustExist(merged) {
    const value = merged.warehouse_id;
    if (value === null || value === undefined) return;
    if (!this.warehousRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_warehouse',
        'The warehouse a pick task runs in must exist', [{ field: 'warehouse_id', missing: value }],
      );
    }
  }

  /** More units cannot be picked than were asked for. */
  checkPickedUnitsCannotExceedTheRequest(merged) {
    const low = merged.picked_units;
    const high = merged.requested_units;
    if (low !== null && low !== undefined && high !== null && high !== undefined && low > high) {
      throw new RuleViolation(
        'picked_above_requested',
        'More units cannot be picked than were asked for', [{ low, high }],
      );
    }
  }

  /** A single pick task is capped at five thousand units. */
  checkTaskSizeIsBounded(merged) {
    const value = merged.requested_units;
    if (value !== null && value !== undefined && value > 5000) {
      throw new RuleViolation(
        'requested_units_above_ceiling',
        'A single pick task is capped at five thousand units', [{ field: 'requested_units', limit: 5000 }],
      );
    }
  }

  /** A pick task cannot complete before it was queued. */
  checkATaskCannotCompleteBeforeItIsQueued(merged) {
    const earlier = parse(merged.queued_at);
    const later = parse(merged.completed_at);
    if (!earlier || !later) return;
    if (earlier.getTime() > later.getTime()) {
      throw new RuleViolation(
        'task_time_inverted',
        'A pick task cannot complete before it was queued', [{ earlier: merged.queued_at, later: merged.completed_at }],
      );
    }
  }

  /** A short pick must record why the units were not found. */
  checkAShortPickRecordsItsReason(merged) {
    if (merged.status === 'short' && !merged.short_reason) {
      throw new RuleViolation(
        'short_reason_required',
        'A short pick must record why the units were not found', [{ field: 'short_reason', because: 'status' }],
      );
    }
  }

  /** A rush task must name who is picking it. */
  checkRushTasksNameAnOwner(merged) {
    if (merged.priority === 'rush' && !merged.assignee) {
      throw new RuleViolation(
        'assignee_required',
        'A rush task must name who is picking it', [{ field: 'assignee', because: 'priority' }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkTaskShipmentMustExist(merged, current);
    this.checkTaskWarehouseMustExist(merged, current);
    this.checkPickedUnitsCannotExceedTheRequest(merged, current);
    this.checkTaskSizeIsBounded(merged, current);
    this.checkATaskCannotCompleteBeforeItIsQueued(merged, current);
    this.checkAShortPickRecordsItsReason(merged, current);
    this.checkRushTasksNameAnOwner(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new pick_task. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = PickTaskStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new PickTask({
      id: this.newId(),
      shipment_id: merged.shipment_id ?? null,
      warehouse_id: merged.warehouse_id ?? null,
      status: merged.status ?? null,
      priority: merged.priority ?? null,
      assignee: merged.assignee ?? null,
      zone: merged.zone ?? null,
      requested_units: merged.requested_units ?? null,
      picked_units: merged.picked_units ?? null,
      queued_at: merged.queued_at ?? null,
      completed_at: merged.completed_at ?? null,
      short_reason: merged.short_reason ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing pick_task. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(PickTaskService.merge(current, cleaned), current);
    const encoded = new PickTask(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a pick_task to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this pick_task may legally move to right now. */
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
    payload['by_priority'] = this.repository.countBy('priority', selected);
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || PickTaskStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, PickTaskService, TRANSITIONS };
