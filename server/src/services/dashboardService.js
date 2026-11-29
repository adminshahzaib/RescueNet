/**
 * FILE: src/services/dashboardService.js
 * WHAT IT DOES:
 *   Builds the role-specific snapshot returned by GET /api/dashboard/state (what each role may
 *   see). The client reloads it after every socket reconnect.
 * USES:      constants.js, services/ambulanceService.js, services/bloodService.js, services/hospitalService.js, services/incidentService.js, services/vitalsService.js, utils/errors.js
 * USED BY:   routes/dashboard.routes.js
 */
const { ROLES, INCIDENT_STATUS: S } = require('../constants');
const { forbidden } = require('../utils/errors');
const { listHospitals, getHospital, serializeHospital } = require('./hospitalService');
const { listAmbulances, getAmbulance, serializeAmbulance } = require('./ambulanceService');
const { listIncidents } = require('./incidentService');
const { listVitals } = require('./vitalsService');
const { getInventory } = require('./bloodService');

const VITALS_STATUSES = [S.ON_SCENE, S.TRANSPORTING, S.ARRIVED_AT_ER];
const VITALS_PER_INCIDENT = 30; // enough to redraw the trend chart

// Recent vitals for every active incident that has a patient: { [incidentId]: [vitals oldest -> newest] }
async function vitalsFor(user, incidents) {
  const withPatient = incidents.filter((i) => VITALS_STATUSES.includes(i.status));
  const lists = await Promise.all(withPatient.map((i) => listVitals(user, i.id, VITALS_PER_INCIDENT)));
  return Object.fromEntries(withPatient.map((i, n) => [i.id, lists[n]]));
}

// FR-8: everything a dashboard needs to redraw itself after a (re)connect, limited to what the
// role may see. The client calls this when its WebSocket (re)connects, then keeps listening to events.
async function getState(user) {
  const base = { serverTime: new Date(), role: user.role };

  switch (user.role) {
    case ROLES.DISPATCHER:
    case ROLES.ADMIN: {
      const [hospitals, ambulances, incidents] = await Promise.all([
        listHospitals(), listAmbulances(), listIncidents(user, { active: 'true', limit: 200 }),
      ]);
      return { ...base, hospitals, ambulances, incidents };
    }

    case ROLES.PARAMEDIC: {
      if (!user.ambulanceId) throw forbidden('No ambulance is assigned to this account');
      const [ambulance, incidents] = await Promise.all([
        getAmbulance(user.ambulanceId), listIncidents(user, { active: 'true' }),
      ]);
      const target = incidents.find((i) => i.hospital);
      const [hospital, vitals] = await Promise.all([
        target ? getHospital(target.hospital.id) : null, vitalsFor(user, incidents),
      ]);
      return {
        ...base,
        ambulance: serializeAmbulance(ambulance),
        incidents,
        hospital: hospital ? serializeHospital(hospital) : null,
        vitals,
      };
    }

    case ROLES.HOSPITAL_STAFF: {
      if (!user.hospitalId) throw forbidden('No hospital is assigned to this account');
      const [hospital, incidents, blood] = await Promise.all([
        getHospital(user.hospitalId), listIncidents(user, { active: 'true' }), getInventory(user.hospitalId),
      ]);
      return { ...base, hospital: serializeHospital(hospital), incidents, vitals: await vitalsFor(user, incidents), blood };
    }

    default:
      throw forbidden();
  }
}

module.exports = { getState };
