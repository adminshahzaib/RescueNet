/**
 * FILE: src/services/authService.js
 * WHAT IT DOES:
 *   Login, refresh-token rotation (with reuse detection) and logout. Checks passwords with bcrypt,
 *   issues tokens and audits successful and failed logins.
 * USES:      config/env.js, models/index.js, services/auditService.js, utils/errors.js, utils/tokens.js
 * USED BY:   routes/auth.routes.js
 */
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { User, RefreshToken } = require('../models');
const { signAccessToken, generateRefreshToken, hashToken } = require('../utils/tokens');
const { unauthorized } = require('../utils/errors');
const { logAudit } = require('./auditService');

// Compared against when the email is unknown, so "unknown user" and "wrong password"
// take about the same time and cannot be told apart by timing.
const DUMMY_HASH = bcrypt.hashSync('rescuenet-dummy-password', 10);

// A client may fire two refresh calls at once (e.g. two tabs). Reusing a just-rotated token
// inside this window is rejected quietly instead of being treated as theft.
const REUSE_GRACE_MS = 10 * 1000;

const refreshExpiry = () => new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    hospital: user.hospital ? String(user.hospital) : null,
    ambulance: user.ambulance ? String(user.ambulance) : null,
  };
}

async function issueTokens(user) {
  const refreshToken = generateRefreshToken();
  const tokenHash = hashToken(refreshToken);
  const expiresAt = refreshExpiry();
  await RefreshToken.create({ user: user._id, tokenHash, expiresAt });
  return { accessToken: signAccessToken(user), refreshToken, tokenHash, expiresAt };
}

async function login({ email, password, ip }) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

  if (!user || !passwordOk || !user.isActive) {
    await logAudit({
      actor: user ? user._id : null,
      role: user ? user.role : null,
      actorLabel: email,
      action: 'LOGIN_FAILED',
      entity: 'Auth',
      meta: { ip, reason: !user ? 'unknown_user' : !user.isActive ? 'inactive' : 'bad_password' },
    });
    throw unauthorized('Invalid email or password'); // same message for every failure
  }

  const tokens = await issueTokens(user);
  await logAudit({ actor: user._id, role: user.role, action: 'LOGIN_SUCCESS', entity: 'Auth', entityId: user._id, meta: { ip } });
  return { user: publicUser(user), ...tokens };
}

async function refresh({ refreshToken, ip }) {
  if (!refreshToken) throw unauthorized('Missing refresh token');
  const tokenHash = hashToken(refreshToken);
  const now = new Date();

  // Atomic "claim": only one concurrent request can revoke a still-valid token
  const old = await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { revokedAt: now }
  );

  if (!old) {
    // Was it a token that was already used? Then someone may have stolen it.
    const existing = await RefreshToken.findOne({ tokenHash });
    if (existing && existing.revokedAt && now - existing.revokedAt > REUSE_GRACE_MS) {
      await RefreshToken.updateMany({ user: existing.user, revokedAt: null }, { revokedAt: now });
      await logAudit({ actor: existing.user, action: 'REFRESH_TOKEN_REUSE_DETECTED', entity: 'Auth', entityId: existing.user, meta: { ip } });
    }
    throw unauthorized('Invalid or expired refresh token');
  }

  const user = await User.findById(old.user);
  if (!user || !user.isActive) throw unauthorized('Account is not active');

  const tokens = await issueTokens(user); // rotation: a brand-new refresh token every time
  await RefreshToken.updateOne({ _id: old._id }, { replacedBy: tokens.tokenHash });
  return { user: publicUser(user), ...tokens };
}

async function logout({ refreshToken, ip }) {
  if (!refreshToken) return;
  const tokenHash = hashToken(refreshToken);
  const record = await RefreshToken.findOneAndUpdate({ tokenHash, revokedAt: null }, { revokedAt: new Date() });
  if (record) {
    const user = await User.findById(record.user);
    await logAudit({ actor: record.user, role: user ? user.role : null, action: 'LOGOUT', entity: 'Auth', entityId: record.user, meta: { ip } });
  }
}

module.exports = { login, refresh, logout, publicUser };
