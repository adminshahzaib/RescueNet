/**
 * FILE: src/services/simulationService.js
 * WHAT IT DOES:
 *   The demo simulation engine: a 2-second timer plays a scripted highway-trauma scenario through
 *   the REAL services (dispatch, GPS, vitals, crash, arrival). Supports start, pause, speed, manual
 *   crash and reset that restores the previous state.
 * USES:      constants.js, models/index.js, services/ambulanceService.js, services/auditService.js, services/hospitalService.js, services/incidentService.js, services/vitalsService.js, utils/errors.js, utils/events.js, utils/geo.js, utils/transaction.js
 * USED BY:   routes/simulation.routes.js, server.js
 */
const { Incident, Vital, BloodUnit, BloodReservation, Ambulance, Hospital, SimulationState } = require('../models');
const { INCIDENT_STATUS: S, AMBULANCE_STATUS, HOSPITAL_STATUS, SEVERITY } = require('../constants');
const events = require('../utils/events');
const tx = require('../utils/transaction');
const { logAudit, SYSTEM_ACTOR } = require('./auditService');
const { conflict, notFound } = require('../utils/errors');
const { fromPoint, toPoint } = require('../utils/geo');
const incidents = require('./incidentService');
const vitals = require('./vitalsService');
const ambulances = require('./ambulanceService');
const hospitals = require('./hospitalService');

// ---------------------------------------------------------------------------
// The scripted "Highway Trauma" scenario (Section 5). Times are SIMULATED seconds;
// one tick = 2 simulated seconds, so at 1x the whole run takes about 32 real seconds.
// ---------------------------------------------------------------------------
const TICK_SECONDS = 2;
const SPEEDS = [1, 2, 5];
const SCENARIO = Object.freeze({
  ambulanceCallSign: 'AMB-12',
  hospitalName: 'City General Hospital',
  scene: { lat: 33.652, lng: 73.045 },            // fictional highway crash site near Rawalpindi
  incident: { type: 'Highway Trauma', severity: SEVERITY.CRITICAL, locationLabel: 'Highway crash site (simulation)', description: 'Simulated multi-vehicle collision' },
  baseline: { systolic: 112, diastolic: 74, heartRate: 104, spo2: 95, bloodGroup: 'O_NEG', notes: 'Simulation: baseline reading' },
  crash: { systolic: 84, diastolic: 52, heartRate: 132, spo2: 87, bloodGroup: 'O_NEG', notes: 'Simulation: sudden deterioration' },
});

// Ordered script. `at` = simulated second. A step runs once, when elapsed time reaches `at`.
function buildSteps() {
  const steps = [{ id: 'DISPATCH', at: 0 }];
  for (const at of [2, 4, 6, 8]) steps.push({ id: `LEG1_${at}`, at, leg: 1, progress: at / 10 });
  steps.push({ id: 'ON_SCENE', at: 10 });
  steps.push({ id: 'TRANSPORTING', at: 14 });
  for (let at = 16; at <= 30; at += 2) steps.push({ id: `LEG2_${at}`, at, leg: 2, progress: (at - 14) / 16 });
  steps.push({ id: 'CRASH', at: 22 });
  steps.push({ id: 'ARRIVED_AT_ER', at: 32 });
  steps.push({ id: 'HANDOVER', at: 34, onlyIfAutoComplete: true });
  return steps;
}
const STEPS = buildSteps();
const stepsFor = (autoComplete) => STEPS.filter((s) => !s.onlyIfAutoComplete || autoComplete);
const lerp = (a, b, t) => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });

// ---------------------------------------------------------------------------
// State helpers
// ---------------------------------------------------------------------------
let timer = null;
let busy = false;                 // a tick is being processed: skip overlapping ticks
let queue = Promise.resolve();    // start / pause / reset / crash run one at a time
const serial = (fn) => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };

const getState = () => SimulationState.findOne({ key: 'main' });
const saveState = (set, extra = {}) => {
  const update = { ...extra };
  if (Object.keys(set).length) update.$set = set;
  return SimulationState.findOneAndUpdate({ key: 'main' }, update, { new: true, upsert: true });
};
// Wait until a tick that is already running has finished (reset / manual crash must not overlap it)
const idle = async () => { while (busy) await new Promise((r) => setTimeout(r, 10)); };

