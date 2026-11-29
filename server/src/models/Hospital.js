/**
 * FILE: src/models/Hospital.js
 * WHAT IT DOES:
 *   Hospital with location, total and available trauma bays / ICU beds / ventilators, and an
 *   optional manual status override. Status itself is calculated in hospitalService.
 * USES:      constants.js, models/geoPoint.js
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');
const geoPoint = require('./geoPoint');
const { HOSPITAL_STATUS } = require('../constants');

const hospitalSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    address: { type: String, trim: true },
    location: geoPoint(),

    totalTraumaBays: { type: Number, required: true, min: 0 },
    availableTraumaBays: { type: Number, required: true, min: 0 },
    totalIcuBeds: { type: Number, default: 0, min: 0 },
    availableIcuBeds: { type: Number, default: 0, min: 0 },
    totalVentilators: { type: Number, default: 0, min: 0 },
    availableVentilators: { type: Number, default: 0, min: 0 },

    // The public status (NORMAL / BUSY / DIVERT) is NOT stored: it is derived from the bay counts
    // (see services/hospitalService.js) so it can never be out of date.
    // Manual override pins the status until cleared (null = automatic)
    statusOverride: { type: String, enum: [...Object.values(HOSPITAL_STATUS), null], default: null },

    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

hospitalSchema.index({ location: '2dsphere' });

// Bays can never exceed the total or go negative
hospitalSchema.pre('validate', function () {
  if (this.availableTraumaBays > this.totalTraumaBays) {
    throw new Error('availableTraumaBays cannot exceed totalTraumaBays');
  }
  if (this.availableIcuBeds > this.totalIcuBeds) {
    throw new Error('availableIcuBeds cannot exceed totalIcuBeds');
  }
  if (this.availableVentilators > this.totalVentilators) {
    throw new Error('availableVentilators cannot exceed totalVentilators');
  }
});

module.exports = mongoose.model('Hospital', hospitalSchema);
