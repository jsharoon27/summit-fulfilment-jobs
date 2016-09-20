'use strict';

/**
 * Request schemas for the shipments module.
 *
 * Validation happens before a service method is entered, so a service can
 * assume the shape of what it receives and concentrate on the rules that
 * need stored state to decide.
 */

const { FieldSpec, requireAtLeastOne, validate } = require('../../validation');
const models = require('./model');

const CREATE_FIELDS = Object.freeze([
  new FieldSpec('warehouse_id', 'ref'),
  new FieldSpec('carrier_id', 'ref'),
  new FieldSpec('reference', 'slug'),
  new FieldSpec('order_reference', 'slug'),
  new FieldSpec('status', 'enum', { required: false, choices: models.ShipmentStatus.ALL }),
  new FieldSpec('service_level', 'enum', { choices: models.ShipmentServiceLevel.ALL }),
  new FieldSpec('weight_grams', 'int'),
  new FieldSpec('declared_value_cents', 'money'),
  new FieldSpec('ship_by', 'ts'),
  new FieldSpec('shipped_at', 'ts', { required: false }),
  new FieldSpec('tracking_number', 'str', { required: false, maxLength: 64 }),
  new FieldSpec('exception_reason', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELDS = Object.freeze([
  new FieldSpec('warehouse_id', 'ref', { required: false }),
  new FieldSpec('carrier_id', 'ref', { required: false }),
  new FieldSpec('order_reference', 'slug', { required: false }),
  new FieldSpec('service_level', 'enum', { required: false, choices: models.ShipmentServiceLevel.ALL }),
  new FieldSpec('weight_grams', 'int', { required: false }),
  new FieldSpec('declared_value_cents', 'money', { required: false }),
  new FieldSpec('ship_by', 'ts', { required: false }),
  new FieldSpec('shipped_at', 'ts', { required: false }),
  new FieldSpec('tracking_number', 'str', { required: false, maxLength: 64 }),
  new FieldSpec('exception_reason', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELD_NAMES = Object.freeze(UPDATE_FIELDS.map((spec) => spec.name));

const FILTER_FIELDS = Object.freeze(['warehouse_id', 'carrier_id', 'reference', 'order_reference', 'status', 'service_level']);
const SORTABLE_FIELDS = Object.freeze(['created_at', 'updated_at', 'weight_grams', 'declared_value_cents']);

const TRANSITION_FIELDS = Object.freeze([
  new FieldSpec('to', 'enum', { choices: models.ShipmentStatus.ALL }),
  new FieldSpec('reason', 'str', { required: false, maxLength: 280 }),
  new FieldSpec('actor', 'str', { required: false, maxLength: 120 }),
]);

/** Validate a creation request. */
function validateCreate(payload) {
  return validate(payload, CREATE_FIELDS);
}

/** Validate a partial update and reject an empty patch. */
function validateUpdate(payload) {
  const cleaned = validate(payload, UPDATE_FIELDS, { partial: true });
  return requireAtLeastOne(cleaned, UPDATE_FIELD_NAMES);
}

/** Validate a state transition request. */
function validateTransition(payload) {
  return validate(payload, TRANSITION_FIELDS);
}

/** Keep only the filters this module supports. */
function validateFilters(params = {}) {
  const selected = {};
  for (const [name, value] of Object.entries(params)) {
    if (FILTER_FIELDS.includes(name) && value !== null && value !== '') {
      selected[name] = value;
    }
  }
  return selected;
}

/** Reject an unknown sort column rather than passing it to SQL. */
function normaliseSort(requested, fallback = 'created_at') {
  if (!requested) return [fallback, 'DESC'];
  const column = String(requested).replace(/^-/, '');
  if (!SORTABLE_FIELDS.includes(column)) return [fallback, 'DESC'];
  return [column, String(requested).startsWith('-') ? 'DESC' : 'ASC'];
}

module.exports = {
  CREATE_FIELDS,
  FILTER_FIELDS,
  SORTABLE_FIELDS,
  TRANSITION_FIELDS,
  UPDATE_FIELDS,
  UPDATE_FIELD_NAMES,
  normaliseSort,
  validateCreate,
  validateFilters,
  validateTransition,
  validateUpdate,
};
