/**
 * FILE: src/services/auditService.js
 * WHAT IT DOES:
 *   Writes audit records (logAudit / logChange). Inside a transaction the record is part of it;
 *   outside, a logging failure never breaks the request. Also defines the SYSTEM actor used by the
 *   simulation.
 * USES:      models/index.js, utils/diff.js
 * USED BY:   middleware/audit.js, services/authService.js, services/bloodService.js, services/incidentService.js, services/simulationService.js, services/vitalsService.js
 */
const { AuditLog } = require('../models');
const { diffObjects } = require('../utils/diff');

// Used as the actor when no user triggers the action (simulation engine, background jobs)
const SYSTEM_ACTOR = Object.freeze({ actor: null, role: 'SYSTEM', actorLabel: 'SYSTEM (simulation)' });

function actorFromReq(req) {
  return req.user ? { actor: req.user.id, role: req.user.role, actorLabel: null } : SYSTEM_ACTOR;
}

// Writes one append-only audit record.
//  - Without a session: a logging failure is printed but never breaks the request.
//  - With a MongoDB session (inside a transaction): the record is part of the transaction.
//    If it cannot be written, the whole transaction rolls back, so no change goes unrecorded.
async function logAudit({ actor = null, role = null, actorLabel = null, action, entity, entityId = null, before = null, after = null, meta = null, isSimulated = false, session = null }) {
  const doc = {
    actor, role, actorLabel, action, entity,
    entityId: entityId ? String(entityId) : null,
    before, after, meta, isSimulated,
  };
  if (session) {
    await AuditLog.create([doc], { session });
    return;
  }
  try {
    await AuditLog.create(doc);
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

// Same as logAudit, but computes the before/after diff from two full objects.
// Services use this for cascades (arrival -> bay decrement, critical vitals -> blood holds).
async function logChange({ before, after, actorInfo = SYSTEM_ACTOR, ...rest }) {
  const diff = diffObjects(before, after);
  return logAudit({ ...actorInfo, ...rest, before: diff.before, after: diff.after });
}

module.exports = { logAudit, logChange, actorFromReq, SYSTEM_ACTOR };
