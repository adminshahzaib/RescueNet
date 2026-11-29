/**
 * FILE: src/models/BloodUnit.js
 * WHAT IT DOES:
 *   One bag of blood in a hospital: blood group, expiry date and state (AVAILABLE, PENDING hold,
 *   CONFIRMED hold, USED).
 * USES:      constants.js
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');
const { BLOOD_GROUPS, BLOOD_UNIT_STATUS } = require('../constants');

// One document per physical blood bag. Stock counts are derived by counting units.
const bloodUnitSchema = new mongoose.Schema(
  {
    hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true },
    bloodGroup: { type: String, enum: BLOOD_GROUPS, required: true },
    expiryDate: { type: Date, required: true }, // bag expiry (not the hold expiry)
    status: { type: String, enum: Object.values(BLOOD_UNIT_STATUS), default: BLOOD_UNIT_STATUS.AVAILABLE },

    // Filled while a unit is held / confirmed / used
    incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
    holdExpiresAt: { type: Date, default: null }, // PENDING hold expires 30 minutes after placement

    isSimulated: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Fast lookups for "available units of group X at hospital Y, earliest expiry first"
bloodUnitSchema.index({ hospital: 1, bloodGroup: 1, status: 1, expiryDate: 1 });
// Fast scan for expired holds
bloodUnitSchema.index({ status: 1, holdExpiresAt: 1 });
bloodUnitSchema.index({ incident: 1 });

module.exports = mongoose.model('BloodUnit', bloodUnitSchema);
