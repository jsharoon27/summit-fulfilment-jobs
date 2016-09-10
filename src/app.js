'use strict';

/**
 * Application factory.
 *
 * Everything a request needs is attached once, here: a database connection,
 * the resolved principal, a request identifier and the configuration.
 * Nothing below this file reaches for a global.
 */

const express = require('express');

const auth = require('./auth');
const health = require('./health');
const modules = require('./modules');
const { Database } = require('./db');
const { Limiter } = require('./rateLimit');
const { Logger, newRequestId, runWithRequestId } = require('./logger');
const { ServiceError } = require('./errors');
const { loadConfig } = require('./config');

function createApp({ config = null, database = null, clock = null } = {}) {
  const settings = config || loadConfig();
  const store = database || new Database(settings.databasePath);
  store.migrate(modules.migrations());

  const logger = new Logger({
    level: settings.logLevel,
    format: settings.logFormat,
  });
  const limiter = new Limiter();

  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(express.json({ limit: '2mb' }));

  // Bind the per-request context before anything else looks at it.
  app.use((req, res, next) => {
    const requestId = req.get('x-request-id') || newRequestId();
    res.setHeader('X-Request-Id', requestId);
    req.config = settings;
    req.connection = store.handle();
    req.logger = logger;
    req.clock = clock;
    req.startedAt = Date.now();
    res.on('finish', () => {
      logger.info('request completed', {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        duration_ms: Date.now() - req.startedAt,
      });
    });
    runWithRequestId(requestId, () => next());
  });

  // Probes are mounted ahead of authentication so a load balancer
  // does not need a credential to decide whether this node is up.
  app.use('/health', health.build({ settings, store }));

  app.use((req, res, next) => {
    try {
      req.principal = auth.resolve(
        req.get('authorization') || req.get('x-api-key'),
        settings,
      );
      limiter.check(req.principal.keyId);
      next();
    } catch (error) {
      next(error);
    }
  });

  for (const entry of modules.REGISTRY) {
    app.use(entry.route, entry.build());
  }

  app.use((req, res) => {
    res.status(404).json({
      error: { code: 'not_found', message: 'No such route' },
    });
  });

  // Express identifies an error handler by its arity, so the unused
  // fourth parameter has to stay.
  app.use((error, req, res, _next) => {
    if (res.headersSent) return;
    if (error instanceof ServiceError) {
      logger.log(error.status < 500 ? 'warn' : 'error', 'request rejected', {
        code: error.code,
        status: error.status,
        path: req.path,
      });
      if (error.retryAfterSeconds) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
      }
      res.status(error.status).json(error.toPayload());
      return;
    }
    if (error && error.type === 'entity.parse.failed') {
      res.status(400).json({
        error: {
          code: 'malformed_request',
          message: 'request body is not valid JSON',
        },
      });
      return;
    }
    logger.error('unhandled error', { message: String(error && error.message) });
    res.status(500).json({
      error: {
        code: 'internal_error',
        message: 'The request could not be completed',
      },
    });
  });

  app.locals.store = store;
  app.locals.settings = settings;
  return app;
}

module.exports = { createApp };
