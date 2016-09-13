'use strict';

/**
 * Request schemas for the warehouses module.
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
  new FieldSpec('status', 'enum', { required: false, choices: models.WarehouseStatus.ALL }),
  new FieldSpec('tier', 'enum', { choices: models.WarehouseTier.ALL }),
  new FieldSpec('region', 'slug'),
  new FieldSpec('timezone', 'str', { maxLength: 64 }),
  new FieldSpec('cutoff_hour', 'int', { minimum: 0, maximum: 23 }),
  new FieldSpec('capacity_per_day', 'int'),
  new FieldSpec('staff_count', 'int', { minimum: 1 }),
  new FieldSpec('supports_hazmat', 'bool'),
  new FieldSpec('supports_freight', 'bool'),
  new FieldSpec('notes', 'str', { required: false, maxLength: 400 }),
]);

const UPDATE_FIELDS = Object.freeze([
  new FieldSpec('name', 'str', { required: false, maxLength: 140 }),
  new FieldSpec('tier', 'enum', { required: false, choices: models.WarehouseTier.ALL }),
  new FieldSpec('region', 'slug', { required: false }),
  new FieldSpec('timezone', 'str', { required: false, maxLength: 64 }),
  new FieldSpec('cutoff_hour', 'int', { required: false, minimum: 0, maximum: 23 }),
  new FieldSpec('capacity_per_day', 'int', { required: false }),
  new FieldSpec('staff_count', 'int', { required: false, minimum: 1 }),
  new FieldSpec('supports_hazmat', 'bool', { required: false }),
  new FieldSpec('supports_freight', 'bool', { required: false }),
  new FieldSpec('notes', 'str', { required: false, maxLength: 400 }),
]);

const UPDATE_FIELD_NAMES = Object.freeze(UPDATE_FIELDS.map((spec) => spec.name));

const FILTER_FIELDS = Object.freeze(['code', 'status', 'tier', 'region', 'supports_hazmat', 'supports_freight']);
const SORTABLE_FIELDS = Object.freeze(['created_at', 'updated_at', 'cutoff_hour', 'capacity_per_day', 'staff_count']);

const TRANSITION_FIELDS = Object.freeze([
  new FieldSpec('to', 'enum', { choices: models.WarehouseStatus.ALL }),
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
