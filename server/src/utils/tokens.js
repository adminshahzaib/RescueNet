/**
 * FILE: src/utils/tokens.js
 * WHAT IT DOES:
 *   Creates and verifies the 15-minute JWT access token, and generates/hashes the random refresh
 *   token (only the SHA-256 hash is stored).
 * USES:      config/env.js
 * USED BY:   middleware/auth.js, realtime/socketServer.js, services/authService.js
 */
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const env = require('../config/env');

// Access token: short-lived, carries what the API needs to authorize a request
function signAccessToken(user) {
  return jwt.sign(
    {
      role: user.role,
      hospitalId: user.hospital ? String(user.hospital) : null,
      ambulanceId: user.ambulance ? String(user.ambulance) : null,
    },
    env.JWT_ACCESS_SECRET,
    { subject: String(user._id), expiresIn: env.ACCESS_TOKEN_TTL, algorithm: 'HS256' }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
}

// Refresh token: random opaque string. Only its SHA-256 hash is stored in the database,
// so a database leak does not give an attacker usable tokens.
function generateRefreshToken() {
  return crypto.randomBytes(48).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = { signAccessToken, verifyAccessToken, generateRefreshToken, hashToken };
