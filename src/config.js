'use strict';

/**
 * Runtime configuration, resolved once at process start.
 *
 * Every tunable a deployment has is read here and nowhere else, so the
 * complete set is discoverable from a single file.
 */

function readInt(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new Error(`${name} must be an integer, got ${raw}`);
  }
  return value;
}

function readBool(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function readList(env, name) {
  return String(env[name] || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

class Config {
  constructor(env = process.env) {
    this.env = env['SUMMIT_FULFILMENT_JOBS_ENV'] || 'development';
    this.databasePath = env['SUMMIT_FULFILMENT_JOBS_DATABASE'] || 'var/service.db';
    this.port = readInt(env, 'SUMMIT_FULFILMENT_JOBS_PORT', 8080);
    this.logLevel = (env['SUMMIT_FULFILMENT_JOBS_LOG_LEVEL'] || 'info').toLowerCase();
    this.logFormat = env['SUMMIT_FULFILMENT_JOBS_LOG_FORMAT'] || 'json';
    this.pageSize = readInt(env, 'SUMMIT_FULFILMENT_JOBS_PAGE_SIZE', 50);
    this.maxPageSize = readInt(env, 'SUMMIT_FULFILMENT_JOBS_MAX_PAGE_SIZE', 200);
    this.requestTimeoutMs = readInt(env, 'SUMMIT_FULFILMENT_JOBS_REQUEST_TIMEOUT_MS', 15000);
    this.authRequired = readBool(env, 'SUMMIT_FULFILMENT_JOBS_AUTH_REQUIRED', true);
    this.apiKeys = Object.freeze(readList(env, 'SUMMIT_FULFILMENT_JOBS_API_KEYS'));
    Object.freeze(this);
  }

  get isProduction() {
    return this.env === 'production';
  }

  get isTesting() {
    return this.env === 'test';
  }

  /** Never let a caller ask for an unbounded page. */
  clampPageSize(requested) {
    if (requested === undefined || requested === null) return this.pageSize;
    if (requested < 1) return 1;
    return Math.min(requested, this.maxPageSize);
  }

  /** Redacted snapshot, safe to emit at startup. */
  describe() {
    return {
      env: this.env,
      database_path: this.databasePath,
      port: this.port,
      log_level: this.logLevel,
      page_size: this.pageSize,
      max_page_size: this.maxPageSize,
      auth_required: this.authRequired,
      api_key_count: this.apiKeys.length,
    };
  }
}

function loadConfig(env) {
  return new Config(env);
}

module.exports = { Config, loadConfig };
