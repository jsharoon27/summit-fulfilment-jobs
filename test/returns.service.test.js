'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/returns/model');
const { MACHINE, ReturnService } = require('../src/modules/returns/service');
const { createReturn, createShipment, returnPayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('returns service', () => {
  it('persists a new return', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createReturn(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createReturn(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload();
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      payload.definitely_not_a_field = 'x';
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('requires shipment_id', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload();
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      delete payload.shipment_id;
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof ValidationFailed &&
          error.details.some((item) => item.field === 'shipment_id'),
      );
    }));

  it('rejects an invalid reason', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload({ reason: 'not-a-choice' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('raises not found for an unknown identifier', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { reason: 'changed_mind' });
      assert.deepEqual(updated.reason, 'changed_mind');
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createReturn(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createReturn(h.connection, h.clock);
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

  it('filters by reason', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      createReturn(h.connection, h.clock);
      createReturn(h.connection, h.clock);
      const matched = service.list({
        filters: { reason: 'changed_mind' },
        limit: 10,
      });
      assert.equal(matched.items.length, 2);
      const other = service.list({
        filters: { reason: 'damaged' },
        limit: 10,
      });
      assert.equal(other.items.length, 0);
    }));

  it('reports summary totals', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      createReturn(h.connection, h.clock);
      createReturn(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a return', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in requested', () =>
    withHarness((h) => {
      const created = createReturn(h.connection, h.clock);
      assert.equal(created.status, 'requested');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal return with no onward moves', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const created = createReturn(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces return shipment must exist', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload({ shipment_id: 'missing_0000000000000000' });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_shipment',
      );
    }));

  it('enforces rma references are unique', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const taken = `rma-reference-${99}`;
      createReturn(h.connection, h.clock, { rma_reference: taken });
      const payload = returnPayload({ rma_reference: taken });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'rma_reference_taken',
      );
    }));

  it('enforces restocked units cannot exceed the return', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload({ restock_units: 7, units: 1 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'restock_above_units',
      );
    }));

  it('enforces return size is bounded', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload({ units: 501 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'units_above_ceiling',
      );
    }));

  it('enforces a return cannot arrive before it is raised', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload({ requested_at: '2016-09-14T10:00:00Z', received_at: '2016-09-07T10:00:00Z' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'return_time_inverted',
      );
    }));

  it('enforces damage claims record the inspection', () =>
    withHarness((h) => {
      const service = new ReturnService(h.connection, { clock: h.clock });
      const payload = returnPayload({ reason: 'damaged' });
      delete payload.inspection_note;
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'inspection_note_required',
      );
    }));

  it('derives is settled', () =>
    withHarness((h) => {
      const created = createReturn(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_settled' in payload);
      assert.deepEqual(payload['is_settled'], created.isSettled);
    }));

  it('derives restock pct', () =>
    withHarness((h) => {
      const created = createReturn(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('restock_pct' in payload);
      assert.deepEqual(payload['restock_pct'], created.restockPct);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createReturn(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