function serializeState(st) {
  const s = st || { status: 'IDLE', speedMultiplier: 1, tick: 0, fired: [], autoComplete: false };
  const steps = stepsFor(!!s.autoComplete);
  const elapsed = (s.tick || 0) * TICK_SECONDS;
  const next = steps.find((x) => !(s.fired || []).includes(x.id));
  return {
    status: s.status,
    speed: s.speedMultiplier,
    autoComplete: !!s.autoComplete,
    scenario: 'HIGHWAY_TRAUMA',
    tick: s.tick || 0,
    elapsedSeconds: elapsed,
    totalSeconds: steps[steps.length - 1].at,
    nextStep: next ? { id: next.id, at: next.at } : null,
    incidentId: s.incident ? String(s.incident) : null,
    crashTriggered: !!s.crashTriggered,
    lastError: s.lastError || null,
    startedAt: s.startedAt || null,
    completedAt: s.completedAt || null,
  };
}

async function publishStatus() {
  const status = serializeState(await getState());
  events.emit('simulation:updated', status);
  return status;
}

const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };
const startTimer = (speed) => {
  stopTimer();
  timer = setInterval(() => { tick().catch((err) => console.error('Simulation tick failed:', err.message)); }, TICK_SECONDS * 1000 / speed);
  if (timer.unref) timer.unref();
};

const snapshotHospital = (h) => ({
  id: String(h._id), availableTraumaBays: h.availableTraumaBays, availableIcuBeds: h.availableIcuBeds,
  availableVentilators: h.availableVentilators, statusOverride: h.statusOverride || null,
});
const snapshotAmbulance = (a) => ({
  id: String(a._id), status: a.status, currentIncident: a.currentIncident ? String(a.currentIncident) : null,
  location: fromPoint(a.currentLocation), lastLocationAt: a.lastLocationAt || null,
});

// ---------------------------------------------------------------------------
// Start / resume
// ---------------------------------------------------------------------------
async function start(user, { speed = 1, autoComplete = false } = {}) {
  return serial(async () => {
    const current = await getState();

    if (current && current.status === 'RUNNING') throw conflict('The simulation is already running');
    if (current && current.status === 'COMPLETED') throw conflict('The simulation has finished. Reset it before starting again.');

    // Resume a paused run
    if (current && current.status === 'PAUSED' && current.incident) {
      await saveState({ status: 'RUNNING', speedMultiplier: speed, lastError: null });
      startTimer(speed);
      return publishStatus();
    }

    // Fresh start: check the preconditions first, change nothing if any fails
    const ambulance = (await Ambulance.find({ callSign: SCENARIO.ambulanceCallSign, isActive: true }))[0];
    if (!ambulance) throw notFound(`Simulation ambulance ${SCENARIO.ambulanceCallSign} was not found. Run the seed first.`);
    if (ambulance.status !== AMBULANCE_STATUS.AVAILABLE) {
      throw conflict(`${ambulance.callSign} is not available (status: ${ambulance.status})`);
    }
    const hospital = (await Hospital.find({ name: SCENARIO.hospitalName, isActive: true }))[0];
    if (!hospital) throw notFound(`Simulation hospital "${SCENARIO.hospitalName}" was not found. Run the seed first.`);
    if (hospitals.effectiveStatus(hospital) === HOSPITAL_STATUS.DIVERT) {
      throw conflict(`${hospital.name} is on DIVERT, so the scenario cannot start`);
    }

    await saveState({
      status: 'RUNNING', speedMultiplier: speed, autoComplete, tick: 0, fired: [], crashTriggered: false,
      incident: null, lastError: null, startedAt: new Date(), completedAt: null,
      hospitalSnapshot: snapshotHospital(hospital), ambulanceSnapshot: snapshotAmbulance(ambulance),
    });
    await logAudit({ ...SYSTEM_ACTOR, action: 'SIMULATION_STARTED', entity: 'Simulation', entityId: 'main', after: { speed, autoComplete, requestedBy: user ? user.id : null }, isSimulated: true });

    await tick();        // t = 0: create and dispatch the incident right away, so the caller sees it work
    const st = await getState();
    if (st.status === 'RUNNING') startTimer(speed);
    return publishStatus();
  });
}

