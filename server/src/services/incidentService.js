/**
 * FILE: src/services/incidentService.js
 * WHAT IT DOES:
 *   Core emergency workflow: create, dispatch/reassign (atomic ambulance claim, DIVERT override),
 *   paramedic status steps, hospital handover, cancel. Runs each change in a transaction with audit
 *   and then publishes events.
 * USES:      constants.js, models/index.js, services/ambulanceService.js, services/auditService.js, services/bloodService.js, services/hospitalService.js, services/incidentStateMachine.js, utils/errors.js, utils/events.js, utils/geo.js, utils/transaction.js
 * USED BY:   realtime/index.js, routes/incident.routes.js, services/dashboardService.js, services/simulationService.js, services/vitalsService.js
 */
const { Incident, Ambulance, Hospital } = require('../models');
const { ROLES, INCIDENT_STATUS: S, AMBULANCE_STATUS, HOSPITAL_STATUS } = require('../constants');
const { notFound, forbidden, conflict, badRequest } = require('../utils/errors');
const tx = require('../utils/transaction');
const events = require('../utils/events');
const { routeToHospital, fromPoint, toPoint } = require('../utils/geo');
const { logChange, actorFromReq } = require('./auditService');
const { assertTransition, ACTIVE_STATUSES, PARAMEDIC_TARGETS } = require('./incidentStateMachine');
const { effectiveStatus, serializeHospital, auditView, consumeTraumaBay } = require('./hospitalService');
const { closeOutIncidentHolds, notifyBlood } = require('./bloodService');
const { serializeAmbulance } = require('./ambulanceService');

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------

function serializeIncident(i, amb = null, hosp = null) {
  const out = {
    id: String(i._id),
    type: i.type,
    severity: i.severity,
    description: i.description || null,
    location: fromPoint(i.location),
    locationLabel: i.locationLabel || null,
    status: i.status,
    statusHistory: (i.statusHistory || []).map((h) => ({ status: h.status, at: h.at, by: h.by ? String(h.by) : null })),
    ambulance: amb ? { id: String(amb._id), callSign: amb.callSign, status: amb.status, location: fromPoint(amb.currentLocation) } : null,
    hospital: hosp ? { id: String(hosp._id), name: hosp.name, location: fromPoint(hosp.location) } : null,
    divertOverridden: !!i.divertOverridden,
    overrideReason: i.overrideReason || null,
    bloodHoldPlaced: !!i.bloodHoldPlaced,
    cancelReason: i.cancelReason || null,
    createdAt: i.createdAt || null,
    dispatchedAt: i.dispatchedAt || null,
    arrivedAt: i.arrivedAt || null,
    closedAt: i.closedAt || null,
    isSimulated: !!i.isSimulated,
  };
  // Live ETA to the receiving hospital (straight line, see proposal 12.3)
  if (amb && hosp && [S.DISPATCHED, S.ON_SCENE, S.TRANSPORTING].includes(i.status)) {
    Object.assign(out, routeToHospital({
      status: i.status, ambulance: fromPoint(amb.currentLocation), scene: fromPoint(i.location), hospital: fromPoint(hosp.location),
    }));
  }
  return out;
}

const unique = (arr) => [...new Set(arr.map(String))];

// Attaches ambulance call signs / hospital names (and ETA) to one incident or a list
async function hydrate(incidents) {
  const list = Array.isArray(incidents) ? incidents : [incidents];
  const ambIds = unique(list.map((i) => i.ambulance).filter(Boolean));
  const hospIds = unique(list.map((i) => i.hospital).filter(Boolean));
  const [ambs, hosps] = await Promise.all([
    ambIds.length ? Ambulance.find({ _id: { $in: ambIds } }) : [],
    hospIds.length ? Hospital.find({ _id: { $in: hospIds } }) : [],
  ]);
  const ambMap = new Map(ambs.map((a) => [String(a._id), a]));
  const hospMap = new Map(hosps.map((h) => [String(h._id), h]));
  const out = list.map((i) => serializeIncident(i, ambMap.get(String(i.ambulance)), hospMap.get(String(i.hospital))));
  return Array.isArray(incidents) ? out : out[0];
}

// Sent to connected clients (the Socket.io layer in Step 6 listens to these)
async function publish(incident, ambulances = []) {
  events.emit('incident:updated', await hydrate(incident));
  for (const a of ambulances) if (a) events.emit('ambulance:updated', serializeAmbulance(a));
}

