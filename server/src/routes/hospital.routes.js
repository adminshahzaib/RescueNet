/**
 * FILE: src/routes/hospital.routes.js
 * WHAT IT DOES:
 *   HTTP endpoints /api/hospitals: list (with distance), read one, update capacity, set/clear the
 *   status override.
 * USES:      constants.js, middleware/audit.js, middleware/auth.js, middleware/validate.js, services/hospitalService.js, utils/asyncHandler.js, utils/schemas.js
 * USED BY:   app.js
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission, requireOwnHospital } = require('../middleware/auth');
const { audit } = require('../middleware/audit');
const asyncHandler = require('../utils/asyncHandler');
const { idParam, lat, lng } = require('../utils/schemas');
const { HOSPITAL_STATUS } = require('../constants');
const svc = require('../services/hospitalService');

const router = express.Router();

// Optional ?lat=&lng= (the incident location) adds distance + ETA and sorts nearest-first
const listQuery = z.object({ lat: lat.optional(), lng: lng.optional() })
  .refine((q) => (q.lat === undefined) === (q.lng === undefined), 'Provide both lat and lng, or neither');

const capacityBody = z.strictObject({
  availableTraumaBays: z.number().int().min(0).optional(),
  availableIcuBeds: z.number().int().min(0).optional(),
  availableVentilators: z.number().int().min(0).optional(),
}).refine((b) => Object.keys(b).length > 0, 'Provide at least one value');

const overrideBody = z.strictObject({
  override: z.enum(Object.values(HOSPITAL_STATUS)).nullable(),
});

// City-wide capacity board / dispatcher hospital selector
router.get('/', authenticate, requirePermission('hospital:list'), validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    res.json({ hospitals: await svc.listHospitals(req.query) });
  }));

router.get('/:id', authenticate, requirePermission('hospital:read'), validate({ params: idParam }), requireOwnHospital('id'),
  asyncHandler(async (req, res) => {
    res.json({ hospital: svc.serializeHospital(await svc.getHospital(req.params.id)) });
  }));

// ER Trauma Bay & Ventilator Control Board (+/- counters send the new absolute value)
router.patch('/:id/capacity',
  authenticate, requirePermission('hospital:update-capacity'),
  validate({ params: idParam, body: capacityBody }), requireOwnHospital('id'),
  audit({ action: 'HOSPITAL_CAPACITY_UPDATED', entity: 'Hospital', getBefore: (req) => svc.getAuditView(req.params.id) }),
  asyncHandler(async (req, res) => {
    const updated = await svc.setCapacity(req.params.id, req.body);
    res.locals.auditAfter = svc.auditView(updated);
    res.json({ hospital: svc.serializeHospital(updated) });
  }));

// Manual status override toggle (null = back to automatic)
router.patch('/:id/status-override',
  authenticate, requirePermission('hospital:update-capacity'),
  validate({ params: idParam, body: overrideBody }), requireOwnHospital('id'),
  audit({ action: 'HOSPITAL_STATUS_OVERRIDE_CHANGED', entity: 'Hospital', getBefore: (req) => svc.getAuditView(req.params.id) }),
  asyncHandler(async (req, res) => {
    const updated = await svc.setStatusOverride(req.params.id, req.body.override);
    res.locals.auditAfter = svc.auditView(updated);
    res.json({ hospital: svc.serializeHospital(updated) });
  }));

module.exports = router;
