/**
 * FILE: src/routes/dashboard.routes.js
 * WHAT IT DOES:
 *   HTTP endpoint GET /api/dashboard/state: the role-specific snapshot used on page load and after
 *   a socket reconnect.
 * USES:      middleware/auth.js, services/dashboardService.js, utils/asyncHandler.js
 * USED BY:   app.js
 */
const express = require('express');
const { authenticate } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { getState } = require('../services/dashboardService');

const router = express.Router();

// FR-8: latest snapshot for the caller's role. Called on page load and after every WebSocket reconnect.
router.get('/state', authenticate, asyncHandler(async (req, res) => {
  res.json(await getState(req.user));
}));

module.exports = router;
