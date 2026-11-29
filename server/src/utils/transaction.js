/**
 * FILE: src/utils/transaction.js
 * WHAT IT DOES:
 *   runInTransaction(fn): runs a block of database writes atomically (all or nothing) with retry on
 *   transient errors.
 * USES:      (only external packages)
 * USED BY:   services/bloodService.js, services/incidentService.js, services/simulationService.js, services/vitalsService.js
 */
const mongoose = require('mongoose');

// Runs `fn(session)` as ONE MongoDB transaction: every write made with that session is applied
// together, or none are (if fn throws, everything is rolled back). Atlas clusters are replica
// sets, so transactions work. MongoDB retries the callback automatically on transient conflicts,
// so fn must not have side effects outside the database (emit events AFTER this returns).
//
// Exported as an object (not a bare function) so tests can replace runInTransaction.
module.exports = {
  async runInTransaction(fn) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await fn(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  },
};
