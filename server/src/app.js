/**
 * FILE: src/app.js
 * WHAT IT DOES:
 *   Builds the Express application (does NOT start listening). Adds security headers, CORS,
 *   JSON/cookie parsing, request logging and the general rate limit, mounts every route group under
 *   /api, then the 404 and error handlers.
 * USES:      config/env.js, middleware/errorHandler.js, routes/admin.routes.js, routes/ambulance.routes.js, routes/auth.routes.js, routes/blood.routes.js, routes/dashboard.routes.js, routes/hospital.routes.js, routes/incident.routes.js, routes/simulation.routes.js, routes/vitals.routes.js, utils/errors.js
 * USED BY:   server.js
 */
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const env = require('./config/env');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { tooManyRequests } = require('./utils/errors');

const app = express();

app.set('trust proxy', env.TRUST_PROXY);
app.use(helmet());
app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
if (env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.get('/health', (_req, res) => {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    database: states[mongoose.connection.readyState] || 'unknown',
  });
});

// General abuse protection for every /api route (the login endpoint adds its own, stricter limit)
app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  limit: env.API_RATE_LIMIT_PER_MIN,
  skip: () => env.NODE_ENV === 'test',
  handler: (_req, _res, next) => next(tooManyRequests('Too many requests. Slow down and try again shortly.')),
}));

app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/hospitals', require('./routes/hospital.routes'));
app.use('/api/hospitals', require('./routes/blood.routes'));
app.use('/api/ambulances', require('./routes/ambulance.routes'));
app.use('/api/incidents', require('./routes/incident.routes'));
app.use('/api/dashboard', require('./routes/dashboard.routes'));
app.use('/api/incidents', require('./routes/vitals.routes'));
app.use('/api/simulate', require('./routes/simulation.routes'));
app.use('/api/admin', require('./routes/admin.routes'));
// More routes are mounted here in later steps (admin, simulation, ...)

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