// ---------------------------------------------------------------------------
// Visibility (facility isolation, FR-2)
// ---------------------------------------------------------------------------

function canView(user, incident) {
  switch (user.role) {
    case ROLES.DISPATCHER:
    case ROLES.ADMIN:
      return true;
    case ROLES.PARAMEDIC:
      return !!user.ambulanceId && String(incident.ambulance) === user.ambulanceId;
    case ROLES.HOSPITAL_STAFF:
      return !!user.hospitalId && String(incident.hospital) === user.hospitalId;
    default:
      return false;
  }
}

function scopeFilter(user) {
  if (user.role === ROLES.PARAMEDIC) return { ambulance: user.ambulanceId };
  if (user.role === ROLES.HOSPITAL_STAFF) return { hospital: user.hospitalId };
  return {};
}

async function loadIncident(id, session = null) {
  const incident = await Incident.findById(id, null, session ? { session } : undefined);
  if (!incident) throw notFound('Incident not found');
  return incident;
}

async function listIncidents(user, { status, active, limit = 50 } = {}) {
  const filter = scopeFilter(user);
  if (status) filter.status = status;
  else if (active === 'true') filter.status = { $in: ACTIVE_STATUSES };
  else if (active === 'false') filter.status = { $in: [S.CLOSED, S.CANCELLED] };
  const incidents = await Incident.find(filter).sort({ createdAt: -1 }).limit(limit);
  return hydrate(incidents);
}

