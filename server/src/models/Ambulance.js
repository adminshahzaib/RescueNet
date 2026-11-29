/**
 * FILE: src/models/Ambulance.js
 * WHAT IT DOES:
 *   Ambulance with call sign, status, GPS location, base location and the incident it is currently
 *   serving.
 * USES:      constants.js, models/geoPoint.js
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');
const geoPoint = require('./geoPoint');
const { AMBULANCE_STATUS } = require('../constants');

const ambulanceSchema = new mongoose.Schema(
  {
    callSign: { type: String, required: true, unique: true, trim: true, uppercase: true },
    baseLocation: geoPoint(),
    currentLocation: geoPoint(),
    status: { type: String, enum: Object.values(AMBULANCE_STATUS), default: AMBULANCE_STATUS.AVAILABLE },
    currentIncident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
    lastLocationAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

ambulanceSchema.index({ currentLocation: '2dsphere' });
ambulanceSchema.index({ status: 1 });

module.exports = mongoose.model('Ambulance', ambulanceSchema);
