'use strict';

/**
 * Deterministic fixtures for the domain modules.
 *
 * A factory builds the smallest valid payload for its module and creates any
 * row it references first, so a test can ask for one entity without knowing
 * the shape of the graph behind it.
 */

const { WarehouseService } = require('../../src/modules/warehouses/service');
const { CarrierService } = require('../../src/modules/carriers/service');
const { JobRunService } = require('../../src/modules/job_runs/service');
const { ShipmentService } = require('../../src/modules/shipments/service');
const { PackageService } = require('../../src/modules/packages/service');
const { PickTaskService } = require('../../src/modules/pick_tasks/service');
const { RateQuoteService } = require('../../src/modules/rate_quotes/service');
const { ReturnService } = require('../../src/modules/returns/service');
const { NotificationService } = require('../../src/modules/notifications/service');
const { OutboundWebhookService } = require('../../src/modules/outbound_webhooks/service');

let sequence = 0;

/** Monotonic counter so unique columns never collide. */
function nextSeq() {
  sequence += 1;
  return sequence;
}

function resetSequence() {
  sequence = 0;
}

function prune(payload) {
  for (const [name, value] of Object.entries(payload)) {
    if (value === null || value === undefined) delete payload[name];
  }
  return payload;
}

/** Minimal valid creation payload for a warehous. */
function warehousPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    code: `code-${seq}`,
    name: `name-${seq}`,
    tier: 'regional',
    region: `region-${seq}`,
    timezone: `timezone-${seq}`,
    cutoff_hour: 5,
    capacity_per_day: 12,
    staff_count: 2,
    supports_hazmat: true,
    supports_freight: true,
  };
  return prune(Object.assign(payload, rest));
}

/** Create a warehous, materialising its references first. */
function createWarehous(connection, clock = null, overrides = {}) {
  const service = new WarehouseService(connection, { clock });
  return service.create(warehousPayload(overrides));
}

/** Minimal valid creation payload for a carrier. */
function carrierPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    code: `code-${seq}`,
    name: `name-${seq}`,
    integration: 'api',
    tracking_url_template: `tracking-url-template-${seq}`,
    max_weight_grams: 12,
    max_parcel_value_cents: 2500,
    sla_hours: 12,
    supports_signature: true,
    supports_insurance: true,
  };
  return prune(Object.assign(payload, rest));
}

/** Create a carrier, materialising its references first. */
function createCarrier(connection, clock = null, overrides = {}) {
  const service = new CarrierService(connection, { clock });
  return service.create(carrierPayload(overrides));
}

/** Minimal valid creation payload for a job_run. */
function jobRunPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    name: `name-${seq}`,
    run_key: `run-key-${seq}`,
    trigger: 'schedule',
    started_at: '2016-09-06T12:00:00Z',
    processed: 1,
    succeeded_count: 1,
    failed_count: 1,
    duration_ms: 1,
    attempt: 2,
  };
  return prune(Object.assign(payload, rest));
}

/** Create a job_run, materialising its references first. */
function createJobRun(connection, clock = null, overrides = {}) {
  const service = new JobRunService(connection, { clock });
  return service.create(jobRunPayload(overrides));
}

/** Minimal valid creation payload for a shipment. */
function shipmentPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    warehouse_id: null,
    carrier_id: null,
    reference: `reference-${seq}`,
    order_reference: `order-reference-${seq}`,
    service_level: 'economy',
    weight_grams: 12,
    declared_value_cents: 2500,
    ship_by: '2016-09-06T12:00:00Z',
  };
  return prune(Object.assign(payload, rest));
}

/** Create a shipment, materialising its references first. */
function createShipment(connection, clock = null, overrides = {}) {
  if (overrides.warehouse_id === undefined) {
    overrides.warehouse_id = createWarehous(connection, clock).id;
  }
  if (overrides.carrier_id === undefined) {
    overrides.carrier_id = createCarrier(connection, clock).id;
  }
  const service = new ShipmentService(connection, { clock });
  return service.create(shipmentPayload(overrides));
}

/** Minimal valid creation payload for a package. */
function packagePayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    shipment_id: null,
    sequence: 12,
    tracking_number: `tracking-number-${seq}`,
    length_mm: 2,
    width_mm: 2,
    height_mm: 2,
    weight_grams: 12,
    dimensional_weight_grams: 1,
  };
  return prune(Object.assign(payload, rest));
}

/** Create a package, materialising its references first. */
function createPackage(connection, clock = null, overrides = {}) {
  if (overrides.shipment_id === undefined) {
    overrides.shipment_id = createShipment(connection, clock).id;
  }
  const service = new PackageService(connection, { clock });
  return service.create(packagePayload(overrides));
}

