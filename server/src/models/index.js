/**
 * FILE: src/models/index.js
 * WHAT IT DOES:
 *   Convenience export of all Mongoose models so other files can write: const { Incident, Hospital
 *   } = require("../models").
 * USES:      models/Ambulance.js, models/AuditLog.js, models/BloodReservation.js, models/BloodUnit.js, models/Hospital.js, models/Incident.js, models/RefreshToken.js, models/SimulationState.js, models/User.js, models/Vital.js
 * USED BY:   routes/auth.routes.js, seed/seed.js, services/adminUserService.js, services/ambulanceService.js, services/analyticsService.js, services/auditQueryService.js, services/auditService.js, services/authService.js, services/bloodService.js, services/fleetService.js, services/hospitalService.js, services/incidentService.js, services/simulationService.js, services/vitalsService.js
 */
module.exports = {
  User: require('./User'),
  RefreshToken: require('./RefreshToken'),
  Hospital: require('./Hospital'),
  Ambulance: require('./Ambulance'),
  Incident: require('./Incident'),
  Vital: require('./Vital'),
  BloodUnit: require('./BloodUnit'),
  BloodReservation: require('./BloodReservation'),
  AuditLog: require('./AuditLog'),
  SimulationState: require('./SimulationState'),
};
