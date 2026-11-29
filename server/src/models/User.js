/**
 * FILE: src/models/User.js
 * WHAT IT DOES:
 *   User account: name, unique e-mail, bcrypt password hash, role, and the hospital/ambulance the
 *   user is bound to (for staff and paramedics).
 * USES:      constants.js
 * USED BY:   models/index.js
 */
const mongoose = require('mongoose');
const { ROLES } = require('../constants');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(ROLES), required: true },
    hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', default: null },
    ambulance: { type: mongoose.Schema.Types.ObjectId, ref: 'Ambulance', default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// A hospital staff user needs a hospital; a paramedic needs an ambulance
userSchema.pre('validate', function () {
  if (this.role === ROLES.HOSPITAL_STAFF && !this.hospital) {
    throw new Error('hospital is required for HOSPITAL_STAFF');
  }
  if (this.role === ROLES.PARAMEDIC && !this.ambulance) {
    throw new Error('ambulance is required for AMBULANCE_PARAMEDIC');
  }
});

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
