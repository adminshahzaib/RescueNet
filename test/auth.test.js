// Audit tests. AuditLog.create is replaced by an in-memory fake (no database needed).
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { AuditLog } = require('../src/models');
const { audit } = require('../src/middleware/audit');
const { logChange, logAudit, SYSTEM_ACTOR } = require('../src/services/auditService');
const { diffObjects } = require('../src/utils/diff');
const { errorHandler } = require('../src/middleware/errorHandler');
const { notFound, forbidden } = require('../src/utils/errors');

// ---------- fake AuditLog.create (30 ms delay, can be told to fail) ----------
let audits, failWrites;
AuditLog.create = async (docOrArray, opts) => {
  await new Promise((r) => setTimeout(r, 30));
  if (failWrites) throw new Error('db down');
  const d = Array.isArray(docOrArray) ? docOrArray[0] : docOrArray;
  audits.push({ ...d, _session: opts && opts.session });
};

// ---------- tiny app with fake data ----------
let db;
let server, base;
before(() => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: 'u-staff', role: 'HOSPITAL_STAFF' }; next(); });

  app.patch('/hospitals/:id/beds',
    audit({ action: 'HOSPITAL_CAPACITY_UPDATED', entity: 'Hospital', getBefore: (req) => db.hospitals[req.params.id] }),
    (req, res, next) => {
      const h = db.hospitals[req.params.id];
      if (!h) return next(notFound('Hospital not found'));
      h.availableTraumaBays = req.body.availableTraumaBays; // modifies the SAME object that "before" came from
      h.updatedAt = 'changed';
      res.locals.auditAfter = h;
      res.json(h);
    });

  app.post('/incidents', audit({ action: 'INCIDENT_CREATED', entity: 'Incident' }), (req, res) => {
    res.status(201).json({ id: 'inc-1', type: req.body.type, passwordHash: 'secret-hash', status: 'OPEN' });
  });

  app.delete('/blood/:id',
    audit({ action: 'BLOOD_UNIT_DELETED', entity: 'BloodUnit', getBefore: () => ({ id: 'b1', bloodGroup: 'O_NEG', status: 'AVAILABLE' }) }),
    (_req, res) => res.status(204).end());

  app.get('/hospitals/:id', audit({ action: 'SHOULD_NOT_LOG', entity: 'Hospital' }), (req, res) => res.json(db.hospitals[req.params.id]));
  app.patch('/missing/:id', audit({ action: 'NEVER', entity: 'Hospital' }), (_q, _r, next) => next(notFound('nope')));
  app.patch('/denied/:id', audit({ action: 'NEVER', entity: 'Hospital' }), (_q, _r, next) => next(forbidden()));
  app.patch('/invalid/:id', audit({ action: 'NEVER', entity: 'Hospital' }), (_q, res) => res.status(422).json({ error: 'bad' }));

  app.use(errorHandler);
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  audits = [];
  failWrites = false;
  db = { hospitals: { h1: { id: 'h1', name: 'City General', availableTraumaBays: 5, totalIcuBeds: 12, updatedAt: 'old' } } };
});

const call = async (method, path, body) => {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text();
  return { status: res.status, json: t ? JSON.parse(t) : null };
};

// ---------- middleware ----------
test('update: records actor, action, entity, id and ONLY the changed fields', async () => {
  const r = await call('PATCH', '/hospitals/h1/beds', { availableTraumaBays: 4 });
  assert.equal(r.status, 200);
  assert.equal(audits.length, 1);
  const a = audits[0];
  assert.equal(a.actor, 'u-staff');
  assert.equal(a.role, 'HOSPITAL_STAFF');
  assert.equal(a.action, 'HOSPITAL_CAPACITY_UPDATED');
  assert.equal(a.entity, 'Hospital');
  assert.equal(a.entityId, 'h1');
  assert.deepEqual(a.before, { availableTraumaBays: 5 }); // snapshot taken before the handler changed it
  assert.deepEqual(a.after, { availableTraumaBays: 4 });  // updatedAt and unchanged fields are left out
  assert.equal(a.meta.method, 'PATCH');
  assert.equal(a.meta.path, '/hospitals/h1/beds');
  assert.equal(a.meta.status, 200);
});

test('the audit record exists by the time the client receives the response', async () => {
  await call('PATCH', '/hospitals/h1/beds', { availableTraumaBays: 3 });
  assert.equal(audits.length, 1); // no waiting needed, even though the write takes 30 ms
});