// ---------------------------------------------------------------------------
// One tick = run every step that is due
// ---------------------------------------------------------------------------
async function tick() {
  if (busy) return;
  busy = true;
  try {
    let st = await getState();
    if (!st || st.status !== 'RUNNING') { stopTimer(); return; }

    const elapsed = st.tick * TICK_SECONDS;
    const due = stepsFor(st.autoComplete).filter((s) => s.at <= elapsed && !st.fired.includes(s.id));
    try {
      for (const step of due) {
        const skip = step.id === 'CRASH' && st.crashTriggered;     // already triggered by hand
        if (!skip) await runStep(step, st);
        st = await saveState({ }, { $push: { fired: step.id } });
      }
    } catch (err) {
      // Never leave a half-running scenario: pause and show the reason
      stopTimer();
      await saveState({ status: 'PAUSED', lastError: err.message });
      await publishStatus();
      return;
    }

    const remaining = stepsFor(st.autoComplete).filter((s) => !st.fired.includes(s.id));
    if (remaining.length === 0) {
      stopTimer();
      await saveState({ status: 'COMPLETED', completedAt: new Date() });
      await logAudit({ ...SYSTEM_ACTOR, action: 'SIMULATION_COMPLETED', entity: 'Simulation', entityId: 'main', isSimulated: true });
    } else {
      await saveState({ tick: st.tick + 1 });
    }
    await publishStatus();
  } finally {
    busy = false;
  }
}

async function runStep(step, st) {
  const sim = await getState();
  const snapshot = sim.ambulanceSnapshot;
  const ambulanceId = snapshot.id;
  const hospitalId = sim.hospitalSnapshot.id;
  const incidentId = sim.incident ? String(sim.incident) : null;

  switch (step.id) {
    case 'DISPATCH': {
      // After a failed attempt the incident may already exist: reuse it instead of creating a second one
      let id = incidentId;
      if (!id) {
        const created = await incidents.createIncident(null, { ...SCENARIO.incident, location: SCENARIO.scene }, { isSimulated: true });
        id = created.id;
        await saveState({ incident: id });
      }
      await incidents.dispatchIncident(null, id, { ambulanceId, hospitalId });
      return;
    }
    case 'ON_SCENE':
      await ambulances.updateLocation(ambulanceId, SCENARIO.scene);
      await incidents.systemTransition(incidentId, S.ON_SCENE);
      return;
    case 'TRANSPORTING':
      await incidents.systemTransition(incidentId, S.TRANSPORTING);
      await vitals.submitVitals(null, incidentId, SCENARIO.baseline);
      return;
    case 'CRASH':
      await vitals.submitVitals(null, incidentId, SCENARIO.crash);
      return;
    case 'ARRIVED_AT_ER':
      await incidents.systemTransition(incidentId, S.ARRIVED_AT_ER);
      return;
    case 'HANDOVER':
      await incidents.systemTransition(incidentId, S.CLOSED);
      return;
    default: {
      // GPS legs: base -> scene, then scene -> hospital
      const hospital = await Hospital.findById(hospitalId);
      const from = step.leg === 1 ? snapshot.location : SCENARIO.scene;
      const to = step.leg === 1 ? SCENARIO.scene : fromPoint(hospital.location);
      await ambulances.updateLocation(ambulanceId, lerp(from, to, step.progress));
    }
  }
}

// ---------------------------------------------------------------------------
// Pause, speed, manual vital crash
// ---------------------------------------------------------------------------
async function pause() {
  return serial(async () => {
    const st = await getState();
    if (!st || st.status !== 'RUNNING') throw conflict('The simulation is not running');
    stopTimer();
    await saveState({ status: 'PAUSED' });
    return publishStatus();
  });
}

async function setSpeed(speed) {
  return serial(async () => {
    const st = await getState();
    if (!st || !['RUNNING', 'PAUSED'].includes(st.status)) throw conflict('The simulation is not active');
    await saveState({ speedMultiplier: speed });
    if (st.status === 'RUNNING') startTimer(speed);
    return publishStatus();
  });
}

