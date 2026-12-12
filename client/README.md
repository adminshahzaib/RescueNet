# RescueNet client (React + Vite + Tailwind)

## Run (Windows PowerShell)
Start the backend first (`cd server; npm run dev`, it listens on port 5000), then:
```powershell
cd client
npm install
npm run dev          # opens http://localhost:5173
```
Vite forwards `/api` and `/socket.io` to the backend, so no CORS setup is needed.
If your backend uses another port: `$env:VITE_API_TARGET="http://localhost:5001"; npm run dev`

Demo logins are the chips on the login page (all use `Password123!`; run `npm run seed` in the server first).

## Optional: login photo
Put a real photo at `client/public/login-bg.jpg` (ambulance crew or ER bay). The page darkens it automatically.
Without the file a plain slate panel is shown.

## Where things are
```
src/main.jsx            entry point
src/App.jsx             picks the screen by role
src/api.js              ALL HTTP calls + token refresh (read this first)
src/AuthContext.jsx     who is signed in
src/LiveContext.jsx     live data: snapshot + Socket.io events (the "brain" of the UI)
src/pages/              Login, Dispatcher, Paramedic, Hospital, Admin
src/components/         Layout (top bar, demo banner, alert banner), CityMap, Badge, VitalsChart, ...
src/components/admin/   KPIs, simulation controls, users, fleet, audit log
```
Colours are defined once in `tailwind.config.js` and `components/Badge.jsx`.
