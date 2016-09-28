'use strict';

/**
 * Request schemas for the notifications module.
 *
 * Validation happens before a service method is entered, so a service can
 * assume the shape of what it receives and concentrate on the rules that
 * need stored state to decide.
 */

const { FieldSpec, requireAtLeastOne, validate } = require('../../validation');
const models = require('./model');

const CREATE_FIELDS = Object.freeze([
  new FieldSpec('shipment_id', 'ref'),
  new FieldSpec('channel', 'enum', { choices: models.NotificationChannel.ALL }),
  new FieldSpec('template', 'slug'),
  new FieldSpec('status', 'enum', { required: false, choices: models.NotificationStatus.ALL }),
  new FieldSpec('recipient_hash', 'str', { maxLength: 64 }),
  new FieldSpec('attempt', 'int', { minimum: 1 }),
  new FieldSpec('queued_at', 'ts'),
  new FieldSpec('sent_at', 'ts', { required: false }),
  new FieldSpec('provider_reference', 'slug', { required: false }),
  new FieldSpec('failure_detail', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELDS = Object.freeze([
  new FieldSpec('shipment_id', 'ref', { required: false }),
  new FieldSpec('channel', 'enum', { required: false, choices: models.NotificationChannel.ALL }),
  new FieldSpec('template', 'slug', { required: false }),
  new FieldSpec('recipient_hash', 'str', { required: false, maxLength: 64 }),
  new FieldSpec('attempt', 'int', { required: false, minimum: 1 }),
  new FieldSpec('queued_at', 'ts', { required: false }),
  new FieldSpec('sent_at', 'ts', { required: false }),
  new FieldSpec('provider_reference', 'slug', { required: false }),
  new FieldSpec('failure_detail', 'str', { required: false, maxLength: 300 }),
]);

const UPDATE_FIELD_NAMES = Object.freeze(UPDATE_FIELDS.map((spec) => spec.name));

const FILTER_FIELDS = Object.freeze(['shipment_id', 'channel', 'template', 'status', 'provider_reference']);
const SORTABLE_FIELDS = Object.freeze(['created_at', 'updated_at', 'attempt']);

const TRANSITION_FIELDS = Object.freeze([
  new FieldSpec('to', 'enum', { choices: models.NotificationStatus.ALL }),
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
