'use strict';

/**
 * Notification entity.
 *
 * A message sent to a customer about their parcel, retried under a bounded
 * policy and never silently dropped.
 */

const TABLE = 'notifications';
const ID_PREFIX = 'noti';

/** Accepted values for `channel`. */
const NotificationChannel = Object.freeze({
  EMAIL: 'email',
  SMS: 'sms',
  PUSH: 'push',
  WEBHOOK: 'webhook',
  ALL: Object.freeze(['email', 'sms', 'push', 'webhook']),
});

/** Accepted values for `status`. */
const NotificationStatus = Object.freeze({
  QUEUED: 'queued',
  SENDING: 'sending',
  SENT: 'sent',
  FAILED: 'failed',
  SUPPRESSED: 'suppressed',
  ALL: Object.freeze(['queued', 'sending', 'sent', 'failed', 'suppressed']),
  INITIAL: 'queued',
  TERMINAL: Object.freeze(['sent', 'suppressed']),
});

const COLUMNS = Object.freeze([
  'id',
  'shipment_id',
  'channel',
  'template',
  'status',
  'recipient_hash',
  'attempt',
  'queued_at',
  'sent_at',
  'provider_reference',
  'failure_detail',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['shipment_id', 'channel', 'template', 'status', 'recipient_hash', 'attempt', 'queued_at', 'sent_at', 'provider_reference', 'failure_detail']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze([]);
const NUMERIC_COLUMNS = Object.freeze(['attempt']);

function loadJson(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function dumpJson(value) {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

/**
 * A message sent to a customer about their parcel, retried under a bounded
 * policy and never silently dropped.
 */
class Notification {
  constructor(values = {}) {
    for (const name of COLUMNS) {
      this[name] = values[name] === undefined ? null : values[name];
    }
  }

  /** Build an entity from a database row, decoding stored types. */
  static fromRow(row) {
    if (!row) return null;
    const values = {};
    for (const name of COLUMNS) values[name] = row[name] ?? null;
    for (const name of JSON_COLUMNS) values[name] = loadJson(row[name]);
    for (const name of BOOL_COLUMNS) {
      values[name] = row[name] === null || row[name] === undefined
        ? null
        : Boolean(row[name]);
    }
    return new Notification(values);
  }

  /** Flatten to the column values the repository writes. */
  toRow() {
    const row = {};
    for (const name of COLUMNS) row[name] = this[name] ?? null;
    for (const name of JSON_COLUMNS) row[name] = dumpJson(this[name]);
    for (const name of BOOL_COLUMNS) {
      row[name] = this[name] === null ? null : Number(this[name]);
    }
    return row;
  }

  /** Public JSON representation, including derived reads. */
  toJSON() {
    const payload = {};
    for (const name of COLUMNS) payload[name] = this[name];
    payload['is_settled'] = this.isSettled;
    payload['was_delivered'] = this.wasDelivered;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of Notification`);
      }
      values[name] = value;
    }
    return new Notification(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return NotificationStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isSettled() {
    return ['sent', 'suppressed'].includes(this.status);
  }

  /** Derived bool reading. */
  get wasDelivered() {
    return this.status === 'sent';
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  Notification,
  NotificationChannel,
  NotificationStatus,
  TABLE,
};
