/**
 * FILE: src/routes/admin.routes.js
 * WHAT IT DOES:
 *   All admin-only HTTP endpoints under /api/admin: users, ambulances, hospitals, the audit log and
 *   KPI analytics.
 * USES:      constants.js, middleware/audit.js, middleware/auth.js, middleware/validate.js, services/adminUserService.js, services/analyticsService.js, services/auditQueryService.js, services/fleetService.js, utils/asyncHandler.js, utils/schemas.js
 * USED BY:   app.js
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const asyncHandler = require('../utils/asyncHandler');
const { idParam, objectId, lat, lng } = require('../utils/schemas');
const { ROLES } = require('../constants');
const users = require('../services/adminUserService');
const fleet = require('../services/fleetService');
const auditQuery = require('../services/auditQueryService');
const analytics = require('../services/analyticsService');

// Everything under /api/admin is for SYSTEM_ADMIN only (permissions table: user:manage, fleet:manage, audit:read, analytics:read)
const router = express.Router();
router.use(authenticate);

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const page = z.coerce.number().int().min(1).default(1);
const limit = (max, def) => z.coerce.number().int().min(1).max(max).default(def);

// ======================= users =======================
const password = z.string().min(10, 'Use at least 10 characters').max(72, 'At most 72 characters')
  .regex(/[A-Za-z]/, 'Must contain a letter').regex(/\d/, 'Must contain a digit');
const createUserBody = z.strictObject({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(200),
  password,
  role: z.enum(Object.values(ROLES)),
  hospitalId: objectId.nullable().optional(),
  ambulanceId: objectId.nullable().optional(),
});
const updateUserBody = z.strictObject({
  name: z.string().trim().min(2).max(100).optional(),
  role: z.enum(Object.values(ROLES)).optional(),
  hospitalId: objectId.nullable().optional(),
  ambulanceId: objectId.nullable().optional(),
  isActive: z.boolean().optional(),
}).refine((b) => Object.keys(b).length > 0, 'Provide at least one field');
const listUsersQuery = z.object({
  role: z.enum(Object.values(ROLES)).optional(),
  isActive: bool.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  page, limit: limit(100, 25),
});

const userAudit = (action) => audit({ action, entity: 'User', getBefore: (req) => users.getAuditView(req.params.id) });
const userGuard = [requirePermission('user:manage')];

router.get('/users', ...userGuard, validate({ query: listUsersQuery }), asyncHandler(async (req, res) => {
  res.json(await users.listUsers(req.query));
}));

router.get('/users/:id', ...userGuard, validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json({ user: users.serializeUser(await users.getUser(req.params.id)) });
}));

router.post('/users', ...userGuard, validate({ body: createUserBody }),
  audit({ action: 'USER_CREATED', entity: 'User' }),
  asyncHandler(async (req, res) => {
    const user = users.serializeUser(await users.createUser(req.body));   // never contains the password hash
    res.locals.auditAfter = user;
    res.status(201).json({ user });
  }));

router.patch('/users/:id', ...userGuard, validate({ params: idParam, body: updateUserBody }), userAudit('USER_UPDATED'),
  asyncHandler(async (req, res) => {
    const user = users.serializeUser(await users.updateUser(req.user.id, req.params.id, req.body));
    res.locals.auditAfter = user;
    res.json({ user });
  }));

router.post('/users/:id/reset-password', ...userGuard,
  validate({ params: idParam, body: z.strictObject({ password }) }),
  audit({ action: 'USER_PASSWORD_RESET', entity: 'User' }),
  asyncHandler(async (req, res) => {
    await users.resetPassword(req.params.id, req.body.password);
    res.locals.auditAfter = { passwordReset: true, sessionsEnded: true };   // the password itself is never logged
    res.json({ ok: true });
  }));

// ======================= fleet =======================
const fleetGuard = [requirePermission('fleet:manage')];
const pointFields = { lat: lat.optional(), lng: lng.optional() };
const bothOrNeither = (b) => (b.lat === undefined) === (b.lng === undefined);
const ambulanceCreate = z.strictObject({
  callSign: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and "-" only'),
  lat, lng,
});
const ambulanceUpdate = z.strictObject({
  callSign: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and "-" only').optional(),
  ...pointFields,
  isActive: z.boolean().optional(),
}).refine(bothOrNeither, 'Provide both lat and lng, or neither').refine((b) => Object.keys(b).length > 0, 'Provide at least one field');

const count0 = z.number().int().min(0).max(1000);
const hospitalCreate = z.strictObject({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().max(300).optional(),
  lat, lng,
  totalTraumaBays: count0,
  totalIcuBeds: count0.optional(),
  totalVentilators: count0.optional(),
});
const hospitalUpdate = z.strictObject({
  name: z.string().trim().min(2).max(120).optional(),
  address: z.string().trim().max(300).optional(),
  ...pointFields,
  totalTraumaBays: count0.optional(),
  totalIcuBeds: count0.optional(),
  totalVentilators: count0.optional(),
  isActive: z.boolean().optional(),
}).refine(bothOrNeither, 'Provide both lat and lng, or neither').refine((b) => Object.keys(b).length > 0, 'Provide at least one field');

router.get('/ambulances', ...fleetGuard, asyncHandler(async (_req, res) => {
  res.json({ ambulances: await fleet.listAmbulances() });
}));
router.post('/ambulances', ...fleetGuard, validate({ body: ambulanceCreate }),
  audit({ action: 'AMBULANCE_CREATED', entity: 'Ambulance' }),
  asyncHandler(async (req, res) => {
    const ambulance = fleet.adminAmbulance(await fleet.createAmbulance(req.body));
    res.locals.auditAfter = ambulance;
    res.status(201).json({ ambulance });
  }));
router.patch('/ambulances/:id', ...fleetGuard, validate({ params: idParam, body: ambulanceUpdate }),
  audit({ action: 'AMBULANCE_UPDATED', entity: 'Ambulance', getBefore: (req) => fleet.getAmbulanceView(req.params.id) }),
  asyncHandler(async (req, res) => {
    const ambulance = fleet.adminAmbulance(await fleet.updateAmbulance(req.params.id, req.body));
    res.locals.auditAfter = ambulance;
    res.json({ ambulance });
  }));

router.get('/hospitals', ...fleetGuard, asyncHandler(async (_req, res) => {
  res.json({ hospitals: await fleet.listHospitals() });
}));
router.post('/hospitals', ...fleetGuard, validate({ body: hospitalCreate }),
  audit({ action: 'HOSPITAL_CREATED', entity: 'Hospital' }),
  asyncHandler(async (req, res) => {
    const hospital = fleet.adminHospital(await fleet.createHospital(req.body));
    res.locals.auditAfter = hospital;
    res.status(201).json({ hospital });
  }));
router.patch('/hospitals/:id', ...fleetGuard, validate({ params: idParam, body: hospitalUpdate }),
  audit({ action: 'HOSPITAL_UPDATED', entity: 'Hospital', getBefore: (req) => fleet.getHospitalView(req.params.id) }),
  asyncHandler(async (req, res) => {
    const hospital = fleet.adminHospital(await fleet.updateHospital(req.params.id, req.body));
    res.locals.auditAfter = hospital;
    res.json({ hospital });
  }));

// ======================= audit log (read only) =======================
const auditGuard = [requirePermission('audit:read')];
const auditQueryParams = z.object({
  action: z.string().trim().min(1).max(100).optional(),
  entity: z.string().trim().min(1).max(100).optional(),
  entityId: z.string().trim().min(1).max(100).optional(),
  actor: objectId.optional(),
  role: z.enum([...Object.values(ROLES), 'SYSTEM']).optional(),
  isSimulated: bool.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page, limit: limit(200, 50),
}).refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must be before to', path: ['from'] });

router.get('/audit', ...auditGuard, validate({ query: auditQueryParams }), asyncHandler(async (req, res) => {
  res.json(await auditQuery.queryAudit(req.query));
}));
router.get('/audit/facets', ...auditGuard, asyncHandler(async (_req, res) => {
  res.json(await auditQuery.facets());
}));
router.get('/audit/:id', ...auditGuard, validate({ params: idParam }), asyncHandler(async (req, res) => {
  res.json({ entry: await auditQuery.getAuditEntry(req.params.id) });
}));

// ======================= analytics =======================
const kpiQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  includeSimulated: bool.optional(),
}).refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must be before to', path: ['from'] });

router.get('/analytics/kpis', requirePermission('analytics:read'), validate({ query: kpiQuery }), asyncHandler(async (req, res) => {
  const to = req.query.to || new Date();
  const from = req.query.from || new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);   // default: last 7 days
  res.json(await analytics.getKpis({ from, to, includeSimulated: req.query.includeSimulated === true }));
}));

module.exports = router;
