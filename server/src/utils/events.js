/**
 * FILE: src/utils/events.js
 * WHAT IT DOES:
 *   Internal event bus. Services announce "something changed" here AFTER the database commit;
 *   realtime/bridge.js listens and forwards to Socket.io. Keeps business code free of WebSocket
 *   code.
 * USES:      (only external packages)
 * USED BY:   realtime/index.js, services/adminUserService.js, services/ambulanceService.js, services/bloodService.js, services/fleetService.js, services/hospitalService.js, services/incidentService.js, services/simulationService.js, services/vitalsService.js
 */
const { EventEmitter } = require('node:events');

// Internal event bus. Services emit domain events here after a change succeeds; the Socket.io
// layer (Step 6) subscribes and broadcasts them to the right rooms. This keeps the business
// logic free of any WebSocket code, and lets the simulation engine reuse the same services.
//
// Events emitted so far:
//   'hospital:updated'   -> serialized hospital (capacity or status override changed)
//   'ambulance:location' -> serialized ambulance (new GPS position)
//   'ambulance:updated'  -> serialized ambulance (status / assignment changed)
//   'incident:updated'   -> serialized incident (created, dispatched, any state change)
//   'vitals:recorded'    -> { incidentId, hospitalId, vital }
//   'clinical:alert'     -> critical deterioration alert (+ blood hold result) for the receiving hospital
//   'blood:updated'      -> { hospitalId, incidentId?, change } (hold placed / confirmed / released / expired, stock added)
//   'simulation:updated' -> simulation status (running / paused / progress)
//   'simulation:removed' -> { incidentId, ambulanceId, hospitalId } (reset deleted a demo incident)
//   'user:revoked'       -> { userId } (account deactivated / role changed: close its sockets)
module.exports = new EventEmitter();
