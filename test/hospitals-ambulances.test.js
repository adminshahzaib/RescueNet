// Hospital + ambulance route tests. Models are replaced by small in-memory fakes (no database).
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { Hospital, Ambulance, AuditLog } = require('../src/models');
const app = require('../src/app');
const events = require('../src/utils/events');
const { signAccessToken } = require('../src/utils/tokens');
const { autoStatus, effectiveStatus } = require('../src/services/hospitalService');
const { haversineKm, etaMinutes } = require('../src/utils/geo');
const { ROLES } = require('../src/constants');

// ---------- ids ----------
const id = (c) => c.repeat(24);
const H_CG = id('a'), H_CAP = id('b'), H_MARG = id('c'), H_OLD = id('d');
const A1 = id('1'), A2 = id('2'), A3 = id('3'), A_BUSY = id('4');
const U = id('9');

// ---------- fakes ----------
let hospitals, ambulances, audits;
const matches = (doc, filter) => Object.entries(filter).every(([k, v]) => {
  if (v && typeof v === 'object' && '$gte' in v) return doc[k] >= v.$gte;
  return String(doc[k]) === String(v);
});
const withLean = (value) => {
  const p = Promise.resolve(value);
  p.lean = () => Promise.resolve(value ? JSON.parse(JSON.stringify(value)) : null);
  return p;
};
Hospital.find = (q = {}) => withLean(hospitals.filter((h) => matches(h, q)));
Hospital.findById = (i) => withLean(hospitals.find((h) => h._id === i) || null);
Hospital.findOneAndUpdate = async (q, upd) => {
  const h = hospitals.find((x) => matches(x, q));
  if (!h) return null;
  Object.assign(h, upd.$set);
  return h;
};
Ambulance.find = (q = {}) => withLean(ambulances.filter((a) => matches(a, q)));
Ambulance.findById = (i) => withLean(ambulances.find((a) => a._id === i) || null);
Ambulance.findOneAndUpdate = async (q, upd) => {
  const a = ambulances.find((x) => matches(x, q));
  if (!a) return null;
  Object.assign(a, upd.$set);
  return a;
};
AuditLog.create = async (d) => { audits.push(Array.isArray(d) ? d[0] : d); };

const pt = (lat, lng) => ({ type: 'Point', coordinates: [lng, lat] });
const hosp = (_id, name, lat, lng, total, available) => ({
  _id, name, address: 'x', location: pt(lat, lng), isActive: true, statusOverride: null,
  totalTraumaBays: total, availableTraumaBays: available,
  totalIcuBeds: 10, availableIcuBeds: 10, totalVentilators: 5, availableVentilators: 5,
});
const amb = (_id, callSign, status, lat, lng) => ({
  _id, callSign, status, isActive: true, currentIncident: null, lastLocationAt: null,
  currentLocation: pt(lat, lng), baseLocation: pt(lat, lng),
});

beforeEach(() => {
  audits = [];
  hospitals = [
    hosp(H_CG, 'City General Hospital', 33.5973, 73.0551, 6, 6),
    hosp(H_CAP, 'Capital Medical Center', 33.7077, 73.0369, 8, 8),
    hosp(H_MARG, 'Margalla Trauma Institute', 33.7294, 73.0905, 5, 0),
    { ...hosp(H_OLD, 'Closed Hospital', 33.6, 73.0, 4, 4), isActive: false },
  ];
  ambulances = [
    amb(A1, 'AMB-01', 'AVAILABLE', 33.6900, 73.0400),
    amb(A2, 'AMB-02', 'AVAILABLE', 33.5700, 73.0100),
    amb(A3, 'AMB-12', 'AVAILABLE', 33.6300, 73.0480),
    amb(A_BUSY, 'AMB-08', 'TRANSPORTING', 33.5975, 73.0552), // closest to City General but not available
  ];
});

// ---------- http helper ----------
let server, base;
before(() => { server = app.listen(0); base = `http://localhost:${server.address().port}`; });
after(() => server.close());

const tokens = {
  dispatcher: signAccessToken({ _id: U, role: ROLES.DISPATCHER }),
  admin: signAccessToken({ _id: U, role: ROLES.ADMIN }),
  staffCG: signAccessToken({ _id: U, role: ROLES.HOSPITAL_STAFF, hospital: H_CG }),
  paramedic1: signAccessToken({ _id: U, role: ROLES.PARAMEDIC, ambulance: A1 }),
};
const call = async (method, path, { token, body } = {}) => {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const t = await res.text();
  return { status: res.status, json: t ? JSON.parse(t) : null };
};

