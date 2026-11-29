/**
 * FILE: src/routes/auth.routes.js
 * WHAT IT DOES:
 *   HTTP endpoints /api/auth: login (rate-limited), refresh, logout, me. Sets/clears the HttpOnly
 *   refresh cookie.
 * USES:      config/env.js, middleware/auth.js, middleware/validate.js, models/index.js, services/authService.js, utils/asyncHandler.js, utils/errors.js
 * USED BY:   app.js
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const env = require('../config/env');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { tooManyRequests, unauthorized } = require('../utils/errors');
const authService = require('../services/authService');
const { User } = require('../models');

const router = express.Router();

const COOKIE_NAME = 'rescuenet_rt';
const cookieOptions = () => ({
  httpOnly: true,                                   // JavaScript in the page cannot read it
  secure: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none', // HTTPS only in production
  sameSite: env.COOKIE_SAMESITE,
  path: '/api/auth',                                // only sent to the auth endpoints
});

const setRefreshCookie = (res, token, expiresAt) =>
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), expires: expiresAt });

// Only failed logins count toward the limit (slows down password guessing)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  skip: () => env.NODE_ENV === 'test',
  handler: (_req, _res, next) => next(tooManyRequests('Too many failed login attempts. Try again later.')),
});

const loginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/login', loginLimiter, validate({ body: loginBody }), asyncHandler(async (req, res) => {
  const { user, accessToken, refreshToken, expiresAt } = await authService.login({ ...req.body, ip: req.ip });
  setRefreshCookie(res, refreshToken, expiresAt);
  res.json({ accessToken, user });
}));

// Called by the client on page load and when the access token expires
router.post('/refresh', asyncHandler(async (req, res) => {
  const { user, accessToken, refreshToken, expiresAt } = await authService.refresh({
    refreshToken: req.cookies[COOKIE_NAME], ip: req.ip,
  });
  setRefreshCookie(res, refreshToken, expiresAt);
  res.json({ accessToken, user });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  await authService.logout({ refreshToken: req.cookies[COOKIE_NAME], ip: req.ip });
  res.clearCookie(COOKIE_NAME, cookieOptions());
  res.status(204).end();
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user || !user.isActive) throw unauthorized('Account is not active');
  res.json({ user: authService.publicUser(user) });
}));

module.exports = router;
