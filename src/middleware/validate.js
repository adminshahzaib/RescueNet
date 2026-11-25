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
