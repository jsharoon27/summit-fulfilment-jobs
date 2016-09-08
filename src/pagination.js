'use strict';

/** Cursor pagination helpers. */

const { MalformedRequest } = require('./errors');

function encodeCursor(payload) {
  const raw = JSON.stringify(payload, Object.keys(payload).sort());
  return Buffer.from(raw, 'utf8').toString('base64url');
}

function decodeCursor(token) {
  if (!token) return null;
  let value;
  try {
    value = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    throw new MalformedRequest('cursor is not a valid pagination token');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new MalformedRequest('cursor is not a valid pagination token');
  }
  return value;
}

class Page {
  constructor(items, limit, nextCursor = null, total = null) {
    this.items = items;
    this.limit = limit;
    this.nextCursor = nextCursor;
    this.total = total;
  }

  get hasMore() {
    return this.nextCursor !== null;
  }

  toJSON(render = (item) => item) {
    const payload = {
      items: this.items.map(render),
      limit: this.limit,
      has_more: this.hasMore,
    };
    if (this.nextCursor !== null) payload.next_cursor = this.nextCursor;
    if (this.total !== null) payload.total = this.total;
    return payload;
  }
}

/** Trim an over-fetched row list and derive the next cursor. */
function buildPage(rows, limit, cursorFields = ['created_at', 'id']) {
  if (rows.length <= limit) return new Page(rows, limit);
  const visible = rows.slice(0, limit);
  const last = visible[visible.length - 1];
  const marker = {};
  for (const name of cursorFields) marker[name] = last[name] ?? null;
  return new Page(visible, limit, encodeCursor(marker));
}

module.exports = { Page, buildPage, decodeCursor, encodeCursor };
