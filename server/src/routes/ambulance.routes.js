/**
 * FILE: src/routes/ambulance.routes.js
 * WHAT IT DOES:
 *   HTTP endpoints /api/ambulances: list, nearest available, read one, and GPS location updates by
 *   the paramedic.
 * USES:      constants.js, middleware/auth.js, middleware/validate.js, services/ambulanceService.js, utils/asyncHandler.js, utils/schemas.js
 * USED BY:   app.js
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission, requireOwnAmbulance } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { idParam, lat, lng } = require('../utils/schemas');
const { AMBULANCE_STATUS } = require('../constants');
const svc = require('../services/ambulanceService');

const router = express.Router();

const listQuery = z.object({ status: z.enum(Object.values(AMBULANCE_STATUS)).optional() });
const nearestQuery = z.object({ lat, lng, limit: z.coerce.number().int().min(1).max(10).default(3) });
const locationBody = z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

// Fleet list for the dispatcher map
router.get('/', authenticate, requirePermission('ambulance:list'), validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    res.json({ ambulances: await svc.listAmbulances(req.query) });
  }));

// Incident intake: auto-suggested nearest available ambulances (declared before '/:id')
router.get('/nearest', authenticate, requirePermission('ambulance:list'), validate({ query: nearestQuery }),
  asyncHandler(async (req, res) => {
    res.json({ ambulances: await svc.findNearestAvailable(req.query) });
  }));

router.get('/:id', authenticate, requirePermission('ambulance:read'), validate({ params: idParam }), requireOwnAmbulance('id'),
  asyncHandler(async (req, res) => {
    res.json({ ambulance: svc.serializeAmbulance(await svc.getAmbulance(req.params.id)) });
  }));

// Not audited on purpose: GPS pings are frequent telemetry, not a business change
router.patch('/:id/location', authenticate, requirePermission('ambulance:update-location'),
  validate({ params: idParam, body: locationBody }), requireOwnAmbulance('id'),
  asyncHandler(async (req, res) => {
    res.json({ ambulance: await svc.updateLocation(req.params.id, req.body) });
  }));

module.exports = router;
