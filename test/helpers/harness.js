'use strict';

/**
 * Shared test harness.
 *
 * Every test gets a fresh in-memory database and a frozen clock, so a
 * failing assertion is about the rule under test and never about
 * leftover state or wall-clock drift.
 */

const { createApp } = require('../../src/app');
const { Config } = require('../../src/config');
const { Database } = require('../../src/db');
const { FrozenClock } = require('../../src/clock');
const { SequenceIds } = require('../../src/identifiers');
const modules = require('../../src/modules');

const TEST_KEY = 'test-key-admin';
const PREFIX = 'SUMMIT_FULFILMENT_JOBS';

function settings(overrides = {}) {
  return new Config({
    [`${PREFIX}_ENV`]: 'test',
    [`${PREFIX}_DATABASE`]: ':memory:',
    [`${PREFIX}_API_KEYS`]: TEST_KEY,
    [`${PREFIX}_LOG_LEVEL`]: 'critical',
    [`${PREFIX}_LOG_FORMAT`]: 'plain',
    ...overrides,
  });
}

/** A fully wired, isolated application for one test. */
function harness() {
  const config = settings();
  const database = new Database(':memory:');
  database.migrate(modules.migrations());
  const clock = new FrozenClock();
  const app = createApp({ config, database, clock });
  return {
    app,
    clock,
    config,
    connection: database.handle(),
    database,
    ids: new SequenceIds(),
    authHeaders: { Authorization: `Bearer ${TEST_KEY}` },
    close() {
      database.release();
    },
  };
}


/**
 * Run `work` against a fresh harness and always release the database.
 *
 * Handles both synchronous and async bodies so a service test and a
 * route test can share the same wrapper.
 */
function withHarness(work) {
  const context = harness();
  const finish = () => context.close();
  let result;
  try {
    result = work(context);
  } catch (error) {
    finish();
    throw error;
  }
  if (result && typeof result.then === 'function') {
    return result.then(
      (value) => {
        finish();
        return value;
      },
      (error) => {
        finish();
        throw error;
      },
    );
  }
  finish();
  return result;
}

module.exports = { TEST_KEY, harness, settings, withHarness };
