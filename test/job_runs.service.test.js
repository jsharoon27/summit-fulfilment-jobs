'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/job_runs/model');
const { JobRunService, MACHINE } = require('../src/modules/job_runs/service');
const { createJobRun, jobRunPayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('job runs service', () => {
  it('persists a new job run', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createJobRun(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createJobRun(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const payload = jobRunPayload();
      payload.definitely_not_a_field = 'x';
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('requires name', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const payload = jobRunPayload();
      delete payload.name;
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof ValidationFailed &&
          error.details.some((item) => item.field === 'name'),
      );
    }));

  it('rejects an invalid trigger', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const payload = jobRunPayload({ trigger: 'not-a-choice' });
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('raises not found for an unknown identifier', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { name: `name-${77}` });
      assert.deepEqual(updated.name, `name-${77}`);
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createJobRun(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createJobRun(h.connection, h.clock);
      }
      const first = service.list({ limit: 2 });
      assert.equal(first.hasMore, true);
      const second = service.list({ limit: 2, cursor: first.nextCursor });
      assert.equal(second.items.length, 2);
      const seen = new Set(
        first.items.concat(second.items).map((item) => item.id),
      );
      assert.equal(seen.size, 4);
    }));

  it('filters by trigger', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      createJobRun(h.connection, h.clock);
      createJobRun(h.connection, h.clock);
      const matched = service.list({
        filters: { trigger: 'schedule' },
        limit: 10,
      });
      assert.equal(matched.items.length, 2);
      const other = service.list({
        filters: { trigger: 'manual' },
        limit: 10,
      });
      assert.equal(other.items.length, 0);
    }));

  it('reports summary totals', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      createJobRun(h.connection, h.clock);
      createJobRun(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a job run', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in queued', () =>
    withHarness((h) => {
      const created = createJobRun(h.connection, h.clock);
      assert.equal(created.status, 'queued');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal job run with no onward moves', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces run keys are unique', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const taken = `run-key-${99}`;
      createJobRun(h.connection, h.clock, { run_key: taken });
      const payload = jobRunPayload({ run_key: taken });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'run_key_taken',
      );
    }));

  it('enforces a run cannot finish before it starts', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const payload = jobRunPayload({ started_at: '2016-09-14T10:00:00Z', finished_at: '2016-09-07T10:00:00Z' });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'run_time_inverted',
      );
    }));

  it('enforces successes cannot exceed the processed count', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const payload = jobRunPayload({ succeeded_count: 6, processed: 0 });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'counter_inconsistent',
      );
    }));

  it('enforces run attempts are bounded', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const payload = jobRunPayload({ attempt: 11 });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'attempt_above_ceiling',
      );
    }));

  it('enforces a settled run is frozen', () =>
    withHarness((h) => {
      const service = new JobRunService(h.connection, { clock: h.clock });
      const created = createJobRun(h.connection, h.clock);
      drive(service, created.id, MACHINE, firstTerminal(MACHINE, created.status));
      assert.throws(
        () => service.update(created.id, { name: `name-${17}` }),
        (error) =>
          error instanceof RuleViolation && error.code === 'run_settled',
      );
    }));

  it('derives is settled', () =>
    withHarness((h) => {
      const created = createJobRun(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_settled' in payload);
      assert.deepEqual(payload['is_settled'], created.isSettled);
    }));

  it('derives success rate', () =>
    withHarness((h) => {
      const created = createJobRun(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('success_rate' in payload);
      assert.deepEqual(payload['success_rate'], created.successRate);
    }));

  it('derives throughput band', () =>
    withHarness((h) => {
      const created = createJobRun(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('throughput_band' in payload);
      assert.deepEqual(payload['throughput_band'], created.throughputBand);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createJobRun(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
