'use strict';

/**
 * Persistence for the notifications module.
 *
 * The repository owns every SQL statement that touches this table. It
 * returns entities, never rows, so callers above it never learn the column
 * layout.
 */

const { buildPage, decodeCursor } = require('../../pagination');
const { COLUMNS, TABLE, Notification } = require('./model');

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'push', 'webhook')),
  template TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'suppressed')),
  recipient_hash TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  queued_at TEXT NOT NULL,
  sent_at TEXT,
  provider_reference TEXT,
  failure_detail TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_shipment_id ON notifications (shipment_id);
CREATE INDEX IF NOT EXISTS idx_notifications_channel ON notifications (channel);
CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications (status);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at);
`;

const SELECT = `SELECT ${COLUMNS.join(', ')} FROM ${TABLE}`;

/** Data access for `notifications`. */
class NotificationRepository {
  constructor(connection) {
    this.connection = connection;
  }

  insert(entity) {
    const row = entity.toRow();
    const placeholders = COLUMNS.map(() => '?').join(', ');
    this.connection
      .prepare(`INSERT INTO ${TABLE} (${COLUMNS.join(', ')}) VALUES (${placeholders})`)
      .run(...COLUMNS.map((name) => row[name] ?? null));
    return entity;
  }

  /** Apply a column-level patch and return the stored entity. */
  update(identifier, changes) {
    const columns = Object.keys(changes).filter((n) => COLUMNS.includes(n));
    if (!columns.length) return this.get(identifier);
    const assignments = columns.map((name) => `${name} = ?`).join(', ');
    const values = columns.map((name) => changes[name] ?? null);
    this.connection
      .prepare(`UPDATE ${TABLE} SET ${assignments} WHERE id = ?`)
      .run(...values, identifier);
    return this.get(identifier);
  }

  remove(identifier) {
    const result = this.connection
      .prepare(`DELETE FROM ${TABLE} WHERE id = ?`)
      .run(identifier);
    return result.changes > 0;
  }

  get(identifier) {
    const row = this.connection
      .prepare(`${SELECT} WHERE id = ?`)
      .get(identifier);
    return Notification.fromRow(row);
  }

  /** Fetch several rows in one round trip, preserving input order. */
  getMany(identifiers) {
    const ids = identifiers.filter(Boolean);
    if (!ids.length) return [];
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.connection
      .prepare(`${SELECT} WHERE id IN (${placeholders})`)
      .all(...ids);
    const byId = new Map(rows.map((row) => [row.id, Notification.fromRow(row)]));
    return ids.map((value) => byId.get(value)).filter(Boolean);
  }

  exists(identifier) {
    const row = this.connection
      .prepare(`SELECT 1 AS present FROM ${TABLE} WHERE id = ?`)
      .get(identifier);
    return Boolean(row);
  }

  /** Build a parameterised WHERE clause from a filter mapping. */
  buildWhere(filters = {}) {
    const clauses = [];
    const values = [];
    for (const name of Object.keys(filters).sort()) {
      if (!COLUMNS.includes(name)) continue;
      const value = filters[name];
      if (Array.isArray(value)) {
        if (!value.length) continue;
        clauses.push(`${name} IN (${value.map(() => '?').join(', ')})`);
        values.push(...value);
      } else {
        clauses.push(`${name} = ?`);
        values.push(typeof value === 'boolean' ? Number(value) : value);
      }
    }
    if (!clauses.length) return ['', []];
    return [` WHERE ${clauses.join(' AND ')}`, values];
  }

  /** Return one page of entities, over-fetching to detect more. */
  list({ filters = {}, limit = 50, cursor = null, sort = null } = {}) {
    const [column, direction] = sort || ['created_at', 'DESC'];
    let [where, values] = this.buildWhere(filters);
    const marker = decodeCursor(cursor);
    if (marker && marker.created_at) {
      const comparison = direction === 'DESC' ? '<' : '>';
      const joiner = where ? ' AND ' : ' WHERE ';
      where +=
        `${joiner}(created_at ${comparison} ? OR ` +
        `(created_at = ? AND id ${comparison} ?))`;
      values = values.concat([marker.created_at, marker.created_at, marker.id || '']);
    }
    const sql =
      `${SELECT}${where} ORDER BY ${column} ${direction}, id ${direction} LIMIT ?`;
    const rows = this.connection.prepare(sql).all(...values, limit + 1);
    return buildPage(rows.map((row) => Notification.fromRow(row)), limit);
  }

  count(filters = {}) {
    const [where, values] = this.buildWhere(filters);
    const row = this.connection
      .prepare(`SELECT COUNT(*) AS total FROM ${TABLE}${where}`)
      .get(...values);
    return Number(row.total);
  }

  /** Group counts, used by the summary endpoint and the dashboards. */
  countBy(column, filters = {}) {
    if (!COLUMNS.includes(column)) {
      throw new Error(`${column} is not a groupable column`);
    }
    const [where, values] = this.buildWhere(filters);
    const rows = this.connection
      .prepare(`SELECT ${column} AS bucket, COUNT(*) AS total FROM ${TABLE}${where} GROUP BY ${column}`)
      .all(...values);
    return Object.fromEntries(rows.map((row) => [row.bucket, Number(row.total)]));
  }

  /** Every notification attached to a given `shipment_id`. */
  findByShipmentId(value, limit = 200) {
    const rows = this.connection
      .prepare(`${SELECT} WHERE shipment_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(value, limit);
    return rows.map((row) => Notification.fromRow(row));
  }

  /** Rows that have been waiting longest, for backlog reporting. */
  oldestInState(state, limit = 25) {
    const rows = this.connection
      .prepare(`${SELECT} WHERE status = ? ORDER BY created_at ASC LIMIT ?`)
      .all(state, limit);
    return rows.map((row) => Notification.fromRow(row));
  }

  /** Bump `updated_at` without changing anything else. */
  touch(identifier, moment) {
    this.connection
      .prepare(`UPDATE ${TABLE} SET updated_at = ? WHERE id = ?`)
      .run(moment, identifier);
    return this.get(identifier);
  }
}

module.exports = { CREATE_TABLE, NotificationRepository };
