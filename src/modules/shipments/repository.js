'use strict';

/**
 * Persistence for the shipments module.
 *
 * The repository owns every SQL statement that touches this table. It
 * returns entities, never rows, so callers above it never learn the column
 * layout.
 */

const { buildPage, decodeCursor } = require('../../pagination');
const { COLUMNS, TABLE, Shipment } = require('./model');

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS shipments (
  id TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL,
  carrier_id TEXT NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  order_reference TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'awaiting_pick', 'picked', 'packed', 'manifested', 'in_transit', 'delivered', 'exception', 'cancelled')),
  service_level TEXT NOT NULL CHECK (service_level IN ('economy', 'standard', 'express', 'overnight')),
  weight_grams INTEGER NOT NULL,
  declared_value_cents INTEGER NOT NULL,
  ship_by TEXT NOT NULL,
  shipped_at TEXT,
  tracking_number TEXT,
  exception_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipments_warehouse_id ON shipments (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_shipments_carrier_id ON shipments (carrier_id);
CREATE INDEX IF NOT EXISTS idx_shipments_status ON shipments (status);
CREATE INDEX IF NOT EXISTS idx_shipments_service_level ON shipments (service_level);
CREATE INDEX IF NOT EXISTS idx_shipments_created_at ON shipments (created_at);
`;

const SELECT = `SELECT ${COLUMNS.join(', ')} FROM ${TABLE}`;

/** Data access for `shipments`. */
class ShipmentRepository {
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
    return Shipment.fromRow(row);
  }

  /** Fetch several rows in one round trip, preserving input order. */
  getMany(identifiers) {
    const ids = identifiers.filter(Boolean);
    if (!ids.length) return [];
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.connection
      .prepare(`${SELECT} WHERE id IN (${placeholders})`)
      .all(...ids);
    const byId = new Map(rows.map((row) => [row.id, Shipment.fromRow(row)]));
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
    return buildPage(rows.map((row) => Shipment.fromRow(row)), limit);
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

  /** Every shipment attached to a given `warehouse_id`. */
  findByWarehouseId(value, limit = 200) {
    const rows = this.connection
      .prepare(`${SELECT} WHERE warehouse_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(value, limit);
    return rows.map((row) => Shipment.fromRow(row));
  }

  /** Every shipment attached to a given `carrier_id`. */
  findByCarrierId(value, limit = 200) {
    const rows = this.connection
      .prepare(`${SELECT} WHERE carrier_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(value, limit);
    return rows.map((row) => Shipment.fromRow(row));
  }

  /** Lookup on the unique `reference` column. */
  findByReference(value) {
    const row = this.connection
      .prepare(`${SELECT} WHERE reference = ?`)
      .get(value);
    return Shipment.fromRow(row);
  }

  /** Rows that have been waiting longest, for backlog reporting. */
  oldestInState(state, limit = 25) {
    const rows = this.connection
      .prepare(`${SELECT} WHERE status = ? ORDER BY created_at ASC LIMIT ?`)
      .all(state, limit);
    return rows.map((row) => Shipment.fromRow(row));
  }

  /** Bump `updated_at` without changing anything else. */
  touch(identifier, moment) {
    this.connection
      .prepare(`UPDATE ${TABLE} SET updated_at = ? WHERE id = ?`)
      .run(moment, identifier);
    return this.get(identifier);
  }
}

module.exports = { CREATE_TABLE, ShipmentRepository };
