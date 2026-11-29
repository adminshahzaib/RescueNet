/**
 * FILE: src/middleware/errorHandler.js
 * WHAT IT DOES:
 *   Last middleware in the chain: turns 404s and every thrown error (AppError, Zod, Mongoose, bad
 *   JSON) into the standard JSON error body { error: { status, message, details } }.
 * USES:      utils/errors.js
 * USED BY:   app.js
 */
const mongoose = require('mongoose');
const { AppError } = require('../utils/errors');

function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

// Centralized error handler: 400, 401, 403, 404, 409, 422, 500
// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  let status = err.status || 500;
  let message = err.message || 'Internal server error';
  let details = err.details;

  if (err instanceof mongoose.Error.ValidationError) {
    status = 422;
    message = 'Validation failed';
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = `Invalid value for ${err.path}`;
  } else if (err && err.code === 11000) {
    status = 409;
    message = 'Duplicate value: ' + Object.keys(err.keyValue || {}).join(', ');
  } else if (err instanceof SyntaxError && 'body' in err) {
    status = 400;
    message = 'Invalid JSON body';
  }

  if (status >= 500) console.error(err);

  res.status(status).json({
    error: { status, message: status >= 500 ? 'Internal server error' : message, details },
  });
}

module.exports = { notFoundHandler, errorHandler };
