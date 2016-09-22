'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/packages/model');
const { MACHINE, PackageService } = require('../src/modules/packages/service');
const { createPackage, createShipment, packagePayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('packages service', () => {
  it('persists a new package', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createPackage(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createPackage(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload();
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
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload();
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

  it('raises not found for an unknown identifier', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { sequence: 12 });
      assert.deepEqual(updated.sequence, 12);
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createPackage(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createPackage(h.connection, h.clock);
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

  it('reports summary totals', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      createPackage(h.connection, h.clock);
      createPackage(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a package', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in pending', () =>
    withHarness((h) => {
      const created = createPackage(h.connection, h.clock);
      assert.equal(created.status, 'pending');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal package with no onward moves', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const created = createPackage(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces package shipment must exist', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload({ shipment_id: 'missing_0000000000000000' });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_shipment',
      );
    }));

  it('enforces package numbering starts at one', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload({ sequence: 0 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'invalid_sequence',
      );
    }));

  it('enforces package count is bounded', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload({ sequence: 51 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'sequence_above_ceiling',
      );
    }));

  it('enforces package weight must be positive', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload({ weight_grams: 0 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'invalid_weight',
      );
    }));

  it('enforces package weight is bounded', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload({ weight_grams: 1000001 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'weight_above_ceiling',
      );
    }));

  it('enforces a damaged package records its contents', () =>
    withHarness((h) => {
      const service = new PackageService(h.connection, { clock: h.clock });
      const payload = packagePayload({ status: 'damaged' });
      delete payload.contents_note;
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'contents_note_required',
      );
    }));

  it('derives is settled', () =>
    withHarness((h) => {
      const created = createPackage(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_settled' in payload);
      assert.deepEqual(payload['is_settled'], created.isSettled);
    }));

  it('derives dimensional surcharge grams', () =>
    withHarness((h) => {
      const created = createPackage(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('dimensional_surcharge_grams' in payload);
      assert.deepEqual(payload['dimensional_surcharge_grams'], created.dimensionalSurchargeGrams);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createPackage(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
