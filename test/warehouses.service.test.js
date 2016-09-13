'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/warehouses/model');
const { MACHINE, WarehouseService } = require('../src/modules/warehouses/service');
const { createWarehous, warehousPayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('warehouses service', () => {
  it('persists a new warehous', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createWarehous(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createWarehous(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const payload = warehousPayload();
      payload.definitely_not_a_field = 'x';
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('requires code', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const payload = warehousPayload();
      delete payload.code;
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof ValidationFailed &&
          error.details.some((item) => item.field === 'code'),
      );
    }));

  it('rejects an invalid tier', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const payload = warehousPayload({ tier: 'not-a-choice' });
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('raises not found for an unknown identifier', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { name: `name-${77}` });
      assert.deepEqual(updated.name, `name-${77}`);
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createWarehous(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createWarehous(h.connection, h.clock);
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

  it('filters by tier', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      createWarehous(h.connection, h.clock);
      createWarehous(h.connection, h.clock);
      const matched = service.list({
        filters: { tier: 'regional' },
        limit: 10,
      });
      assert.equal(matched.items.length, 2);
      const other = service.list({
        filters: { tier: 'national' },
        limit: 10,
      });
      assert.equal(other.items.length, 0);
    }));

  it('reports summary totals', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      createWarehous(h.connection, h.clock);
      createWarehous(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a warehous', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in planned', () =>
    withHarness((h) => {
      const created = createWarehous(h.connection, h.clock);
      assert.equal(created.status, 'planned');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal warehous with no onward moves', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const created = createWarehous(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces warehouse codes are unique', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const taken = `code-${99}`;
      createWarehous(h.connection, h.clock, { code: taken });
      const payload = warehousPayload({ code: taken });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'warehouse_code_taken',
      );
    }));

  it('enforces capacity must be positive', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const payload = warehousPayload({ capacity_per_day: 0 });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'invalid_capacity',
      );
    }));

  it('enforces capacity is bounded', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const payload = warehousPayload({ capacity_per_day: 100001 });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'capacity_above_ceiling',
      );
    }));

  it('enforces partner sites record their terms', () =>
    withHarness((h) => {
      const service = new WarehouseService(h.connection, { clock: h.clock });
      const payload = warehousPayload({ tier: 'partner' });
      delete payload.notes;
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'notes_required',
      );
    }));

  it('derives is operational', () =>
    withHarness((h) => {
      const created = createWarehous(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_operational' in payload);
      assert.deepEqual(payload['is_operational'], created.isOperational);
    }));

  it('derives handling flags', () =>
    withHarness((h) => {
      const created = createWarehous(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('handling_flags' in payload);
      assert.deepEqual(payload['handling_flags'], created.handlingFlags);
    }));

  it('derives capacity band', () =>
    withHarness((h) => {
      const created = createWarehous(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('capacity_band' in payload);
      assert.deepEqual(payload['capacity_band'], created.capacityBand);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createWarehous(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
