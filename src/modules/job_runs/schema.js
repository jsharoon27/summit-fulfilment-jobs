'use strict';

/**
 * Request schemas for the job_runs module.
 *
 * Validation happens before a service method is entered, so a service can
 * assume the shape of what it receives and concentrate on the rules that
 * need stored state to decide.
 */

const { FieldSpec, requireAtLeastOne, validate } = require('../../validation');
const models = require('./model');

const CREATE_FIELDS = Object.freeze([
  new FieldSpec('name', 'slug'),
  new FieldSpec('run_key', 'slug'),
  new FieldSpec('status', 'enum', { required: false, choices: models.JobRunStatus.ALL }),
  new FieldSpec('trigger', 'enum', { choices: models.JobRunTrigger.ALL }),
  new FieldSpec('started_at', 'ts'),
  new FieldSpec('finished_at', 'ts', { required: false }),
  new FieldSpec('processed', 'int', { minimum: 0 }),
  new FieldSpec('succeeded_count', 'int', { minimum: 0 }),
  new FieldSpec('failed_count', 'int', { minimum: 0 }),
  new FieldSpec('duration_ms', 'int', { minimum: 0 }),
  new FieldSpec('attempt', 'int', { minimum: 1 }),
  new FieldSpec('failure_detail', 'str', { required: false, maxLength: 400 }),
]);

const UPDATE_FIELDS = Object.freeze([
  new FieldSpec('name', 'slug', { required: false }),
  new FieldSpec('trigger', 'enum', { required: false, choices: models.JobRunTrigger.ALL }),
  new FieldSpec('started_at', 'ts', { required: false }),
  new FieldSpec('finished_at', 'ts', { required: false }),
  new FieldSpec('processed', 'int', { required: false, minimum: 0 }),
  new FieldSpec('succeeded_count', 'int', { required: false, minimum: 0 }),
  new FieldSpec('failed_count', 'int', { required: false, minimum: 0 }),
  new FieldSpec('duration_ms', 'int', { required: false, minimum: 0 }),
  new FieldSpec('attempt', 'int', { required: false, minimum: 1 }),
  new FieldSpec('failure_detail', 'str', { required: false, maxLength: 400 }),
]);

const UPDATE_FIELD_NAMES = Object.freeze(UPDATE_FIELDS.map((spec) => spec.name));

const FILTER_FIELDS = Object.freeze(['name', 'run_key', 'status', 'trigger']);
const SORTABLE_FIELDS = Object.freeze(['created_at', 'updated_at', 'processed', 'succeeded_count', 'failed_count']);

const TRANSITION_FIELDS = Object.freeze([
  new FieldSpec('to', 'enum', { choices: models.JobRunStatus.ALL }),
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
