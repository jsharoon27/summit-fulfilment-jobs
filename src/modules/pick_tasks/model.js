'use strict';

/**
 * PickTask entity.
 *
 * Work handed to the floor. Short picks are a state, not an exception thrown
 * away in a log.
 */

const TABLE = 'pick_tasks';
const ID_PREFIX = 'ptas';

/** Accepted values for `status`. */
const PickTaskStatus = Object.freeze({
  QUEUED: 'queued',
  ASSIGNED: 'assigned',
  PICKING: 'picking',
  PICKED: 'picked',
  SHORT: 'short',
  CANCELLED: 'cancelled',
  ALL: Object.freeze(['queued', 'assigned', 'picking', 'picked', 'short', 'cancelled']),
  INITIAL: 'queued',
  TERMINAL: Object.freeze(['picked', 'cancelled']),
});

/** Accepted values for `priority`. */
const PickTaskPriority = Object.freeze({
  LOW: 'low',
  NORMAL: 'normal',
  HIGH: 'high',
  RUSH: 'rush',
  ALL: Object.freeze(['low', 'normal', 'high', 'rush']),
});

const COLUMNS = Object.freeze([
  'id',
  'shipment_id',
  'warehouse_id',
  'status',
  'priority',
  'assignee',
  'zone',
  'requested_units',
  'picked_units',
  'queued_at',
  'completed_at',
  'short_reason',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['shipment_id', 'warehouse_id', 'status', 'priority', 'assignee', 'zone', 'requested_units', 'picked_units', 'queued_at', 'completed_at', 'short_reason']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze([]);
const NUMERIC_COLUMNS = Object.freeze(['requested_units', 'picked_units']);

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
 * Work handed to the floor. Short picks are a state, not an exception thrown
 * away in a log.
 */
class PickTask {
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
    return new PickTask(values);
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
    payload['is_open'] = this.isOpen;
    payload['fill_pct'] = this.fillPct;
    payload['shortfall_units'] = this.shortfallUnits;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of PickTask`);
      }
      values[name] = value;
    }
    return new PickTask(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return PickTaskStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isOpen() {
    return ['queued', 'assigned', 'picking'].includes(this.status);
  }

  /** Derived float reading. */
  get fillPct() {
    if (!this.requested_units) return 0;
    return Math.round((100 * Number(this.picked_units || 0)) / Number(this.requested_units) * 10) / 10;
  }

  /** Derived int reading. */
  get shortfallUnits() {
    return (this.requested_units || 0) - (this.picked_units || 0);
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  PickTask,
  PickTaskPriority,
  PickTaskStatus,
  TABLE,
};
