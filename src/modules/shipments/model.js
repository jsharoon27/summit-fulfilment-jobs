'use strict';

/**
 * Shipment entity.
 *
 * One parcel's journey from a warehouse to a doorstep. The row a customer
 * service question is answered from.
 */

const TABLE = 'shipments';
const ID_PREFIX = 'ship';

/** Accepted values for `status`. */
const ShipmentStatus = Object.freeze({
  DRAFT: 'draft',
  AWAITING_PICK: 'awaiting_pick',
  PICKED: 'picked',
  PACKED: 'packed',
  MANIFESTED: 'manifested',
  IN_TRANSIT: 'in_transit',
  DELIVERED: 'delivered',
  EXCEPTION: 'exception',
  CANCELLED: 'cancelled',
  ALL: Object.freeze(['draft', 'awaiting_pick', 'picked', 'packed', 'manifested', 'in_transit', 'delivered', 'exception', 'cancelled']),
  INITIAL: 'draft',
  TERMINAL: Object.freeze(['delivered', 'cancelled']),
});

/** Accepted values for `service_level`. */
const ShipmentServiceLevel = Object.freeze({
  ECONOMY: 'economy',
  STANDARD: 'standard',
  EXPRESS: 'express',
  OVERNIGHT: 'overnight',
  ALL: Object.freeze(['economy', 'standard', 'express', 'overnight']),
});

const COLUMNS = Object.freeze([
  'id',
  'warehouse_id',
  'carrier_id',
  'reference',
  'order_reference',
  'status',
  'service_level',
  'weight_grams',
  'declared_value_cents',
  'ship_by',
  'shipped_at',
  'tracking_number',
  'exception_reason',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['warehouse_id', 'carrier_id', 'reference', 'order_reference', 'status', 'service_level', 'weight_grams', 'declared_value_cents', 'ship_by', 'shipped_at', 'tracking_number', 'exception_reason']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze([]);
const NUMERIC_COLUMNS = Object.freeze(['weight_grams', 'declared_value_cents']);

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
 * One parcel's journey from a warehouse to a doorstep. The row a customer
 * service question is answered from.
 */
class Shipment {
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
    return new Shipment(values);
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
    payload['is_in_flight'] = this.isInFlight;
    payload['weight_band'] = this.weightBand;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of Shipment`);
      }
      values[name] = value;
    }
    return new Shipment(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return ShipmentStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isSettled() {
    return ['delivered', 'cancelled'].includes(this.status);
  }

  /** Derived bool reading. */
  get isInFlight() {
    return ['manifested', 'in_transit'].includes(this.status);
  }

  /** Derived str reading. */
  get weightBand() {
    const value = this.weight_grams || 0;
    if (value < 1000) return 'light';
    if (value < 10000) return 'standard';
    if (value < 30000) return 'heavy';
    return 'freight';
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  Shipment,
  ShipmentServiceLevel,
  ShipmentStatus,
  TABLE,
};
