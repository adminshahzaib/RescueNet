/**
 * FILE: src/utils/asyncHandler.js
 * WHAT IT DOES:
 *   Wraps async route handlers so any rejected promise is passed to the error handler instead of
 *   crashing the request.
 * USES:      (only external packages)
 * USED BY:   routes/admin.routes.js, routes/ambulance.routes.js, routes/auth.routes.js, routes/blood.routes.js, routes/dashboard.routes.js, routes/hospital.routes.js, routes/incident.routes.js, routes/simulation.routes.js, routes/vitals.routes.js
 */
// Wraps async route handlers so rejected promises reach the error handler
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
