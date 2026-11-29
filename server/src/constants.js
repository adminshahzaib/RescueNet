/**
 * FILE: src/constants.js
 * WHAT IT DOES:
 *   Single place for the fixed vocabularies of the system: roles, incident/ambulance/hospital
 *   statuses, severities, blood groups, blood-unit and reservation states and the numeric thresholds
 *   (critical SpO2/BP, hold time, etc.).
 * USES:      (only external packages)
 * USED BY:   config/permissions.js, middleware/auth.js, models/Ambulance.js, models/BloodReservation.js, models/BloodUnit.js, models/Hospital.js, models/Incident.js, models/User.js, models/Vital.js, realtime/index.js, realtime/routing.js, realtime/socketServer.js, routes/admin.routes.js, routes/ambulance.routes.js, routes/blood.routes.js, routes/hospital.routes.js, routes/incident.routes.js, routes/vitals.routes.js, seed/seed.js, seed/seedData.js, services/adminUserService.js, services/ambulanceService.js, services/analyticsService.js, services/bloodService.js, services/dashboardService.js, services/fleetService.js, services/hospitalService.js, services/incidentService.js, services/incidentStateMachine.js, services/simulationService.js, services/vitalsService.js, utils/geo.js
 */
const ROLES = Object.freeze({
  DISPATCHER: 'EMERGENCY_DISPATCHER',
  PARAMEDIC: 'AMBULANCE_PARAMEDIC',
  HOSPITAL_STAFF: 'HOSPITAL_STAFF',
  ADMIN: 'SYSTEM_ADMIN',
});

const INCIDENT_STATUS = Object.freeze({
  OPEN: 'OPEN',
  DISPATCHED: 'DISPATCHED',
  ON_SCENE: 'ON_SCENE',
  TRANSPORTING: 'TRANSPORTING',
  ARRIVED_AT_ER: 'ARRIVED_AT_ER',
  CLOSED: 'CLOSED',
  CANCELLED: 'CANCELLED',
});

const AMBULANCE_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  DISPATCHED: 'DISPATCHED',
  ON_SCENE: 'ON_SCENE',
  TRANSPORTING: 'TRANSPORTING',
});

const HOSPITAL_STATUS = Object.freeze({ NORMAL: 'NORMAL', BUSY: 'BUSY', DIVERT: 'DIVERT' });

const SEVERITY = Object.freeze({ CRITICAL: 'CRITICAL', URGENT: 'URGENT', STANDARD: 'STANDARD' });

const BLOOD_GROUPS = Object.freeze([
  'O_NEG', 'O_POS', 'A_NEG', 'A_POS', 'B_NEG', 'B_POS', 'AB_NEG', 'AB_POS',
]);
// Paramedics may also record UNKNOWN for a patient (not a stock group)
const PATIENT_BLOOD_GROUPS = Object.freeze([...BLOOD_GROUPS, 'UNKNOWN']);

const BLOOD_UNIT_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  USED: 'USED',
});

// Reservation history states (RELEASED / EXPIRED return the unit to AVAILABLE)
const RESERVATION_STATE = Object.freeze({
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  USED: 'USED',
  RELEASED: 'RELEASED',
  EXPIRED: 'EXPIRED',
});

// Clinical / business constants (Step 5 uses these)
const THRESHOLDS = Object.freeze({
  CRITICAL_SPO2: 90,        // SpO2 < 90 => critical
  CRITICAL_SYSTOLIC: 90,    // systolic < 90 => critical
  BUSY_RATIO: 0.2,          // available bays <= 20% of total => BUSY
  LOW_BLOOD_STOCK: 5,       // < 5 units per group => low stock
  NEAR_EXPIRY_DAYS: 7,      // bag expires within 7 days => near expiry
  BLOOD_HOLD_UNITS: 2,
  BLOOD_HOLD_MINUTES: 30,
  AVG_SPEED_KMH: 50,
});

module.exports = {
  ROLES, INCIDENT_STATUS, AMBULANCE_STATUS, HOSPITAL_STATUS, SEVERITY,
  BLOOD_GROUPS, PATIENT_BLOOD_GROUPS, BLOOD_UNIT_STATUS, RESERVATION_STATE, THRESHOLDS,
};
