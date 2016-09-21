'use strict';

/**
 * Package entity.
 *
 * A physical box inside a shipment, with the dimensions the carrier bills
 * on.
 */

const TABLE = 'packages';
const ID_PREFIX = 'pack';

/** Accepted values for `status`. */
const PackageStatus = Object.freeze({
  PENDING: 'pending',
  LABELLED: 'labelled',
  SCANNED: 'scanned',
  DELIVERED: 'delivered',
  LOST: 'lost',
  DAMAGED: 'damaged',
  ALL: Object.freeze(['pending', 'labelled', 'scanned', 'delivered', 'lost', 'damaged']),
  INITIAL: 'pending',
  TERMINAL: Object.freeze(['delivered', 'lost', 'damaged']),
});

const COLUMNS = Object.freeze([
  'id',
  'shipment_id',
  'sequence',
  'tracking_number',
  'status',
  'length_mm',
  'width_mm',
  'height_mm',
  'weight_grams',
  'dimensional_weight_grams',
  'contents_note',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['shipment_id', 'sequence', 'tracking_number', 'status', 'length_mm', 'width_mm', 'height_mm', 'weight_grams', 'dimensional_weight_grams', 'contents_note']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze([]);
const NUMERIC_COLUMNS = Object.freeze(['sequence', 'length_mm', 'width_mm', 'height_mm', 'weight_grams', 'dimensional_weight_grams']);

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
 * A physical box inside a shipment, with the dimensions the carrier bills
 * on.
 */
class Package {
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
    return new Package(values);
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
    payload['dimensional_surcharge_grams'] = this.dimensionalSurchargeGrams;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of Package`);
      }
      values[name] = value;
    }
    return new Package(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return PackageStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isSettled() {
    return ['delivered', 'lost', 'damaged'].includes(this.status);
  }

  /** Derived int reading. */
  get dimensionalSurchargeGrams() {
    return (this.dimensional_weight_grams || 0) - (this.weight_grams || 0);
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  Package,
  PackageStatus,
  TABLE,
};