async function getIncident(user, id) {
  const incident = await loadIncident(id);
  if (!canView(user, incident)) throw forbidden('You cannot access this incident');
  return hydrate(incident);
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

// `user` null = the system (simulation engine); `opts.isSimulated` flags the incident so reset can remove it
async function createIncident(user, input, opts = {}) {
  const now = new Date();
  const doc = {
    type: input.type,
    severity: input.severity,
    description: input.description,
    location: toPoint(input.location),
    locationLabel: input.locationLabel,
    status: S.OPEN,
    statusHistory: [{ status: S.OPEN, at: now, by: user ? user.id : null }],
    createdBy: user ? user.id : null,
    isSimulated: !!opts.isSimulated,
  };
  const incident = await tx.runInTransaction(async (session) => {
    const [created] = await Incident.create([doc], { session });
    await logChange({
      action: 'INCIDENT_CREATED', entity: 'Incident', entityId: created._id,
      before: null, after: created, actorInfo: actorFromReq({ user }), isSimulated: !!opts.isSimulated, session,
    });
    return created;
  });
  await publish(incident);
  return hydrate(incident);
}

// ---------------------------------------------------------------------------
// Dispatch (OPEN -> DISPATCHED) and reassignment (while still DISPATCHED)
// ---------------------------------------------------------------------------

async function dispatchIncident(user, id, { ambulanceId, hospitalId, overrideDivert = false, overrideReason }) {
  const { updated, claimed, released } = await tx.runInTransaction(async (session) => {
    const incident = await loadIncident(id, session);

    if (![S.OPEN, S.DISPATCHED].includes(incident.status)) {
      throw badRequest(`Cannot assign an ambulance to an incident in status ${incident.status}`);
    }

    // Hospital: must exist; DIVERT hospitals need an explicit, justified override
    const hospital = await Hospital.findById(hospitalId, null, { session });
    if (!hospital || !hospital.isActive) throw notFound('Hospital not found');
    const hospitalStatus = effectiveStatus(hospital);
    const overridden = hospitalStatus === HOSPITAL_STATUS.DIVERT && overrideDivert === true;
    if (hospitalStatus === HOSPITAL_STATUS.DIVERT && !overridden) {
      throw conflict(`${hospital.name} is on DIVERT. Choose another hospital, or override with a reason.`, { hospitalStatus });
    }

    // Ambulance: claim it atomically (only succeeds if it is still AVAILABLE)
    const sameAmbulance = incident.ambulance && String(incident.ambulance) === String(ambulanceId);
    let claimedAmbulance = null;
    let releasedAmbulance = null;
    let ambulance;
    if (sameAmbulance) {
      ambulance = await Ambulance.findById(ambulanceId, null, { session });
    } else {
      claimedAmbulance = await Ambulance.findOneAndUpdate(
        { _id: ambulanceId, status: AMBULANCE_STATUS.AVAILABLE, isActive: true },
        { $set: { status: AMBULANCE_STATUS.DISPATCHED, currentIncident: incident._id } },
        { new: true, session }
      );
      if (!claimedAmbulance) {
        const existing = await Ambulance.findById(ambulanceId, null, { session });
        if (!existing || !existing.isActive) throw notFound('Ambulance not found');
        throw conflict(`Ambulance ${existing.callSign} is not available (status: ${existing.status})`);
      }
      ambulance = claimedAmbulance;
      // Reassignment: free the ambulance that was assigned before
      if (incident.ambulance) {
        releasedAmbulance = await Ambulance.findOneAndUpdate(
          { _id: incident.ambulance, currentIncident: incident._id },
          { $set: { status: AMBULANCE_STATUS.AVAILABLE, currentIncident: null } },
          { new: true, session }
        );
      }
    }

    const now = new Date();
    const firstDispatch = incident.status === S.OPEN;
    const update = {
      $set: {
        status: S.DISPATCHED,
        ambulance: ambulance._id,
        hospital: hospital._id,
        divertOverridden: overridden,
        overrideReason: overridden ? overrideReason : null,
        dispatchedAt: incident.dispatchedAt || now,
      },
    };
    if (firstDispatch) update.$push = { statusHistory: { status: S.DISPATCHED, at: now, by: user ? user.id : null } };

    // Only succeeds if nobody changed the incident since we read it
    const updatedIncident = await Incident.findOneAndUpdate({ _id: incident._id, status: incident.status }, update, { new: true, session });
    if (!updatedIncident) throw conflict('The incident was changed by someone else. Reload and try again.');

    await logChange({
      action: firstDispatch ? 'INCIDENT_DISPATCHED' : 'INCIDENT_REASSIGNED',
      entity: 'Incident', entityId: incident._id,
      before: incident, after: updatedIncident, actorInfo: actorFromReq({ user }), isSimulated: !!incident.isSimulated, session,
      meta: {
        ambulance: ambulance.callSign, hospital: hospital.name, hospitalStatus,
        divertOverridden: overridden, overrideReason: overridden ? overrideReason : null,
      },
    });
    return { updated: updatedIncident, claimed: claimedAmbulance, released: releasedAmbulance };
  });

  await publish(updated, [claimed, released]);
  return hydrate(updated);
}

// ---------------------------------------------------------------------------
// Status changes after dispatch (paramedic steps, handover, cancel)
// ---------------------------------------------------------------------------

const FREE_AMBULANCE = { status: AMBULANCE_STATUS.AVAILABLE, currentIncident: null };
const AMBULANCE_AFTER = {
  [S.ON_SCENE]: { status: AMBULANCE_STATUS.ON_SCENE },
  [S.TRANSPORTING]: { status: AMBULANCE_STATUS.TRANSPORTING },
  [S.CLOSED]: FREE_AMBULANCE,      // handover confirmed: ambulance is free again
  [S.CANCELLED]: FREE_AMBULANCE,
  // ARRIVED_AT_ER: the ambulance stays TRANSPORTING (at the hospital) until handover
};
const ACTION_BY_STATUS = {
  [S.ON_SCENE]: 'INCIDENT_ON_SCENE',
  [S.TRANSPORTING]: 'INCIDENT_TRANSPORTING',
  [S.ARRIVED_AT_ER]: 'INCIDENT_ARRIVED_AT_ER',
  [S.CLOSED]: 'INCIDENT_CLOSED',
  [S.CANCELLED]: 'INCIDENT_CANCELLED',
};

// One place that performs a validated status change. Runs inside the caller's transaction:
// incident update + ambulance sync + cascades + audit records succeed or fail together.
async function applyTransition({ incident, to, user, session, extraSet = {} }) {
  assertTransition(incident.status, to);

  const now = new Date();
  const actorInfo = actorFromReq({ user });
  const isSimulated = !!incident.isSimulated;
  const set = { status: to, ...extraSet };
  let hospital = null; // set when the hospital's capacity changed

  if (to === S.ARRIVED_AT_ER) {
    set.arrivedAt = now;
    // FR-4: the patient takes a trauma bay (never below 0; DIVERT follows automatically at 0).
    // The ambulance still arrives and hands over if no bay is left; the incident just records that.
    if (incident.hospital) {
      const bay = await consumeTraumaBay(incident.hospital, session);
      set.bayConsumed = bay.consumed;
      if (bay.consumed) {
        hospital = bay.after;
        await logChange({
          action: 'HOSPITAL_BAY_CONSUMED', entity: 'Hospital', entityId: incident.hospital,
          before: auditView(bay.before), after: auditView(bay.after), actorInfo, isSimulated, session,
          meta: { incidentId: String(incident._id) },
        });
      }
    }
  }
  if (to === S.CLOSED) set.closedAt = now;
  if (to === S.CANCELLED) set.cancelledAt = now;

  const updated = await Incident.findOneAndUpdate(
    { _id: incident._id, status: incident.status },
    { $set: set, $push: { statusHistory: { status: to, at: now, by: user ? user.id : null } } },
    { new: true, session }
  );
  if (!updated) throw conflict('The incident was changed by someone else. Reload and try again.');

  let ambulance = null;
  if (AMBULANCE_AFTER[to] && incident.ambulance) {
    ambulance = await Ambulance.findOneAndUpdate(
      { _id: incident.ambulance, currentIncident: incident._id },
      { $set: AMBULANCE_AFTER[to] },
      { new: true, session }
    );
    if (!ambulance) throw conflict('The ambulance is no longer assigned to this incident');
  }

  // Blood: at handover CONFIRMED units become USED and the rest are released; on cancel all are released
  let blood = null;
  if (to === S.CLOSED || to === S.CANCELLED) {
    blood = await closeOutIncidentHolds({
      incident: updated, outcome: to === S.CLOSED ? 'HANDOVER' : 'CANCELLED', actorInfo, session, now,
    });
  }

  await logChange({
    action: ACTION_BY_STATUS[to], entity: 'Incident', entityId: incident._id,
    before: incident, after: updated, actorInfo, isSimulated, session,
    meta: { from: incident.status, to, ...('bayConsumed' in set ? { bayConsumed: set.bayConsumed } : {}) },
  });
  return { updated, ambulance, hospital, blood };
}

async function runTransition(id, mutate) {
  const { updated, ambulance, hospital, blood } = await tx.runInTransaction(async (session) => {
    const incident = await loadIncident(id, session);
    return mutate(incident, session);
  });
  // After the transaction has committed: tell connected clients
  await publish(updated, [ambulance]);
  if (hospital) events.emit('hospital:updated', serializeHospital(hospital)); // status may have flipped to DIVERT
  if (blood && (blood.used || blood.released)) notifyBlood(updated.hospital, updated._id, 'HOLD_CLOSED');
  return hydrate(updated);
}

// Paramedic one-tap buttons: ON_SCENE -> TRANSPORTING -> ARRIVED_AT_ER
async function paramedicTransition(user, id, to) {
  return runTransition(id, (incident, session) => {
    if (!user.ambulanceId || String(incident.ambulance) !== user.ambulanceId) {
      throw forbidden('This incident is not assigned to your ambulance');
    }
    if (!PARAMEDIC_TARGETS.includes(to)) {
      throw badRequest(`Paramedics can only set: ${PARAMEDIC_TARGETS.join(', ')}`, { allowed: PARAMEDIC_TARGETS });
    }
    return applyTransition({ incident, to, user, session });
  });
}

// Hospital staff confirm the physical handover: ARRIVED_AT_ER -> CLOSED, ambulance freed
async function handover(user, id) {
  return runTransition(id, (incident, session) => {
    if (!user.hospitalId || String(incident.hospital) !== user.hospitalId) {
      throw forbidden('This incident is not heading to your hospital');
    }
    return applyTransition({ incident, to: S.CLOSED, user, session });
  });
}

// Simulation engine: a status step performed by the system (no ownership check, SYSTEM audit actor)
async function systemTransition(id, to) {
  return runTransition(id, (incident, session) => applyTransition({ incident, to, user: null, session }));
}

// Dispatcher cancels (only before the patient is on board)
async function cancelIncident(user, id, reason) {
  return runTransition(id, (incident, session) =>
    applyTransition({ incident, to: S.CANCELLED, user, session, extraSet: { cancelReason: reason } }));
}

module.exports = {
  serializeIncident, hydrate, canView,
  listIncidents, getIncident, createIncident, dispatchIncident,
  paramedicTransition, handover, cancelIncident, systemTransition,
};
