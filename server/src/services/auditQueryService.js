/**
 * FILE: src/services/auditQueryService.js
 * WHAT IT DOES:
 *   Read side of the audit log for admins: filtered, paged search, single record, and the filter
 *   lists (facets) for UI dropdowns. Adds the actor name and e-mail to each row.
 * USES:      models/index.js, utils/errors.js
 * USED BY:   routes/admin.routes.js
 */
const { AuditLog, User } = require('../models');
const { notFound } = require('../utils/errors');

function buildFilter(q) {
  const f = {};
  for (const k of ['action', 'entity', 'entityId', 'actor', 'role']) if (q[k]) f[k] = q[k];
  if (q.isSimulated !== undefined) f.isSimulated = q.isSimulated;
  if (q.from || q.to) {
    f.createdAt = {};
    if (q.from) f.createdAt.$gte = q.from;
    if (q.to) f.createdAt.$lte = q.to;
  }
  return f;
}

// Adds the actor's name and email to each record (one query for all of them)
async function withActors(rows) {
  const ids = [...new Set(rows.map((r) => r.actor && String(r.actor)).filter(Boolean))];
  const users = ids.length ? await User.find({ _id: { $in: ids } }) : [];
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return rows.map((r) => {
    const u = r.actor ? byId.get(String(r.actor)) : null;
    return {
      id: String(r._id),
      at: r.createdAt,
      actor: r.actor ? { id: String(r.actor), name: u ? u.name : null, email: u ? u.email : null } : null,
      actorLabel: r.actorLabel || null,
      role: r.role || null,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId || null,
      before: r.before ?? null,
      after: r.after ?? null,
      meta: r.meta ?? null,
      isSimulated: !!r.isSimulated,
    };
  });
}

// Newest first. Read-only: the audit log can only be read and appended to.
async function queryAudit(q) {
  const filter = buildFilter(q);
  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit),
    AuditLog.countDocuments(filter),
  ]);
  return { items: await withActors(rows), total, page: q.page, limit: q.limit };
}

async function getAuditEntry(id) {
  const row = (await AuditLog.find({ _id: id }).limit(1))[0];
  if (!row) throw notFound('Audit record not found');
  return (await withActors([row]))[0];
}

// For the filter drop-downs
async function facets() {
  const [actions, entities] = await Promise.all([AuditLog.distinct('action'), AuditLog.distinct('entity')]);
  return { actions: actions.sort(), entities: entities.sort() };
}

module.exports = { queryAudit, getAuditEntry, facets };
