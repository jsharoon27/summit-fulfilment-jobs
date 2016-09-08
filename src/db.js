'use strict';

/**
 * SQL access.
 *
 * One connection is held for the life of the process. Nothing outside this
 * module knows which driver is in use, so moving from the embedded engine
 * used in tests to a hosted one is a change in a single file.
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

class Database {
  constructor(location) {
    this.location = location;
    this.connection = null;
  }

  get isInMemory() {
    return this.location === ':memory:';
  }

  ensureParent() {
    const parent = path.dirname(path.resolve(this.location));
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
  }

  /** The shared connection, opened on first use. */
  handle() {
    if (!this.connection) {
      if (!this.isInMemory) this.ensureParent();
      this.connection = new DatabaseSync(this.location);
      this.connection.exec('PRAGMA foreign_keys = ON');
    }
    return this.connection;
  }

  peek() {
    return this.connection;
  }

  release() {
    if (this.connection) {
      this.connection.close();
      this.connection = null;
    }
  }

  /** Apply DDL idempotently and record which steps ran. */
  migrate(statements) {
    const connection = this.handle();
    connection.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (' +
        '  name TEXT PRIMARY KEY,' +
        '  applied_at TEXT NOT NULL' +
        ')',
    );
    const applied = new Set(
      connection.prepare('SELECT name FROM schema_migrations').all().map((row) => row.name),
    );
    const ran = [];
    for (const [name, sql] of statements) {
      if (applied.has(name)) continue;
      connection.exec(sql);
      connection
        .prepare("INSERT INTO schema_migrations (name, applied_at) VALUES (?, datetime('now'))")
        .run(name);
      ran.push(name);
    }
    return ran;
  }

  /** Whether a trivial query still succeeds. */
  health() {
    try {
      this.handle().prepare('SELECT 1 AS ok').get();
      return true;
    } catch {
      return false;
    }
  }

  /** Run `work` inside a transaction, rolling back if it throws. */
  transaction(work) {
    const connection = this.handle();
    connection.exec('BEGIN');
    try {
      const result = work(connection);
      connection.exec('COMMIT');
      return result;
    } catch (error) {
      connection.exec('ROLLBACK');
      throw error;
    }
  }
}

module.exports = { Database };
