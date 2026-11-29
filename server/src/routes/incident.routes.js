/**
 * FILE: src/routes/incident.routes.js
 * WHAT IT DOES:
 *   HTTP endpoints /api/incidents: create, list, read, dispatch/reassign, paramedic transition,
 *   hospital handover, cancel.
 * USES:      constants.js, middleware/auth.js, middleware/validate.js, services/incidentService.js, utils/asyncHandler.js, utils/schemas.js
 * USED BY:   app.js
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { idParam, objectId } = require('../utils/schemas');
const { INCIDENT_STATUS, SEVERITY } = require('../constants');
const svc = require('../services/incidentService');

const router = express.Router();

// Every state-changing endpoint below writes its own audit record inside the database
// transaction (see incidentService), so no audit() middleware is needed here.

const latNum = z.number().min(-90).max(90);
const lngNum = z.number().min(-180).max(180);

const createBody = z.strictObject({
  type: z.string().trim().min(2).max(60),                       // e.g. "Highway Trauma", "Cardiac Arrest"
  severity: z.enum(Object.values(SEVERITY)),
  description: z.string().trim().max(1000).optional(),
  location: z.strictObject({ lat: latNum, lng: lngNum }),       // map click or typed coordinates
  locationLabel: z.string().trim().max(200).optional(),
});

const dispatchBody = z.strictObject({
  ambulanceId: objectId,
  hospitalId: objectId,
  overrideDivert: z.boolean().default(false),
  overrideReason: z.string().trim().min(5).max(500).optional(),
}).refine((b) => !b.overrideDivert || !!b.overrideReason, {
  message: 'overrideReason is required when overrideDivert is true',
  path: ['overrideReason'],
});

const transitionBody = z.strictObject({ status: z.enum(Object.values(INCIDENT_STATUS)) });
const cancelBody = z.strictObject({ reason: z.string().trim().min(3).max(500) });

const listQuery = z.object({
  status: z.enum(Object.values(INCIDENT_STATUS)).optional(),
  active: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// Dispatcher: log a new emergency
router.post('/', authenticate, requirePermission('incident:create'), validate({ body: createBody }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ incident: await svc.createIncident(req.user, req.body) });
  }));

// Active incidents feed. Dispatcher/admin: all. Paramedic: own ambulance. Hospital staff: own hospital.
router.get('/', authenticate, requirePermission('incident:read'), validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    res.json({ incidents: await svc.listIncidents(req.user, req.query) });
  }));

router.get('/:id', authenticate, requirePermission('incident:read'), validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json({ incident: await svc.getIncident(req.user, req.params.id) });
  }));

// Dispatcher: assign ambulance + hospital (OPEN -> DISPATCHED), or reassign while still DISPATCHED
router.post('/:id/dispatch', authenticate, requirePermission('incident:assign'),
  validate({ params: idParam, body: dispatchBody }),
  asyncHandler(async (req, res) => {
    res.json({ incident: await svc.dispatchIncident(req.user, req.params.id, req.body) });
  }));

// Paramedic: ON_SCENE / TRANSPORTING / ARRIVED_AT_ER
router.post('/:id/transition', authenticate, requirePermission('incident:transition'),
  validate({ params: idParam, body: transitionBody }),
  asyncHandler(async (req, res) => {
    res.json({ incident: await svc.paramedicTransition(req.user, req.params.id, req.body.status) });
  }));

// Hospital staff: Patient Handover Sign-Off
router.post('/:id/handover', authenticate, requirePermission('incident:handover'), validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json({ incident: await svc.handover(req.user, req.params.id) });
  }));

// Dispatcher: cancel before the patient is on board
router.post('/:id/cancel', authenticate, requirePermission('incident:cancel'),
  validate({ params: idParam, body: cancelBody }),
  asyncHandler(async (req, res) => {
    res.json({ incident: await svc.cancelIncident(req.user, req.params.id, req.body.reason) });
  }));

module.exports = router;
