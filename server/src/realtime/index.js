/**
 * FILE: src/realtime/index.js
 * WHAT IT DOES:
 *   Starts the real-time layer (socket server + event bridge) and rebuilds the routing table from
 *   the active incidents after a restart.
 * USES:      constants.js, realtime/bridge.js, realtime/routing.js, realtime/socketServer.js, services/incidentService.js, utils/events.js
 * USED BY:   server.js
 */
const bus = require('../utils/events');
const { ROLES } = require('../constants');
const { initSocketServer } = require('./socketServer');
const { attachEventBridge } = require('./bridge');
const routing = require('./routing');

// Starts Socket.io on the HTTP server and connects it to the service events.
async function startRealtime(httpServer) {
  const io = initSocketServer(httpServer);
  attachEventBridge(io, bus);

  // After a restart, rebuild "which ambulance is heading to which hospital" from the active incidents
  try {
    const { listIncidents } = require('../services/incidentService');
    const active = await listIncidents({ role: ROLES.ADMIN }, { active: 'true', limit: 200 });
    active.forEach((incident) => routing.update(incident));
  } catch (err) {
    console.error('Could not rebuild routing table:', err.message);
  }
  return io;
}

module.exports = { startRealtime };
