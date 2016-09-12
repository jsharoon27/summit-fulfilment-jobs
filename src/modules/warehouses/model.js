'use strict';

/**
 * Warehouse entity.
 *
 * A place stock is picked from, with the cutoff and capacity that decide
 * what can still ship today.
 */

const TABLE = 'warehouses';
const ID_PREFIX = 'ware';

/** Accepted values for `status`. */
const WarehouseStatus = Object.freeze({
  PLANNED: 'planned',
  ACTIVE: 'active',
  PAUSED: 'paused',
  CLOSED: 'closed',
  ALL: Object.freeze(['planned', 'active', 'paused', 'closed']),
  INITIAL: 'planned',
  TERMINAL: Object.freeze(['closed']),
});

/** Accepted values for `tier`. */
const WarehouseTier = Object.freeze({
  REGIONAL: 'regional',
  NATIONAL: 'national',
  OVERFLOW: 'overflow',
  PARTNER: 'partner',
  ALL: Object.freeze(['regional', 'national', 'overflow', 'partner']),
});

const COLUMNS = Object.freeze([
  'id',
  'code',
  'name',
  'status',
  'tier',
  'region',
  'timezone',
  'cutoff_hour',
  'capacity_per_day',
  'staff_count',
  'supports_hazmat',
  'supports_freight',
  'notes',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['code', 'name', 'status', 'tier', 'region', 'timezone', 'cutoff_hour', 'capacity_per_day', 'staff_count', 'supports_hazmat', 'supports_freight', 'notes']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze(['supports_hazmat', 'supports_freight']);
const NUMERIC_COLUMNS = Object.freeze(['cutoff_hour', 'capacity_per_day', 'staff_count']);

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
 * A place stock is picked from, with the cutoff and capacity that decide
 * what can still ship today.
 */
class Warehouse {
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
    return new Warehouse(values);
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
    payload['is_operational'] = this.isOperational;
    payload['handling_flags'] = this.handlingFlags;
    payload['capacity_band'] = this.capacityBand;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of Warehouse`);
      }
      values[name] = value;
    }
    return new Warehouse(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return WarehouseStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isOperational() {
    return ['active', 'paused'].includes(this.status);
  }

  /** Derived int reading. */
  get handlingFlags() {
    return [this.supports_hazmat, this.supports_freight].filter(Boolean).length;
  }

  /** Derived str reading. */
  get capacityBand() {
    const value = this.capacity_per_day || 0;
    if (value < 500) return 'small';
    if (value < 5000) return 'medium';
    if (value < 25000) return 'large';
    return 'hub';
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  TABLE,
  Warehouse,
  WarehouseStatus,
  WarehouseTier,
};
