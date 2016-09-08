'use strict';

/**
 * Structured logging.
 *
 * Log records are emitted as single-line JSON so they can be searched by
 * field. User supplied values are never interpolated into the message
 * body; they go into `context`, which keeps message cardinality low and
 * the log searchable.
 */

const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');

const SERVICE_NAME = 'summit-fulfilment-jobs';
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, critical: 50 };

const requestContext = new AsyncLocalStorage();

class Logger {
  constructor({ level = 'info', format = 'json', sink = process.stdout } = {}) {
    this.level = LEVELS[level] ?? LEVELS.info;
    this.format = format;
    this.sink = sink;
  }

  enabled(level) {
    return (LEVELS[level] ?? LEVELS.info) >= this.level;
  }

  log(level, message, context = {}) {
    if (!this.enabled(level)) return;
    const record = {
      ts: `${new Date().toISOString().slice(0, 19)}Z`,
      level,
      service: SERVICE_NAME,
      message,
    };
    const requestId = currentRequestId();
    if (requestId) record.request_id = requestId;
    if (Object.keys(context).length) record.context = context;
    const line =
      this.format === 'json'
        ? JSON.stringify(record)
        : `${record.ts} ${level.toUpperCase().padEnd(5)} ${message}`;
    this.sink.write(`${line}\n`);
  }

  debug(message, context) {
    this.log('debug', message, context);
  }

  info(message, context) {
    this.log('info', message, context);
  }

  warn(message, context) {
    this.log('warn', message, context);
  }

  error(message, context) {
    this.log('error', message, context);
  }
}

function newRequestId() {
  return `req_${crypto.randomBytes(10).toString('hex')}`;
}

function runWithRequestId(requestId, work) {
  return requestContext.run({ requestId }, work);
}

function currentRequestId() {
  const store = requestContext.getStore();
  return store ? store.requestId : null;
}

module.exports = { Logger, currentRequestId, newRequestId, runWithRequestId };
