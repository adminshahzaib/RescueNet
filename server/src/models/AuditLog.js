/**
 * FILE: src/models/AuditLog.js
 * WHAT IT DOES:
 *   Append-only audit trail. The model itself rejects updates and deletes so records cannot be
 *   changed after they are written.
 * USES:      (only external packages)
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');

// Append-only: the schema hooks below block every update and delete made through Mongoose.
// (Atlas free-tier clusters cannot define custom roles, so this is app-level enforcement.)
const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorLabel: { type: String, default: null },  // e.g. "SYSTEM (simulation)" when no user
    role: { type: String, default: null },
    action: { type: String, required: true },     // e.g. INCIDENT_CREATED, LOGIN_FAILED
    entity: { type: String, required: true },     // e.g. Incident, Hospital, BloodUnit, Auth
    entityId: { type: String, default: null },
    before: { type: mongoose.Schema.Types.Mixed, default: null },
    after: { type: mongoose.Schema.Types.Mixed, default: null },
    meta: { type: mongoose.Schema.Types.Mixed, default: null }, // ip, request path, override reason...
    isSimulated: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ entity: 1, entityId: 1 });
auditLogSchema.index({ actor: 1 });

const IMMUTABLE_MSG = 'AuditLog is append-only: updates and deletes are not allowed';

// Block saving an existing document (i.e. modifying it)
auditLogSchema.pre('save', function () {
  if (!this.isNew) throw new Error(IMMUTABLE_MSG);
});

// Block all query-based updates and deletes
const blocked = [
  'updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne',
  'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndRemove',
];
for (const op of blocked) {
  auditLogSchema.pre(op, function () {
    throw new Error(IMMUTABLE_MSG);
  });
}
auditLogSchema.pre('deleteOne', { document: true, query: false }, function () {
  throw new Error(IMMUTABLE_MSG);
});

module.exports = mongoose.model('AuditLog', auditLogSchema);
