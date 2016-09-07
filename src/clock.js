'use strict';

/** Time access, funnelled through one seam so tests can freeze it. */

function toIso(date) {
  return `${date.toISOString().slice(0, 19)}Z`;
}

class Clock {
  now() {
    return new Date();
  }

  timestamp() {
    return toIso(this.now());
  }

  today() {
    return this.now().toISOString().slice(0, 10);
  }
}

/** Deterministic clock for tests and replayed fixtures. */
class FrozenClock extends Clock {
  constructor(moment) {
    super();
    this.moment = moment ? new Date(moment) : new Date('2016-09-06T12:00:00Z');
  }

  now() {
    return new Date(this.moment.getTime());
  }

  advance({ seconds = 0, minutes = 0, hours = 0, days = 0 } = {}) {
    const delta =
      seconds * 1000 + minutes * 60000 + hours * 3600000 + days * 86400000;
    this.moment = new Date(this.moment.getTime() + delta);
    return this.moment;
  }

  set(moment) {
    this.moment = new Date(moment);
    return this.moment;
  }
}

const defaultClock = new Clock();

function timestamp() {
  return defaultClock.timestamp();
}

/** Parse an ISO timestamp, tolerating a missing trailing Z. */
function parse(value) {
  if (!value) return null;
  const text = String(value).trim();
  const normalised = text.endsWith('Z') ? text : `${text}Z`;
  const parsed = new Date(normalised);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function secondsBetween(earlier, later) {
  const start = parse(earlier);
  const end = parse(later);
  if (!start || !end) return null;
  return Math.round((end.getTime() - start.getTime()) / 1000);
}

module.exports = { Clock, FrozenClock, parse, secondsBetween, timestamp, toIso };
