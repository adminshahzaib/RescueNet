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
