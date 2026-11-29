/**
 * FILE: src/utils/errors.js
 * WHAT IT DOES:
 *   AppError class plus helper functions (badRequest, unauthorized, forbidden, notFound, conflict,
 *   ...) that throw errors carrying an HTTP status for errorHandler to answer.
 * USES:      (only external packages)
 * USED BY:   app.js, middleware/auth.js, middleware/errorHandler.js, middleware/validate.js, routes/auth.routes.js, services/adminUserService.js, services/ambulanceService.js, services/auditQueryService.js, services/authService.js, services/bloodService.js, services/dashboardService.js, services/fleetService.js, services/hospitalService.js, services/incidentService.js, services/incidentStateMachine.js, services/simulationService.js, services/vitalsService.js
 */
class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

module.exports = {
  AppError,
  badRequest: (m = 'Bad request', d) => new AppError(400, m, d),
  unauthorized: (m = 'Unauthorized') => new AppError(401, m),
  forbidden: (m = 'Forbidden') => new AppError(403, m),
  notFound: (m = 'Not found') => new AppError(404, m),
  conflict: (m = 'Conflict', d) => new AppError(409, m, d),
  tooManyRequests: (m = 'Too many requests') => new AppError(429, m),
  unprocessable: (m = 'Unprocessable entity', d) => new AppError(422, m, d),
};
