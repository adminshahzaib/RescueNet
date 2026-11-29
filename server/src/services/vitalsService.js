/**
 * FILE: src/services/vitalsService.js
 * WHAT IT DOES:
 *   Stores vital-sign readings, decides whether a reading is critical (SpO2 < 90 or systolic < 90)
 *   and runs the critical cascade: alert the hospital and place the blood hold. Also the manual
 *   "Critical Deterioration" alert.
 * USES:      constants.js, models/index.js, services/auditService.js, services/bloodService.js, services/incidentService.js, utils/errors.js, utils/events.js, utils/transaction.js
 * USED BY:   routes/vitals.routes.js, services/dashboardService.js, services/simulationService.js
 */
const { Incident, Vital } = require('../models');
const { INCIDENT_STATUS: S, THRESHOLDS } = require('../constants');
const { notFound, forbidden, badRequest } = require('../utils/errors');
const tx = require('../utils/transaction');
const events = require('../utils/events');
const { logChange, logAudit, actorFromReq } = require('./auditService');
const { canView } = require('./incidentService');
const { placeHold, unitView, notifyBlood } = require('./bloodService');

// Vitals / alerts only make sense once the paramedics are with the patient
const VITALS_STATUSES = [S.ON_SCENE, S.TRANSPORTING, S.ARRIVED_AT_ER];

function serializeVital(v) {
  return {
    id: String(v._id),
    incidentId: String(v.incident),
    systolic: v.systolic,
    diastolic: v.diastolic,
    heartRate: v.heartRate,
    spo2: v.spo2,
    bloodGroup: v.bloodGroup,
    notes: v.notes || null,
    isCritical: !!v.isCritical,
    recordedAt: v.recordedAt,
  };
}

// FR-5: SpO2 < 90 or systolic BP < 90 is critical
function criticalReasons(v) {
  const reasons = [];
  if (v.spo2 < THRESHOLDS.CRITICAL_SPO2) reasons.push('SPO2_LOW');
  if (v.systolic < THRESHOLDS.CRITICAL_SYSTOLIC) reasons.push('SYSTOLIC_LOW');
  return reasons;
}

async function loadIncident(id, session) {
  const incident = await Incident.findById(id, null, { session });
  if (!incident) throw notFound('Incident not found');
  return incident;
}

// `user` null = the system (simulation engine): no ownership check, SYSTEM audit actor
function assertCanReport(user, incident) {
  if (user && (!user.ambulanceId || String(incident.ambulance) !== user.ambulanceId)) {
    throw forbidden('This incident is not assigned to your ambulance');
  }
  if (!VITALS_STATUSES.includes(incident.status)) {
    throw badRequest(`Vitals and alerts can only be sent while ON_SCENE, TRANSPORTING or ARRIVED_AT_ER (currently ${incident.status})`);
  }
}

// A later reading may say UNKNOWN: reuse the last group the paramedic recorded, else O- (universal donor)
async function resolveBloodGroup(incidentId, hint, session) {
  if (hint && hint !== 'UNKNOWN') return hint;
  const recent = await Vital.find({ incident: incidentId }, null, { session }).sort({ recordedAt: -1 }).limit(20);
  const known = recent.find((v) => v.bloodGroup && v.bloodGroup !== 'UNKNOWN');
  return known ? known.bloodGroup : 'O_NEG';
}

// The critical cascade. Runs inside the caller's transaction.
//  - the blood hold is placed ONCE per incident (claimed with an atomic flag); later criticals only re-alert
//  - if nothing could be reserved, the flag is cleared so the next critical reading tries again
async function criticalCascade({ incident, bloodGroupHint, actorInfo, session, now, trigger }) {
  const bloodGroup = await resolveBloodGroup(incident._id, bloodGroupHint, session);
  const claimed = await Incident.findOneAndUpdate(
    { _id: incident._id, bloodHoldPlaced: false }, { $set: { bloodHoldPlaced: true } }, { new: true, session });

  if (!claimed) return { bloodGroup, hold: { newlyPlaced: false, alreadyPlaced: true } };

  const placed = await placeHold({ incident: claimed, bloodGroup, now, session });
  if (placed.reserved === 0) {
    await Incident.findOneAndUpdate({ _id: incident._id }, { $set: { bloodHoldPlaced: false } }, { session });
  }
  const hold = {
    newlyPlaced: placed.reserved > 0,
    alreadyPlaced: false,
    requested: placed.requested,
    reserved: placed.reserved,
    shortage: placed.shortage,
    units: placed.held.map(unitView),
    expiresAt: placed.expiresAt,
  };
  await logAudit({
    ...actorInfo, action: placed.shortage ? 'BLOOD_HOLD_SHORTAGE' : 'BLOOD_HOLD_PLACED',
    entity: 'BloodHold', entityId: incident._id, before: null,
    after: { bloodGroup, requested: hold.requested, reserved: hold.reserved, units: hold.units },
    meta: { trigger, hospitalId: incident.hospital ? String(incident.hospital) : null },
    isSimulated: !!incident.isSimulated, session,
  });
  return { bloodGroup, hold };
}

