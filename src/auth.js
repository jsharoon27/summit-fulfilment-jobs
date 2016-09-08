'use strict';

/**
 * Credential checking for the public API.
 *
 * The API is key based. Comparison is constant time, the key itself is
 * never logged, and the resolved principal carries the scopes a route can
 * assert against.
 */

const crypto = require('node:crypto');

const { Forbidden, Unauthorized } = require('./errors');

const SCOPE_READ = 'read';
const SCOPE_WRITE = 'write';
const SCOPE_ADMIN = 'admin';
const ALL_SCOPES = Object.freeze([SCOPE_READ, SCOPE_WRITE, SCOPE_ADMIN]);

class Principal {
  constructor(keyId, scopes, tenant = 'default') {
    this.keyId = keyId;
    this.scopes = new Set(scopes);
    this.tenant = tenant;
  }

  has(scope) {
    return this.scopes.has(scope) || this.scopes.has(SCOPE_ADMIN);
  }

  require(scope) {
    if (!this.has(scope)) {
      throw new Forbidden(`credential is missing the ${scope} scope`);
    }
    return this;
  }

  describe() {
    return {
      key_id: this.keyId,
      tenant: this.tenant,
      scopes: Array.from(this.scopes).sort(),
    };
  }
}

const ANONYMOUS = new Principal('anonymous', [SCOPE_READ, SCOPE_WRITE]);

/** Stable non-reversible handle, safe to put in a log line. */
function fingerprint(secret) {
  const digest = crypto.createHash('sha256').update(secret).digest('hex');
  return `key_${digest.slice(0, 12)}`;
}

function matches(candidate, known) {
  const a = Buffer.from(candidate);
  const b = Buffer.from(known);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Turn a presented credential into a principal, or refuse. */
function resolve(presented, config) {
  if (!config.authRequired) return ANONYMOUS;
  if (!presented) throw new Unauthorized('an API key is required');
  let token = String(presented).trim();
  if (token.toLowerCase().startsWith('bearer ')) token = token.slice(7).trim();
  for (const known of config.apiKeys) {
    if (matches(token, known)) {
      const scopes = known.endsWith('-admin') ? ALL_SCOPES : [SCOPE_READ, SCOPE_WRITE];
      return new Principal(fingerprint(known), scopes);
    }
  }
  throw new Unauthorized('the presented API key is not recognised');
}

module.exports = {
  ALL_SCOPES,
  ANONYMOUS,
  Principal,
  SCOPE_ADMIN,
  SCOPE_READ,
  SCOPE_WRITE,
  fingerprint,
  resolve,
};
