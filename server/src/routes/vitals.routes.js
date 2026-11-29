/**
 * FILE: src/routes/vitals.routes.js
 * WHAT IT DOES:
 *   HTTP endpoints for patient vitals (/api/incidents/:id/vitals) and the one-tap critical alert.
 * USES:      constants.js, middleware/auth.js, middleware/validate.js, services/vitalsService.js, utils/asyncHandler.js, utils/schemas.js
 * USED BY:   app.js
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { idParam } = require('../utils/schemas');
const { PATIENT_BLOOD_GROUPS } = require('../constants');
const svc = require('../services/vitalsService');

// Mounted at /api/incidents. Every write is audited inside its transaction (see vitalsService).
const router = express.Router();

const vitalsBody = z.strictObject({
  systolic: z.number().int().min(0).max(300),
  diastolic: z.number().int().min(0).max(200),
  heartRate: z.number().int().min(0).max(300),
  spo2: z.number().min(0).max(100),
  bloodGroup: z.enum(PATIENT_BLOOD_GROUPS).default('UNKNOWN'),
  notes: z.string().trim().max(2000).optional(),
}).refine((v) => v.diastolic <= v.systolic, { message: 'diastolic cannot be higher than systolic', path: ['diastolic'] });

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) });

// Paramedic: submit a reading (critical readings trigger the alert + blood hold cascade)
router.post('/:id/vitals', authenticate, requirePermission('vitals:submit'),
  validate({ params: idParam, body: vitalsBody }),
  asyncHandler(async (req, res) => {
    res.status(201).json(await svc.submitVitals(req.user, req.params.id, req.body));
  }));

// Paramedic: one-tap "Critical Deterioration" alert
router.post('/:id/critical-alert', authenticate, requirePermission('vitals:submit'), validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json(await svc.raiseManualAlert(req.user, req.params.id));
  }));

// Vitals history for trend charts (dispatcher, admin, the assigned paramedic, the receiving hospital)
router.get('/:id/vitals', authenticate, requirePermission('vitals:read'), validate({ params: idParam, query: listQuery }),
  asyncHandler(async (req, res) => {
    res.json({ vitals: await svc.listVitals(req.user, req.params.id, req.query.limit) });
  }));

module.exports = router;
