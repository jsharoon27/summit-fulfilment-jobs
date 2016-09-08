'use strict';

/**
 * Token bucket rate limiting.
 *
 * Buckets are per credential so one noisy client cannot spend another's
 * allowance. The implementation is deliberately in-process: it protects a
 * single node rather than accounting a shared quota.
 */

const { RateLimited } = require('./errors');

class TokenBucket {
  constructor(capacity, refillPerSecond, now = () => Date.now() / 1000) {
    if (capacity <= 0) throw new Error('capacity must be positive');
    if (refillPerSecond <= 0) throw new Error('refill rate must be positive');
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.tokens = capacity;
    this.now = now;
    this.updated = now();
  }

  refill() {
    const moment = this.now();
    const elapsed = Math.max(0, moment - this.updated);
    this.updated = moment;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSecond);
  }

  take(amount = 1) {
    this.refill();
    if (this.tokens < amount) return false;
    this.tokens -= amount;
    return true;
  }

  retryAfter(amount = 1) {
    this.refill();
    const deficit = Math.max(0, amount - this.tokens);
    if (deficit === 0) return 0;
    return Math.max(1, Math.ceil(deficit / this.refillPerSecond));
  }
}

class Limiter {
  constructor({ capacity = 120, refillPerSecond = 2, now } = {}) {
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.now = now;
    this.buckets = new Map();
  }

  bucketFor(key) {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = new TokenBucket(this.capacity, this.refillPerSecond, this.now);
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  check(key, cost = 1) {
    const bucket = this.bucketFor(key);
    if (!bucket.take(cost)) throw new RateLimited(bucket.retryAfter(cost));
    return true;
  }

  reset(key) {
    if (key === undefined) this.buckets.clear();
    else this.buckets.delete(key);
  }
}

module.exports = { Limiter, TokenBucket };