// ---------- pure functions ----------
test('autoStatus: 0 bays = DIVERT, <= 20% = BUSY, otherwise NORMAL', () => {
  assert.equal(autoStatus(0, 6), 'DIVERT');
  assert.equal(autoStatus(1, 6), 'BUSY');   // 1 <= 1.2
  assert.equal(autoStatus(2, 6), 'NORMAL');
  assert.equal(autoStatus(1, 5), 'BUSY');   // exactly 20%
  assert.equal(autoStatus(1, 3), 'NORMAL');
  assert.equal(autoStatus(0, 0), 'DIVERT');
});

test('a manual override pins the status', () => {
  assert.equal(effectiveStatus({ availableTraumaBays: 8, totalTraumaBays: 8, statusOverride: 'DIVERT' }), 'DIVERT');
  assert.equal(effectiveStatus({ availableTraumaBays: 0, totalTraumaBays: 8, statusOverride: 'NORMAL' }), 'NORMAL');
  assert.equal(effectiveStatus({ availableTraumaBays: 0, totalTraumaBays: 8, statusOverride: null }), 'DIVERT');
});

test('haversine and ETA', () => {
  const km = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
  assert.ok(Math.abs(km - 111.19) < 0.5);
  assert.equal(haversineKm({ lat: 33.6, lng: 73 }, { lat: 33.6, lng: 73 }), 0);
  assert.equal(etaMinutes(50), 60);
  assert.equal(etaMinutes(25), 30);
  assert.equal(etaMinutes(0), 0);
});

// ---------- hospitals: reading ----------
test('GET /api/hospitals: dispatcher sees active hospitals with derived status; others are refused', async () => {
  const r = await call('GET', '/api/hospitals', { token: tokens.dispatcher });
  assert.equal(r.status, 200);
  assert.equal(r.json.hospitals.length, 3); // inactive one hidden
  const marg = r.json.hospitals.find((h) => h.name.startsWith('Margalla'));
  assert.equal(marg.status, 'DIVERT');
  assert.equal(marg.acceptingPatients, false);
  assert.equal(r.json.hospitals.find((h) => h.name.startsWith('City')).status, 'NORMAL');
  assert.equal(r.json.hospitals[0].name, 'Capital Medical Center'); // alphabetical without lat/lng
  assert.equal((await call('GET', '/api/hospitals', { token: tokens.admin })).status, 200);
  assert.equal((await call('GET', '/api/hospitals', { token: tokens.staffCG })).status, 403);
  assert.equal((await call('GET', '/api/hospitals', { token: tokens.paramedic1 })).status, 403);
  assert.equal((await call('GET', '/api/hospitals')).status, 401);
});

test('GET /api/hospitals?lat&lng adds distance + ETA and sorts nearest first', async () => {
  const r = await call('GET', '/api/hospitals?lat=33.5973&lng=73.0551', { token: tokens.dispatcher });
  assert.equal(r.status, 200);
  assert.equal(r.json.hospitals[0].name, 'City General Hospital');
  assert.equal(r.json.hospitals[0].distanceKm, 0);
  assert.ok(r.json.hospitals[1].distanceKm > 0);
  assert.ok(r.json.hospitals[1].etaMinutes >= 1);
  const distances = r.json.hospitals.map((h) => h.distanceKm);
  assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
  assert.equal((await call('GET', '/api/hospitals?lat=33.5', { token: tokens.dispatcher })).status, 422);   // only one coordinate
  assert.equal((await call('GET', '/api/hospitals?lat=999&lng=73', { token: tokens.dispatcher })).status, 422);
});

test('GET /api/hospitals/:id: staff only for their own hospital', async () => {
  assert.equal((await call('GET', `/api/hospitals/${H_CG}`, { token: tokens.staffCG })).status, 200);
  assert.equal((await call('GET', `/api/hospitals/${H_CAP}`, { token: tokens.staffCG })).status, 403);
  const d = await call('GET', `/api/hospitals/${H_CAP}`, { token: tokens.dispatcher });
  assert.equal(d.status, 200);
  assert.equal(d.json.hospital.name, 'Capital Medical Center');
  assert.deepEqual(Object.keys(d.json.hospital.location), ['lat', 'lng']);
  assert.equal((await call('GET', `/api/hospitals/${id('e')}`, { token: tokens.dispatcher })).status, 404);
  assert.equal((await call('GET', `/api/hospitals/${H_OLD}`, { token: tokens.dispatcher })).status, 404); // inactive
  assert.equal((await call('GET', '/api/hospitals/not-an-id', { token: tokens.dispatcher })).status, 422);
});

