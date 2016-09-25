'use strict';

/**
 * Business rules for the rate_quotes module.
 *
 * This is the only layer allowed to decide whether an operation is
 * permitted. Transport code translates the outcome; the repository stores
 * it; neither of them re-implements the decision.
 */

const { parse, timestamp } = require('../../clock');
const { NotFound, RuleViolation } = require('../../errors');
const { generate } = require('../../identifiers');
const { StateMachine } = require('../../stateMachine');
const { ID_PREFIX, RateQuote, RateQuoteStatus } = require('./model');
const { RateQuoteRepository } = require('./repository');
const { ShipmentRepository } = require('../shipments/repository');
const { CarrierRepository } = require('../carriers/repository');
const schemas = require('./schema');

const TRANSITIONS = Object.freeze({
  requested: ['quoted', 'failed'],
  quoted: ['selected', 'expired'],
  failed: ['requested'],
  selected: [],
  expired: [],
});

const MACHINE = new StateMachine('RateQuote', 'requested', TRANSITIONS);

/** Owns every rule that governs a rate quote. */
class RateQuoteService {
  constructor(connection, { clock = null, ids = null } = {}) {
    this.connection = connection;
    this.repository = new RateQuoteRepository(connection);
    this.shipmentRepository = new ShipmentRepository(connection);
    this.carrierRepository = new CarrierRepository(connection);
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
    if (!found) throw new NotFound('rate_quote', identifier);
    return found;
  }

  /** Prospective values: stored state overlaid with the patch. */
  static merge(current, cleaned) {
    const merged = current ? { ...current } : {};
    return Object.assign(merged, cleaned);
  }

  /** The shipment a quote prices must exist. */
  checkQuoteShipmentMustExist(merged) {
    const value = merged.shipment_id;
    if (value === null || value === undefined) return;
    if (!this.shipmentRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_shipment',
        'The shipment a quote prices must exist', [{ field: 'shipment_id', missing: value }],
      );
    }
  }

  /** The carrier that gave a quote must exist. */
  checkQuoteCarrierMustExist(merged) {
    const value = merged.carrier_id;
    if (value === null || value === undefined) return;
    if (!this.carrierRepository.exists(value)) {
      throw new RuleViolation(
        'unknown_carrier',
        'The carrier that gave a quote must exist', [{ field: 'carrier_id', missing: value }],
      );
    }
  }

  /** A quote of zero is not a quote. */
  checkQuotedAmountMustBePositive(merged) {
    const value = merged.amount_cents;
    if (value !== null && value !== undefined && value <= 0) {
      throw new RuleViolation(
        'invalid_amount',
        'A quote of zero is not a quote', [{ field: 'amount_cents', value }],
      );
    }
  }

  /** A quote above one hundred thousand needs manual review. */
  checkQuotedAmountIsBounded(merged) {
    const value = merged.amount_cents;
    if (value !== null && value !== undefined && value > 10000000) {
      throw new RuleViolation(
        'amount_above_ceiling',
        'A quote above one hundred thousand needs manual review', [{ field: 'amount_cents', limit: 10000000 }],
      );
    }
  }

  /** A quote cannot expire before it was issued. */
  checkAQuoteCannotExpireBeforeItIsGiven(merged) {
    const earlier = parse(merged.quoted_at);
    const later = parse(merged.expires_at);
    if (!earlier || !later) return;
    if (earlier.getTime() > later.getTime()) {
      throw new RuleViolation(
        'quote_window_inverted',
        'A quote cannot expire before it was issued', [{ earlier: merged.quoted_at, later: merged.expires_at }],
      );
    }
  }

  /** A transit estimate beyond ninety days is not a shipping quote. */
  checkTransitEstimateIsBounded(merged) {
    const value = merged.transit_days;
    if (value !== null && value !== undefined && value > 90) {
      throw new RuleViolation(
        'transit_above_ceiling',
        'A transit estimate beyond ninety days is not a shipping quote', [{ field: 'transit_days', limit: 90 }],
      );
    }
  }

  /** Run every rule for this module, in declaration order. */
  enforce(merged, current = null) {
    this.checkQuoteShipmentMustExist(merged, current);
    this.checkQuoteCarrierMustExist(merged, current);
    this.checkQuotedAmountMustBePositive(merged, current);
    this.checkQuotedAmountIsBounded(merged, current);
    this.checkAQuoteCannotExpireBeforeItIsGiven(merged, current);
    this.checkTransitEstimateIsBounded(merged, current);
    return merged;
  }

  /** Validate, enforce the rules, then persist a new rate_quote. */
  create(payload) {
    const cleaned = schemas.validateCreate(payload);
    if (cleaned.status === undefined) {
      cleaned.status = RateQuoteStatus.INITIAL;
    }
    const merged = this.enforce({ ...cleaned });
    const moment = this.now();
    const entity = new RateQuote({
      id: this.newId(),
      shipment_id: merged.shipment_id ?? null,
      carrier_id: merged.carrier_id ?? null,
      status: merged.status ?? null,
      service_code: merged.service_code ?? null,
      amount_cents: merged.amount_cents ?? null,
      currency: merged.currency ?? null,
      transit_days: merged.transit_days ?? null,
      quoted_at: merged.quoted_at ?? null,
      expires_at: merged.expires_at ?? null,
      is_negotiated: merged.is_negotiated ?? null,
      failure_reason: merged.failure_reason ?? null,
      created_at: moment,
      updated_at: moment,
    });
    return this.repository.insert(entity);
  }

  /** Apply a partial update to an existing rate_quote. */
  update(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateUpdate(payload);
    const merged = this.enforce(RateQuoteService.merge(current, cleaned), current);
    const encoded = new RateQuote(merged).toRow();
    const changes = {};
    for (const name of Object.keys(cleaned)) {
      if (name in encoded) changes[name] = encoded[name];
    }
    changes.updated_at = this.now();
    return this.repository.update(identifier, changes);
  }

  /** Move a rate_quote to a new state through the state machine. */
  transition(identifier, payload) {
    const current = this.requireOne(identifier);
    const cleaned = schemas.validateTransition(payload);
    MACHINE.assertCan(current.status, cleaned.to);
    return this.repository.update(identifier, {
      status: cleaned.to,
      updated_at: this.now(),
    });
  }

  /** States this rate_quote may legally move to right now. */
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
    return this.repository.oldestInState(state || RateQuoteStatus.INITIAL, limit);
  }
}

module.exports = { MACHINE, RateQuoteService, TRANSITIONS };
