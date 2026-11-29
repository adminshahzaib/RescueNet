const http = require('http');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const app = require('./app');

async function main() {
  await connectDB();
  const server = http.createServer(app); // Socket.io attaches to this server in Step 6
  server.listen(env.PORT, () => console.log(`RescueNet API listening on port ${env.PORT}`));
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
