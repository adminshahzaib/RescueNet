/**
 * FILE: src/routes/blood.routes.js
 * WHAT IT DOES:
 *   HTTP endpoints for the hospital blood bank (/api/hospitals/:id/blood...): inventory, add stock,
 *   confirm or release a hold.
 * USES:      constants.js, middleware/auth.js, middleware/validate.js, services/bloodService.js, utils/asyncHandler.js, utils/schemas.js
 * USED BY:   app.js
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission, requireOwnHospital } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { idParam, objectId } = require('../utils/schemas');
const { BLOOD_GROUPS } = require('../constants');
const svc = require('../services/bloodService');

// Mounted at /api/hospitals (next to the hospital routes). Hospital staff: own hospital only.
const router = express.Router();

const holdParams = z.object({ id: objectId, incidentId: objectId });
const releaseBody = z.strictObject({ reason: z.string().trim().max(500).optional() });
const stockBody = z.strictObject({
  bloodGroup: z.enum(BLOOD_GROUPS),
  quantity: z.number().int().min(1).max(50),
  expiryDate: z.coerce.date(),
}).refine((b) => b.expiryDate.getTime() > Date.now(), { message: 'expiryDate must be in the future', path: ['expiryDate'] });

// Trauma Blood Bank & Cross-Match Inventory board
router.get('/:id/blood', authenticate, requirePermission('blood:read'), validate({ params: idParam }), requireOwnHospital('id'),
  asyncHandler(async (req, res) => {
    res.json({ blood: await svc.getInventory(req.params.id) });
  }));

// "Confirm Reservation"
router.post('/:id/blood/holds/:incidentId/confirm', authenticate, requirePermission('blood:manage'),
  validate({ params: holdParams }), requireOwnHospital('id'),
  asyncHandler(async (req, res) => {
    res.json({ hold: await svc.confirmHold(req.user, req.params.id, req.params.incidentId) });
  }));

// "Release" a hold back to stock
router.post('/:id/blood/holds/:incidentId/release', authenticate, requirePermission('blood:manage'),
  validate({ params: holdParams, body: releaseBody }), requireOwnHospital('id'),
  asyncHandler(async (req, res) => {
    res.json({ hold: await svc.releaseHold(req.user, req.params.id, req.params.incidentId, req.body.reason) });
  }));

// "Restock": register newly arrived bags
router.post('/:id/blood/units', authenticate, requirePermission('blood:manage'),
  validate({ params: idParam, body: stockBody }), requireOwnHospital('id'),
  asyncHandler(async (req, res) => {
    res.status(201).json({ units: await svc.addStock(req.user, req.params.id, req.body) });
  }));

module.exports = router;
