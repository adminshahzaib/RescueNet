/**
 * FILE: src/services/fleetService.js
 * WHAT IT DOES:
 *   Admin management of ambulances and hospitals (create, edit, deactivate). Keeps availability
 *   within the new totals and notifies live clients.
 * USES:      constants.js, models/index.js, services/ambulanceService.js, services/hospitalService.js, utils/errors.js, utils/events.js, utils/geo.js
 * USED BY:   routes/admin.routes.js
 */
const { Hospital, Ambulance, Incident } = require('../models');
const { AMBULANCE_STATUS, INCIDENT_STATUS: S } = require('../constants');
const { notFound, conflict } = require('../utils/errors');
const events = require('../utils/events');
const { toPoint } = require('../utils/geo');
const { serializeHospital, auditView } = require('./hospitalService');
const { serializeAmbulance } = require('./ambulanceService');

const adminAmbulance = (a) => ({ ...serializeAmbulance(a), isActive: a.isActive !== false });
const adminHospital = (h) => ({ ...serializeHospital(h), isActive: h.isActive !== false });
const WITH_HOSPITAL = [S.DISPATCHED, S.ON_SCENE, S.TRANSPORTING, S.ARRIVED_AT_ER];

// ---------------- ambulances ----------------
async function listAmbulances() {
  const list = await Ambulance.find({});
  return list.map(adminAmbulance).sort((a, b) => a.callSign.localeCompare(b.callSign));
}

async function getAmbulanceView(id) {
  const a = await Ambulance.findById(id);
  return a ? adminAmbulance(a) : null;
}

async function createAmbulance({ callSign, lat, lng }) {
  const code = callSign.toUpperCase();
  if ((await Ambulance.find({ callSign: code }))[0]) throw conflict(`Call sign ${code} already exists`);
  let created;
  try {
    const point = toPoint({ lat, lng });
    created = await Ambulance.create({ callSign: code, baseLocation: point, currentLocation: point, status: AMBULANCE_STATUS.AVAILABLE });
  } catch (err) {
    if (err && err.code === 11000) throw conflict(`Call sign ${code} already exists`);
    throw err;
  }
  events.emit('ambulance:updated', serializeAmbulance(created));
  return created;
}

async function updateAmbulance(id, patch) {
  const a = await Ambulance.findById(id);
  if (!a) throw notFound('Ambulance not found');
  const set = {};

  if (patch.callSign !== undefined && patch.callSign.toUpperCase() !== a.callSign) {
    const code = patch.callSign.toUpperCase();
    if ((await Ambulance.find({ callSign: code }))[0]) throw conflict(`Call sign ${code} already exists`);
    set.callSign = code;
  }
  if (patch.lat !== undefined) {
    set.baseLocation = toPoint({ lat: patch.lat, lng: patch.lng });
    if (a.status === AMBULANCE_STATUS.AVAILABLE) set.currentLocation = set.baseLocation; // idle: it is parked at its base
  }
  if (patch.isActive !== undefined && patch.isActive !== (a.isActive !== false)) {
    if (patch.isActive === false && (a.status !== AMBULANCE_STATUS.AVAILABLE || a.currentIncident)) {
      throw conflict(`${a.callSign} is on a mission (${a.status}); it can be deactivated once it is available again`);
    }
    set.isActive = patch.isActive;
  }
  // The filter makes sure the ambulance was not claimed by a dispatch while we were saving
  const filter = { _id: id, status: a.status, currentIncident: a.currentIncident || null };
  const updated = await Ambulance.findOneAndUpdate(filter, { $set: set }, { new: true });
  if (!updated) throw conflict('The ambulance changed while saving. Reload and try again.');
  events.emit('ambulance:updated', serializeAmbulance(updated));
  return updated;
}

// ---------------- hospitals ----------------
async function listHospitals() {
  const list = await Hospital.find({});
  return list.map(adminHospital).sort((a, b) => a.name.localeCompare(b.name));
}

async function getHospitalView(id) {
  const h = await Hospital.findById(id);
  return h ? auditView(h) : null;
}

async function createHospital({ name, address, lat, lng, totalTraumaBays, totalIcuBeds = 0, totalVentilators = 0 }) {
  if ((await Hospital.find({ name }))[0]) throw conflict(`A hospital named "${name}" already exists`);
  try {
    const created = await Hospital.create({
      name, address, location: toPoint({ lat, lng }),
      totalTraumaBays, availableTraumaBays: totalTraumaBays,   // a new hospital starts with everything free
      totalIcuBeds, availableIcuBeds: totalIcuBeds,
      totalVentilators, availableVentilators: totalVentilators,
    });
    events.emit('hospital:updated', serializeHospital(created));
    return created;
  } catch (err) {
    if (err && err.code === 11000) throw conflict(`A hospital named "${name}" already exists`);
    throw err;
  }
}

const TOTALS = [['totalTraumaBays', 'availableTraumaBays'], ['totalIcuBeds', 'availableIcuBeds'], ['totalVentilators', 'availableVentilators']];

async function updateHospital(id, patch) {
  const h = await Hospital.findById(id);
  if (!h) throw notFound('Hospital not found');
  const set = {};

  if (patch.name !== undefined && patch.name !== h.name) {
    if ((await Hospital.find({ name: patch.name }))[0]) throw conflict(`A hospital named "${patch.name}" already exists`);
    set.name = patch.name;
  }
  if (patch.address !== undefined) set.address = patch.address;
  if (patch.lat !== undefined) set.location = toPoint({ lat: patch.lat, lng: patch.lng });

  // A smaller total pulls "available" down with it (it can never exceed the total); a larger total
  // leaves "available" alone: the ER staff set the real number. Both values are recorded in the audit log.
  for (const [total, available] of TOTALS) {
    if (patch[total] === undefined) continue;
    set[total] = patch[total];
    if (h[available] > patch[total]) set[available] = patch[total];
  }

  if (patch.isActive !== undefined && patch.isActive !== (h.isActive !== false)) {
    if (patch.isActive === false) {
      const busy = await Incident.find({ hospital: id, status: { $in: WITH_HOSPITAL } }).limit(1);
      if (busy.length) throw conflict(`${h.name} is receiving a patient right now and cannot be deactivated`);
    }
    set.isActive = patch.isActive;
  }

  // Only saves if the bed counts are still what we read (ER staff may have changed them meanwhile)
  const filter = { _id: id, availableTraumaBays: h.availableTraumaBays, availableIcuBeds: h.availableIcuBeds, availableVentilators: h.availableVentilators };
  const updated = await Hospital.findOneAndUpdate(filter, { $set: set }, { new: true });
  if (!updated) throw conflict('The hospital capacity changed while saving. Reload and try again.');
  events.emit('hospital:updated', serializeHospital(updated));
  return updated;
}

module.exports = {
  listAmbulances, getAmbulanceView, createAmbulance, updateAmbulance, adminAmbulance,
  listHospitals, getHospitalView, createHospital, updateHospital, adminHospital,
};
