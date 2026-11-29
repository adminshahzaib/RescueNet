/**
 * FILE: src/config/env.js
 * WHAT IT DOES:
 *   Reads the .env file once, validates every setting with Zod and exports a typed config object.
 *   The server refuses to start with a clear message if something is missing or wrong.
 * USES:      (only external packages)
 * USED BY:   app.js, config/db.js, realtime/socketServer.js, routes/auth.routes.js, seed/seed.js, server.js, services/authService.js, utils/tokens.js
 */
require('dotenv').config({ quiet: true });
const { z } = require('zod');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(5000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(7),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  SEED_DEMO_PASSWORD: z.string().default('Password123!'),
  // Number of reverse proxies in front of the API (Render, Nginx...). 0 = none. Needed so rate limits see the real client IP.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  API_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(10).default(600),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

module.exports = parsed.data;
