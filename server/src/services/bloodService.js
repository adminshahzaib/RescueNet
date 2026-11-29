/**
 * FILE: src/services/bloodService.js
 * WHAT IT DOES:
 *   Blood bank logic: inventory view, add stock, place a 2-unit hold (exact group else O-),
 *   confirm, release, expire after 30 minutes and settle holds when an incident ends.
 * USES:      constants.js, models/index.js, services/auditService.js, utils/errors.js, utils/events.js, utils/transaction.js
 * USED BY:   jobs/bloodExpiryJob.js, routes/blood.routes.js, services/dashboardService.js, services/incidentService.js, services/vitalsService.js
 */
const { Hospital, Incident, Ambulance, BloodUnit, BloodReservation } = require('../models');
const {
  BLOOD_GROUPS, BLOOD_UNIT_STATUS: U, RESERVATION_STATE: R, THRESHOLDS,
} = require('../constants');
const { notFound } = require('../utils/errors');
const tx = require('../utils/transaction');
const events = require('../utils/events');
const { logAudit, actorFromReq } = require('./auditService');

const DAY_MS = 24 * 60 * 60 * 1000;
const TIMER_ACTOR = Object.freeze({ actor: null, role: 'SYSTEM', actorLabel: 'SYSTEM (hold expiry timer)' });

const unitView = (u) => ({ id: String(u._id), bloodGroup: u.bloodGroup, expiryDate: u.expiryDate });
const notifyBlood = (hospitalId, incidentId, change) =>
  events.emit('blood:updated', { hospitalId: String(hospitalId), incidentId: incidentId ? String(incidentId) : null, change });

async function requireHospital(hospitalId) {
  const h = await Hospital.findById(hospitalId);
  if (!h || !h.isActive) throw notFound('Hospital not found');
  return h;
}

// ---------------------------------------------------------------------------
// Automatic hold (used by the critical-vitals cascade, FR-5)
// ---------------------------------------------------------------------------

// Puts PENDING holds on up to 2 units at the incident's hospital:
//   exact patient group first, then O- (universal donor); UNKNOWN goes straight to O-.
//   Earliest bag expiry first; expired bags are skipped.
// Each unit is claimed with its own atomic conditional update, so two requests can never get the same bag.
async function placeHold({ incident, bloodGroup, now, session }) {
  const wanted = !bloodGroup || bloodGroup === 'UNKNOWN' ? 'O_NEG' : bloodGroup;
  const order = wanted === 'O_NEG' ? ['O_NEG'] : [wanted, 'O_NEG'];
  const expiresAt = new Date(now.getTime() + THRESHOLDS.BLOOD_HOLD_MINUTES * 60 * 1000);
  const held = [];

  for (const group of order) {
    while (held.length < THRESHOLDS.BLOOD_HOLD_UNITS) {
      const unit = await BloodUnit.findOneAndUpdate(
        { hospital: incident.hospital, bloodGroup: group, status: U.AVAILABLE, expiryDate: { $gt: now } },
        { $set: { status: U.PENDING, incident: incident._id, holdExpiresAt: expiresAt } },
        { new: true, sort: { expiryDate: 1 }, session }
      );
      if (!unit) break;
      held.push(unit);
    }
  }

  if (held.length) {
    await BloodReservation.insertMany(held.map((u) => ({
      unit: u._id, incident: incident._id, hospital: incident.hospital, bloodGroup: u.bloodGroup,
      state: R.PENDING, expiresAt, isSimulated: !!incident.isSimulated,
    })), { session });
  }
  return {
    held,
    requested: THRESHOLDS.BLOOD_HOLD_UNITS,
    reserved: held.length,
    shortage: held.length < THRESHOLDS.BLOOD_HOLD_UNITS,
    expiresAt,
  };
}

// ---------------------------------------------------------------------------
// Inventory board
// ---------------------------------------------------------------------------

async function describeIncidents(ids) {
  if (!ids.length) return new Map();
  const incidents = await Incident.find({ _id: { $in: ids } });
  const ambIds = [...new Set(incidents.map((i) => i.ambulance).filter(Boolean).map(String))];
  const ambs = ambIds.length ? await Ambulance.find({ _id: { $in: ambIds } }) : [];
  const callSign = new Map(ambs.map((a) => [String(a._id), a.callSign]));
  return new Map(incidents.map((i) => [String(i._id), {
    id: String(i._id), type: i.type, severity: i.severity, status: i.status,
    ambulanceCallSign: callSign.get(String(i.ambulance)) || null,
  }]));
}

