/**
 * FILE: src/models/SimulationState.js
 * WHAT IT DOES:
 *   Single document that stores the simulation engine state (status, speed, tick, incident id,
 *   snapshot to restore on reset) so it survives a restart.
 * USES:      (only external packages)
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');

// Singleton document (key = 'main') that remembers the simulation status and the
// hospital values captured at start, so reset can restore them.
const simulationStateSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    status: { type: String, enum: ['IDLE', 'RUNNING', 'PAUSED', 'COMPLETED'], default: 'IDLE' },
    speedMultiplier: { type: Number, enum: [1, 2, 5], default: 1 },
    scenarioType: { type: String, default: 'HIGHWAY_TRAUMA' },
    tick: { type: Number, default: 0 },
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
    hospitalSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    ambulanceSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    autoComplete: { type: Boolean, default: false }, // also perform the hospital handover at the end
    fired: { type: [String], default: [] },          // scenario steps already executed (no step runs twice)
    crashTriggered: { type: Boolean, default: false },
    lastError: { type: String, default: null },
    startedAt: Date,
    completedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('SimulationState', simulationStateSchema);
