/**
 * FILE: src/utils/revocation.js
 * WHAT IT DOES:
 *   In-memory list of users whose sessions were ended (deactivation, role change, password reset).
 *   Lets the API reject their still-valid tokens immediately without a database call.
 * USES:      (only external packages)
 * USED BY:   middleware/auth.js, realtime/socketServer.js, services/adminUserService.js
 */
// Access tokens are stateless and live up to 15 minutes. When an admin deactivates a user or changes
// the role, the old token must stop working at once, so we remember "tokens issued up to this second
// are void" per user. (In memory: right for one server instance. Several instances would need a shared
// store such as Redis. After a restart the entry is gone, but the refresh tokens are revoked in the
// database and the account is checked at login/refresh, so the remaining window is the token's lifetime.)
const revokedAt = new Map(); // userId -> unix seconds
const KEEP_SECONDS = 24 * 60 * 60;

function revoke(userId) {
  const now = Math.floor(Date.now() / 1000);
  revokedAt.set(String(userId), now);
  for (const [id, t] of revokedAt) if (now - t > KEEP_SECONDS) revokedAt.delete(id);
}

// iat = "issued at" of the access token (unix seconds)
const isRevoked = (userId, iat) => {
  const t = revokedAt.get(String(userId));
  return t !== undefined && iat <= t;
};

const clear = () => revokedAt.clear();

module.exports = { revoke, isRevoked, clear };
