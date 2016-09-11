'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { Principal, fingerprint, resolve } = require('../src/auth');
const { FrozenClock, parse, secondsBetween } = require('../src/clock');
const {
  Forbidden,
  IllegalTransition,
  RateLimited,
  Unauthorized,
  ValidationFailed,
  isRetryable,
} = require('../src/errors');
const { belongsTo, generate, isValid, prefixOf } = require('../src/identifiers');
const { buildPage, decodeCursor, encodeCursor } = require('../src/pagination');
const { Limiter, TokenBucket } = require('../src/rateLimit');
const { StateMachine } = require('../src/stateMachine');
const { FieldSpec, requireAtLeastOne, validate } = require('../src/validation');
const { settings } = require('./helpers/harness');

const STATES = {
  draft: ['active'],
  active: ['closed', 'cancelled'],
  closed: [],
  cancelled: [],
};

describe('identifiers', () => {
  it('generates prefixed, valid identifiers', () => {
    const value = generate('req');
    assert.equal(isValid(value), true);
    assert.equal(prefixOf(value), 'req');
    assert.equal(belongsTo(value, 'req'), true);
  });

  it('does not repeat', () => {
    const values = new Set();
    for (let index = 0; index < 200; index += 1) values.add(generate('req'));
    assert.equal(values.size, 200);
  });

  it('rejects a foreign string', () => {
    assert.equal(isValid('just-a-string'), false);
    assert.equal(prefixOf('just-a-string'), null);
  });
});

describe('validation', () => {
  it('collects every issue at once', () => {
    const specs = [
      new FieldSpec('name', 'str', { maxLength: 4 }),
      new FieldSpec('count', 'int', { minimum: 1 }),
    ];
    assert.throws(
      () => validate({ name: 'far too long', count: 0 }, specs),
      (error) => {
        assert.ok(error instanceof ValidationFailed);
        const fields = error.details.map((item) => item.field).sort();
        assert.deepEqual(fields, ['count', 'name']);
        return true;
      },
    );
  });

  it('rejects an unknown field', () => {
    assert.throws(
      () => validate({ nope: 1 }, [new FieldSpec('name', 'str', { required: false })]),
      (error) => error.details[0].issue === 'unknown_field',
    );
  });

  it('coerces numeric strings', () => {
    const cleaned = validate({ count: '12' }, [new FieldSpec('count', 'int')]);
    assert.equal(cleaned.count, 12);
  });

  it('does not accept a boolean as an integer', () => {
    assert.throws(
      () => validate({ count: true }, [new FieldSpec('count', 'int')]),
      (error) => error instanceof ValidationFailed,
    );
  });

  it('skips absent fields when partial', () => {
    const cleaned = validate(
      { name: 'ok' },
      [new FieldSpec('name', 'str'), new FieldSpec('count', 'int')],
      { partial: true },
    );
    assert.deepEqual(cleaned, { name: 'ok' });
  });

  it('refuses an empty patch', () => {
    assert.throws(
      () => requireAtLeastOne({}, ['name']),
      (error) => error instanceof ValidationFailed,
    );
  });

  it('reports the allowed values for an enum', () => {
    assert.throws(
      () =>
        validate({ mode: 'c' }, [
          new FieldSpec('mode', 'enum', { choices: ['a', 'b'] }),
        ]),
      (error) => {
        assert.deepEqual(error.details[0].allowed, ['a', 'b']);
        return true;
      },
    );
  });

  it('normalises a timestamp to a utc suffix', () => {
    const cleaned = validate({ at: '2015-06-01T10:00:00' }, [
      new FieldSpec('at', 'ts'),
    ]);
    assert.equal(cleaned.at, '2015-06-01T10:00:00Z');
  });
});