/** Minimal valid creation payload for a pick_task. */
function pickTaskPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    shipment_id: null,
    warehouse_id: null,
    priority: 'low',
    zone: `zone-${seq}`,
    requested_units: 2,
    picked_units: 1,
    queued_at: '2016-09-06T12:00:00Z',
  };
  return prune(Object.assign(payload, rest));
}

/** Create a pick_task, materialising its references first. */
function createPickTask(connection, clock = null, overrides = {}) {
  if (overrides.shipment_id === undefined) {
    overrides.shipment_id = createShipment(connection, clock).id;
  }
  if (overrides.warehouse_id === undefined) {
    overrides.warehouse_id = createWarehous(connection, clock).id;
  }
  const service = new PickTaskService(connection, { clock });
  return service.create(pickTaskPayload(overrides));
}

/** Minimal valid creation payload for a rate_quote. */
function rateQuotePayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    shipment_id: null,
    carrier_id: null,
    service_code: `service-code-${seq}`,
    amount_cents: 2500,
    currency: `currency-${seq}`,
    transit_days: 1,
    quoted_at: '2016-09-06T12:00:00Z',
    expires_at: '2016-09-06T12:00:00Z',
    is_negotiated: true,
  };
  return prune(Object.assign(payload, rest));
}

/** Create a rate_quote, materialising its references first. */
function createRateQuote(connection, clock = null, overrides = {}) {
  if (overrides.shipment_id === undefined) {
    overrides.shipment_id = createShipment(connection, clock).id;
  }
  if (overrides.carrier_id === undefined) {
    overrides.carrier_id = createCarrier(connection, clock).id;
  }
  const service = new RateQuoteService(connection, { clock });
  return service.create(rateQuotePayload(overrides));
}

/** Minimal valid creation payload for a return. */
function returnPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    shipment_id: null,
    rma_reference: `rma-reference-${seq}`,
    reason: 'changed_mind',
    units: 2,
    restock_units: 1,
    refund_cents: 2500,
    requested_at: '2016-09-06T12:00:00Z',
  };
  return prune(Object.assign(payload, rest));
}

/** Create a return, materialising its references first. */
function createReturn(connection, clock = null, overrides = {}) {
  if (overrides.shipment_id === undefined) {
    overrides.shipment_id = createShipment(connection, clock).id;
  }
  const service = new ReturnService(connection, { clock });
  return service.create(returnPayload(overrides));
}

/** Minimal valid creation payload for a notification. */
function notificationPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    shipment_id: null,
    channel: 'email',
    template: `template-${seq}`,
    recipient_hash: `recipient-hash-${seq}`,
    attempt: 2,
    queued_at: '2016-09-06T12:00:00Z',
  };
  return prune(Object.assign(payload, rest));
}

/** Create a notification, materialising its references first. */
function createNotification(connection, clock = null, overrides = {}) {
  if (overrides.shipment_id === undefined) {
    overrides.shipment_id = createShipment(connection, clock).id;
  }
  const service = new NotificationService(connection, { clock });
  return service.create(notificationPayload(overrides));
}

/** Minimal valid creation payload for a outbound_webhook. */
function outboundWebhookPayload(overrides = {}) {
  const seq = overrides.seq === undefined ? nextSeq() : overrides.seq;
  const { seq: _ignored, ...rest } = overrides;
  const payload = {
    shipment_id: null,
    endpoint_url: `endpoint-url-${seq}`,
    event_type: `event-type-${seq}`,
    signature: `signature-${seq}`,
    attempt: 2,
    max_attempts: 2,
    first_queued_at: '2016-09-06T12:00:00Z',
    next_attempt_at: '2016-09-06T12:00:00Z',
  };
  return prune(Object.assign(payload, rest));
}

/** Create a outbound_webhook, materialising its references first. */
function createOutboundWebhook(connection, clock = null, overrides = {}) {
  if (overrides.shipment_id === undefined) {
    overrides.shipment_id = createShipment(connection, clock).id;
  }
  const service = new OutboundWebhookService(connection, { clock });
  return service.create(outboundWebhookPayload(overrides));
}

module.exports = {
  carrierPayload,
  createCarrier,
  createJobRun,
  createNotification,
  createOutboundWebhook,
  createPackage,
  createPickTask,
  createRateQuote,
  createReturn,
  createShipment,
  createWarehous,
  jobRunPayload,
  nextSeq,
  notificationPayload,
  outboundWebhookPayload,
  packagePayload,
  pickTaskPayload,
  rateQuotePayload,
  resetSequence,
  returnPayload,
  shipmentPayload,
  warehousPayload,
};
