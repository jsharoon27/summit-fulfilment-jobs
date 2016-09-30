'use strict';

/**
 * Business rules for the notifications module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { parse, timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, Notification, NotificationStatus } = require('./model');
const { NotificationRepository } = require('./repository');
const { ShipmentRepository } = require('../shipments/repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  queued: ['sending', 'suppressed'],
  sending: ['sent', 'failed'],
  failed: ['queued', 'suppressed'],
  sent: [],
  suppressed: [],
});

const MACHINE = new StateMachine('Notification', 'queued', TRANSITIONS);

/** Owns every rule that governs a notification. */
class NotificationService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new NotificationRepository(connection);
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
    if (!found) throw new NotFound('notification', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** The shipment a notification is about must exist. */
  checkNotificationShipmentMustExist(merged) {
    const value = merged.shipment_id;
    if (value === null || value === undefined) return;
    if (!this.shipmentRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_shipment',
        'The shipment a notification is about must exist', [{ field: 'shipment_id', missing: value }],
      );
    }
  }

  /** A notification is attempted at most six times. */
  checkNotificationAttemptsAreBounded(merged) {
    const value = merged.attempt;
    if (value !== null && value !== undefined && value > 6) {
      throw new RuleViolation(
        'attempt_above_ceiling',
        'A notification is attempted at most six times', [{ field: 'attempt', limit: 6 }],
      );
    }
  }

  /** A notification cannot be sent before it was queued. */
  checkANotificationCannotSendBeforeItIsQueued(merged) {
    const earlier = parse(merged.queued_at);
    const later = parse(merged.sent_at);
    if (!earlier || !later) return;
    if (earlier.getTime() > later.getTime()) {
      throw new RuleViolation(
        'notification_time_inverted',
        'A notification cannot be sent before it was queued', [{ earlier: merged.queued_at, later: merged.sent_at }],
      );
    }
  }

  /** A webhook notification must record the reference to correlate on. */
  checkWebhookNotificationsRecordTheirReference(merged) {
    if (merged.channel === 'webhook' && !merged.provider_reference) {
      throw new RuleViolation(
        'provider_reference_required',
        'A webhook notification must record the reference to correlate on', [{ field: 'provider_reference', because: 'channel' }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkNotificationShipmentMustExist(merged, current);
    this.checkNotificationAttemptsAreBounded(merged, current);
    this.checkANotificationCannotSendBeforeItIsQueued(merged, current);
    this.checkWebhookNotificationsRecordTheirReference(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new notification. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = NotificationStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new Notification({
      id: this.newId(),
      shipment_id: merged.shipment_id ?? null,
      channel: merged.channel ?? null,
      template: merged.template ?? null,
      status: merged.status ?? null,
      recipient_hash: merged.recipient_hash ?? null,
      attempt: merged.attempt ?? null,
      queued_at: merged.queued_at ?? null,
      sent_at: merged.sent_at ?? null,
      provider_reference: merged.provider_reference ?? null,
      failure_detail: merged.failure_detail ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing notification. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(NotificationService.merge(current, cleaned), current);
    const encoded = new Notification(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a notification to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this notification may legally move to right now. */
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
    payload['by_channel'] = this.repository.countBy('channel', selected);
    payload['by_status'] = this.repository.countBy('status', selected);
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || NotificationStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, NotificationService, TRANSITIONS };