function buildAlert({ incident, trigger, reasons, vital, bloodGroup, hold, now }) {
  return {
    incidentId: String(incident._id),
    hospitalId: incident.hospital ? String(incident.hospital) : null,
    ambulanceId: incident.ambulance ? String(incident.ambulance) : null,
    trigger, reasons, bloodGroup, hold, at: now,
    vital: vital ? serializeVital(vital) : null,
  };
}

// After the transaction has committed: tell connected clients
function publish({ incident, vital, alert }) {
  const hospitalId = incident.hospital ? String(incident.hospital) : null;
  if (vital) events.emit('vitals:recorded', { incidentId: String(incident._id), hospitalId, vital: serializeVital(vital) });
  if (alert) {
    events.emit('clinical:alert', alert);
    if (alert.hold && alert.hold.newlyPlaced) notifyBlood(hospitalId, incident._id, 'HOLD_PLACED');
  }
}

// Paramedic submits a vitals reading
async function submitVitals(user, incidentId, input) {
  const { incident, vital, alert } = await tx.runInTransaction(async (session) => {
    const now = new Date();
    const incident = await loadIncident(incidentId, session);
    assertCanReport(user, incident);
    const actorInfo = actorFromReq({ user });

    const reasons = criticalReasons(input);
    const isCritical = reasons.length > 0;
    const [vital] = await Vital.create([{
      incident: incident._id,
      systolic: input.systolic, diastolic: input.diastolic, heartRate: input.heartRate, spo2: input.spo2,
      bloodGroup: input.bloodGroup || 'UNKNOWN', notes: input.notes,
      isCritical, recordedBy: user ? user.id : null, recordedAt: now, isSimulated: !!incident.isSimulated,
    }], { session });
    await logChange({
      action: 'VITALS_RECORDED', entity: 'Vital', entityId: vital._id, before: null, after: vital,
      actorInfo, isSimulated: !!incident.isSimulated, session,
    });

    let alert = null;
    if (isCritical) {
      const { bloodGroup, hold } = await criticalCascade({
        incident, bloodGroupHint: input.bloodGroup, actorInfo, session, now, trigger: 'VITALS',
      });
      alert = buildAlert({ incident, trigger: 'VITALS', reasons, vital, bloodGroup, hold, now });
    }
    return { incident, vital, alert };
  });

  publish({ incident, vital, alert });
  return { vital: serializeVital(vital), critical: !!alert, alert };
}

// One-tap "Critical Deterioration" button: urgent alert + blood-hold check, without a new reading
async function raiseManualAlert(user, incidentId) {
  const { incident, alert } = await tx.runInTransaction(async (session) => {
    const now = new Date();
    const incident = await loadIncident(incidentId, session);
    assertCanReport(user, incident);
    const actorInfo = actorFromReq({ user });

    await logAudit({
      ...actorInfo, action: 'CRITICAL_ALERT_RAISED', entity: 'Incident', entityId: incident._id,
      before: null, after: { trigger: 'MANUAL' }, isSimulated: !!incident.isSimulated, session,
    });
    const { bloodGroup, hold } = await criticalCascade({ incident, bloodGroupHint: null, actorInfo, session, now, trigger: 'MANUAL' });
    return { incident, alert: buildAlert({ incident, trigger: 'MANUAL', reasons: ['MANUAL_ALERT'], vital: null, bloodGroup, hold, now }) };
  });

  publish({ incident, alert });
  return { alert };
}

// Oldest -> newest, ready for the trend chart
async function listVitals(user, incidentId, limit = 100) {
  const incident = await loadIncident(incidentId);
  if (!canView(user, incident)) throw forbidden('You cannot access this incident');
  const recent = await Vital.find({ incident: incident._id }).sort({ recordedAt: -1 }).limit(limit);
  return recent.map(serializeVital).reverse();
}

module.exports = { submitVitals, raiseManualAlert, listVitals, serializeVital, criticalReasons };
