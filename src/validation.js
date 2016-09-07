'use strict';

/**
 * Request validation primitives.
 *
 * Each module declares a list of field specifications; this module turns
 * that declaration into coercion plus a list of structured issues. All
 * issues are collected before returning, so a caller sees everything wrong
 * with a payload in one round trip rather than one field at a time.
 */

const { ValidationFailed } = require('./errors');

const SLUG = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAILISH = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const TRUE_TOKENS = ['1', 'true', 'yes', 'on'];
const FALSE_TOKENS = ['0', 'false', 'no', 'off'];

/** Declarative description of one accepted request field. */
class FieldSpec {
  constructor(name, kind, options = {}) {
    this.name = name;
    this.kind = kind;
    this.required = options.required !== false;
    this.choices = options.choices || null;
    this.minimum = options.minimum ?? null;
    this.maximum = options.maximum ?? null;
    this.maxLength = options.maxLength ?? null;
    this.pattern = options.pattern || null;
    Object.freeze(this);
  }
}

function issue(field, code, extra = {}) {
  return Object.assign({ field, issue: code }, extra);
}

function coerceInt(value) {
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function coerceNumber(value) {
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function coerceBool(value) {
  if (typeof value === 'boolean') return value;
  if (value === 0 || value === 1) return Boolean(value);
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (TRUE_TOKENS.includes(text)) return true;
    if (FALSE_TOKENS.includes(text)) return false;
  }
  return null;
}

function withinBounds(spec, value, issues) {
  if (spec.minimum !== null && value < spec.minimum) {
    issues.push(issue(spec.name, 'below_minimum', { minimum: spec.minimum }));
    return null;
  }
  if (spec.maximum !== null && value > spec.maximum) {
    issues.push(issue(spec.name, 'above_maximum', { maximum: spec.maximum }));
    return null;
  }
  return value;
}

/** Coerce one value, appending any problem to `issues`. */
function checkScalar(spec, value, issues) {
  switch (spec.kind) {
    case 'str': {
      if (typeof value !== 'string') {
        issues.push(issue(spec.name, 'expected_string'));
        return null;
      }
      const text = value.trim();
      if (spec.required && text === '') {
        issues.push(issue(spec.name, 'must_not_be_blank'));
        return null;
      }
      if (spec.maxLength !== null && text.length > spec.maxLength) {
        issues.push(
          issue(spec.name, 'too_long', { limit: spec.maxLength, actual: text.length }),
        );
        return null;
      }
      if (spec.pattern && !spec.pattern.test(text)) {
        issues.push(issue(spec.name, 'malformed'));
        return null;
      }
      return text;
    }
    case 'slug': {
      const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
      if (!SLUG.test(text)) {
        issues.push(issue(spec.name, 'not_a_slug'));
        return null;
      }
      return text;
    }
    case 'email': {
      const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
      if (!EMAILISH.test(text)) {
        issues.push(issue(spec.name, 'not_an_email'));
        return null;
      }
      return text;
    }
    case 'int':
    case 'money': {
      const coerced = coerceInt(value);
      if (coerced === null) {
        issues.push(issue(spec.name, 'expected_integer'));
        return null;
      }
      return withinBounds(spec, coerced, issues);
    }
    case 'float': {
      const coerced = coerceNumber(value);
      if (coerced === null) {
        issues.push(issue(spec.name, 'expected_number'));
        return null;
      }
      return withinBounds(spec, coerced, issues);
    }
    case 'bool': {
      const coerced = coerceBool(value);
      if (coerced === null) {
        issues.push(issue(spec.name, 'expected_boolean'));
        return null;
      }
      return coerced;
    }
    case 'enum': {
      if (typeof value !== 'string' || !spec.choices.includes(value)) {
        issues.push(
          issue(spec.name, 'not_a_valid_choice', { allowed: Array.from(spec.choices) }),
        );
        return null;
      }
      return value;
    }
    case 'ts': {
      if (typeof value !== 'string' || !TIMESTAMP.test(value.trim())) {
        issues.push(issue(spec.name, 'not_a_timestamp'));
        return null;
      }
      const text = value.trim();
      return text.endsWith('Z') ? text : `${text}Z`;
    }
    case 'date': {
      if (typeof value !== 'string' || !DATE.test(value.trim())) {
        issues.push(issue(spec.name, 'not_a_date'));
        return null;
      }
      return value.trim();
    }
    case 'json': {
      if (value && typeof value === 'object') return value;
      if (typeof value === 'string') {
        try {
          return JSON.parse(value);
        } catch {
          issues.push(issue(spec.name, 'not_valid_json'));
          return null;
        }
      }
      issues.push(issue(spec.name, 'expected_object'));
      return null;
    }
    case 'id':
    case 'ref': {
      if (typeof value !== 'string' || value.trim() === '') {
        issues.push(issue(spec.name, 'expected_identifier'));
        return null;
      }
      return value.trim();
    }
    default:
      issues.push(issue(spec.name, 'unsupported_type'));
      return null;
  }
}

/**
 * Validate `payload` against `fieldSpecs`.
 *
 * With `partial` set, absent fields are skipped, which is what a PATCH
 * needs; without it a missing required field is an issue.
 */
function validate(payload, fieldSpecs, { partial = false, allowUnknown = false } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ValidationFailed([issue('body', 'expected_object')]);
  }
  const issues = [];
  const cleaned = {};
  const known = new Set();
  for (const spec of fieldSpecs) {
    known.add(spec.name);
    if (!(spec.name in payload)) {
      if (!partial && spec.required) issues.push(issue(spec.name, 'required'));
      continue;
    }
    const raw = payload[spec.name];
    if (raw === null) {
      if (spec.required) issues.push(issue(spec.name, 'must_not_be_null'));
      else cleaned[spec.name] = null;
      continue;
    }
    const coerced = checkScalar(spec, raw, issues);
    if (coerced !== null) cleaned[spec.name] = coerced;
  }
  if (!allowUnknown) {
    for (const key of Object.keys(payload)) {
      if (!known.has(key)) issues.push(issue(key, 'unknown_field'));
    }
  }
  if (issues.length) throw new ValidationFailed(issues);
  return cleaned;
}

/** Reject a PATCH that would be a no-op. */
function requireAtLeastOne(cleaned, fieldNames) {
  const supplied = fieldNames.some((name) => name in cleaned);
  if (!supplied) {
    throw new ValidationFailed([
      issue('body', 'no_updatable_fields', { allowed: Array.from(fieldNames) }),
    ]);
  }
  return cleaned;
}

module.exports = { FieldSpec, issue, requireAtLeastOne, validate };
