/**
 * FILE: src/server.js
 * WHAT IT DOES:
 *   ENTRY POINT (npm start / npm run dev). Connects to MongoDB, recovers an interrupted simulation,
 *   starts the blood-expiry job, starts the HTTP server with Socket.io attached, and shuts
 *   everything down cleanly on Ctrl+C.
 * USES:      app.js, config/db.js, config/env.js, jobs/bloodExpiryJob.js, realtime/index.js, services/simulationService.js
 * USED BY:   (started directly: entry point / script)
 */
const http = require('http');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const app = require('./app');
const { startBloodExpiryJob } = require('./jobs/bloodExpiryJob');
const { startRealtime } = require('./realtime');
const simulation = require('./services/simulationService');

async function main() {
  await connectDB();
  await simulation.recoverOnBoot(); // a run that was interrupted by a restart shows as PAUSED
  const stopBloodJob = startBloodExpiryJob(); // returns expired blood holds to stock every 60 seconds
  const server = http.createServer(app);
  const io = await startRealtime(server); // Socket.io shares this HTTP server
  server.listen(env.PORT, () => console.log(`RescueNet API listening on port ${env.PORT}`));

  // Graceful shutdown (Ctrl+C, hosting platform restart): finish in-flight requests, then close everything
  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received: shutting down`);
    const force = setTimeout(() => { console.error('Forced exit after 10 s'); process.exit(1); }, 10000);
    force.unref();
    try {
      stopBloodJob();
      simulation.shutdown();
      await io.close();                       // also closes the HTTP server's sockets
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      console.error('Error during shutdown:', err.message);
      process.exit(1);
    }
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
