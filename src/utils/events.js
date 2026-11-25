const { EventEmitter } = require('node:events');

// Internal event bus. Services emit domain events here after a change succeeds; the Socket.io
// layer (Step 6) subscribes and broadcasts them to the right rooms. This keeps the business
// logic free of any WebSocket code, and lets the simulation engine reuse the same services.
//
// Events emitted so far:
//   'hospital:updated'   -> serialized hospital (capacity or status override changed)
//   'ambulance:location' -> serialized ambulance (new GPS position)
module.exports = new EventEmitter();
