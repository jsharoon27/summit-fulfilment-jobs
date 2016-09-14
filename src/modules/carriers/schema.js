'use strict';

/**
 * Request schemas for the carriers module.
 *
 * Validation happens before a service method is entered, so a service can
 * assume the shape of what it receives and concentrate on the rules that
 * need stored state to decide.
 */

const { FieldSpec, requireAtLeastOne, validate } = require('../../validation');
const models = require('./model');

const CREATE_FIELDS = Object.freeze([
  new FieldSpec('code', 'slug'),
  new FieldSpec('name', 'str', { maxLength: 140 }),
  new FieldSpec('status', 'enum', { required: false, choices: models.CarrierStatus.ALL }),
  new FieldSpec('integration', 'enum', { choices: models.CarrierIntegration.ALL }),
  new FieldSpec('tracking_url_template', 'str', { maxLength: 300 }),
  new FieldSpec('max_weight_grams', 'int'),
  new FieldSpec('max_parcel_value_cents', 'money'),
  new FieldSpec('sla_hours', 'int'),
  new FieldSpec('supports_signature', 'bool'),
  new FieldSpec('supports_insurance', 'bool'),
  new FieldSpec('contract_note', 'str', { required: false, maxLength: 400 }),
]);

const UPDATE_FIELDS = Object.freeze([
  new FieldSpec('name', 'str', { required: false, maxLength: 140 }),
  new FieldSpec('integration', 'enum', { required: false, choices: models.CarrierIntegration.ALL }),
  new FieldSpec('tracking_url_template', 'str', { required: false, maxLength: 300 }),
  new FieldSpec('max_weight_grams', 'int', { required: false }),
  new FieldSpec('max_parcel_value_cents', 'money', { required: false }),
  new FieldSpec('sla_hours', 'int', { required: false }),
  new FieldSpec('supports_signature', 'bool', { required: false }),
  new FieldSpec('supports_insurance', 'bool', { required: false }),
  new FieldSpec('contract_note', 'str', { required: false, maxLength: 400 }),
]);

const UPDATE_FIELD_NAMES = Object.freeze(UPDATE_FIELDS.map((spec) => spec.name));

const FILTER_FIELDS = Object.freeze(['code', 'status', 'integration', 'supports_signature', 'supports_insurance']);
const SORTABLE_FIELDS = Object.freeze(['created_at', 'updated_at', 'max_weight_grams', 'max_parcel_value_cents', 'sla_hours']);

const TRANSITION_FIELDS = Object.freeze([
  new FieldSpec('to', 'enum', { choices: models.CarrierStatus.ALL }),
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
