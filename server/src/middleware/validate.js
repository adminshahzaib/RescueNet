/**
 * FILE: src/middleware/validate.js
 * WHAT IT DOES:
 *   Validates req.params / req.query / req.body with Zod schemas. On failure responds 422 with a
 *   per-field list; on success replaces the values with the cleaned, typed ones.
 * USES:      utils/errors.js
 * USED BY:   routes/admin.routes.js, routes/ambulance.routes.js, routes/auth.routes.js, routes/blood.routes.js, routes/hospital.routes.js, routes/incident.routes.js, routes/simulation.routes.js, routes/vitals.routes.js
 */
const { unprocessable } = require('../utils/errors');

// Usage: validate({ body: zodSchema, query: zodSchema, params: zodSchema })
// Parsed (and coerced) values replace the originals.
module.exports = (schemas) => (req, _res, next) => {
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part]);
    if (!result.success) {
      const details = result.error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      }));
      return next(unprocessable('Validation failed', details));
    }
    if (part === 'query') {
      // req.query is a getter in newer Express versions
      Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true });
    } else {
      req[part] = result.data;
    }
  }
  next();
};
