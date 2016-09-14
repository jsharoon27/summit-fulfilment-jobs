'use strict';

/**
 * Persistence for the carriers module.
 *
 * The repository owns every SQL statement that touches this table. It
 * returns entities, never rows, so callers above it never learn the column
 * layout.
 */

const { buildPage, decodeCursor } = require('../../pagination');
const { COLUMNS, TABLE, Carrier } = require('./model');

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS carriers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('evaluating', 'active', 'suspended', 'retired')),
  integration TEXT NOT NULL CHECK (integration IN ('api', 'edi', 'portal', 'manual')),
  tracking_url_template TEXT NOT NULL,
  max_weight_grams INTEGER NOT NULL,
  max_parcel_value_cents INTEGER NOT NULL,
  sla_hours INTEGER NOT NULL,
  supports_signature INTEGER NOT NULL,
  supports_insurance INTEGER NOT NULL,
  contract_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_carriers_status ON carriers (status);
CREATE INDEX IF NOT EXISTS idx_carriers_integration ON carriers (integration);
CREATE INDEX IF NOT EXISTS idx_carriers_created_at ON carriers (created_at);
`;

const SELECT = `SELECT ${COLUMNS.join(', ')} FROM ${TABLE}`;

/** Data access for `carriers`. */
class CarrierRepository {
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
    return Carrier.fromRow(row);
  }

  /** Fetch several rows in one round trip, preserving input order. */
  getMany(identifiers) {
    const ids = identifiers.filter(Boolean);
    if (!ids.length) return [];
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.connection
      .prepare(`${SELECT} WHERE id IN (${placeholders})`)
      .all(...ids);
    const byId = new Map(rows.map((row) => [row.id, Carrier.fromRow(row)]));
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
    return buildPage(rows.map((row) => Carrier.fromRow(row)), limit);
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

  /** Lookup on the unique `code` column. */
  findByCode(value) {
    const row = this.connection
      .prepare(`${SELECT} WHERE code = ?`)
      .get(value);
    return Carrier.fromRow(row);
  }

  /** Rows that have been waiting longest, for backlog reporting. */
  oldestInState(state, limit = 25) {
    const rows = this.connection
      .prepare(`${SELECT} WHERE status = ? ORDER BY created_at ASC LIMIT ?`)
      .all(state, limit);
    return rows.map((row) => Carrier.fromRow(row));
  }

  /** Bump `updated_at` without changing anything else. */
  touch(identifier, moment) {
    this.connection
      .prepare(`UPDATE ${TABLE} SET updated_at = ? WHERE id = ?`)
      .run(moment, identifier);
    return this.get(identifier);
  }
}

module.exports = { CREATE_TABLE, CarrierRepository };
