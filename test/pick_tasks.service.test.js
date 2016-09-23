'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/pick_tasks/model');
const { MACHINE, PickTaskService } = require('../src/modules/pick_tasks/service');
const { createPickTask, createShipment, createWarehous, pickTaskPayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('pick tasks service', () => {
  it('persists a new pick task', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createPickTask(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createPickTask(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload();
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      payload.definitely_not_a_field = 'x';
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('requires shipment_id', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload();
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      delete payload.shipment_id;
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof ValidationFailed &&
          error.details.some((item) => item.field === 'shipment_id'),
      );
    }));

  it('rejects an invalid priority', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ priority: 'not-a-choice' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('raises not found for an unknown identifier', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { priority: 'low' });
      assert.deepEqual(updated.priority, 'low');
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createPickTask(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createPickTask(h.connection, h.clock);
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

  it('filters by priority', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      createPickTask(h.connection, h.clock);
      createPickTask(h.connection, h.clock);
      const matched = service.list({
        filters: { priority: 'low' },
        limit: 10,
      });
      assert.equal(matched.items.length, 2);
      const other = service.list({
        filters: { priority: 'normal' },
        limit: 10,
      });
      assert.equal(other.items.length, 0);
    }));

  it('reports summary totals', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      createPickTask(h.connection, h.clock);
      createPickTask(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a pick task', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in queued', () =>
    withHarness((h) => {
      const created = createPickTask(h.connection, h.clock);
      assert.equal(created.status, 'queued');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal pick task with no onward moves', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const created = createPickTask(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces task shipment must exist', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ shipment_id: 'missing_0000000000000000' });
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_shipment',
      );
    }));

  it('enforces task warehouse must exist', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ warehouse_id: 'missing_0000000000000000' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_warehouse',
      );
    }));

  it('enforces picked units cannot exceed the request', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ picked_units: 7, requested_units: 1 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'picked_above_requested',
      );
    }));

  it('enforces task size is bounded', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ requested_units: 5001 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'requested_units_above_ceiling',
      );
    }));

  it('enforces a task cannot complete before it is queued', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ queued_at: '2016-09-14T10:00:00Z', completed_at: '2016-09-07T10:00:00Z' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'task_time_inverted',
      );
    }));

  it('enforces a short pick records its reason', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ status: 'short' });
      delete payload.short_reason;
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'short_reason_required',
      );
    }));

  it('enforces rush tasks name an owner', () =>
    withHarness((h) => {
      const service = new PickTaskService(h.connection, { clock: h.clock });
      const payload = pickTaskPayload({ priority: 'rush' });
      delete payload.assignee;
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'assignee_required',
      );
    }));

  it('derives is open', () =>
    withHarness((h) => {
      const created = createPickTask(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_open' in payload);
      assert.deepEqual(payload['is_open'], created.isOpen);
    }));

  it('derives fill pct', () =>
    withHarness((h) => {
      const created = createPickTask(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('fill_pct' in payload);
      assert.deepEqual(payload['fill_pct'], created.fillPct);
    }));

  it('derives shortfall units', () =>
    withHarness((h) => {
      const created = createPickTask(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('shortfall_units' in payload);
      assert.deepEqual(payload['shortfall_units'], created.shortfallUnits);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createPickTask(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
