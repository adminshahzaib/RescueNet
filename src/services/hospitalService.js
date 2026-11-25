const { Hospital } = require('../models');
const { THRESHOLDS, HOSPITAL_STATUS } = require('../constants');
const { notFound, unprocessable } = require('../utils/errors');
const events = require('../utils/events');
const { haversineKm, etaMinutes, fromPoint, round1 } = require('../utils/geo');

// Status rule: 0 bays -> DIVERT, <= 20% of total -> BUSY, otherwise NORMAL.
// It is derived on every read instead of being stored, so it can never be stale.
function autoStatus(available, total) {
  if (available <= 0) return HOSPITAL_STATUS.DIVERT;
  if (available <= total * THRESHOLDS.BUSY_RATIO) return HOSPITAL_STATUS.BUSY;
  return HOSPITAL_STATUS.NORMAL;
}

// A manual override (set by hospital staff) pins the status until cleared
const effectiveStatus = (h) => h.statusOverride || autoStatus(h.availableTraumaBays, h.totalTraumaBays);

// Shape sent to clients. `from` ({lat,lng}) optionally adds distance and ETA.
function serializeHospital(h, from = null) {
  const status = effectiveStatus(h);
  const location = fromPoint(h.location);
  const out = {
    id: String(h._id),
    name: h.name,
    address: h.address || null,
    location,
    totalTraumaBays: h.totalTraumaBays,
    availableTraumaBays: h.availableTraumaBays,
    totalIcuBeds: h.totalIcuBeds,
    availableIcuBeds: h.availableIcuBeds,
    totalVentilators: h.totalVentilators,
    availableVentilators: h.availableVentilators,
    status,
    autoStatus: autoStatus(h.availableTraumaBays, h.totalTraumaBays),
    statusOverride: h.statusOverride || null,
    acceptingPatients: status !== HOSPITAL_STATUS.DIVERT,
  };
  if (from) {
    const km = haversineKm(from, location);
    out.distanceKm = round1(km);
    out.etaMinutes = etaMinutes(km);
  }
  return out;
}

// What goes into the audit log: the stored fields plus the derived status (so a DIVERT flip is visible)
const auditView = (h) => (h ? { ...(typeof h.toObject === 'function' ? h.toObject() : h), status: effectiveStatus(h) } : null);

async function listHospitals({ lat, lng } = {}) {
  const from = lat !== undefined && lng !== undefined ? { lat, lng } : null;
  const hospitals = (await Hospital.find({ isActive: true })).map((h) => serializeHospital(h, from));
  return hospitals.sort((a, b) => (from ? a.distanceKm - b.distanceKm : a.name.localeCompare(b.name)));
}

async function getHospital(id) {
  const hospital = await Hospital.findById(id);
  if (!hospital || !hospital.isActive) throw notFound('Hospital not found');
  return hospital;
}

async function getAuditView(id) {
  const h = await Hospital.findById(id).lean();
  return auditView(h);
}

// Which "available" counter is limited by which "total"
const CAPACITY_LIMITS = {
  availableTraumaBays: 'totalTraumaBays',
  availableIcuBeds: 'totalIcuBeds',
  availableVentilators: 'totalVentilators',
};

// Manual +/- counters: sets ABSOLUTE values (0 .. total). One atomic conditional update:
// the value is written only if it does not exceed the total, so no race can break the limits.
async function setCapacity(id, values) {
  const filter = { _id: id, isActive: true };
  for (const [field, value] of Object.entries(values)) filter[CAPACITY_LIMITS[field]] = { $gte: value };

  const updated = await Hospital.findOneAndUpdate(filter, { $set: values }, { new: true });
  if (!updated) {
    const existing = await Hospital.findById(id);
    if (!existing || !existing.isActive) throw notFound('Hospital not found');
    throw unprocessable('A value exceeds the hospital\'s total capacity', Object.keys(values).map((field) => ({
      field, message: `must be between 0 and ${existing[CAPACITY_LIMITS[field]]}`,
    })));
  }
  events.emit('hospital:updated', serializeHospital(updated));
  return updated;
}

// override: 'NORMAL' | 'BUSY' | 'DIVERT' pins the status; null returns to automatic
async function setStatusOverride(id, override) {
  const updated = await Hospital.findOneAndUpdate({ _id: id, isActive: true }, { $set: { statusOverride: override } }, { new: true });
  if (!updated) throw notFound('Hospital not found');
  events.emit('hospital:updated', serializeHospital(updated));
  return updated;
}

module.exports = {
  autoStatus, effectiveStatus, serializeHospital, auditView,
  listHospitals, getHospital, getAuditView, setCapacity, setStatusOverride,
};
