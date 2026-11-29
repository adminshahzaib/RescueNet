# RescueNet backend (server)

Express 5 + MongoDB Atlas (Mongoose) + Socket.io. Only the code needed to run.

## Run
```powershell
cd server
copy .env.example .env     # then edit .env: MONGODB_URI (URL-encoded password, db name /rescuenet), JWT_ACCESS_SECRET (32+ chars)
npm install
npm run seed               # demo hospitals, ambulances, blood stock, 6 demo users (password Password123!)
npm run dev                # http://localhost:5000   (npm start for production)
```
Check: open http://localhost:5000/health -> `"database":"connected"`.

## How the code is organised (read the comment at the top of each file)
```
src/server.js            entry point: DB + job + HTTP + Socket.io
src/app.js               Express app: middleware + routes
src/routes/*             HTTP endpoints (thin): check login/role, validate input, call a service
src/services/*           business logic (incidents, vitals, blood, simulation, admin, audit...)
src/models/*             MongoDB collections
src/middleware/*         auth/RBAC, validation, audit, error handling
src/realtime/*           Socket.io: who receives which live event
src/utils/*              helpers (tokens, errors, geo, events bus, transactions)
src/config/*             .env settings, DB connection, permissions table
src/jobs/*               60-second blood-hold expiry timer
src/seed/*               demo data (npm run seed)
```
Request flow: `route -> middleware (auth, role, validate) -> service -> model(s) -> audit + event bus -> response`.
Live updates: `service -> utils/events.js -> realtime/bridge.js -> Socket.io rooms`.
