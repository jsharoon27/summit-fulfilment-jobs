'use strict';

/**
 * Business rules for the outbound_webhooks module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { parse, timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, OutboundWebhook, OutboundWebhookStatus } = require('./model');
const { OutboundWebhookRepository } = require('./repository');
const { ShipmentRepository } = require('../shipments/repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  pending: ['delivering', 'abandoned'],
  delivering: ['delivered', 'failed'],
  failed: ['delivering', 'abandoned'],
  delivered: [],
  abandoned: [],
});

const MACHINE = new StateMachine('OutboundWebhook', 'pending', TRANSITIONS);

/** Owns every rule that governs a outbound webhook. */
class OutboundWebhookService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new OutboundWebhookRepository(connection);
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
    if (!found) throw new NotFound('outbound_webhook', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** The shipment a webhook reports on must exist. */
  checkWebhookShipmentMustExist(merged) {
    const value = merged.shipment_id;
    if (value === null || value === undefined) return;
    if (!this.shipmentRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_shipment',
        'The shipment a webhook reports on must exist', [{ field: 'shipment_id', missing: value }],
      );
    }
  }

  /** A webhook cannot record more attempts than its budget allows. */
  checkAttemptsCannotExceedTheBudget(merged) {
    const low = merged.attempt;
    const high = merged.max_attempts;
    if (low !== null && low !== undefined && high !== null && high !== undefined && low > high) {
      throw new RuleViolation(
        'attempt_above_budget',
        'A webhook cannot record more attempts than its budget allows', [{ low, high }],
      );
    }
  }

  /** A webhook is retried at most twenty times. */
  checkRetryBudgetIsBounded(merged) {
    const value = merged.max_attempts;
    if (value !== null && value !== undefined && value > 20) {
      throw new RuleViolation(
        'max_attempts_above_ceiling',
        'A webhook is retried at most twenty times', [{ field: 'max_attempts', limit: 20 }],
      );
    }
  }

  /** The next attempt cannot be scheduled before the first queueing. */
  checkTheNextAttemptFollowsTheFirst(merged) {
    const earlier = parse(merged.first_queued_at);
    const later = parse(merged.next_attempt_at);
    if (!earlier || !later) return;
    if (earlier.getTime() > later.getTime()) {
      throw new RuleViolation(
        'attempt_schedule_inverted',
        'The next attempt cannot be scheduled before the first queueing', [{ earlier: merged.first_queued_at, later: merged.next_attempt_at }],
      );
    }
  }

  /** A delivered or abandoned webhook is a historical record. */
  checkASettledWebhookIsFrozen(merged, current = null) {
    if (current && current.isTerminal) {
      throw new RuleViolation(
        'webhook_settled',
        'A delivered or abandoned webhook is a historical record', [{ state: current.status }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkWebhookShipmentMustExist(merged, current);
    this.checkAttemptsCannotExceedTheBudget(merged, current);
    this.checkRetryBudgetIsBounded(merged, current);
    this.checkTheNextAttemptFollowsTheFirst(merged, current);
    this.checkASettledWebhookIsFrozen(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new outbound_webhook. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = OutboundWebhookStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new OutboundWebhook({
      id: this.newId(),
      shipment_id: merged.shipment_id ?? null,
      endpoint_url: merged.endpoint_url ?? null,
      event_type: merged.event_type ?? null,
      status: merged.status ?? null,
      signature: merged.signature ?? null,
      attempt: merged.attempt ?? null,
      max_attempts: merged.max_attempts ?? null,
      response_code: merged.response_code ?? null,
      first_queued_at: merged.first_queued_at ?? null,
      next_attempt_at: merged.next_attempt_at ?? null,
      failure_detail: merged.failure_detail ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing outbound_webhook. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(OutboundWebhookService.merge(current, cleaned), current);
    const encoded = new OutboundWebhook(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a outbound_webhook to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this outbound_webhook may legally move to right now. */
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
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || OutboundWebhookStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, OutboundWebhookService, TRANSITIONS };
