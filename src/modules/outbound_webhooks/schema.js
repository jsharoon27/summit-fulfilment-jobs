'use strict';

/**
 * Request schemas for the outbound_webhooks module.
 *
 * Validation happens before a service method is entered, so a service can
 * assume the shape of what it receives and concentrate on the rules that
 * need stored state to decide.
 */

const { FieldSpec, requireAtLeastOne, validate } = require('../../validation');
const models = require('./model');

const CREATE_FIELDS = Object.freeze([
  new FieldSpec('shipment_id', 'ref'),
  new FieldSpec('endpoint_url', 'str', { maxLength: 500 }),
  new FieldSpec('event_type', 'slug'),
  new FieldSpec('status', 'enum', { required: false, choices: models.OutboundWebhookStatus.ALL }),
  new FieldSpec('signature', 'str', { maxLength: 200 }),
  new FieldSpec('attempt', 'int', { minimum: 1 }),
  new FieldSpec('max_attempts', 'int', { minimum: 1 }),
  new FieldSpec('response_code', 'int', { required: false }),
  new FieldSpec('first_queued_at', 'ts'),
  new FieldSpec('next_attempt_at', 'ts'),
  new FieldSpec('failure_detail', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELDS = Object.freeze([
  new FieldSpec('shipment_id', 'ref', { required: false }),
  new FieldSpec('endpoint_url', 'str', { required: false, maxLength: 500 }),
  new FieldSpec('event_type', 'slug', { required: false }),
  new FieldSpec('signature', 'str', { required: false, maxLength: 200 }),
  new FieldSpec('attempt', 'int', { required: false, minimum: 1 }),
  new FieldSpec('max_attempts', 'int', { required: false, minimum: 1 }),
  new FieldSpec('response_code', 'int', { required: false }),
  new FieldSpec('first_queued_at', 'ts', { required: false }),
  new FieldSpec('next_attempt_at', 'ts', { required: false }),
  new FieldSpec('failure_detail', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELD_NAMES = Object.freeze(UPDATE_FIELDS.map((spec) => spec.name));

const FILTER_FIELDS = Object.freeze(['shipment_id', 'event_type', 'status']);
const SORTABLE_FIELDS = Object.freeze(['created_at', 'updated_at', 'attempt', 'max_attempts', 'response_code']);

const TRANSITION_FIELDS = Object.freeze([
  new FieldSpec('to', 'enum', { choices: models.OutboundWebhookStatus.ALL }),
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
