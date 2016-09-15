'use strict';

/**
 * JobRun entity.
 *
 * One execution of a background job, keeping the counters that say how much
 * of it actually completed.
 */

const TABLE = 'job_runs';
const ID_PREFIX = 'jrun';

/** Accepted values for `status`. */
const JobRunStatus = Object.freeze({
  QUEUED: 'queued',
  RUNNING: 'running',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  SKIPPED: 'skipped',
  ALL: Object.freeze(['queued', 'running', 'succeeded', 'failed', 'cancelled', 'skipped']),
  INITIAL: 'queued',
  TERMINAL: Object.freeze(['succeeded', 'cancelled', 'skipped']),
});

/** Accepted values for `trigger`. */
const JobRunTrigger = Object.freeze({
  SCHEDULE: 'schedule',
  MANUAL: 'manual',
  EVENT: 'event',
  RETRY: 'retry',
  ALL: Object.freeze(['schedule', 'manual', 'event', 'retry']),
});

const COLUMNS = Object.freeze([
  'id',
  'name',
  'run_key',
  'status',
  'trigger',
  'started_at',
  'finished_at',
  'processed',
  'succeeded_count',
  'failed_count',
  'duration_ms',
  'attempt',
  'failure_detail',
  'created_at',
  'updated_at',
]);

const MUTABLE_COLUMNS = Object.freeze(['name', 'run_key', 'status', 'trigger', 'started_at', 'finished_at', 'processed', 'succeeded_count', 'failed_count', 'duration_ms', 'attempt', 'failure_detail']);
const JSON_COLUMNS = Object.freeze([]);
const BOOL_COLUMNS = Object.freeze([]);
const NUMERIC_COLUMNS = Object.freeze(['processed', 'succeeded_count', 'failed_count', 'duration_ms', 'attempt']);

function loadJson(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function dumpJson(value) {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

/**
 * One execution of a background job, keeping the counters that say how much
 * of it actually completed.
 */
class JobRun {
  constructor(values = {}) {
    for (const name of COLUMNS) {
      this[name] = values[name] === undefined ? null : values[name];
    }
  }

  /** Build an entity from a database row, decoding stored types. */
  static fromRow(row) {
    if (!row) return null;
    const values = {};
    for (const name of COLUMNS) values[name] = row[name] ?? null;
    for (const name of JSON_COLUMNS) values[name] = loadJson(row[name]);
    for (const name of BOOL_COLUMNS) {
      values[name] = row[name] === null || row[name] === undefined
        ? null
        : Boolean(row[name]);
    }
    return new JobRun(values);
  }

  /** Flatten to the column values the repository writes. */
  toRow() {
    const row = {};
    for (const name of COLUMNS) row[name] = this[name] ?? null;
    for (const name of JSON_COLUMNS) row[name] = dumpJson(this[name]);
    for (const name of BOOL_COLUMNS) {
      row[name] = this[name] === null ? null : Number(this[name]);
    }
    return row;
  }

  /** Public JSON representation, including derived reads. */
  toJSON() {
    const payload = {};
    for (const name of COLUMNS) payload[name] = this[name];
    payload['is_settled'] = this.isSettled;
    payload['success_rate'] = this.successRate;
    payload['throughput_band'] = this.throughputBand;
    payload.is_terminal = this.isTerminal;
    return payload;
  }

  /** Return a copy with `changes` applied, leaving this one untouched. */
  replace(changes = {}) {
    const values = {};
    for (const name of COLUMNS) values[name] = this[name];
    for (const [name, value] of Object.entries(changes)) {
      if (!COLUMNS.includes(name)) {
        throw new Error(`${name} is not a column of JobRun`);
      }
      values[name] = value;
    }
    return new JobRun(values);
  }

  /** Whether no further transition is possible. */
  get isTerminal() {
    return JobRunStatus.TERMINAL.includes(this.status);
  }

  /** Derived bool reading. */
  get isSettled() {
    return ['succeeded', 'cancelled', 'skipped'].includes(this.status);
  }

  /** Derived float reading. */
  get successRate() {
    if (!this.processed) return 0;
    return Math.round((100 * Number(this.succeeded_count || 0)) / Number(this.processed) * 10) / 10;
  }

  /** Derived str reading. */
  get throughputBand() {
    const value = this.processed || 0;
    if (value < 100) return 'light';
    if (value < 5000) return 'normal';
    if (value < 50000) return 'heavy';
    return 'bulk';
  }
}

module.exports = {
  BOOL_COLUMNS,
  COLUMNS,
  ID_PREFIX,
  JSON_COLUMNS,
  JobRun,
  JobRunStatus,
  JobRunTrigger,
  MUTABLE_COLUMNS,
  NUMERIC_COLUMNS,
  TABLE,
};
