/**
 * FILE: src/routes/simulation.routes.js
 * WHAT IT DOES:
 *   HTTP endpoints /api/simulate: read status (anyone), start/pause/speed/trigger-crash/reset
 *   (admin only).
 * USES:      middleware/auth.js, middleware/validate.js, services/simulationService.js, utils/asyncHandler.js
 * USED BY:   app.js
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, requirePermission } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const svc = require('../services/simulationService');

const router = express.Router();
const admin = [authenticate, requirePermission('simulation:control')];

// The body is optional: no body means speed 1 and no auto-complete
const startBody = z.preprocess((v) => v ?? {}, z.strictObject({
  speed: z.union([z.literal(1), z.literal(2), z.literal(5)]).default(1),
  autoComplete: z.boolean().default(false),
}));
const speedBody = z.strictObject({ speed: z.union([z.literal(1), z.literal(2), z.literal(5)]) });

// Any signed-in user may read the status (for the "demo system" banner); only admins control it
router.get('/status', authenticate, asyncHandler(async (_req, res) => {
  res.json({ simulation: await svc.getStatus() });
}));

router.post('/start', ...admin, validate({ body: startBody }), asyncHandler(async (req, res) => {
  res.json({ simulation: await svc.start(req.user, req.body) });
}));

router.post('/pause', ...admin, asyncHandler(async (_req, res) => {
  res.json({ simulation: await svc.pause() });
}));

router.post('/speed', ...admin, validate({ body: speedBody }), asyncHandler(async (req, res) => {
  res.json({ simulation: await svc.setSpeed(req.body.speed) });
}));

router.post('/trigger-crash', ...admin, asyncHandler(async (_req, res) => {
  res.json({ simulation: await svc.triggerCrash() });
}));

router.post('/reset', ...admin, asyncHandler(async (req, res) => {
  res.json({ simulation: await svc.reset(req.user) });
}));

module.exports = router;
