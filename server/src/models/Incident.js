/**
 * FILE: src/models/Incident.js
 * WHAT IT DOES:
 *   An emergency case: type, severity, scene location, assigned ambulance and hospital, status,
 *   status history, override/cancel reasons and timestamps. The isSimulated flag marks demo data.
 * USES:      constants.js, models/geoPoint.js
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');
const geoPoint = require('./geoPoint');
const { INCIDENT_STATUS, SEVERITY } = require('../constants');

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: Object.values(INCIDENT_STATUS), required: true },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // null = system/simulation
  },
  { _id: false }
);

const incidentSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, trim: true }, // e.g. Highway Trauma, Cardiac Arrest
    severity: { type: String, enum: Object.values(SEVERITY), required: true },
    description: { type: String, trim: true },
    location: geoPoint(),
    locationLabel: { type: String, trim: true },

    status: { type: String, enum: Object.values(INCIDENT_STATUS), default: INCIDENT_STATUS.OPEN, index: true },
    statusHistory: { type: [statusHistorySchema], default: [] },

    ambulance: { type: mongoose.Schema.Types.ObjectId, ref: 'Ambulance', default: null },
    hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', default: null },

    // Dispatcher chose a DIVERT hospital: reason is mandatory and audited
    divertOverridden: { type: Boolean, default: false },
    overrideReason: { type: String, trim: true, default: null },

    // Set when the blood-hold cascade has fired (once per incident)
    bloodHoldPlaced: { type: Boolean, default: false },
    bayConsumed: { type: Boolean, default: false }, // trauma bay decremented at ARRIVED_AT_ER

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    dispatchedAt: Date,
    arrivedAt: Date,
    closedAt: Date,
    cancelledAt: Date,
    cancelReason: { type: String, trim: true, default: null },

    isSimulated: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

incidentSchema.index({ ambulance: 1, status: 1 });
incidentSchema.index({ hospital: 1, status: 1 });

incidentSchema.pre('validate', function () {
  if (this.divertOverridden && !this.overrideReason) {
    throw new Error('overrideReason is required when divertOverridden is true');
  }
});

module.exports = mongoose.model('Incident', incidentSchema);
