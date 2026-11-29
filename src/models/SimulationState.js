const mongoose = require('mongoose');

// Singleton document (key = 'main') that remembers the simulation status and the
// hospital values captured at start, so reset can restore them.
const simulationStateSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    status: { type: String, enum: ['IDLE', 'RUNNING', 'PAUSED'], default: 'IDLE' },
    speedMultiplier: { type: Number, enum: [1, 2, 5], default: 1 },
    scenarioType: { type: String, default: 'HIGHWAY_TRAUMA' },
    tick: { type: Number, default: 0 },
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
    hospitalSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    ambulanceSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    startedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('SimulationState', simulationStateSchema);
