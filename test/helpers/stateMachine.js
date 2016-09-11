'use strict';

/**
 * Test helpers for walking a state machine.
 *
 * Tests should not hard-code a transition sequence: if the machine gains
 * a state the shortest path changes, and a hard-coded path silently stops
 * testing what it claims to. These helpers derive the path instead.
 */

/** Shortest legal sequence of states leading from start to target. */
function transitionPath(machine, start, target) {
  if (start === target) return [];
  const seen = new Set([start]);
  const queue = [[start, []]];
  while (queue.length) {
    const [current, path] = queue.shift();
    for (const next of machine.allowedFrom(current)) {
      if (seen.has(next)) continue;
      const extended = path.concat([next]);
      if (next === target) return extended;
      seen.add(next);
      queue.push([next, extended]);
    }
  }
  throw new Error(`${target} is not reachable from ${start}`);
}

function stateField(entity) {
  for (const candidate of ['status', 'state', 'phase', 'stage', 'lifecycle']) {
    if (candidate in entity) return candidate;
  }
  for (const candidate of Object.keys(entity)) {
    if (candidate.endsWith('_status') || candidate.endsWith('_state')) return candidate;
  }
  throw new Error('entity has no recognisable state field');
}

/** Walk an entity to `target` one legal transition at a time. */
function drive(service, identifier, machine, target) {
  let entity = service.get(identifier);
  const field = stateField(entity);
  for (const step of transitionPath(machine, entity[field], target)) {
    entity = service.transition(identifier, { to: step, actor: 'test' });
  }
  return entity;
}

/** A terminal state reachable from `start`, chosen deterministically. */
function firstTerminal(machine, start) {
  const reachable = machine.reachableFrom(start);
  const terminal = reachable.filter((state) => machine.isTerminal(state)).sort();
  if (!terminal.length) throw new Error(`no terminal state reachable from ${start}`);
  return terminal[0];
}

/** A state the machine will refuse to move to from `state`. */
function illegalTarget(machine, state) {
  const allowed = new Set(machine.allowedFrom(state));
  for (const candidate of machine.states.slice().sort()) {
    if (candidate !== state && !allowed.has(candidate)) return candidate;
  }
  throw new Error(`every state is reachable from ${state}`);
}

module.exports = { drive, firstTerminal, illegalTarget, stateField, transitionPath };
