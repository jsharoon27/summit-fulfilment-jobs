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
const job_runsRepository = require('./job_runs/repository');
const job_runsRoutes = require('./job_runs/routes');
const shipmentsRepository = require('./shipments/repository');
const shipmentsRoutes = require('./shipments/routes');
const packagesRepository = require('./packages/repository');
const packagesRoutes = require('./packages/routes');
const pick_tasksRepository = require('./pick_tasks/repository');
const pick_tasksRoutes = require('./pick_tasks/routes');
const rate_quotesRepository = require('./rate_quotes/repository');
const rate_quotesRoutes = require('./rate_quotes/routes');
const returnsRepository = require('./returns/repository');
const returnsRoutes = require('./returns/routes');
const notificationsRepository = require('./notifications/repository');
const notificationsRoutes = require('./notifications/routes');
const outbound_webhooksRepository = require('./outbound_webhooks/repository');
const outbound_webhooksRoutes = require('./outbound_webhooks/routes');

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
  {
    name: 'job_runs',
    entity: 'JobRun',
    route: job_runsRoutes.ROUTE,
    build: job_runsRoutes.build,
    createTable: job_runsRepository.CREATE_TABLE,
    dependsOn: [],
  },
  {
    name: 'shipments',
    entity: 'Shipment',
    route: shipmentsRoutes.ROUTE,
    build: shipmentsRoutes.build,
    createTable: shipmentsRepository.CREATE_TABLE,
    dependsOn: ['warehouses', 'carriers'],
  },
  {
    name: 'packages',
    entity: 'Package',
    route: packagesRoutes.ROUTE,
    build: packagesRoutes.build,
    createTable: packagesRepository.CREATE_TABLE,
    dependsOn: ['shipments'],
  },
  {
    name: 'pick_tasks',
    entity: 'PickTask',
    route: pick_tasksRoutes.ROUTE,
    build: pick_tasksRoutes.build,
    createTable: pick_tasksRepository.CREATE_TABLE,
    dependsOn: ['shipments', 'warehouses'],
  },
  {
    name: 'rate_quotes',
    entity: 'RateQuote',
    route: rate_quotesRoutes.ROUTE,
    build: rate_quotesRoutes.build,
    createTable: rate_quotesRepository.CREATE_TABLE,
    dependsOn: ['shipments', 'carriers'],
  },
  {
    name: 'returns',
    entity: 'Return',
    route: returnsRoutes.ROUTE,
    build: returnsRoutes.build,
    createTable: returnsRepository.CREATE_TABLE,
    dependsOn: ['shipments'],
  },
  {
    name: 'notifications',
    entity: 'Notification',
    route: notificationsRoutes.ROUTE,
    build: notificationsRoutes.build,
    createTable: notificationsRepository.CREATE_TABLE,
    dependsOn: ['shipments'],
  },
  {
    name: 'outbound_webhooks',
    entity: 'OutboundWebhook',
    route: outbound_webhooksRoutes.ROUTE,
    build: outbound_webhooksRoutes.build,
    createTable: outbound_webhooksRepository.CREATE_TABLE,
    dependsOn: ['shipments'],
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
