'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const request = require('supertest');

const { moduleNames } = require('../src/modules');
const { withHarness } = require('./helpers/harness');

describe('application shell', () => {
  it('serves liveness without a credential', () =>
    withHarness(async (h) => {
      const response = await request(h.app).get('/health/live');
      assert.equal(response.status, 200);
      assert.equal(response.body.status, 'ok');
    }));

  it('reports the database check on readiness', () =>
    withHarness(async (h) => {
      const response = await request(h.app).get('/health/ready');
      assert.equal(response.status, 200);
      assert.equal(response.body.checks.database, 'ok');
    }));

  it('lists every registered module on readiness', () =>
    withHarness(async (h) => {
      const response = await request(h.app).get('/health/ready');
      assert.deepEqual(response.body.modules.sort(), moduleNames().sort());
    }));

  it('never returns the api keys from the config probe', () =>
    withHarness(async (h) => {
      const response = await request(h.app).get('/health/config');
      assert.equal(response.status, 200);
      assert.equal('api_keys' in response.body, false);
      assert.ok(response.body.api_key_count >= 1);
    }));

  it('rejects an unknown route without a credential before revealing it', () =>
    withHarness(async (h) => {
      const response = await request(h.app).get('/definitely/not/a/route');
      assert.equal(response.status, 401);
    }));

  it('returns the error envelope for an unknown route', () =>
    withHarness(async (h) => {
      const response = await request(h.app)
        .get('/definitely/not/a/route')
        .set(h.authHeaders);
      assert.equal(response.status, 404);
      assert.equal(response.body.error.code, 'not_found');
    }));

  it('carries a request identifier on every response', () =>
    withHarness(async (h) => {
      const response = await request(h.app).get('/health/live');
      assert.ok(response.headers['x-request-id']);
    }));

  it('rejects a malformed json body', () =>
    withHarness(async (h) => {
      const response = await request(h.app)
        .post('/health/live')
        .set(h.authHeaders)
        .set('Content-Type', 'application/json')
        .send('{not json');
      assert.ok([400, 404].includes(response.status));
    }));
});
