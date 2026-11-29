/**
 * FILE: src/config/db.js
 * WHAT IT DOES:
 *   Opens and closes the MongoDB (Atlas) connection using the URI from env.js.
 * USES:      config/env.js
 * USED BY:   seed/seed.js, server.js
 */
const mongoose = require('mongoose');
const env = require('./env');

async function connectDB(uri = env.MONGODB_URI) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
