'use strict';

/**
 * Error taxonomy.
 *
 * Every failure the service can produce is one of these classes. The
 * `code` is part of the public contract -- clients branch on it, so it is
 * never reworded once shipped -- while `message` stays human readable.
 */

class ServiceError extends Error {
  constructor(message, details = [], retryable = false) {
    super(message || 'internal_error');
    this.name = this.constructor.name;
    this.status = 500;
    this.code = 'internal_error';
    this.details = details;
    this.retryable = retryable;
  }

  toPayload() {
    const payload = { code: this.code, message: this.message };
    if (this.details && this.details.length) payload.details = this.details;
    if (this.retryable) payload.retryable = true;
    return { error: payload };
  }
}

class ValidationFailed extends ServiceError {
  constructor(details = [], message) {
    super(message || 'Request body failed validation', details);
    this.status = 422;
    this.code = 'validation_failed';
  }
}

class MalformedRequest extends ServiceError {
  constructor(message) {
    super(message || 'The request could not be parsed');
    this.status = 400;
    this.code = 'malformed_request';
  }
}

class Unauthorized extends ServiceError {
  constructor(message) {
    super(message || 'An API key is required');
    this.status = 401;
    this.code = 'unauthorized';
  }
}

class Forbidden extends ServiceError {
  constructor(message) {
    super(message || 'That credential is not permitted here');
    this.status = 403;
    this.code = 'forbidden';
  }
}

class NotFound extends ServiceError {
  constructor(resource = 'resource', identifier = null) {
    super(`No ${resource} with that identifier`);
    this.status = 404;
    this.code = 'not_found';
    this.resource = resource;
    this.identifier = identifier;
  }
}

class Conflict extends ServiceError {
  constructor(message) {
    super(message || 'That operation conflicts with stored state');
    this.status = 409;
    this.code = 'conflict';
  }
}

/** A request that is well formed but not allowed by a business rule. */
class RuleViolation extends ServiceError {
  constructor(code, message, details = []) {
    super(message, details);
    this.status = 409;
    this.code = code;
  }
}

class IllegalTransition extends RuleViolation {
  constructor(entity, current, requested, allowed) {
    super(
      'illegal_transition',
      `${entity} cannot move from ${current} to ${requested}`,
      [{ current, requested, allowed: Array.from(allowed) }],
    );
  }
}

class RateLimited extends ServiceError {
  constructor(retryAfterSeconds = 1) {
    super('Too many requests for this credential', [], true);
    this.status = 429;
    this.code = 'rate_limited';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

class DependencyUnavailable extends ServiceError {
  constructor(dependency, message) {
    super(message || `${dependency} is not reachable`, [], true);
    this.status = 503;
    this.code = 'dependency_unavailable';
    this.dependency = dependency;
  }
}

const RETRYABLE_CODES = Object.freeze([
  'dependency_unavailable',
  'rate_limited',
  'internal_error',
]);

/** Whether a caller may safely repeat the request as-is. */
function isRetryable(error) {
  if (!(error instanceof ServiceError)) return false;
  return error.retryable || RETRYABLE_CODES.includes(error.code);
}

module.exports = {
  Conflict,
  DependencyUnavailable,
  Forbidden,
  IllegalTransition,
  MalformedRequest,
  NotFound,
  RETRYABLE_CODES,
  RateLimited,
  RuleViolation,
  ServiceError,
  Unauthorized,
  ValidationFailed,
  isRetryable,
};
