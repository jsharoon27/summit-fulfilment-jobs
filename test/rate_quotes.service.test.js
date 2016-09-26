'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/rate_quotes/model');
const { MACHINE, RateQuoteService } = require('../src/modules/rate_quotes/service');
const { createCarrier, createRateQuote, createShipment, rateQuotePayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('rate quotes service', () => {
  it('persists a new rate quote', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createRateQuote(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createRateQuote(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload();
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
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

  it('requires shipment_id', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload();
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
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
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { service_code: `service-code-${77}` });
      assert.deepEqual(updated.service_code, `service-code-${77}`);
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createRateQuote(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createRateQuote(h.connection, h.clock);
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
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      createRateQuote(h.connection, h.clock);
      createRateQuote(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a rate quote', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in requested', () =>
    withHarness((h) => {
      const created = createRateQuote(h.connection, h.clock);
      assert.equal(created.status, 'requested');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal rate quote with no onward moves', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const created = createRateQuote(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces quote shipment must exist', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload({ shipment_id: 'missing_0000000000000000' });
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_shipment',
      );
    }));

  it('enforces quote carrier must exist', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload({ carrier_id: 'missing_0000000000000000' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_carrier',
      );
    }));

  it('enforces quoted amount must be positive', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload({ amount_cents: 0 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'invalid_amount',
      );
    }));

  it('enforces quoted amount is bounded', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload({ amount_cents: 10000001 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'amount_above_ceiling',
      );
    }));

  it('enforces a quote cannot expire before it is given', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload({ quoted_at: '2016-09-14T10:00:00Z', expires_at: '2016-09-07T10:00:00Z' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'quote_window_inverted',
      );
    }));

  it('enforces transit estimate is bounded', () =>
    withHarness((h) => {
      const service = new RateQuoteService(h.connection, { clock: h.clock });
      const payload = rateQuotePayload({ transit_days: 91 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      if (payload.carrier_id === undefined) {
        payload.carrier_id = createCarrier(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'transit_above_ceiling',
      );
    }));

  it('derives is actionable', () =>
    withHarness((h) => {
      const created = createRateQuote(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_actionable' in payload);
      assert.deepEqual(payload['is_actionable'], created.isActionable);
    }));

  it('derives cost per transit day', () =>
    withHarness((h) => {
      const created = createRateQuote(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('cost_per_transit_day' in payload);
      assert.deepEqual(payload['cost_per_transit_day'], created.costPerTransitDay);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createRateQuote(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
