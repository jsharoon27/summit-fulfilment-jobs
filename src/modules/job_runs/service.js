'use strict';

/**
 * Business rules for the job_runs module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { parse, timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, JobRun, JobRunStatus } = require('./model');
const { JobRunRepository } = require('./repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  queued: ['running', 'cancelled', 'skipped'],
  running: ['succeeded', 'failed', 'cancelled'],
  failed: ['queued'],
  succeeded: [],
  cancelled: [],
  skipped: [],
});

const MACHINE = new StateMachine('JobRun', 'queued', TRANSITIONS);

/** Owns every rule that governs a job run. */
class JobRunService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new JobRunRepository(connection);
    this.clock = clock;
    this.ids = ids;
  }

  now() {
    return this.clock ? this.clock.timestamp() : timestamp();
  }

  newId() {
    return this.ids ? this.ids.generate(ID_PREFIX) : generate(ID_PREFIX);
  }

  /** Load an entity or raise the 404 the transport layer expects. */
  requireOne(identifier) {
    const found = this.repository.get(identifier);
    if (!found) throw new NotFound('job_run', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** A run key identifies exactly one execution. */
  checkRunKeysAreUnique(merged, current = null) {
    const value = merged.run_key;
    if (value === null || value === undefined) return;
    const existing = this.repository.findByRunKey(value);
    if (existing && (!current || existing.id !== current.id)) {
      throw new RuleViolation(
        'run_key_taken',
        'A run key identifies exactly one execution', [{ field: 'run_key', conflicts_with: existing.id }],
      );
    }
  }

  /** A run cannot record a finish earlier than its start. */
  checkARunCannotFinishBeforeItStarts(merged) {
    const earlier = parse(merged.started_at);
    const later = parse(merged.finished_at);
    if (!earlier || !later) return;
    if (earlier.getTime() > later.getTime()) {
      throw new RuleViolation(
        'run_time_inverted',
        'A run cannot record a finish earlier than its start', [{ earlier: merged.started_at, later: merged.finished_at }],
      );
    }
  }

  /** A run cannot succeed on more items than it processed. */
  checkSuccessesCannotExceedTheProcessedCount(merged) {
    const low = merged.succeeded_count;
    const high = merged.processed;
    if (low !== null && low !== undefined && high !== null && high !== undefined && low > high) {
      throw new RuleViolation(
        'counter_inconsistent',
        'A run cannot succeed on more items than it processed', [{ low, high }],
      );
    }
  }

  /** A job is re-run at most ten times before it is escalated. */
  checkRunAttemptsAreBounded(merged) {
    const value = merged.attempt;
    if (value !== null && value !== undefined && value > 10) {
      throw new RuleViolation(
        'attempt_above_ceiling',
        'A job is re-run at most ten times before it is escalated', [{ field: 'attempt', limit: 10 }],
      );
    }
  }

  /** A finished run is a historical record. */
  checkASettledRunIsFrozen(merged, current = null) {
    if (current && current.isTerminal) {
      throw new RuleViolation(
        'run_settled',
        'A finished run is a historical record', [{ state: current.status }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkRunKeysAreUnique(merged, current);
    this.checkARunCannotFinishBeforeItStarts(merged, current);
    this.checkSuccessesCannotExceedTheProcessedCount(merged, current);
    this.checkRunAttemptsAreBounded(merged, current);
    this.checkASettledRunIsFrozen(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new job_run. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = JobRunStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new JobRun({
      id: this.newId(),
      name: merged.name ?? null,
      run_key: merged.run_key ?? null,
      status: merged.status ?? null,
      trigger: merged.trigger ?? null,
      started_at: merged.started_at ?? null,
      finished_at: merged.finished_at ?? null,
      processed: merged.processed ?? null,
      succeeded_count: merged.succeeded_count ?? null,
      failed_count: merged.failed_count ?? null,
      duration_ms: merged.duration_ms ?? null,
      attempt: merged.attempt ?? null,
      failure_detail: merged.failure_detail ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing job_run. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(JobRunService.merge(current, cleaned), current);
    const encoded = new JobRun(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a job_run to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this job_run may legally move to right now. */
  allowedTransitions(identifier) {
    const current = this.requireOne(identifier);
    return Array.from(MACHINE.allowedFrom(current.status));
  }

  remove(identifier) {
    this.requireOne(identifier);
    return this.repository.remove(identifier);
  }

  get(identifier) {
    return this.requireOne(identifier);
  }

  list({ filters = {}, limit = 50, cursor = null, sort = null } = {}) {
    return this.repository.list({
      filters: schemas.validateFilters(filters),
      limit,
      cursor,
      sort: schemas.normaliseSort(sort),
    });
  }

  /** Counts used by the operational dashboards. */
  summary(filters = {}) {
    const selected = schemas.validateFilters(filters);
    const payload = { total: this.repository.count(selected) };
    payload['by_status'] = this.repository.countBy('status', selected);
    payload['by_trigger'] = this.repository.countBy('trigger', selected);
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || JobRunStatus.INITIAL, limit);
  }
}

module.exports = { JobRunService, MACHINE, TRANSITIONS };
