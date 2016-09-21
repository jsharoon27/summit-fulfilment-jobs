'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/shipments/model');
const { MACHINE, ShipmentService } = require('../src/modules/shipments/service');
const { MACHINE: WAREHOUSES_MACHINE, WarehouseService: WarehouseService } = require('../src/modules/warehouses/service');
const { createCarrier, createShipment, createWarehous, shipmentPayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('shipments service', () => {
  it('persists a new shipment', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createShipment(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createShipment(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload();
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      payload.definitely_not_a_field = 'x';
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('requires warehouse_id', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload();
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      delete payload.warehouse_id;
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof ValidationFailed &&
          error.details.some((item) => item.field === 'warehouse_id'),
      );
    }));

  it('rejects an invalid service_level', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload({ service_level: 'not-a-choice' });
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('raises not found for an unknown identifier', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { order_reference: `order-reference-${77}` });
      assert.deepEqual(updated.order_reference, `order-reference-${77}`);
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createShipment(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createShipment(h.connection, h.clock);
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

  it('filters by service_level', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      createShipment(h.connection, h.clock);
      createShipment(h.connection, h.clock);
      const matched = service.list({
        filters: { service_level: 'economy' },
        limit: 10,
      });
      assert.equal(matched.items.length, 2);
      const other = service.list({
        filters: { service_level: 'standard' },
        limit: 10,
      });
      assert.equal(other.items.length, 0);
    }));

  it('reports summary totals', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      createShipment(h.connection, h.clock);
      createShipment(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a shipment', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in draft', () =>
    withHarness((h) => {
      const created = createShipment(h.connection, h.clock);
      assert.equal(created.status, 'draft');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal shipment with no onward moves', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const created = createShipment(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces shipment warehouse must exist', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload({ warehouse_id: 'missing_0000000000000000' });
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_warehouse',
      );
    }));

  it('enforces shipment carrier must exist', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload({ carrier_id: 'missing_0000000000000000' });
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_carrier',
      );
    }));

  it('enforces a closed warehouse ships nothing', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const referenced = createWarehous(h.connection, h.clock);
      const referencedService = new WarehouseService(h.connection, { clock: h.clock });
      drive(referencedService, referenced.id, WAREHOUSES_MACHINE, 'closed');
      const payload = shipmentPayload({ warehouse_id: referenced.id });
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'warehouse_closed',
      );
    }));

  it('enforces shipment references are unique', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const taken = `reference-${99}`;
      createShipment(h.connection, h.clock, { reference: taken });
      const payload = shipmentPayload({ reference: taken });
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'shipment_reference_taken',
      );
    }));

  it('enforces shipment weight must be positive', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload({ weight_grams: 0 });
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'invalid_weight',
      );
    }));

  it('enforces shipment weight is bounded', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload({ weight_grams: 1000001 });
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'weight_above_ceiling',
      );
    }));

  it('enforces an exception records its reason', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload({ status: 'exception' });
      delete payload.exception_reason;
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'exception_reason_required',
      );
    }));

  it('enforces overnight shipments are tracked', () =>
    withHarness((h) => {
      const service = new ShipmentService(h.connection, { clock: h.clock });
      const payload = shipmentPayload({ service_level: 'overnight' });
      delete payload.tracking_number;
      if (payload.warehouse_id === undefined) {
        payload.warehouse_id = createWarehous(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'tracking_required',
      );
    }));

  it('derives is settled', () =>
    withHarness((h) => {
      const created = createShipment(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_settled' in payload);
      assert.deepEqual(payload['is_settled'], created.isSettled);
    }));

  it('derives is in flight', () =>
    withHarness((h) => {
      const created = createShipment(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_in_flight' in payload);
      assert.deepEqual(payload['is_in_flight'], created.isInFlight);
    }));

  it('derives weight band', () =>
    withHarness((h) => {
      const created = createShipment(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('weight_band' in payload);
      assert.deepEqual(payload['weight_band'], created.weightBand);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createShipment(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
