#!/usr/bin/env node
'use strict';

/**
 * Operational commands.
 *
 * Kept deliberately small: the things an operator needs at 3am, and
 * nothing that duplicates a service method.
 */

const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');
const { Database } = require('../src/db');
const modules = require('../src/modules');

function migrate() {
  const settings = loadConfig();
  const store = new Database(settings.databasePath);
  const applied = store.migrate(modules.migrations());
  process.stdout.write(
    applied.length
      ? `applied: ${applied.join(', ')}\n`
      : 'schema already current\n',
  );
  return 0;
}

function listModules() {
  for (const entry of modules.REGISTRY) {
    const depends = entry.dependsOn.join(', ') || '-';
    process.stdout.write(
      `${entry.name.padEnd(28)}${entry.entity.padEnd(26)}${depends}\n`,
    );
  }
  return 0;
}

function listRoutes() {
  createApp();
  for (const entry of modules.REGISTRY) {
    process.stdout.write(`${entry.route}\n`);
    process.stdout.write(`${entry.route}/summary\n`);
    process.stdout.write(`${entry.route}/:identifier\n`);
  }
  return 0;
}

function showConfig() {
  process.stdout.write(`${JSON.stringify(loadConfig().describe(), null, 2)}\n`);
  return 0;
}

const COMMANDS = { config: showConfig, migrate, modules: listModules, routes: listRoutes };

function main(argv) {
  const command = argv[2];
  if (!command || !COMMANDS[command]) {
    process.stdout.write(`usage: manage.js {${Object.keys(COMMANDS).sort().join('|')}}\n`);
    return 2;
  }
  return COMMANDS[command]();
}

if (require.main === module) process.exit(main(process.argv));

module.exports = { main };
