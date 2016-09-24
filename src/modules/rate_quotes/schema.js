'use strict';

/**
 * Request schemas for the rate_quotes module.
 *
 * Validation happens before a service method is entered, so a service can
 * assume the shape of what it receives and concentrate on the rules that
 * need stored state to decide.
 */

const { FieldSpec, requireAtLeastOne, validate } = require('../../validation');
const models = require('./model');

const CREATE_FIELDS = Object.freeze([
  new FieldSpec('shipment_id', 'ref'),
  new FieldSpec('carrier_id', 'ref'),
  new FieldSpec('status', 'enum', { required: false, choices: models.RateQuoteStatus.ALL }),
  new FieldSpec('service_code', 'slug'),
  new FieldSpec('amount_cents', 'money'),
  new FieldSpec('currency', 'slug'),
  new FieldSpec('transit_days', 'int', { minimum: 0 }),
  new FieldSpec('quoted_at', 'ts'),
  new FieldSpec('expires_at', 'ts'),
  new FieldSpec('is_negotiated', 'bool'),
  new FieldSpec('failure_reason', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELDS = Object.freeze([
  new FieldSpec('shipment_id', 'ref', { required: false }),
  new FieldSpec('carrier_id', 'ref', { required: false }),
  new FieldSpec('service_code', 'slug', { required: false }),
  new FieldSpec('amount_cents', 'money', { required: false }),
  new FieldSpec('currency', 'slug', { required: false }),
  new FieldSpec('transit_days', 'int', { required: false, minimum: 0 }),
  new FieldSpec('quoted_at', 'ts', { required: false }),
  new FieldSpec('expires_at', 'ts', { required: false }),
  new FieldSpec('is_negotiated', 'bool', { required: false }),
  new FieldSpec('failure_reason', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELD_NAMES = Object.freeze(UPDATE_FIELDS.map((spec) => spec.name));

const FILTER_FIELDS = Object.freeze(['shipment_id', 'carrier_id', 'status', 'service_code', 'currency', 'is_negotiated']);
const SORTABLE_FIELDS = Object.freeze(['created_at', 'updated_at', 'amount_cents', 'transit_days']);

const TRANSITION_FIELDS = Object.freeze([
  new FieldSpec('to', 'enum', { choices: models.RateQuoteStatus.ALL }),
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
