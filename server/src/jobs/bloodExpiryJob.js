/**
 * FILE: src/jobs/bloodExpiryJob.js
 * WHAT IT DOES:
 *   Background timer (every 60 s) that returns blood holds nobody confirmed within 30 minutes back
 *   to stock by calling bloodService.expireHolds.
 * USES:      services/bloodService.js
 * USED BY:   server.js
 */
const { expireHolds } = require('../services/bloodService');

// Checks every 60 seconds for PENDING blood holds older than 30 minutes and returns them to stock.
function startBloodExpiryJob({ intervalMs = 60 * 1000 } = {}) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return; // never overlap two runs
    running = true;
    try {
      const released = await expireHolds();
      if (released) console.log(`Blood hold expiry: ${released} unit(s) returned to stock`);
    } catch (err) {
      console.error('Blood hold expiry job failed:', err.message);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref(); // does not keep the process alive on its own
  return () => clearInterval(timer);
}

module.exports = { startBloodExpiryJob };
