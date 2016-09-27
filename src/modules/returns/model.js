'use strict';

/**
 * Return entity.
 *
 * A parcel coming back, tracked through inspection so a refund is issued
 * against a decision rather than a promise.
 */

const TABLE = 'returns';
const ID_PREFIX = 'retu';

/** Accepted values for `status`. */
const ReturnStatus = Object.freeze({
  REQUESTED: 'requested',
  APPROVED: 'approved',
  IN_TRANSIT: 'in_transit',
  RECEIVED: 'received',
  INSPECTED: 'inspected',
  REFUNDED: 'refunded',
  REJECTED: 'rejected',
  ALL: Object.freeze(['requested', 'approved', 'in_transit', 'received', 'inspected', 'refunded', 'rejected']),
  INITIAL: 'requested',
  TERMINAL: Object.freeze(['refunded', 'rejected']),
});

/** Accepted values for `reason`. */
const ReturnReason = Object.freeze({
  CHANGED_MIND: 'changed_mind',
  DAMAGED: 'damaged',
  WRONG_ITEM: 'wrong_item',
  NOT_AS_DESCRIBED: 'not_as_described',
  LATE_DELIVERY: 'late_delivery',
  ALL: Object.freeze(['changed_mind', 'damaged', 'wrong_item', 'not_as_described', 'late_delivery']),
});

const COLUMNS = Object.freeze([
  'id',
  'shipment_id',
  'rma_reference',
  'status',
  'reason',
  'units',
  'restock_units',
  'refund_cents',
  'requested_at',
  'received_at',
  'inspection_note',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['shipment_id', 'rma_reference', 'status', 'reason', 'units', 'restock_units', 'refund_cents', 'requested_at', 'received_at', 'inspection_note']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze([]);
const NUMERIC_COLUMNS = Object.freeze(['units', 'restock_units', 'refund_cents']);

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
 * A parcel coming back, tracked through inspection so a refund is issued
 * against a decision rather than a promise.
 */
class Return {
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
    return new Return(values);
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
    payload['restock_pct'] = this.restockPct;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of Return`);
      }
      values[name] = value;
    }
    return new Return(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return ReturnStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isSettled() {
    return ['refunded', 'rejected'].includes(this.status);
  }

  /** Derived float reading. */
  get restockPct() {
    if (!this.units) return 0;
    return Math.round((100 * Number(this.restock_units || 0)) / Number(this.units) * 10) / 10;
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  Return,
  ReturnReason,
  ReturnStatus,
  TABLE,
};
