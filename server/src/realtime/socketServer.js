/**
 * FILE: src/realtime/socketServer.js
 * WHAT IT DOES:
 *   Creates the Socket.io server, authenticates each connection with the access token, joins the
 *   user to the rooms their role may see, and disconnects when the token expires.
 * USES:      config/env.js, constants.js, realtime/bridge.js, utils/revocation.js, utils/tokens.js
 * USED BY:   realtime/index.js
 */
const { Server } = require('socket.io');
const env = require('../config/env');
const { verifyAccessToken } = require('../utils/tokens');
const { ROLES } = require('../constants');
const { rooms } = require('./bridge');
const revocation = require('../utils/revocation');

// Which rooms a user may join. Facility isolation (FR-2) is enforced here: a hospital user
// can only ever be in their own hospital's room, and the server decides, never the client.
function roomsFor(user) {
  switch (user.role) {
    case ROLES.DISPATCHER:
    case ROLES.ADMIN:
      return [rooms.ops];
    case ROLES.HOSPITAL_STAFF:
      return user.hospitalId ? [rooms.hospital(user.hospitalId)] : [];
    case ROLES.PARAMEDIC:
      return user.ambulanceId ? [rooms.ambulance(user.ambulanceId)] : [];
    default:
      return [];
  }
}

function initSocketServer(httpServer) {
  const io = new Server(httpServer, { cors: { origin: env.CLIENT_ORIGIN, credentials: true } });

  // Same access token as the REST API: io(url, { auth: { token } }).
  // Tools that cannot send an auth payload (Postman, curl-like clients) may use the header
  // "Authorization: Bearer <token>" instead. Browsers cannot set headers on a WebSocket, so the web client uses `auth`.
  io.use((socket, next) => {
    const header = socket.handshake.headers && socket.handshake.headers.authorization;
    const bearer = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    const token = (socket.handshake.auth && socket.handshake.auth.token) || bearer;
    if (!token) return next(new Error('Unauthorized: missing token'));
    try {
      const p = verifyAccessToken(token);
      if (revocation.isRevoked(p.sub, p.iat)) return next(new Error('Unauthorized: session ended'));
      socket.data.user = { id: p.sub, role: p.role, hospitalId: p.hospitalId || null, ambulanceId: p.ambulanceId || null };
      socket.data.exp = p.exp;
      next();
    } catch (err) {
      next(new Error(err.name === 'TokenExpiredError' ? 'Unauthorized: token expired' : 'Unauthorized: invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const { user, exp } = socket.data;
    for (const room of roomsFor(user)) socket.join(room);
    socket.join(rooms.user(user.id));   // lets the server disconnect this user's sockets (account deactivated)

    // A socket must not outlive its access token (the account could be deactivated meanwhile).
    // At expiry the server says so and disconnects; the client refreshes its token, reconnects,
    // then calls GET /api/dashboard/state to catch up on anything it missed (FR-8).
    const msLeft = Math.max(0, exp * 1000 - Date.now());
    const timer = setTimeout(() => {
      socket.emit('token_expired');
      socket.disconnect(true);
    }, msLeft);
    socket.on('disconnect', () => clearTimeout(timer));

    socket.emit('ready', { role: user.role, rooms: roomsFor(user) });
  });

  return io;
}

module.exports = { initSocketServer, roomsFor };
