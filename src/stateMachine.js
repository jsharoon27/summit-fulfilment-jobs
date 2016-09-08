'use strict';

/**
 * A small explicit state machine.
 *
 * Services never assign a status field directly. They ask the machine
 * whether a move is legal, which keeps the set of reachable states
 * auditable and gives a single place to attach transition side effects.
 */

const { IllegalTransition } = require('./errors');

class StateMachine {
  constructor(entity, initial, transitions) {
    this.entity = entity;
    this.initial = initial;
    this.transitions = new Map(
      Object.entries(transitions).map(([key, value]) => [key, Object.freeze([...value])]),
    );
    this.validateDefinition();
  }

  /**
   * Every state must be declared, terminal ones included.
   *
   * A terminal state is declared by mapping it to an empty list. Requiring
   * that -- rather than inferring the state set from transition targets --
   * means a typo in a target name is caught at construction.
   */
  validateDefinition() {
    if (!this.transitions.has(this.initial)) {
      throw new Error(`${this.entity}: initial state ${this.initial} is not declared`);
    }
    for (const [source, targets] of this.transitions) {
      for (const target of targets) {
        if (!this.transitions.has(target)) {
          throw new Error(
            `${this.entity}: ${source} -> ${target} targets an undeclared state`,
          );
        }
      }
    }
  }

  get states() {
    return Array.from(this.transitions.keys());
  }

  get terminalStates() {
    return this.states.filter((state) => this.allowedFrom(state).length === 0);
  }

  allowedFrom(state) {
    return this.transitions.get(state) || [];
  }

  can(current, requested) {
    return this.allowedFrom(current).includes(requested);
  }

  isTerminal(state) {
    return this.allowedFrom(state).length === 0;
  }

  assertCan(current, requested) {
    if (!this.can(current, requested)) {
      throw new IllegalTransition(this.entity, current, requested, this.allowedFrom(current));
    }
    return requested;
  }

  /** Every state reachable in one or more hops. */
  reachableFrom(state) {
    const seen = new Set();
    const frontier = [...this.allowedFrom(state)];
    while (frontier.length) {
      const current = frontier.pop();
      if (seen.has(current)) continue;
      seen.add(current);
      frontier.push(...this.allowedFrom(current));
    }
    return Array.from(seen).sort();
  }

  describe() {
    return {
      entity: this.entity,
      initial: this.initial,
      states: this.states.slice().sort(),
      terminal: this.terminalStates.slice().sort(),
    };
  }
}

module.exports = { StateMachine };
