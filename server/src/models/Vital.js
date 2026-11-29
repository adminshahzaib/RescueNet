/**
 * FILE: src/models/Vital.js
 * WHAT IT DOES:
 *   One vital-signs reading (BP, heart rate, SpO2, optional blood group) for an incident, with the
 *   isCritical flag.
 * USES:      constants.js
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');
const { PATIENT_BLOOD_GROUPS } = require('../constants');

const vitalSchema = new mongoose.Schema(
  {
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true, index: true },
    systolic: { type: Number, required: true, min: 0, max: 300 },
    diastolic: { type: Number, required: true, min: 0, max: 200 },
    heartRate: { type: Number, required: true, min: 0, max: 300 },
    spo2: { type: Number, required: true, min: 0, max: 100 },
    bloodGroup: { type: String, enum: PATIENT_BLOOD_GROUPS, default: 'UNKNOWN' },
    notes: { type: String, trim: true, maxlength: 2000 },
    isCritical: { type: Boolean, default: false },
    manualCriticalAlert: { type: Boolean, default: false }, // one-tap "Critical Deterioration" button
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    recordedAt: { type: Date, default: Date.now },
    isSimulated: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

vitalSchema.index({ incident: 1, recordedAt: -1 });

module.exports = mongoose.model('Vital', vitalSchema);
