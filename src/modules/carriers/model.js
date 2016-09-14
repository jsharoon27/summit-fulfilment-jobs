'use strict';

/**
 * Carrier entity.
 *
 * A shipping partner and the envelope it will accept, so an unshippable
 * parcel is caught before the label is bought.
 */

const TABLE = 'carriers';
const ID_PREFIX = 'carr';

/** Accepted values for `status`. */
const CarrierStatus = Object.freeze({
  EVALUATING: 'evaluating',
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  RETIRED: 'retired',
  ALL: Object.freeze(['evaluating', 'active', 'suspended', 'retired']),
  INITIAL: 'evaluating',
  TERMINAL: Object.freeze(['retired']),
});

/** Accepted values for `integration`. */
const CarrierIntegration = Object.freeze({
  API: 'api',
  EDI: 'edi',
  PORTAL: 'portal',
  MANUAL: 'manual',
  ALL: Object.freeze(['api', 'edi', 'portal', 'manual']),
});

const COLUMNS = Object.freeze([
  'id',
  'code',
  'name',
  'status',
  'integration',
  'tracking_url_template',
  'max_weight_grams',
  'max_parcel_value_cents',
  'sla_hours',
  'supports_signature',
  'supports_insurance',
  'contract_note',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['code', 'name', 'status', 'integration', 'tracking_url_template', 'max_weight_grams', 'max_parcel_value_cents', 'sla_hours', 'supports_signature', 'supports_insurance', 'contract_note']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze(['supports_signature', 'supports_insurance']);
const NUMERIC_COLUMNS = Object.freeze(['max_weight_grams', 'max_parcel_value_cents', 'sla_hours']);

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
 * A shipping partner and the envelope it will accept, so an unshippable
 * parcel is caught before the label is bought.
 */
class Carrier {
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
    return new Carrier(values);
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
    payload['is_bookable'] = this.isBookable;
    payload['service_flags'] = this.serviceFlags;
    payload['sla_band'] = this.slaBand;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of Carrier`);
      }
      values[name] = value;
    }
    return new Carrier(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return CarrierStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isBookable() {
    return this.status === 'active';
  }

  /** Derived int reading. */
  get serviceFlags() {
    return [this.supports_signature, this.supports_insurance].filter(Boolean).length;
  }

  /** Derived str reading. */
  get slaBand() {
    const value = this.sla_hours || 0;
    if (value < 24) return 'next_day';
    if (value < 72) return 'standard';
    if (value < 168) return 'economy';
    return 'slow';
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  Carrier,
  CarrierIntegration,
  CarrierStatus,
  ID_PREFIX,
  JSON_COLUMNS,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  TABLE,
};
