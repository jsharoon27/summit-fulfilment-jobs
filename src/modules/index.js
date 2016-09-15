'use strict';

/**
 * Module registry.
 *
 * Adding a domain module means adding one entry here. The application mounts
 * what this lists and the migration runner creates what this lists, so the
 * two cannot drift apart.
 */

const warehousesRepository = require('./warehouses/repository');
const warehousesRoutes = require('./warehouses/routes');
const carriersRepository = require('./carriers/repository');
const carriersRoutes = require('./carriers/routes');

const REGISTRY = Object.freeze([
  {
    name: 'warehouses',
    entity: 'Warehouse',
    route: warehousesRoutes.ROUTE,
    build: warehousesRoutes.build,
    createTable: warehousesRepository.CREATE_TABLE,
    dependsOn: [],
  },
  {
    name: 'carriers',
    entity: 'Carrier',
    route: carriersRoutes.ROUTE,
    build: carriersRoutes.build,
    createTable: carriersRepository.CREATE_TABLE,
    dependsOn: [],
  },
]);

/** DDL steps in dependency order, one per module. */
function migrations() {
  const ordered = [];
  const placed = new Set();
  let remaining = REGISTRY.slice();
  while (remaining.length) {
    const ready = remaining.filter((entry) =>
      entry.dependsOn.every((dep) => placed.has(dep)),
    );
    if (!ready.length) {
      const names = remaining.map((entry) => entry.name).join(', ');
      throw new Error(`cyclic module dependencies: ${names}`);
    }
    for (const entry of ready) {
      ordered.push([`create_${entry.name}`, entry.createTable]);
      placed.add(entry.name);
    }
    remaining = remaining.filter((entry) => !placed.has(entry.name));
  }
  return ordered;
}

function moduleNames() {
  return REGISTRY.map((entry) => entry.name);
}

module.exports = { REGISTRY, migrations, moduleNames };
