/**
 * FILE: src/services/incidentStateMachine.js
 * WHAT IT DOES:
 *   The allowed incident status transitions (OPEN -> DISPATCHED -> ... -> CLOSED, plus CANCELLED)
 *   and the check that rejects illegal moves.
 * USES:      constants.js, utils/errors.js
 * USED BY:   services/incidentService.js
 */
const { INCIDENT_STATUS: S } = require('../constants');
const { badRequest } = require('../utils/errors');

// FR-3: the only legal moves. Anything else (backwards, skipping a step) is rejected with 400.
// CLOSED and CANCELLED are terminal.
const TRANSITIONS = Object.freeze({
  [S.OPEN]: [S.DISPATCHED, S.CANCELLED],
  [S.DISPATCHED]: [S.ON_SCENE, S.CANCELLED],
  [S.ON_SCENE]: [S.TRANSPORTING, S.CANCELLED],
  [S.TRANSPORTING]: [S.ARRIVED_AT_ER],      // once the patient is on board it can no longer be cancelled
  [S.ARRIVED_AT_ER]: [S.CLOSED],            // closed by hospital handover
  [S.CLOSED]: [],
  [S.CANCELLED]: [],
});

const ACTIVE_STATUSES = Object.freeze([S.OPEN, S.DISPATCHED, S.ON_SCENE, S.TRANSPORTING, S.ARRIVED_AT_ER]);

// The steps a paramedic's one-tap buttons may trigger
const PARAMEDIC_TARGETS = Object.freeze([S.ON_SCENE, S.TRANSPORTING, S.ARRIVED_AT_ER]);

const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);

function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw badRequest(`Invalid status change: ${from} -> ${to}`, { from, to, allowed: TRANSITIONS[from] || [] });
  }
}

module.exports = { TRANSITIONS, ACTIVE_STATUSES, PARAMEDIC_TARGETS, canTransition, assertTransition };
