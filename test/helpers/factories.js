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

module.exports = {
  carrierPayload,
  createCarrier,
  createJobRun,
  createShipment,
  createWarehous,
  jobRunPayload,
  nextSeq,
  resetSequence,
  shipmentPayload,
  warehousPayload,
};