// Counts per blood group, low-stock / near-expiry flags, and the automatic holds waiting for staff
async function getInventory(hospitalId) {
  await requireHospital(hospitalId);
  const now = new Date();
  const nearLimit = new Date(now.getTime() + THRESHOLDS.NEAR_EXPIRY_DAYS * DAY_MS);
  const units = await BloodUnit.find({ hospital: hospitalId, status: { $in: [U.AVAILABLE, U.PENDING, U.CONFIRMED] } });

  const groups = BLOOD_GROUPS.map((group) => {
    const mine = units.filter((u) => u.bloodGroup === group);
    const availableAll = mine.filter((u) => u.status === U.AVAILABLE);
    const usable = availableAll.filter((u) => new Date(u.expiryDate) > now);
    const nearExpiry = usable.filter((u) => new Date(u.expiryDate) <= nearLimit);
    const expiries = usable.map((u) => new Date(u.expiryDate).getTime());
    return {
      bloodGroup: group,
      available: usable.length,                       // usable bags only (expired ones are not counted)
      pending: mine.filter((u) => u.status === U.PENDING).length,
      confirmed: mine.filter((u) => u.status === U.CONFIRMED).length,
      expired: availableAll.length - usable.length,
      nearExpiry: nearExpiry.length,
      earliestExpiry: expiries.length ? new Date(Math.min(...expiries)) : null,
      lowStock: usable.length < THRESHOLDS.LOW_BLOOD_STOCK,
    };
  });

  // Holds: units grouped by the incident they are held for
  const held = units.filter((u) => [U.PENDING, U.CONFIRMED].includes(u.status) && u.incident);
  const byIncident = new Map();
  for (const u of held) {
    const key = String(u.incident);
    if (!byIncident.has(key)) byIncident.set(key, []);
    byIncident.get(key).push(u);
  }
  const incidentInfo = await describeIncidents([...byIncident.keys()]);
  const holds = [...byIncident.entries()].map(([incidentId, list]) => {
    const pending = list.filter((u) => u.status === U.PENDING);
    const expiries = pending.map((u) => new Date(u.holdExpiresAt).getTime());
    return {
      incidentId,
      state: pending.length ? R.PENDING : R.CONFIRMED,
      expiresAt: expiries.length ? new Date(Math.min(...expiries)) : null,
      units: list.map(unitView),
      incident: incidentInfo.get(incidentId) || null,
    };
  });

  return {
    hospitalId: String(hospitalId),
    generatedAt: now,
    groups,
    totals: {
      available: groups.reduce((n, g) => n + g.available, 0),
      lowStockGroups: groups.filter((g) => g.lowStock).map((g) => g.bloodGroup),
      nearExpiry: groups.reduce((n, g) => n + g.nearExpiry, 0),
    },
    holds,
  };
}

// ---------------------------------------------------------------------------
// Staff actions
// ---------------------------------------------------------------------------

// "Confirm Reservation": PENDING -> CONFIRMED (only while the 30-minute hold is still running)
async function confirmHold(user, hospitalId, incidentId) {
  await requireHospital(hospitalId);
  const result = await tx.runInTransaction(async (session) => {
    const now = new Date();
    const units = await BloodUnit.find(
      { hospital: hospitalId, incident: incidentId, status: U.PENDING, holdExpiresAt: { $gt: now } }, null, { session });
    if (!units.length) throw notFound('No active pending hold for this incident');
    const ids = units.map((u) => u._id);

    await BloodUnit.updateMany({ _id: { $in: ids }, status: U.PENDING }, { $set: { status: U.CONFIRMED, holdExpiresAt: null } }, { session });
    await BloodReservation.updateMany({ unit: { $in: ids }, state: R.PENDING }, { $set: { state: R.CONFIRMED, resolvedBy: user.id } }, { session });
    await logAudit({
      ...actorFromReq({ user }), action: 'BLOOD_HOLD_CONFIRMED', entity: 'BloodHold', entityId: incidentId,
      before: { state: R.PENDING, units: units.map(unitView) }, after: { state: R.CONFIRMED, units: units.map(unitView) },
      meta: { hospitalId: String(hospitalId) }, session,
    });
    return { incidentId: String(incidentId), state: R.CONFIRMED, units: units.map(unitView) };
  });
  notifyBlood(hospitalId, incidentId, 'HOLD_CONFIRMED');
  return result;
}

// "Release": PENDING or CONFIRMED units go back to AVAILABLE stock
async function releaseHold(user, hospitalId, incidentId, reason = null) {
  await requireHospital(hospitalId);
  const result = await tx.runInTransaction(async (session) => {
    const now = new Date();
    const units = await BloodUnit.find(
      { hospital: hospitalId, incident: incidentId, status: { $in: [U.PENDING, U.CONFIRMED] } }, null, { session });
    if (!units.length) throw notFound('No held blood units for this incident');
    const ids = units.map((u) => u._id);

    await BloodUnit.updateMany({ _id: { $in: ids } }, { $set: { status: U.AVAILABLE, incident: null, holdExpiresAt: null } }, { session });
    await BloodReservation.updateMany(
      { unit: { $in: ids }, state: { $in: [R.PENDING, R.CONFIRMED] } },
      { $set: { state: R.RELEASED, resolvedAt: now, resolvedBy: user.id } }, { session });
    await logAudit({
      ...actorFromReq({ user }), action: 'BLOOD_HOLD_RELEASED', entity: 'BloodHold', entityId: incidentId,
      before: { units: units.map((u) => ({ ...unitView(u), status: u.status })) }, after: { state: R.RELEASED },
      meta: { hospitalId: String(hospitalId), reason }, session,
    });
    return { incidentId: String(incidentId), state: R.RELEASED, units: units.map(unitView) };
  });
  notifyBlood(hospitalId, incidentId, 'HOLD_RELEASED');
  return result;
}