// "Trigger Vital Crash": send the critical reading now instead of waiting for t = 22
async function triggerCrash() {
  return serial(async () => {
    await idle();
    const st = await getState();
    if (!st || !['RUNNING', 'PAUSED'].includes(st.status) || !st.incident) throw conflict('The simulation is not active');
    if (st.crashTriggered || st.fired.includes('CRASH')) throw conflict('The vital crash has already happened');
    const incident = await Incident.findById(st.incident);
    if (!incident || incident.status !== S.TRANSPORTING) {
      throw conflict(`The patient must be on board (TRANSPORTING) first; the incident is ${incident ? incident.status : 'missing'}`);
    }
    await vitals.submitVitals(null, String(st.incident), SCENARIO.crash);
    await saveState({ crashTriggered: true });
    return publishStatus();
  });
}

// ---------------------------------------------------------------------------
// Reset: remove simulated data and put the hospital and ambulance back as they were
// ---------------------------------------------------------------------------
async function reset(user) {
  return serial(async () => {
    stopTimer();
    await idle();
    const st = await getState();
    const simIncidents = await Incident.find({ isSimulated: true });
    const ids = simIncidents.map((i) => String(i._id));
    let restored = { hospital: null, ambulance: null };

    await tx.runInTransaction(async (session) => {
      if (ids.length) {
        // Blood held for simulated incidents goes back on the shelf
        await BloodUnit.updateMany(
          { incident: { $in: ids } },
          { $set: { status: 'AVAILABLE', incident: null, holdExpiresAt: null } },
          { session }
        );
        await BloodReservation.deleteMany({ incident: { $in: ids } }, { session });
        await Vital.deleteMany({ isSimulated: true }, { session });
        await Incident.deleteMany({ isSimulated: true }, { session });
      }
      if (st && st.hospitalSnapshot) {
        const h = st.hospitalSnapshot;
        restored.hospital = await Hospital.findOneAndUpdate({ _id: h.id }, { $set: {
          availableTraumaBays: h.availableTraumaBays, availableIcuBeds: h.availableIcuBeds,
          availableVentilators: h.availableVentilators, statusOverride: h.statusOverride,
        } }, { new: true, session });
      }
      if (st && st.ambulanceSnapshot) {
        const a = st.ambulanceSnapshot;
        restored.ambulance = await Ambulance.findOneAndUpdate({ _id: a.id }, { $set: {
          status: a.status, currentIncident: a.currentIncident, currentLocation: toPoint(a.location), lastLocationAt: a.lastLocationAt,
        } }, { new: true, session });
      }
      await SimulationState.findOneAndUpdate({ key: 'main' }, { $set: {
        status: 'IDLE', tick: 0, fired: [], crashTriggered: false, incident: null, lastError: null,
        hospitalSnapshot: null, ambulanceSnapshot: null, startedAt: null, completedAt: null,
      } }, { new: true, upsert: true, session });
      await logAudit({
        ...SYSTEM_ACTOR, action: 'SIMULATION_RESET', entity: 'Simulation', entityId: 'main',
        after: { removedIncidents: ids.length, requestedBy: user ? user.id : null }, isSimulated: true, session,
      });
    });

    // After commit: tell clients to drop the simulated incident and show the restored values
    for (const i of simIncidents) {
      events.emit('simulation:removed', {
        incidentId: String(i._id), ambulanceId: i.ambulance ? String(i.ambulance) : null, hospitalId: i.hospital ? String(i.hospital) : null,
      });
    }
    if (restored.hospital) events.emit('hospital:updated', hospitals.serializeHospital(restored.hospital));
    if (restored.ambulance) {
      const payload = ambulances.serializeAmbulance(restored.ambulance);
      events.emit('ambulance:updated', payload);
      events.emit('ambulance:location', payload);
    }
    if (restored.hospital) events.emit('blood:updated', { hospitalId: String(restored.hospital._id), change: 'SIMULATION_RESET' });
    return publishStatus();
  });
}

async function getStatus() { return serializeState(await getState()); }

// After a server restart a run cannot continue (the timer is gone): show it as paused so the admin can resume or reset
async function recoverOnBoot() {
  const st = await getState();
  if (st && st.status === 'RUNNING') await saveState({ status: 'PAUSED', lastError: 'Server restarted while running' });
}

// Server shutdown: stop the timer (the run stays in the database as RUNNING and is shown as PAUSED after the next start)
const shutdown = () => stopTimer();

module.exports = { shutdown, SPEEDS, SCENARIO, start, pause, setSpeed, triggerCrash, reset, getStatus, recoverOnBoot, tick, serializeState };