describe('state machine', () => {
  it('permits declared moves', () => {
    const machine = new StateMachine('Thing', 'draft', STATES);
    assert.equal(machine.can('draft', 'active'), true);
    assert.equal(machine.can('draft', 'closed'), false);
  });

  it('raises on an undeclared move', () => {
    const machine = new StateMachine('Thing', 'draft', STATES);
    assert.throws(
      () => machine.assertCan('closed', 'active'),
      (error) => error instanceof IllegalTransition,
    );
  });

  it('derives terminal states rather than declaring them', () => {
    const machine = new StateMachine('Thing', 'draft', STATES);
    assert.deepEqual(machine.terminalStates.sort(), ['cancelled', 'closed']);
  });

  it('follows the whole graph for reachability', () => {
    const machine = new StateMachine('Thing', 'draft', STATES);
    assert.deepEqual(machine.reachableFrom('draft'), ['active', 'cancelled', 'closed']);
  });

  it('rejects a machine with an unknown target', () => {
    assert.throws(() => new StateMachine('Thing', 'draft', { draft: ['nowhere'] }));
  });
});

describe('pagination', () => {
  it('round trips a cursor', () => {
    const token = encodeCursor({ created_at: '2015-06-01T00:00:00Z', id: 'a' });
    assert.equal(decodeCursor(token).id, 'a');
  });

  it('treats a corrupt cursor as a client error', () => {
    assert.throws(() => decodeCursor('!!!not-base64!!!'));
  });

  it('only advertises more when there is more', () => {
    const rows = [0, 1, 2].map((index) => ({
      created_at: String(index),
      id: String(index),
    }));
    assert.equal(buildPage(rows, 5).hasMore, false);
    assert.equal(buildPage(rows, 2).hasMore, true);
  });
});

describe('rate limiting', () => {
  it('refills over time', () => {
    let moment = 0;
    const bucket = new TokenBucket(2, 1, () => moment);
    assert.equal(bucket.take(), true);
    assert.equal(bucket.take(), true);
    assert.equal(bucket.take(), false);
    moment = 2;
    assert.equal(bucket.take(), true);
  });

  it('isolates credentials', () => {
    const moment = 0;
    const limiter = new Limiter({
      capacity: 1,
      refillPerSecond: 0.1,
      now: () => moment,
    });
    limiter.check('first');
    limiter.check('second');
    assert.throws(
      () => limiter.check('first'),
      (error) => error instanceof RateLimited,
    );
  });
});

describe('authentication', () => {
  it('refuses a missing credential', () => {
    assert.throws(
      () => resolve(null, settings()),
      (error) => error instanceof Unauthorized,
    );
  });

  it('accepts a bearer prefix', () => {
    const config = settings();
    const principal = resolve(`Bearer ${config.apiKeys[0]}`, config);
    assert.equal(principal.has('read'), true);
  });

  it('rejects an unknown key', () => {
    assert.throws(
      () => resolve('nope', settings()),
      (error) => error instanceof Unauthorized,
    );
  });

  it('forbids a missing scope', () => {
    const principal = new Principal('key_1', ['read']);
    assert.throws(
      () => principal.require('write'),
      (error) => error instanceof Forbidden,
    );
  });

  it('does not put the key in its fingerprint', () => {
    assert.equal(fingerprint('secret-value').includes('secret'), false);
  });
});

describe('clock', () => {
  it('only moves when told', () => {
    const clock = new FrozenClock();
    const first = clock.timestamp();
    assert.equal(clock.timestamp(), first);
    clock.advance({ minutes: 1 });
    assert.notEqual(clock.timestamp(), first);
  });

  it('computes elapsed seconds from iso strings', () => {
    assert.equal(
      secondsBetween('2015-06-01T00:00:00Z', '2015-06-01T00:01:00Z'),
      60,
    );
  });

  it('yields null for an unparseable timestamp', () => {
    assert.equal(parse('not a time'), null);
  });
});

describe('error taxonomy', () => {
  it('classifies what is safe to retry', () => {
    assert.equal(isRetryable(new RateLimited()), true);
    assert.equal(isRetryable(new Forbidden()), false);
  });
});
