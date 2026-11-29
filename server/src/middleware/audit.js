/**
 * FILE: src/middleware/audit.js
 * WHAT IT DOES:
 *   Route middleware that writes an audit record (who, what, before/after) when a modifying request
 *   succeeds, before the response is sent. Used by routes that do not write their own audit entry
 *   inside a transaction.
 * USES:      services/auditService.js, utils/diff.js
 * USED BY:   routes/admin.routes.js, routes/hospital.routes.js
 */
const { diffObjects, prepare } = require('../utils/diff');
const { logAudit, actorFromReq } = require('../services/auditService');

const MODIFYING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Usage (place it AFTER authenticate / permission / validation, right before the handler):
//
//   router.patch('/:id/beds',
//     authenticate, requirePermission('hospital:update-capacity'), requireOwnHospital('id'),
//     audit({
//       action: 'HOSPITAL_CAPACITY_UPDATED',
//       entity: 'Hospital',
//       getBefore: (req) => Hospital.findById(req.params.id).lean(),   // optional (updates / deletes)
//     }),
//     handler);                                       // handler sets res.locals.auditAfter = updatedDoc
//
// A record is written only when the request SUCCEEDS (2xx), and it is written BEFORE the
// response is sent, so a client never sees "success" for a change that has no audit entry.
function audit({ action, entity, getBefore, entityId }) {
  return async (req, res, next) => {
    if (!MODIFYING.has(req.method)) return next();

    try {
      // Snapshot now: the handler may modify the same object afterwards
      if (getBefore) res.locals.auditBefore = prepare(await getBefore(req));
    } catch (err) {
      return next(err);
    }

    let done = false;
    const writeRecord = async () => {
      if (done) return;
      done = true;
      if (res.statusCode < 200 || res.statusCode >= 300) return; // failed requests change nothing
      try {
        const afterRaw = res.locals.auditAfter !== undefined ? res.locals.auditAfter : res.locals.auditResponse;
        const { before, after } = diffObjects(res.locals.auditBefore ?? null, afterRaw ?? null);
        const idOf = (o) => (o && (o._id || o.id)) || null;
        const id =
          (entityId && entityId(req, res)) ||
          req.params.id ||
          idOf(afterRaw) ||
          idOf(res.locals.auditBefore) ||
          idOf(res.locals.auditResponse);
        await logAudit({
          ...actorFromReq(req),
          action,
          entity,
          entityId: id,
          before,
          after,
          meta: { method: req.method, path: req.originalUrl, status: res.statusCode, ip: req.ip },
        });
      } catch (err) {
        console.error('Audit middleware failed:', err.message); // never break the response
      }
    };

    // Hold the response until the audit record is written
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      res.locals.auditResponse = body;
      writeRecord().finally(() => originalJson(body));
      return res;
    };
    const originalEnd = res.end.bind(res);
    res.end = (...args) => {
      if (done) return originalEnd(...args); // already audited (called from res.json)
      writeRecord().finally(() => originalEnd(...args));
      return res;
    };

    next();
  };
}

module.exports = { audit };
