'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const request = require('supertest');

const { MACHINE } = require('../src/modules/outbound_webhooks/service');
const { createOutboundWebhook, createShipment, outboundWebhookPayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { illegalTarget } = require('./helpers/stateMachine');

const ROUTE = '/api/outbound-webhooks';

/** A creation payload with every reference already stored. */
function payloadFor(h) {
  const payload = outboundWebhookPayload();
  payload.shipment_id = createShipment(h.connection, h.clock).id;
  return payload;
}

describe('outbound webhooks routes', () => {
  it('requires a credential to list', () =>
    withHarness(async (h) => {
      const response = await request(h.app).get(ROUTE);
      assert.equal(response.status, 401);
      assert.equal(response.body.error.code, 'unauthorized');
    }));

  it('returns 201 with a location header', () =>
    withHarness(async (h) => {
      const response = await request(h.app)
        .post(ROUTE)
        .set(h.authHeaders)
        .send(payloadFor(h));
      assert.equal(response.status, 201);
      assert.ok(response.headers.location.startsWith(`${ROUTE}/`));
      assert.ok(response.body.id);
    }));

  it('rejects an unknown field with 422', () =>
    withHarness(async (h) => {
      const payload = payloadFor(h);
      payload.definitely_not_a_field = 'x';
      const response = await request(h.app)
        .post(ROUTE)
        .set(h.authHeaders)
        .send(payload);
      assert.equal(response.status, 422);
      assert.equal(response.body.error.code, 'validation_failed');
    }));

  it('rejects a non-object body', () =>
    withHarness(async (h) => {
      const response = await request(h.app)
        .post(ROUTE)
        .set(h.authHeaders)
        .send([]);
      assert.equal(response.status, 400);
      assert.equal(response.body.error.code, 'malformed_request');
    }));

  it('fetches one outbound webhook', () =>
    withHarness(async (h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const response = await request(h.app)
        .get(`${ROUTE}/${created.id}`)
        .set(h.authHeaders);
      assert.equal(response.status, 200);
      assert.equal(response.body.id, created.id);
    }));

  it('returns 404 for an unknown identifier', () =>
    withHarness(async (h) => {
      const response = await request(h.app)
        .get(`${ROUTE}/missing_0000000000000000`)
        .set(h.authHeaders);
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'not_found');
    }));

  it('reports pagination metadata', () =>
    withHarness(async (h) => {
      for (let index = 0; index < 3; index += 1) {
        createOutboundWebhook(h.connection, h.clock);
      }
      const response = await request(h.app)
        .get(`${ROUTE}?limit=2`)
        .set(h.authHeaders);
      assert.equal(response.status, 200);
      assert.equal(response.body.limit, 2);
      assert.equal(response.body.has_more, true);
      assert.equal(response.body.items.length, 2);
    }));

  it('rejects a non-numeric limit', () =>
    withHarness(async (h) => {
      const response = await request(h.app)
        .get(`${ROUTE}?limit=abc`)
        .set(h.authHeaders);
      assert.equal(response.status, 400);
    }));

  it('counts rows on the summary endpoint', () =>
    withHarness(async (h) => {
      createOutboundWebhook(h.connection, h.clock);
      const response = await request(h.app)
        .get(`${ROUTE}/summary`)
        .set(h.authHeaders);
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 1);
    }));

  it('applies a patch', () =>
    withHarness(async (h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const response = await request(h.app)
        .patch(`${ROUTE}/${created.id}`)
        .set(h.authHeaders)
        .send({ endpoint_url: `endpoint-url-${31}` });
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.endpoint_url, `endpoint-url-${31}`);
    }));

  it('moves the state through the transition endpoint', () =>
    withHarness(async (h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const response = await request(h.app)
        .post(`${ROUTE}/${created.id}/transition`)
        .set(h.authHeaders)
        .send({ to: target });
      assert.equal(response.status, 200);
      assert.equal(response.body.status, target);
    }));

  it('returns 409 for an illegal transition', () =>
    withHarness(async (h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      const response = await request(h.app)
        .post(`${ROUTE}/${created.id}/transition`)
        .set(h.authHeaders)
        .send({ to: forbidden });
      assert.equal(response.status, 409);
      assert.equal(response.body.error.code, 'illegal_transition');
    }));

  it('lists the legal next states', () =>
    withHarness(async (h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const response = await request(h.app)
        .get(`${ROUTE}/${created.id}/transitions`)
        .set(h.authHeaders);
      assert.equal(response.status, 200);
      assert.deepEqual(
        response.body.allowed,
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('returns 204 then 404 after a delete', () =>
    withHarness(async (h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const removed = await request(h.app)
        .delete(`${ROUTE}/${created.id}`)
        .set(h.authHeaders);
      assert.equal(removed.status, 204);
      const missing = await request(h.app)
        .get(`${ROUTE}/${created.id}`)
        .set(h.authHeaders);
      assert.equal(missing.status, 404);
    }));

  it('echoes the request identifier', () =>
    withHarness(async (h) => {
      const response = await request(h.app)
        .get(ROUTE)
        .set(h.authHeaders)
        .set('X-Request-Id', 'req_fixed');
      assert.equal(response.headers['x-request-id'], 'req_fixed');
    }));

});
