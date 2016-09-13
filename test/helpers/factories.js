'use strict';

/**
 * Deterministic fixtures for the domain modules.
 *
 * A factory builds the smallest valid payload for its module and creates any
 * row it references first, so a test can ask for one entity without knowing
 * the shape of the graph behind it.
 */

const { WarehouseService } = require('../../src/modules/warehouses/service');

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

module.exports = {
  createWarehous,
  nextSeq,
  resetSequence,
  warehousPayload,
};