test('create: before is null, after holds the new record, secrets are redacted, id comes from the response', async () => {
  const r = await call('POST', '/incidents', { type: 'Highway Trauma' });
  assert.equal(r.status, 201);
  const a = audits[0];
  assert.equal(a.action, 'INCIDENT_CREATED');
  assert.equal(a.entityId, 'inc-1');
  assert.equal(a.before, null);
  assert.equal(a.after.type, 'Highway Trauma');
  assert.equal(a.after.passwordHash, '[REDACTED]');
});

test('delete with 204: records the old object, after is null', async () => {
  const r = await call('DELETE', '/blood/b1');
  assert.equal(r.status, 204);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'BLOOD_UNIT_DELETED');
  assert.equal(audits[0].entityId, 'b1');
  assert.equal(audits[0].before.bloodGroup, 'O_NEG');
  assert.equal(audits[0].after, null);
});

test('GET requests are never audited', async () => {
  await call('GET', '/hospitals/h1');
  assert.equal(audits.length, 0);
});

test('failed requests (404, 403, 422) write no audit record', async () => {
  assert.equal((await call('PATCH', '/missing/x', {})).status, 404);
  assert.equal((await call('PATCH', '/denied/x', {})).status, 403);
  assert.equal((await call('PATCH', '/invalid/x', {})).status, 422);
  assert.equal(audits.length, 0);
});

test('if the audit write fails the response is still delivered (error is only logged)', async () => {
  failWrites = true;
  const original = console.error;
  console.error = () => {};
  try {
    const r = await call('PATCH', '/hospitals/h1/beds', { availableTraumaBays: 2 });
    assert.equal(r.status, 200);
  } finally {
    console.error = original;
  }
  assert.equal(audits.length, 0);
});

// ---------- service ----------
test('logChange computes the diff and uses the SYSTEM actor by default', async () => {
  await logChange({ action: 'ER_BAY_DECREMENTED', entity: 'Hospital', entityId: 'h1',
    before: { availableTraumaBays: 1, name: 'X' }, after: { availableTraumaBays: 0, name: 'X', divertStatus: 'DIVERT' }, isSimulated: true });
  const a = audits[0];
  assert.equal(a.role, 'SYSTEM');
  assert.equal(a.actorLabel, 'SYSTEM (simulation)');
  assert.deepEqual(a.before, { availableTraumaBays: 1 });
  assert.deepEqual(a.after, { availableTraumaBays: 0, divertStatus: 'DIVERT' });
  assert.equal(a.isSimulated, true);
});

test('with a transaction session the audit write is part of it: failures propagate (roll back)', async () => {
  await logAudit({ action: 'A', entity: 'E', session: 'SESSION-1' });
  assert.equal(audits[0]._session, 'SESSION-1');
  failWrites = true;
  await assert.rejects(() => logAudit({ action: 'A', entity: 'E', session: 'SESSION-1' }), /db down/);
  const original = console.error;
  console.error = () => {};
  try { await logAudit({ action: 'A', entity: 'E' }); } finally { console.error = original; } // without a session: swallowed
});

// ---------- diff util ----------
test('diffObjects: nested changes, dates and no-op', () => {
  const d1 = diffObjects({ a: 1, loc: { lat: 1, lng: 2 }, when: new Date('2026-01-01') }, { a: 1, loc: { lat: 1, lng: 3 }, when: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual(d1, { before: { loc: { lat: 1, lng: 2 } }, after: { loc: { lat: 1, lng: 3 } } }); // equal date not reported
  assert.deepEqual(diffObjects({ a: 1 }, { a: 1 }), { before: {}, after: {} });
  assert.deepEqual(diffObjects({ a: 1 }, { a: 1, b: 2 }), { before: {}, after: { b: 2 } });
});

test('diffObjects: oversized payloads are truncated', () => {
  const d = diffObjects(null, { blob: 'x'.repeat(30000) });
  assert.equal(d.after._truncated, true);
});

// ---------- immutability (Step 2 rule, locked in by a test) ----------
test('AuditLog model rejects updates and deletes', async () => {
  const real = require('mongoose').model('AuditLog');
  await assert.rejects(() => real.updateOne({ _id: '507f1f77bcf86cd799439011' }, { action: 'X' }), /append-only/);
  await assert.rejects(() => real.deleteMany({}), /append-only/);
});
