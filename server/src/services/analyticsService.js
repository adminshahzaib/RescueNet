/**
 * FILE: src/services/analyticsService.js
 * WHAT IT DOES:
 *   Computes the admin KPI numbers (incident counts and timings, clinical alerts, blood holds,
 *   hospital occupancy, fleet utilisation) for a time window.
 * USES:      constants.js, models/index.js, services/hospitalService.js
 * USED BY:   routes/admin.routes.js
 */
const { Incident, Vital, BloodUnit, BloodReservation, Hospital, Ambulance } = require('../models');
const { INCIDENT_STATUS: S, AMBULANCE_STATUS, HOSPITAL_STATUS, BLOOD_GROUPS, THRESHOLDS } = require('../constants');
const { serializeHospital } = require('./hospitalService');

const MAX_INCIDENTS = 5000;   // KPI window cap (the numbers are computed in memory)
const ACTIVE = [S.OPEN, S.DISPATCHED, S.ON_SCENE, S.TRANSPORTING, S.ARRIVED_AT_ER];
const count = (rows, key) => rows.reduce((acc, r) => { acc[r[key]] = (acc[r[key]] || 0) + 1; return acc; }, {});
const round1 = (n) => Math.round(n * 10) / 10;

// Average of (b - a) in seconds over the incidents that have both timestamps; null when none do
function avgSeconds(rows, a, b) {
  const gaps = rows.filter((r) => r[a] && r[b]).map((r) => (new Date(r[b]) - new Date(r[a])) / 1000).filter((g) => g >= 0);
  return gaps.length ? Math.round(gaps.reduce((x, y) => x + y, 0) / gaps.length) : null;
}

// KPI cards for the admin dashboard. Window = incidents CREATED between from and to.
// Simulated (demo) data is left out unless asked for, so the demo never pollutes real numbers.
async function getKpis({ from, to, includeSimulated }) {
  const filter = { createdAt: { $gte: from, $lte: to } };
  if (!includeSimulated) filter.isSimulated = { $ne: true };
  const incidents = await Incident.find(filter).sort({ createdAt: -1 }).limit(MAX_INCIDENTS);
  const ids = incidents.map((i) => String(i._id));

  const [vitals, reservations, hospitalDocs, ambulanceDocs] = await Promise.all([
    ids.length ? Vital.find({ incident: { $in: ids }, isCritical: true }) : [],
    ids.length ? BloodReservation.find({ incident: { $in: ids } }) : [],
    Hospital.find({ isActive: true }),
    Ambulance.find({ isActive: true }),
  ]);
  const hospitalIds = hospitalDocs.map((h) => String(h._id));
  const units = hospitalIds.length ? await BloodUnit.find({ hospital: { $in: hospitalIds }, status: 'AVAILABLE' }) : [];

  // Incidents
  const completed = incidents.filter((i) => i.status === S.CLOSED).length;
  const cancelled = incidents.filter((i) => i.status === S.CANCELLED).length;
  const incidentKpis = {
    total: incidents.length,
    active: incidents.filter((i) => ACTIVE.includes(i.status)).length,
    completed,
    cancelled,
    byStatus: count(incidents, 'status'),
    bySeverity: count(incidents, 'severity'),
    divertOverrides: incidents.filter((i) => i.divertOverridden).length,
    // seconds
    avgDispatchSeconds: avgSeconds(incidents, 'createdAt', 'dispatchedAt'),       // reported -> ambulance assigned
    avgTransportSeconds: avgSeconds(incidents, 'dispatchedAt', 'arrivedAt'),      // assigned -> arrived at ER
    avgTotalToArrivalSeconds: avgSeconds(incidents, 'createdAt', 'arrivedAt'),    // reported -> arrived at ER
    avgHandoverSeconds: avgSeconds(incidents, 'arrivedAt', 'closedAt'),           // arrived -> hospital confirmed handover
  };

  // Clinical and blood
  const criticalIncidents = new Set(vitals.map((v) => String(v.incident)));
  const holdStates = count(reservations, 'state');
  const holdKpis = {
    placed: reservations.length,
    confirmed: (holdStates.CONFIRMED || 0) + (holdStates.USED || 0),
    released: holdStates.RELEASED || 0,
    expired: holdStates.EXPIRED || 0,
    pending: holdStates.PENDING || 0,
  };
  const clinical = {
    criticalReadings: vitals.length,
    incidentsWithCriticalVitals: criticalIncidents.size,
    bloodHolds: holdKpis,
  };

  // Hospitals (current state, not windowed) + how many patients each received in the window
  const received = count(incidents.filter((i) => i.hospital && i.arrivedAt), 'hospital');
  const hospitals = hospitalDocs.map((h) => {
    const view = serializeHospital(h);
    const mine = units.filter((u) => String(u.hospital) === view.id && new Date(u.expiryDate) > new Date());
    const lowBloodGroups = BLOOD_GROUPS.filter((g) => mine.filter((u) => u.bloodGroup === g).length < THRESHOLDS.LOW_BLOOD_STOCK);
    return {
      id: view.id, name: view.name, status: view.status,
      traumaBays: { available: view.availableTraumaBays, total: view.totalTraumaBays },
      occupancyPct: view.totalTraumaBays ? round1(((view.totalTraumaBays - view.availableTraumaBays) / view.totalTraumaBays) * 100) : 0,
      icuBeds: { available: view.availableIcuBeds, total: view.totalIcuBeds },
      ventilators: { available: view.availableVentilators, total: view.totalVentilators },
      lowBloodGroups,
      patientsReceived: received[view.id] || 0,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  // Fleet (current state)
  const byStatus = count(ambulanceDocs, 'status');
  const busy = ambulanceDocs.length - (byStatus[AMBULANCE_STATUS.AVAILABLE] || 0);
  const fleet = {
    total: ambulanceDocs.length,
    byStatus,
    utilizationPct: ambulanceDocs.length ? round1((busy / ambulanceDocs.length) * 100) : 0,
  };

  return {
    window: { from, to, includeSimulated: !!includeSimulated, truncated: incidents.length >= MAX_INCIDENTS },
    incidents: incidentKpis,
    clinical,
    hospitals,
    hospitalsOnDivert: hospitals.filter((h) => h.status === HOSPITAL_STATUS.DIVERT).length,
    fleet,
    generatedAt: new Date(),
  };
}

module.exports = { getKpis };
