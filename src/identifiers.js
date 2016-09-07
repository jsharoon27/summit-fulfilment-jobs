'use strict';

/**
 * Public identifiers.
 *
 * Identifiers are prefixed so a value found in a log line is traceable to
 * the table it came from. They are opaque to clients: nothing outside this
 * module may parse or order them.
 */

const crypto = require('node:crypto');

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const PATTERN = /^[a-z][a-z0-9_]{1,15}_[0-9a-hjkmnp-tv-z]{16,32}$/;

function encode(bytes) {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let out = '';
  const base = BigInt(ALPHABET.length);
  while (value > 0n) {
    out = ALPHABET[Number(value % base)] + out;
    value /= base;
  }
  return out || ALPHABET[0];
}

/** Return a new opaque identifier for the given table prefix. */
function generate(prefix, entropyBytes = 12) {
  if (!prefix || !/^[a-z][a-z0-9_]*$/.test(prefix)) {
    throw new Error(`prefix must be an identifier, got ${prefix}`);
  }
  const body = encode(crypto.randomBytes(entropyBytes)).padStart(16, ALPHABET[0]);
  return `${prefix}_${body}`;
}

function isValid(value) {
  return typeof value === 'string' && PATTERN.test(value);
}

function prefixOf(value) {
  if (!isValid(value)) return null;
  return value.slice(0, value.lastIndexOf('_'));
}

function belongsTo(value, prefix) {
  return prefixOf(value) === prefix;
}

/** Predictable identifiers for tests and golden fixtures. */
class SequenceIds {
  constructor(start = 1) {
    this.counters = new Map();
    this.start = start;
  }

  generate(prefix) {
    const current = this.counters.get(prefix) ?? this.start;
    this.counters.set(prefix, current + 1);
    return `${prefix}_${String(current).padStart(16, '0')}`;
  }
}

module.exports = { SequenceIds, belongsTo, generate, isValid, prefixOf };
