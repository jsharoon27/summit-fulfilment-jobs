'use strict';

/**
 * HTTP routes for the outbound_webhooks module.
 *
 * Handlers assert a scope, hand the request to the service and shape the
 * response. Errors thrown below are translated centrally, so no handler here
 * builds an error body of its own.
 */

const express = require('express');

const { SCOPE_READ, SCOPE_WRITE } = require('../../auth');
const { collectFilters, handler, queryInt, readJson } = require('../../http');
const schemas = require('./schema');
const { OutboundWebhookService } = require('./service');

const ROUTE = '/api/outbound-webhooks';

/** One service per request, bound to that request's connection. */
function serviceFor(req) {
  return new OutboundWebhookService(req.connection, { clock: req.clock });
}

function build() {
  const router = express.Router();

  // List with filtering, sorting and cursor pagination.
  router.get(
    '/',
    handler((req, res) => {
      req.principal.require(SCOPE_READ);
      const filters = collectFilters(req, schemas.FILTER_FIELDS);
      const limit = req.config.clampPageSize(queryInt(req, 'limit', { minimum: 1 }));
      const page = serviceFor(req).list({
        filters,
        limit,
        cursor: req.query.cursor || null,
        sort: req.query.sort || null,
      });
      res.json(page.toJSON((item) => item.toJSON()));
    }),
  );

  // Declared before `/:identifier` so it is not swallowed by it.
  router.get(
    '/summary',
    handler((req, res) => {
      req.principal.require(SCOPE_READ);
      const filters = collectFilters(req, schemas.FILTER_FIELDS);
      res.json(serviceFor(req).summary(filters));
    }),
  );

  router.post(
    '/',
    handler((req, res) => {
      req.principal.require(SCOPE_WRITE);
      const created = serviceFor(req).create(readJson(req));
      res.status(201)
        .set('Location', `${ROUTE}/${created.id}`)
        .json(created.toJSON());
    }),
  );

  router.get(
    '/:identifier',
    handler((req, res) => {
      req.principal.require(SCOPE_READ);
      res.json(serviceFor(req).get(req.params.identifier).toJSON());
    }),
  );

  router.patch(
    '/:identifier',
    handler((req, res) => {
      req.principal.require(SCOPE_WRITE);
      const updated = serviceFor(req).update(req.params.identifier, readJson(req));
      res.json(updated.toJSON());
    }),
  );

  router.post(
    '/:identifier/transition',
    handler((req, res) => {
      req.principal.require(SCOPE_WRITE);
      const moved = serviceFor(req).transition(req.params.identifier, readJson(req));
      res.json(moved.toJSON());
    }),
  );

  router.get(
    '/:identifier/transitions',
    handler((req, res) => {
      req.principal.require(SCOPE_READ);
      res.json({ allowed: serviceFor(req).allowedTransitions(req.params.identifier) });
    }),
  );

  router.delete(
    '/:identifier',
    handler((req, res) => {
      req.principal.require(SCOPE_WRITE);
      serviceFor(req).remove(req.params.identifier);
      res.status(204).end();
    }),
  );

  return router;
}

module.exports = { ROUTE, build };
