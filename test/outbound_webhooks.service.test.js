'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { NotFound, RuleViolation, ValidationFailed } = require('../src/errors');
const { ID_PREFIX } = require('../src/modules/outbound_webhooks/model');
const { MACHINE, OutboundWebhookService } = require('../src/modules/outbound_webhooks/service');
const { createOutboundWebhook, createShipment, outboundWebhookPayload } = require('./helpers/factories');
const { withHarness } = require('./helpers/harness');
const { drive, firstTerminal, illegalTarget } = require('./helpers/stateMachine');

describe('outbound webhooks service', () => {
  it('persists a new outbound webhook', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      assert.equal(service.get(created.id).id, created.id);
    }));

  it('assigns a prefixed identifier', () =>
    withHarness((h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      assert.ok(created.id.startsWith(`${ID_PREFIX}_`));
    }));

  it('stamps audit timestamps', () =>
    withHarness((h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      assert.equal(created.created_at, h.clock.timestamp());
      assert.equal(created.updated_at, created.created_at);
    }));

  it('rejects an unknown field', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const payload = outboundWebhookPayload();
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
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const payload = outboundWebhookPayload();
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
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      assert.throws(
        () => service.get('nope_0000000000000000'),
        (error) => error instanceof NotFound,
      );
    }));

  it('applies a patch', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      h.clock.advance({ minutes: 5 });
      const updated = service.update(created.id, { endpoint_url: `endpoint-url-${77}` });
      assert.deepEqual(updated.endpoint_url, `endpoint-url-${77}`);
      assert.notEqual(updated.updated_at, created.updated_at);
    }));

  it('rejects an empty patch', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      assert.throws(
        () => service.update(created.id, {}),
        (error) => error instanceof ValidationFailed,
      );
    }));

  it('lists created rows', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      for (let index = 0; index < 3; index += 1) {
        createOutboundWebhook(h.connection, h.clock);
      }
      const page = service.list({ limit: 10 });
      assert.equal(page.items.length, 3);
      assert.equal(page.hasMore, false);
    }));

  it('paginates with a cursor', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      for (let index = 0; index < 5; index += 1) {
        h.clock.advance({ minutes: index + 1 });
        createOutboundWebhook(h.connection, h.clock);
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
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      createOutboundWebhook(h.connection, h.clock);
      createOutboundWebhook(h.connection, h.clock);
      assert.equal(service.summary().total, 2);
    }));

  it('removes a outbound webhook', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      assert.equal(service.remove(created.id), true);
      assert.throws(
        () => service.get(created.id),
        (error) => error instanceof NotFound,
      );
    }));

  it('starts in pending', () =>
    withHarness((h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      assert.equal(created.status, 'pending');
    }));

  it('moves through a legal transition', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      const target = MACHINE.allowedFrom(created.status)[0];
      const moved = service.transition(created.id, { to: target });
      assert.equal(moved.status, target);
    }));

  it('refuses an illegal transition', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      const forbidden = illegalTarget(MACHINE, created.status);
      assert.throws(
        () => service.transition(created.id, { to: forbidden }),
        (error) => error.code === 'illegal_transition',
      );
    }));

  it('leaves a terminal outbound webhook with no onward moves', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      const terminal = firstTerminal(MACHINE, created.status);
      drive(service, created.id, MACHINE, terminal);
      assert.deepEqual(service.allowedTransitions(created.id), []);
      assert.equal(service.get(created.id).isTerminal, true);
    }));

  it('reports the transitions the machine allows', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      assert.deepEqual(
        service.allowedTransitions(created.id),
        Array.from(MACHINE.allowedFrom(created.status)),
      );
    }));

  it('enforces webhook shipment must exist', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const payload = outboundWebhookPayload({ shipment_id: 'missing_0000000000000000' });
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'unknown_shipment',
      );
    }));

  it('enforces attempts cannot exceed the budget', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const payload = outboundWebhookPayload({ attempt: 7, max_attempts: 1 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'attempt_above_budget',
      );
    }));

  it('enforces retry budget is bounded', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const payload = outboundWebhookPayload({ max_attempts: 21 });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'max_attempts_above_ceiling',
      );
    }));

  it('enforces the next attempt follows the first', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const payload = outboundWebhookPayload({ first_queued_at: '2016-09-14T10:00:00Z', next_attempt_at: '2016-09-07T10:00:00Z' });
      if (payload.shipment_id === undefined) {
        payload.shipment_id = createShipment(h.connection, h.clock).id;
      }
      assert.throws(
        () => service.create(payload),
        (error) =>
          error instanceof RuleViolation && error.code === 'attempt_schedule_inverted',
      );
    }));

  it('enforces a settled webhook is frozen', () =>
    withHarness((h) => {
      const service = new OutboundWebhookService(h.connection, { clock: h.clock });
      const created = createOutboundWebhook(h.connection, h.clock);
      drive(service, created.id, MACHINE, firstTerminal(MACHINE, created.status));
      assert.throws(
        () => service.update(created.id, { endpoint_url: `endpoint-url-${17}` }),
        (error) =>
          error instanceof RuleViolation && error.code === 'webhook_settled',
      );
    }));

  it('derives is settled', () =>
    withHarness((h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('is_settled' in payload);
      assert.deepEqual(payload['is_settled'], created.isSettled);
    }));

  it('derives attempts left', () =>
    withHarness((h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const payload = created.toJSON();
      assert.ok('attempts_left' in payload);
      assert.deepEqual(payload['attempts_left'], created.attemptsLeft);
    }));

  it('keeps the public shape and the stored shape in step', () =>
    withHarness((h) => {
      const created = createOutboundWebhook(h.connection, h.clock);
      const row = created.toRow();
      const payload = created.toJSON();
      for (const column of Object.keys(row)) {
        assert.ok(column in payload);
      }
    }));

});
