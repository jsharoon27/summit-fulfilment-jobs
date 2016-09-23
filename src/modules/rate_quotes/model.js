'use strict';

/**
 * RateQuote entity.
 *
 * A price a carrier gave for a shipment, kept with its expiry so a stale
 * quote cannot be booked against.
 */

const TABLE = 'rate_quotes';
const ID_PREFIX = 'rquo';

/** Accepted values for `status`. */
const RateQuoteStatus = Object.freeze({
  REQUESTED: 'requested',
  QUOTED: 'quoted',
  SELECTED: 'selected',
  EXPIRED: 'expired',
  FAILED: 'failed',
  ALL: Object.freeze(['requested', 'quoted', 'selected', 'expired', 'failed']),
  INITIAL: 'requested',
  TERMINAL: Object.freeze(['selected', 'expired']),
});

const COLUMNS = Object.freeze([
  'id',
  'shipment_id',
  'carrier_id',
  'status',
  'service_code',
  'amount_cents',
  'currency',
  'transit_days',
  'quoted_at',
  'expires_at',
  'is_negotiated',
  'failure_reason',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['shipment_id', 'carrier_id', 'status', 'service_code', 'amount_cents', 'currency', 'transit_days', 'quoted_at', 'expires_at', 'is_negotiated', 'failure_reason']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze(['is_negotiated']);
const NUMERIC_COLUMNS = Object.freeze(['amount_cents', 'transit_days']);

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
 * A price a carrier gave for a shipment, kept with its expiry so a stale
 * quote cannot be booked against.
 */
class RateQuote {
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
    return new RateQuote(values);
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
    payload['is_actionable'] = this.isActionable;
    payload['cost_per_transit_day'] = this.costPerTransitDay;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of RateQuote`);
      }
      values[name] = value;
    }
    return new RateQuote(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return RateQuoteStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isActionable() {
    return ['quoted', 'selected'].includes(this.status);
  }

  /** Derived float reading. */
  get costPerTransitDay() {
    if (!this.transit_days) return 0;
    return Math.round((Number(this.amount_cents || 0) / Number(this.transit_days)) * 10000) / 10000;
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  RateQuote,
  RateQuoteStatus,
  TABLE,
};
