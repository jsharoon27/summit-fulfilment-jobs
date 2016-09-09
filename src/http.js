'use strict';

/** Transport helpers shared by every router. */

const { MalformedRequest } = require('./errors');

/**
 * Wrap a handler so a thrown error reaches the Express error middleware.
 *
 * Without this every handler would need its own try/catch, and one that
 * forgot would return a hanging request instead of an error response.
 */
function handler(fn) {
  return (req, res, next) => {
    try {
      const result = fn(req, res, next);
      if (result && typeof result.catch === 'function') result.catch(next);
    } catch (error) {
      next(error);
    }
  };
}

function readJson(req, { required = true } = {}) {
  const body = req.body;
  if (body === undefined || body === null || body === '') {
    if (required) throw new MalformedRequest('a JSON request body is required');
    return {};
  }
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new MalformedRequest('request body must be a JSON object');
  }
  return body;
}

function queryInt(req, name, { fallback = null, minimum = null, maximum = null } = {}) {
  const raw = req.query[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^-?\d+$/.test(String(raw))) {
    throw new MalformedRequest(`${name} must be an integer`);
  }
  const value = Number(raw);
  if (minimum !== null && value < minimum) {
    throw new MalformedRequest(`${name} must be at least ${minimum}`);
  }
  if (maximum !== null && value > maximum) {
    throw new MalformedRequest(`${name} must be at most ${maximum}`);
  }
  return value;
}

function queryBool(req, name, fallback = null) {
  const raw = req.query[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

/** Pull the supported filters out of the query string. */
function collectFilters(req, names) {
  const filters = {};
  for (const name of names) {
    const value = req.query[name];
    if (value !== undefined && value !== '') filters[name] = value;
  }
  return filters;
}

module.exports = { collectFilters, handler, queryBool, queryInt, readJson };
