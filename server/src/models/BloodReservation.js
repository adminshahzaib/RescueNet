/**
 * FILE: src/models/BloodReservation.js
 * WHAT IT DOES:
 *   The blood hold for one incident at one hospital: state (PENDING/CONFIRMED/...), the reserved
 *   units and the 30-minute expiry time.
 * USES:      constants.js
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');
const { RESERVATION_STATE } = require('../constants');

// History of every hold (including outcomes that return the unit to AVAILABLE)
const reservationSchema = new mongoose.Schema(
  {
    unit: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodUnit', required: true },
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true, index: true },
    hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, index: true },
    bloodGroup: { type: String, required: true },
    state: { type: String, enum: Object.values(RESERVATION_STATE), default: RESERVATION_STATE.PENDING },
    expiresAt: { type: Date, required: true },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isSimulated: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

reservationSchema.index({ state: 1, expiresAt: 1 });

module.exports = mongoose.model('BloodReservation', reservationSchema);
