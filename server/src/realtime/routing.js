/**
 * FILE: src/realtime/routing.js
 * WHAT IT DOES:
 *   In-memory table of which ambulance is heading to which hospital, so GPS updates can be sent to
 *   that hospital with a live ETA without a database lookup.
 * USES:      constants.js, utils/geo.js
 * USED BY:   realtime/bridge.js, realtime/index.js
 */
const { routeToHospital } = require('../utils/geo');
const { INCIDENT_STATUS: S } = require('../constants');

// In-memory "who is heading where" table, kept up to date from incident events.
// It lets the socket layer send an ambulance's GPS updates to the hospital it is heading to
// (and add a live ETA) without a database lookup for every GPS ping.
const byAmbulance = new Map();   // ambulanceId -> { incidentId, status, hospitalId, scene, hospitalLocation }
const byIncident = new Map();    // incidentId  -> { ambulanceId, hospitalId }  (to detect reassignment)
const TERMINAL = [S.CLOSED, S.CANCELLED];
const ETA_STATUSES = [S.DISPATCHED, S.ON_SCENE, S.TRANSPORTING];

// Call with every serialized incident. Returns the previous ambulance/hospital of this incident
// (or null) so the caller can tell them it was reassigned away.
function update(incident) {
  const previous = byIncident.get(incident.id) || null;
  if (previous && previous.ambulanceId && previous.ambulanceId !== incident.ambulance?.id) byAmbulance.delete(previous.ambulanceId);

  if (TERMINAL.includes(incident.status)) {
    byIncident.delete(incident.id);
    if (incident.ambulance) byAmbulance.delete(incident.ambulance.id);
    return previous;
  }
  const ambulanceId = incident.ambulance ? incident.ambulance.id : null;
  const hospitalId = incident.hospital ? incident.hospital.id : null;
  byIncident.set(incident.id, { ambulanceId, hospitalId });
  if (ambulanceId && hospitalId) {
    byAmbulance.set(ambulanceId, {
      incidentId: incident.id, status: incident.status, hospitalId,
      scene: incident.location, hospitalLocation: incident.hospital.location,
    });
  }
  return previous;
}

const hospitalForAmbulance = (ambulanceId) => (byAmbulance.get(ambulanceId) || {}).hospitalId || null;

// Live ETA for an ambulance position, or {} if it is not on a route that has one
function etaFor(ambulanceId, location) {
  const r = byAmbulance.get(ambulanceId);
  if (!r || !ETA_STATUSES.includes(r.status)) return {};
  return routeToHospital({ status: r.status, ambulance: location, scene: r.scene, hospital: r.hospitalLocation });
}

function clear() { byAmbulance.clear(); byIncident.clear(); }

module.exports = { update, hospitalForAmbulance, etaFor, clear };