// ---------- hospitals: capacity ----------
test('PATCH capacity: staff set absolute values for their own hospital; status, audit and event follow', async () => {
  const emitted = [];
  const listener = (h) => emitted.push(h);
  events.on('hospital:updated', listener);
  try {
    const r = await call('PATCH', `/api/hospitals/${H_CG}/capacity`, { token: tokens.staffCG, body: { availableTraumaBays: 0, availableVentilators: 3 } });
    assert.equal(r.status, 200);
    assert.equal(r.json.hospital.availableTraumaBays, 0);
    assert.equal(r.json.hospital.availableVentilators, 3);
    assert.equal(r.json.hospital.status, 'DIVERT'); // flipped automatically at 0 bays
    assert.equal(hospitals[0].availableTraumaBays, 0);

    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].status, 'DIVERT');

    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, 'HOSPITAL_CAPACITY_UPDATED');
    assert.equal(audits[0].entityId, H_CG);
    assert.deepEqual(audits[0].before, { availableTraumaBays: 6, availableVentilators: 5, status: 'NORMAL' });
    assert.deepEqual(audits[0].after, { availableTraumaBays: 0, availableVentilators: 3, status: 'DIVERT' });

    // raising it again returns the hospital to NORMAL
    const back = await call('PATCH', `/api/hospitals/${H_CG}/capacity`, { token: tokens.staffCG, body: { availableTraumaBays: 6 } });
    assert.equal(back.json.hospital.status, 'NORMAL');
  } finally {
    events.off('hospital:updated', listener);
  }
});

test('PATCH capacity: bounds and validation (no change, no audit)', async () => {
  const patch = (body, token = tokens.staffCG, hid = H_CG) => call('PATCH', `/api/hospitals/${hid}/capacity`, { token, body });
  const tooMany = await patch({ availableTraumaBays: 7 }); // total is 6
  assert.equal(tooMany.status, 422);
  assert.equal(tooMany.json.error.details[0].field, 'availableTraumaBays');
  assert.equal((await patch({ availableTraumaBays: -1 })).status, 422);
  assert.equal((await patch({ availableTraumaBays: 1.5 })).status, 422);
  assert.equal((await patch({ availableTraumaBays: '3' })).status, 422);
  assert.equal((await patch({})).status, 422);
  assert.equal((await patch({ totalTraumaBays: 100 })).status, 422); // totals are admin-only, not accepted here
  assert.equal((await patch({ availableIcuBeds: 11 })).status, 422);
  assert.equal(hospitals[0].availableTraumaBays, 6);
  assert.equal(audits.length, 0);
});

test('PATCH capacity: role and facility rules', async () => {
  const body = { availableTraumaBays: 2 };
  assert.equal((await call('PATCH', `/api/hospitals/${H_CAP}/capacity`, { token: tokens.staffCG, body })).status, 403); // other hospital
  assert.equal((await call('PATCH', `/api/hospitals/${H_CG}/capacity`, { token: tokens.dispatcher, body })).status, 403);
  assert.equal((await call('PATCH', `/api/hospitals/${H_CG}/capacity`, { token: tokens.paramedic1, body })).status, 403);
  assert.equal((await call('PATCH', `/api/hospitals/${H_CG}/capacity`, { body })).status, 401);
  assert.equal(hospitals[0].availableTraumaBays, 6);
  assert.equal(audits.length, 0);
});

// ---------- hospitals: override ----------
test('PATCH status-override: pin DIVERT despite free bays, then clear it', async () => {
  const url = `/api/hospitals/${H_CG}/status-override`;
  const on = await call('PATCH', url, { token: tokens.staffCG, body: { override: 'DIVERT' } });
  assert.equal(on.status, 200);
  assert.equal(on.json.hospital.status, 'DIVERT');
  assert.equal(on.json.hospital.autoStatus, 'NORMAL');
  assert.equal(on.json.hospital.statusOverride, 'DIVERT');
  assert.equal(audits[0].action, 'HOSPITAL_STATUS_OVERRIDE_CHANGED');
  assert.deepEqual(audits[0].before, { statusOverride: null, status: 'NORMAL' });
  assert.deepEqual(audits[0].after, { statusOverride: 'DIVERT', status: 'DIVERT' });

  const off = await call('PATCH', url, { token: tokens.staffCG, body: { override: null } });
  assert.equal(off.json.hospital.status, 'NORMAL');
  assert.equal(off.json.hospital.statusOverride, null);

  assert.equal((await call('PATCH', url, { token: tokens.staffCG, body: { override: 'CLOSED' } })).status, 422);
  assert.equal((await call('PATCH', url, { token: tokens.staffCG, body: {} })).status, 422);
  assert.equal((await call('PATCH', `/api/hospitals/${H_CAP}/status-override`, { token: tokens.staffCG, body: { override: 'DIVERT' } })).status, 403);
  assert.equal((await call('PATCH', url, { token: tokens.dispatcher, body: { override: 'DIVERT' } })).status, 403);
});

