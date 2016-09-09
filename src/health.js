'use strict';

/**
 * Liveness and readiness probes.
 *
 * Liveness answers whether the process is up. Readiness additionally
 * checks the dependencies a request would need, so a node with a broken
 * database leaves the rotation instead of failing every request.
 */

const express = require('express');

const { moduleNames } = require('./modules');

const SERVICE = 'summit-fulfilment-jobs';

function build({ settings, store }) {
  const router = express.Router();

  router.get('/live', (req, res) => {
    res.json({ status: 'ok', service: SERVICE });
  });

  router.get('/ready', (req, res) => {
    const databaseOk = store.health();
    res.status(databaseOk ? 200 : 503).json({
      status: databaseOk ? 'ok' : 'degraded',
      service: SERVICE,
      checks: { database: databaseOk ? 'ok' : 'unavailable' },
      modules: moduleNames(),
    });
  });

  // Redacted configuration, useful when diagnosing a bad deploy.
  router.get('/config', (req, res) => {
    res.json(settings.describe());
  });

  return router;
}

module.exports = { SERVICE, build };
