'use strict';

/**
 * Business rules for the packages module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, Package, PackageStatus } = require('./model');
const { PackageRepository } = require('./repository');
const { ShipmentRepository } = require('../shipments/repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  pending: ['labelled', 'damaged'],
  labelled: ['scanned', 'lost', 'damaged'],
  scanned: ['delivered', 'lost', 'damaged'],
  delivered: [],
  lost: [],
  damaged: [],
});

const MACHINE = new StateMachine('Package', 'pending', TRANSITIONS);

/** Owns every rule that governs a package. */
class PackageService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new PackageRepository(connection);
    this.shipmentRepository = new ShipmentRepository(connection);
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
    if (!found) throw new NotFound('package', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** The shipment a package belongs to must exist. */
  checkPackageShipmentMustExist(merged) {
    const value = merged.shipment_id;
    if (value === null || value === undefined) return;
    if (!this.shipmentRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_shipment',
        'The shipment a package belongs to must exist', [{ field: 'shipment_id', missing: value }],
      );
    }
  }

  /** Package numbering starts at one. */
  checkPackageNumberingStartsAtOne(merged) {
    const value = merged.sequence;
    if (value !== null && value !== undefined && value <= 0) {
      throw new RuleViolation(
        'invalid_sequence',
        'Package numbering starts at one', [{ field: 'sequence', value }],
      );
    }
  }

  /** A shipment is capped at fifty packages. */
  checkPackageCountIsBounded(merged) {
    const value = merged.sequence;
    if (value !== null && value !== undefined && value > 50) {
      throw new RuleViolation(
        'sequence_above_ceiling',
        'A shipment is capped at fifty packages', [{ field: 'sequence', limit: 50 }],
      );
    }
  }

  /** A package must have a weight before a label can be bought. */
  checkPackageWeightMustBePositive(merged) {
    const value = merged.weight_grams;
    if (value !== null && value !== undefined && value <= 0) {
      throw new RuleViolation(
        'invalid_weight',
        'A package must have a weight before a label can be bought', [{ field: 'weight_grams', value }],
      );
    }
  }

  /** A package above a tonne is freight. */
  checkPackageWeightIsBounded(merged) {
    const value = merged.weight_grams;
    if (value !== null && value !== undefined && value > 1000000) {
      throw new RuleViolation(
        'weight_above_ceiling',
        'A package above a tonne is freight', [{ field: 'weight_grams', limit: 1000000 }],
      );
    }
  }

  /** A damaged package must record what was in it for the claim. */
  checkADamagedPackageRecordsItsContents(merged) {
    if (merged.status === 'damaged' && !merged.contents_note) {
      throw new RuleViolation(
        'contents_note_required',
        'A damaged package must record what was in it for the claim', [{ field: 'contents_note', because: 'status' }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkPackageShipmentMustExist(merged, current);
    this.checkPackageNumberingStartsAtOne(merged, current);
    this.checkPackageCountIsBounded(merged, current);
    this.checkPackageWeightMustBePositive(merged, current);
    this.checkPackageWeightIsBounded(merged, current);
    this.checkADamagedPackageRecordsItsContents(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new package. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = PackageStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new Package({
      id: this.newId(),
      shipment_id: merged.shipment_id ?? null,
      sequence: merged.sequence ?? null,
      tracking_number: merged.tracking_number ?? null,
      status: merged.status ?? null,
      length_mm: merged.length_mm ?? null,
      width_mm: merged.width_mm ?? null,
      height_mm: merged.height_mm ?? null,
      weight_grams: merged.weight_grams ?? null,
      dimensional_weight_grams: merged.dimensional_weight_grams ?? null,
      contents_note: merged.contents_note ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing package. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(PackageService.merge(current, cleaned), current);
    const encoded = new Package(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a package to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this package may legally move to right now. */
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
    return payload;
  }

  /** Longest-waiting rows, oldest first. */
  backlog(state = null, limit = 25) {
    return this.repository.oldestInState(state || PackageStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, PackageService, TRANSITIONS };
