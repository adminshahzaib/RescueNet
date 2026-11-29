/**
 * FILE: src/services/adminUserService.js
 * WHAT IT DOES:
 *   Admin user management: list/search, create, update (role, bindings, active flag), reset
 *   password. Enforces the rules (no self-demotion, last admin protected) and revokes the user's
 *   sessions when needed.
 * USES:      constants.js, models/index.js, utils/errors.js, utils/events.js, utils/revocation.js
 * USED BY:   routes/admin.routes.js
 */
const bcrypt = require('bcryptjs');
const { User, RefreshToken, Hospital, Ambulance } = require('../models');
const { ROLES } = require('../constants');
const { notFound, conflict, unprocessable } = require('../utils/errors');
const events = require('../utils/events');
const revocation = require('../utils/revocation');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function serializeUser(u) {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    hospitalId: u.hospital ? String(u.hospital) : null,
    ambulanceId: u.ambulance ? String(u.ambulance) : null,
    isActive: u.isActive !== false,
    createdAt: u.createdAt || null,
  };
}

// The role decides which facility a user belongs to: staff -> one hospital, paramedic -> one ambulance,
// dispatcher / admin -> neither. Checked here so the API gives a clear 422 instead of a model error.
async function validateBinding(role, hospitalId, ambulanceId) {
  const details = [];
  const need = (field, ok, msg) => { if (!ok) details.push({ field, message: msg }); };
  need('hospitalId', role === ROLES.HOSPITAL_STAFF ? !!hospitalId : !hospitalId,
    role === ROLES.HOSPITAL_STAFF ? 'hospitalId is required for HOSPITAL_STAFF' : `hospitalId is not allowed for ${role}`);
  need('ambulanceId', role === ROLES.PARAMEDIC ? !!ambulanceId : !ambulanceId,
    role === ROLES.PARAMEDIC ? 'ambulanceId is required for AMBULANCE_PARAMEDIC' : `ambulanceId is not allowed for ${role}`);
  if (!details.length && hospitalId) {
    const h = await Hospital.findById(hospitalId);
    need('hospitalId', h && h.isActive, 'Hospital not found or inactive');
  }
  if (!details.length && ambulanceId) {
    const a = await Ambulance.findById(ambulanceId);
    need('ambulanceId', a && a.isActive, 'Ambulance not found or inactive');
  }
  if (details.length) throw unprocessable('Invalid role assignment', details);
}

// Ends every session of a user: refresh tokens revoked, live access tokens refused, sockets closed
async function revokeSessions(userId) {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  revocation.revoke(userId);
  events.emit('user:revoked', { userId: String(userId) });
}

async function listUsers({ role, isActive, q, page, limit }) {
  const filter = {};
  if (role) filter.role = role;
  if (isActive !== undefined) filter.isActive = isActive;
  if (q) {
    const rx = escapeRegex(q);
    filter.$or = [{ name: { $regex: rx, $options: 'i' } }, { email: { $regex: rx, $options: 'i' } }];
  }
  const [rows, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
  ]);
  return { items: rows.map(serializeUser), total, page, limit };
}

async function getUser(id) {
  const u = await User.findById(id);
  if (!u) throw notFound('User not found');
  return u;
}

async function getAuditView(id) {
  const u = await User.findById(id);
  return u ? serializeUser(u) : null;
}

async function createUser({ name, email, password, role, hospitalId = null, ambulanceId = null }) {
  const address = email.toLowerCase();
  await validateBinding(role, hospitalId, ambulanceId);
  if (await User.findOne({ email: address })) throw conflict('A user with this email already exists');
  const passwordHash = await bcrypt.hash(password, 10);
  try {
    const user = await User.create({ name, email: address, passwordHash, role, hospital: hospitalId, ambulance: ambulanceId, isActive: true });
    return user;
  } catch (err) {
    if (err && err.code === 11000) throw conflict('A user with this email already exists'); // two requests at once
    throw err;
  }
}

const activeAdminsExcept = (id) => User.countDocuments({ role: ROLES.ADMIN, isActive: true, _id: { $ne: id } });

async function updateUser(actorId, id, patch) {
  const user = await getUser(id);
  const role = patch.role !== undefined ? patch.role : user.role;
  const roleChanged = role !== user.role;
  const isActive = patch.isActive !== undefined ? patch.isActive : user.isActive !== false;

  if (String(actorId) === String(id) && (roleChanged || isActive === false)) {
    throw conflict('You cannot change your own role or deactivate your own account');
  }

  // When the role changes the old facility no longer applies: take the binding from the request only
  const hospitalId = 'hospitalId' in patch ? patch.hospitalId : (roleChanged ? null : (user.hospital ? String(user.hospital) : null));
  const ambulanceId = 'ambulanceId' in patch ? patch.ambulanceId : (roleChanged ? null : (user.ambulance ? String(user.ambulance) : null));
  await validateBinding(role, hospitalId, ambulanceId);

  const losesAdmin = user.role === ROLES.ADMIN && user.isActive !== false && (roleChanged || isActive === false);
  if (losesAdmin && (await activeAdminsExcept(id)) === 0) throw conflict('At least one active administrator must remain');

  const set = { role, isActive, hospital: hospitalId, ambulance: ambulanceId };
  if (patch.name !== undefined) set.name = patch.name;
  const updated = await User.findOneAndUpdate({ _id: id }, { $set: set }, { new: true });
  if (!updated) throw notFound('User not found');

  // Two admins removing each other at the same moment: undo the second one
  if (losesAdmin && (await User.countDocuments({ role: ROLES.ADMIN, isActive: true })) === 0) {
    await User.findOneAndUpdate({ _id: id }, { $set: { role: user.role, isActive: user.isActive } }, { new: true });
    throw conflict('At least one active administrator must remain');
  }

  const sessionChanged = roleChanged || isActive === false || hospitalId !== (user.hospital ? String(user.hospital) : null)
    || ambulanceId !== (user.ambulance ? String(user.ambulance) : null);
  if (sessionChanged) await revokeSessions(id);
  return updated;
}

async function resetPassword(id, password) {
  await getUser(id);
  const passwordHash = await bcrypt.hash(password, 10);
  await User.findOneAndUpdate({ _id: id }, { $set: { passwordHash } }, { new: true });
  await revokeSessions(id); // everyone signed in with the old password is signed out
}

module.exports = { serializeUser, listUsers, getUser, getAuditView, createUser, updateUser, resetPassword, revokeSessions };
