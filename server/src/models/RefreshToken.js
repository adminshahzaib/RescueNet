/**
 * FILE: src/models/RefreshToken.js
 * WHAT IT DOES:
 *   Stores hashed refresh tokens (never the raw token) with a family id, expiry and revoked flag,
 *   enabling rotation and reuse detection.
 * USES:      (only external packages)
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');

const refreshTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true }, // SHA-256 of the token, never the token
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedBy: { type: String, default: null }, // hash of the rotated token (reuse detection)
  },
  { timestamps: true }
);

// Mongo removes expired documents automatically
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RefreshToken', refreshTokenSchema);
