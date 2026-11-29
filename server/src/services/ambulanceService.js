/**
 * FILE: src/services/ambulanceService.js
 * WHAT IT DOES:
 *   Ambulance reads, nearest-available search and GPS location updates (with live notification).
 * USES:      constants.js, models/index.js, utils/errors.js, utils/events.js, utils/geo.js
 * USED BY:   routes/ambulance.routes.js, services/dashboardService.js, services/fleetService.js, services/incidentService.js, services/simulationService.js
 */
const { Ambulance } = require('../models');
const { AMBULANCE_STATUS } = require('../constants');
const { notFound } = require('../utils/errors');
const events = require('../utils/events');
const { haversineKm, etaMinutes, fromPoint, toPoint, round1 } = require('../utils/geo');

function serializeAmbulance(a) {
  return {
    id: String(a._id),
    callSign: a.callSign,
    status: a.status,
    location: fromPoint(a.currentLocation),
    baseLocation: fromPoint(a.baseLocation),
    currentIncident: a.currentIncident ? String(a.currentIncident) : null,
    lastLocationAt: a.lastLocationAt || null,
  };
}

async function listAmbulances({ status } = {}) {
  const filter = { isActive: true };
  if (status) filter.status = status;
  const list = await Ambulance.find(filter);
  return list.map(serializeAmbulance).sort((a, b) => a.callSign.localeCompare(b.callSign));
}

async function getAmbulance(id) {
  const a = await Ambulance.findById(id);
  if (!a || !a.isActive) throw notFound('Ambulance not found');
  return a;
}

// Dispatcher intake: nearest AVAILABLE ambulances to the incident, by straight-line distance.
// The fleet is small, so computing in JS is simpler than a geospatial query.
async function findNearestAvailable({ lat, lng, limit = 3 }) {
  const incident = { lat, lng };
  const available = await Ambulance.find({ status: AMBULANCE_STATUS.AVAILABLE, isActive: true });
  return available
    .map((a) => {
      const km = haversineKm(incident, fromPoint(a.currentLocation));
      return { ...serializeAmbulance(a), distanceKm: round1(km), etaMinutes: etaMinutes(km) };
    })
    .sort((x, y) => x.distanceKm - y.distanceKm)
    .slice(0, limit);
}

// GPS update from the paramedic's device (or the simulation engine)
async function updateLocation(id, { lat, lng }) {
  const updated = await Ambulance.findOneAndUpdate(
    { _id: id, isActive: true },
    { $set: { currentLocation: toPoint({ lat, lng }), lastLocationAt: new Date() } },
    { new: true }
  );
  if (!updated) throw notFound('Ambulance not found');
  const payload = serializeAmbulance(updated);
  events.emit('ambulance:location', payload);
  return payload;
}

module.exports = { serializeAmbulance, listAmbulances, getAmbulance, findNearestAvailable, updateLocation };