// ---------- ambulances ----------
test('GET /api/ambulances: dispatcher/admin only, optional status filter', async () => {
  const all = await call('GET', '/api/ambulances', { token: tokens.dispatcher });
  assert.equal(all.status, 200);
  assert.equal(all.json.ambulances.length, 4);
  assert.deepEqual(all.json.ambulances.map((a) => a.callSign), ['AMB-01', 'AMB-02', 'AMB-08', 'AMB-12']);
  const moving = await call('GET', '/api/ambulances?status=TRANSPORTING', { token: tokens.admin });
  assert.deepEqual(moving.json.ambulances.map((a) => a.callSign), ['AMB-08']);
  assert.equal((await call('GET', '/api/ambulances?status=FLYING', { token: tokens.dispatcher })).status, 422);
  assert.equal((await call('GET', '/api/ambulances', { token: tokens.staffCG })).status, 403); // hospitals must not see the fleet
  assert.equal((await call('GET', '/api/ambulances', { token: tokens.paramedic1 })).status, 403);
});

test('GET /api/ambulances/nearest: available only, nearest first, with distance and ETA', async () => {
  const r = await call('GET', '/api/ambulances/nearest?lat=33.5973&lng=73.0551&limit=2', { token: tokens.dispatcher });
  assert.equal(r.status, 200);
  assert.equal(r.json.ambulances.length, 2);
  assert.ok(!r.json.ambulances.some((a) => a.callSign === 'AMB-08')); // busy one excluded even though it is closest
  assert.ok(r.json.ambulances.every((a) => a.status === 'AVAILABLE'));
  assert.ok(r.json.ambulances[0].distanceKm <= r.json.ambulances[1].distanceKm);
  assert.equal(r.json.ambulances[0].callSign, 'AMB-12');
  assert.ok(r.json.ambulances[0].etaMinutes >= 1);
  const dflt = await call('GET', '/api/ambulances/nearest?lat=33.5973&lng=73.0551', { token: tokens.dispatcher });
  assert.equal(dflt.json.ambulances.length, 3); // default limit 3 (only 3 available)
  assert.equal((await call('GET', '/api/ambulances/nearest?lat=200&lng=73', { token: tokens.dispatcher })).status, 422);
  assert.equal((await call('GET', '/api/ambulances/nearest', { token: tokens.dispatcher })).status, 422);
  assert.equal((await call('GET', '/api/ambulances/nearest?lat=33&lng=73', { token: tokens.paramedic1 })).status, 403);
});

test('GET /api/ambulances/:id: paramedic only for their own ambulance', async () => {
  assert.equal((await call('GET', `/api/ambulances/${A1}`, { token: tokens.paramedic1 })).status, 200);
  assert.equal((await call('GET', `/api/ambulances/${A2}`, { token: tokens.paramedic1 })).status, 403);
  assert.equal((await call('GET', `/api/ambulances/${A2}`, { token: tokens.dispatcher })).status, 200);
  assert.equal((await call('GET', `/api/ambulances/${A1}`, { token: tokens.staffCG })).status, 403);
  assert.equal((await call('GET', `/api/ambulances/${id('5')}`, { token: tokens.dispatcher })).status, 404);
});

test('PATCH /api/ambulances/:id/location: own ambulance, emits an event, not audited', async () => {
  const emitted = [];
  const listener = (a) => emitted.push(a);
  events.on('ambulance:location', listener);
  try {
    const r = await call('PATCH', `/api/ambulances/${A1}/location`, { token: tokens.paramedic1, body: { lat: 33.65, lng: 73.05 } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.ambulance.location, { lat: 33.65, lng: 73.05 });
    assert.ok(r.json.ambulance.lastLocationAt);
    assert.deepEqual(ambulances[0].currentLocation.coordinates, [73.05, 33.65]); // stored as [lng, lat]
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].callSign, 'AMB-01');
    assert.equal(audits.length, 0);
  } finally {
    events.off('ambulance:location', listener);
  }
  const loc = { lat: 33.6, lng: 73.0 };
  assert.equal((await call('PATCH', `/api/ambulances/${A2}/location`, { token: tokens.paramedic1, body: loc })).status, 403);
  assert.equal((await call('PATCH', `/api/ambulances/${A1}/location`, { token: tokens.dispatcher, body: loc })).status, 403);
  assert.equal((await call('PATCH', `/api/ambulances/${A1}/location`, { token: tokens.paramedic1, body: { lat: 95, lng: 73 } })).status, 422);
  assert.equal((await call('PATCH', `/api/ambulances/${A1}/location`, { token: tokens.paramedic1, body: { lat: 33 } })).status, 422);
  assert.equal((await call('PATCH', `/api/ambulances/${A1}/location`, { token: tokens.paramedic1, body: { lat: '33', lng: '73' } })).status, 422);
});
