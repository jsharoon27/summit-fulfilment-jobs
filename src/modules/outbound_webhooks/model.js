'use strict';

/**
 * OutboundWebhook entity.
 *
 * A fulfilment event pushed to an integration partner, with a retry budget
 * that is spent rather than looped forever.
 */

const TABLE = 'outbound_webhooks';
const ID_PREFIX = 'oweb';

/** Accepted values for `status`. */
const OutboundWebhookStatus = Object.freeze({
  PENDING: 'pending',
  DELIVERING: 'delivering',
  DELIVERED: 'delivered',
  FAILED: 'failed',
  ABANDONED: 'abandoned',
  ALL: Object.freeze(['pending', 'delivering', 'delivered', 'failed', 'abandoned']),
  INITIAL: 'pending',
  TERMINAL: Object.freeze(['delivered', 'abandoned']),
});

const COLUMNS = Object.freeze([
  'id',
  'shipment_id',
  'endpoint_url',
  'event_type',
  'status',
  'signature',
  'attempt',
  'max_attempts',
  'response_code',
  'first_queued_at',
  'next_attempt_at',
  'failure_detail',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['shipment_id', 'endpoint_url', 'event_type', 'status', 'signature', 'attempt', 'max_attempts', 'response_code', 'first_queued_at', 'next_attempt_at', 'failure_detail']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze([]);
const NUMERIC_COLUMNS = Object.freeze(['attempt', 'max_attempts', 'response_code']);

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
 * A fulfilment event pushed to an integration partner, with a retry budget
 * that is spent rather than looped forever.
 */
class OutboundWebhook {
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
    return new OutboundWebhook(values);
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
    payload['attempts_left'] = this.attemptsLeft;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of OutboundWebhook`);
      }
      values[name] = value;
    }
    return new OutboundWebhook(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return OutboundWebhookStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isSettled() {
    return ['delivered', 'abandoned'].includes(this.status);
  }

  /** Derived int reading. */
  get attemptsLeft() {
    return (this.max_attempts || 0) - (this.attempt || 0);
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  OutboundWebhook,
  OutboundWebhookStatus,
  TABLE,
};