// Restock: new bags arrive at the blood bank
async function addStock(user, hospitalId, { bloodGroup, quantity, expiryDate }) {
  await requireHospital(hospitalId);
  const units = await tx.runInTransaction(async (session) => {
    const created = await BloodUnit.insertMany(
      Array.from({ length: quantity }, () => ({ hospital: hospitalId, bloodGroup, expiryDate, status: U.AVAILABLE })), { session });
    await logAudit({
      ...actorFromReq({ user }), action: 'BLOOD_STOCK_ADDED', entity: 'BloodUnit', entityId: null,
      before: null, after: { bloodGroup, quantity, expiryDate }, meta: { hospitalId: String(hospitalId) }, session,
    });
    return created;
  });
  notifyBlood(hospitalId, null, 'STOCK_ADDED');
  return units.map(unitView);
}

// ---------------------------------------------------------------------------
// Background / lifecycle
// ---------------------------------------------------------------------------

// Run every 60 s: PENDING holds past their 30-minute limit return to AVAILABLE.
// Every write is conditional, so running this twice (or on two servers) is harmless.
async function expireHolds(now = new Date()) {
  const expired = await BloodUnit.find({ status: U.PENDING, holdExpiresAt: { $lte: now } }).limit(500);
  const groups = new Map();
  for (const u of expired) {
    const key = `${u.hospital}|${u.incident}`;
    if (!groups.has(key)) groups.set(key, { hospital: u.hospital, incident: u.incident });
  }

  let released = 0;
  for (const { hospital, incident } of groups.values()) {
    const count = await tx.runInTransaction(async (session) => {
      const units = await BloodUnit.find(
        { hospital, incident, status: U.PENDING, holdExpiresAt: { $lte: now } }, null, { session });
      if (!units.length) return 0;
      const ids = units.map((u) => u._id);
      await BloodUnit.updateMany({ _id: { $in: ids }, status: U.PENDING }, { $set: { status: U.AVAILABLE, incident: null, holdExpiresAt: null } }, { session });
      await BloodReservation.updateMany({ unit: { $in: ids }, state: R.PENDING }, { $set: { state: R.EXPIRED, resolvedAt: now } }, { session });
      // The patient may still be critical: allow the next critical reading to place a new hold
      await Incident.findOneAndUpdate({ _id: incident }, { $set: { bloodHoldPlaced: false } }, { session });
      await logAudit({
        ...TIMER_ACTOR, action: 'BLOOD_HOLD_EXPIRED', entity: 'BloodHold', entityId: incident,
        before: { state: R.PENDING, units: units.map(unitView) }, after: { state: R.EXPIRED },
        meta: { hospitalId: String(hospital) }, session,
      });
      return units.length;
    });
    if (count) {
      released += count;
      notifyBlood(hospital, incident, 'HOLD_EXPIRED');
    }
  }
  return released;
}

// For handover / cancel (wired into the incident flow in Step 5d). Runs inside the caller's transaction.
//   HANDOVER:  CONFIRMED -> USED (given to the patient), PENDING -> released
//   CANCELLED: everything held goes back to stock
async function closeOutIncidentHolds({ incident, outcome, actorInfo, session, now = new Date() }) {
  const units = await BloodUnit.find(
    { incident: incident._id, status: { $in: [U.PENDING, U.CONFIRMED] } }, null, { session });
  if (!units.length) return { used: 0, released: 0 };

  const used = outcome === 'HANDOVER' ? units.filter((u) => u.status === U.CONFIRMED) : [];
  const released = units.filter((u) => !used.includes(u));

  if (used.length) {
    const ids = used.map((u) => u._id);
    await BloodUnit.updateMany({ _id: { $in: ids } }, { $set: { status: U.USED, holdExpiresAt: null } }, { session });
    await BloodReservation.updateMany({ unit: { $in: ids }, state: R.CONFIRMED }, { $set: { state: R.USED, resolvedAt: now } }, { session });
  }
  if (released.length) {
    const ids = released.map((u) => u._id);
    await BloodUnit.updateMany({ _id: { $in: ids } }, { $set: { status: U.AVAILABLE, incident: null, holdExpiresAt: null } }, { session });
    await BloodReservation.updateMany(
      { unit: { $in: ids }, state: { $in: [R.PENDING, R.CONFIRMED] } }, { $set: { state: R.RELEASED, resolvedAt: now } }, { session });
  }
  await logAudit({
    ...actorInfo, action: 'BLOOD_HOLD_CLOSED', entity: 'BloodHold', entityId: incident._id,
    before: { units: units.map((u) => ({ ...unitView(u), status: u.status })) },
    after: { used: used.map(unitView), released: released.map(unitView) },
    meta: { outcome, hospitalId: incident.hospital ? String(incident.hospital) : null }, session,
  });
  return { used: used.length, released: released.length };
}

module.exports = { placeHold, getInventory, confirmHold, releaseHold, addStock, expireHolds, closeOutIncidentHolds, unitView, notifyBlood };
