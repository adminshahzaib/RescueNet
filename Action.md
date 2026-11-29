# RescueNet Backend: Frontend Handoff (Action.md)

Real-time pre-hospital emergency coordination API. Node.js + Express 5 + MongoDB (Mongoose) + Socket.io 4. This file is everything the frontend developer needs. The collection `RescueNet.postman_collection.json` is the executable version of this document.

---

## 1. Quick start

```bash
cd server
cp .env.example .env      # fill MONGODB_URI, JWT_ACCESS_SECRET (32+ chars)
npm install
npm run seed              # 5 hospitals, 5 ambulances, blood stock, 6 demo users
npm run dev               # http://localhost:5000
npm run smoke             # end-to-end check against the running DB
npm run listen            # prints every socket event (debug tool)
npm test                  # 146 automated tests
```

Base URL: `http://localhost:5000`. Client origin allowed by CORS: `CLIENT_ORIGIN` (default `http://localhost:5173`).

### Demo logins (password `Password123!` for all)

| Role | E-mail | Bound to |
|---|---|---|
| SYSTEM_ADMIN | admin@rescuenet.demo | none |
| EMERGENCY_DISPATCHER | dispatcher@rescuenet.demo | none |
| AMBULANCE_PARAMEDIC | paramedic@rescuenet.demo | AMB-12 |
| AMBULANCE_PARAMEDIC | paramedic2@rescuenet.demo | AMB-01 |
| HOSPITAL_STAFF | staff.citygeneral@rescuenet.demo | City General Hospital |
| HOSPITAL_STAFF | staff.capital@rescuenet.demo | Capital Medical Center |

---

## 2. Conventions

- JSON in and out. `Content-Type: application/json`. Body limit ~100 KB (413 above that).
- **Ids** are 24-char hex strings, always returned as `id` (never `_id`).
- **Dates** are ISO 8601 UTC strings. **Locations** are `{ "lat": number, "lng": number }`.
- **Auth header**: `Authorization: Bearer <accessToken>` on everything except `/health`, `/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`.
- **Error format** (every error, always):
```json
{ "error": { "status": 422, "message": "Validation failed", "details": [ { "field": "email", "message": "Invalid email" } ] } }
```
`details` is only present for validation errors (array) and a few business errors (object, e.g. `{ "allowed": ["ON_SCENE","CANCELLED"] }`).

| Status | Meaning | UI reaction |
|---|---|---|
| 400 | Illegal state change / malformed JSON | Toast the `message`; refresh the item |
| 401 | Missing/expired/revoked token or bad login | Try refresh once (§3); otherwise go to login |
| 403 | Role or facility not allowed | Hide the control; toast "Not allowed" |
| 404 | Not found (or no pending hold) | Toast; refresh the list |
| 409 | Conflict (ambulance taken, hospital DIVERT, duplicate, sim state) | Show `message`; refresh |
| 413 | Body too large | Should not happen |
| 422 | Validation error | Map `details[].field` to the form fields |
| 429 | Rate limited | Back off; message says retry later |
| 500 | Server error | Generic error toast |

Pagination (admin lists): `?page=1&limit=20` returns `{ items, total, page, limit }`. Limits: users max 100, audit max 200.

---

## 3. Authentication and session flow

- `POST /api/auth/login` returns `{ accessToken, user }` and sets an **HttpOnly cookie** `rescuenet_rt` (refresh token, `Path=/api/auth`). JavaScript cannot read it.
- Access token: JWT, **15 minutes**. Keep it **in memory only** (not localStorage).
- Every fetch/axios call to the API needs `credentials: 'include'` (`withCredentials: true`) so the cookie travels to `/api/auth/*`.
- Refresh: `POST /api/auth/refresh` (no body, cookie only) returns a new `{ accessToken, user }` and **rotates** the cookie. Reusing an old refresh cookie revokes the whole session family.
- Logout: `POST /api/auth/logout` returns 204 and clears the cookie.
- **Single-flight refresh**: when any call returns 401, run ONE refresh shared by all waiting calls, then retry them once. If refresh fails, go to the login page.
- **Boot sequence**: on page load call `POST /api/auth/refresh`. If 200, you are signed in (store token, route by `user.role`). If 401, show login.
- Admin deactivation, role change or password reset kills sessions **immediately**: the next API call returns `401 "Session ended"`, and a connected socket receives `session_revoked` and is closed. Send the user to the login page.
- Dev: Vite proxy `/api` and `/socket.io` to `:5000` (avoids cross-site cookie trouble). If the client is on a different site in production, the cookie needs `SameSite=None; Secure`, so serve both behind one domain instead.

### `user` object
```json
{ "id": "...", "name": "Dr. Sam", "email": "...", "role": "HOSPITAL_STAFF", "hospital": "<hospitalId|null>", "ambulance": "<ambulanceId|null>" }
```

---

## 4. Roles, screens and endpoints

| Role | Screen | Main endpoints |
|---|---|---|
| EMERGENCY_DISPATCHER | City map, incident board, dispatch dialog | `/api/dashboard/state`, `/api/incidents*`, `/api/hospitals`, `/api/ambulances*` |
| AMBULANCE_PARAMEDIC | Mission screen (own ambulance only) | `/api/dashboard/state`, `POST /incidents/:id/transition`, `/vitals`, `/critical-alert`, `PATCH /ambulances/:id/location` |
| HOSPITAL_STAFF | Own-hospital console: capacity, incoming patients, vitals, blood bank | `/api/dashboard/state`, `/api/hospitals/:id/capacity`, `/status-override`, `/blood*`, `/incidents/:id/handover` |
| SYSTEM_ADMIN | Users, fleet, audit log, KPIs, simulation control | `/api/admin/*`, `/api/simulate/*` |

Hospital staff are locked to their own hospital (403 on any other). Paramedics are locked to their own ambulance and its incident.

---

## 5. Enums and state machine

- `role`: `EMERGENCY_DISPATCHER | AMBULANCE_PARAMEDIC | HOSPITAL_STAFF | SYSTEM_ADMIN`
- `severity`: `CRITICAL | URGENT | STANDARD`
- `ambulance.status`: `AVAILABLE | DISPATCHED | ON_SCENE | TRANSPORTING`
- `hospital.status`: `NORMAL | BUSY | DIVERT` (derived, see §9)
- `bloodGroup`: `A_POS A_NEG B_POS B_NEG AB_POS AB_NEG O_POS O_NEG` (vitals also accept `UNKNOWN`)
- hold `state`: `PENDING | CONFIRMED | RELEASED | EXPIRED | USED`

**Incident status flow**

```
OPEN → DISPATCHED → ON_SCENE → TRANSPORTING → ARRIVED_AT_ER → CLOSED
  └──────────┴──────────┴─→ CANCELLED   (from OPEN, DISPATCHED, ON_SCENE)
```
- Dispatcher: create (OPEN), dispatch/reassign, cancel.
- Paramedic: `ON_SCENE`, `TRANSPORTING`, `ARRIVED_AT_ER` only, in order.
- Hospital staff: handover (`ARRIVED_AT_ER → CLOSED`).
- Skipping steps returns 400 with `details.allowed`.

---

## 6. REST endpoint reference

All paths are prefixed with `/api` unless noted. "Roles" lists who may call.

### 6.1 Health and auth
| Method | Path | Roles | Body / Query | Success |
|---|---|---|---|---|
| GET | `/health` (no `/api`) | public | | `{status:"ok",database:"connected"}` |
| POST | `/auth/login` | public | `{email,password}` | 200 `{accessToken,user}` + cookie. 401 `Invalid email or password` (same text for unknown e-mail) |
| POST | `/auth/refresh` | cookie | none | 200 `{accessToken,user}` |
| POST | `/auth/logout` | cookie | none | 204 |
| GET | `/auth/me` | any | | `{user}` |

Login/refresh are rate limited (brute-force protection) and failed logins are audited.

### 6.2 Hospitals
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/hospitals?lat=&lng=` | dispatcher, admin | List active hospitals. With `lat`+`lng` (both required together) each gets `distanceKm`, `etaMinutes`, sorted nearest first |
| GET | `/hospitals/:id` | dispatcher, admin, own staff | `{hospital}` |
| PATCH | `/hospitals/:id/capacity` | own staff | Any of `availableTraumaBays, availableIcuBeds, availableVentilators` (integers 0..total). Empty body or unknown field is 422. Above total is 422 |
| PATCH | `/hospitals/:id/status-override` | own staff | `{override:"DIVERT"|"BUSY"|"NORMAL"|null}`; null clears |

Hospital object:
```json
{ "id":"..","name":"City General Hospital","location":{"lat":..,"lng":..},
  "totalTraumaBays":5,"availableTraumaBays":5,"totalIcuBeds":..,"availableIcuBeds":..,
  "totalVentilators":..,"availableVentilators":..,
  "status":"NORMAL","autoStatus":"NORMAL","statusOverride":null,"acceptingPatients":true }
```

### 6.3 Ambulances
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/ambulances?status=` | dispatcher, admin | Active fleet. `status` filter validated |
| GET | `/ambulances/nearest?lat=&lng=&limit=` | dispatcher, admin | AVAILABLE only, nearest first, with `distanceKm`, `etaMinutes` |
| GET | `/ambulances/:id` | dispatcher, admin, own paramedic | `{ambulance}` |
| PATCH | `/ambulances/:id/location` | own paramedic | `{lat,lng}`. Send a GPS ping every 3 to 5 s while on a mission |

Ambulance: `{ id, callSign, status, location:{lat,lng}, lastLocationAt, currentIncident }`.

### 6.4 Incidents
| Method | Path | Roles | Body | Notes |
|---|---|---|---|---|
| POST | `/incidents` | dispatcher | `{type, severity, description?, location:{lat,lng}, locationLabel?}` | 201 `{incident}` status OPEN |
| GET | `/incidents?status=&active=true` | dispatcher, admin, staff (own hospital only), paramedic (own only) | | `{incidents}` |
| GET | `/incidents/:id` | same scoping | | `{incident}` with `statusHistory`, `etaMinutes`, `distanceToHospitalKm` |
| POST | `/incidents/:id/dispatch` | dispatcher | `{ambulanceId, hospitalId, overrideDivert?, overrideReason?}` | OPEN → DISPATCHED. Also used to **reassign** while DISPATCHED/ON_SCENE (old ambulance is freed) |
| POST | `/incidents/:id/transition` | assigned paramedic | `{status}` | ON_SCENE, TRANSPORTING, ARRIVED_AT_ER |
| POST | `/incidents/:id/cancel` | dispatcher | `{reason}` (required) | |
| POST | `/incidents/:id/handover` | own-hospital staff | `{}` | ARRIVED_AT_ER → CLOSED, frees the ambulance, converts confirmed blood to USED |

Dispatch errors: 409 `not available` (ambulance taken), 409 `... is on DIVERT` (retry with `overrideDivert:true` AND `overrideReason`, otherwise 422 on `overrideReason`).
Arrival (`ARRIVED_AT_ER`) automatically consumes **one trauma bay** at the hospital.

Incident object (abridged):
```json
{ "id":"..","type":"Highway Trauma","severity":"CRITICAL","status":"TRANSPORTING","description":"",
  "location":{"lat":..,"lng":..},"locationLabel":"..",
  "ambulance":{"id":"..","callSign":"AMB-12"},"hospital":{"id":"..","name":".."},
  "etaMinutes":7,"distanceToHospitalKm":4.1,
  "divertOverridden":false,"overrideReason":null,"cancelReason":null,
  "arrivedAt":null,"closedAt":null,"isSimulated":false,
  "statusHistory":[{"status":"OPEN","at":".."}] }
```

### 6.5 Vitals and critical alerts
| Method | Path | Roles | Body |
|---|---|---|---|
| POST | `/incidents/:id/vitals` | assigned paramedic (status ON_SCENE, TRANSPORTING, ARRIVED_AT_ER) | `{systolic, diastolic, heartRate, spo2, bloodGroup?}` |
| GET | `/incidents/:id/vitals` | dispatcher, admin, assigned paramedic, destination hospital staff | oldest first, `{vitals:[...]}` |
| POST | `/incidents/:id/critical-alert` | assigned paramedic | none. One-tap "Critical Deterioration" |

Validation: diastolic must be lower than systolic, SpO2 0..100.
A reading is **critical** if `spo2 < 90` OR `systolic < 90`. Response of POST vitals:
```json
{ "vital": { ..., "isCritical": true },
  "critical": true,
  "alert": { "trigger":"VITALS","reasons":["SPO2_LOW","SYSTOLIC_LOW"],"bloodGroup":"O_NEG",
             "hold": { "newlyPlaced":true,"alreadyPlaced":false,"reserved":2,"units":[...] } } }
```
Non-critical: `critical:false, alert:null`. The manual alert has `trigger:"MANUAL"`, `reasons:["MANUAL_ALERT"]`. Only ONE hold (2 units) is ever placed per incident, so repeated critical readings are safe.

### 6.6 Blood bank
| Method | Path | Roles | Body |
|---|---|---|---|
| GET | `/hospitals/:id/blood` | own staff, admin | |
| POST | `/hospitals/:id/blood/units` | own staff | `{bloodGroup, quantity 1..50, expiryDate (future)}` returns 201 `{units}` |
| POST | `/hospitals/:id/blood/holds/:incidentId/confirm` | own staff | `{}` PENDING → CONFIRMED |
| POST | `/hospitals/:id/blood/holds/:incidentId/release` | own staff | `{reason?}` PENDING/CONFIRMED → released back to stock |

GET response:
```json
{ "blood": { "hospitalId":"..",
  "groups":[{"bloodGroup":"O_NEG","available":6,"pending":0,"confirmed":0,"nearExpiry":0,"lowStock":false}, ...8 groups],
  "holds":[{"incidentId":"..","state":"PENDING","expiresAt":"..","units":[{"id":"..","bloodGroup":"O_NEG","expiryDate":".."}]}] } }
```
An unconfirmed hold **expires after 30 minutes** (a background job returns the bags). Show a countdown from `expiresAt`.

### 6.7 Dashboard snapshot
`GET /dashboard/state` returns what the caller's role may see. Use it on page load and after every socket reconnect.

| Role | Response keys |
|---|---|
| dispatcher, admin | `role, hospitals[], ambulances[], incidents[], serverTime` |
| paramedic | `role, ambulance, incidents[], vitals{incidentId:[...]}, serverTime` |
| hospital staff | `role, hospital, blood, incidents[], vitals{incidentId:[...]}, serverTime` |

### 6.8 Simulation (demo mode)
Scripted Highway Trauma scenario: AMB-12 to City General, 32 simulated seconds. Tick 2 s; speed 1, 2 or 5.

| Method | Path | Roles | Body |
|---|---|---|---|
| GET | `/simulate/status` | any signed in | `{simulation:{status,speed,tick,elapsedSeconds,totalSeconds,incidentId,crashTriggered}}` |
| POST | `/simulate/start` | admin | optional `{speed, autoComplete}`. Also resumes when PAUSED |
| POST | `/simulate/pause` | admin | |
| POST | `/simulate/speed` | admin | `{speed}` |
| POST | `/simulate/trigger-crash` | admin | Forces the vitals crash (needs TRANSPORTING, once only) |
| POST | `/simulate/reset` | admin | Restores bays, blood and deletes the demo incident |

Status values: `IDLE | RUNNING | PAUSED | COMPLETED`. Starting while RUNNING or COMPLETED is 409 (reset first). Simulated records have `isSimulated:true`: show a **DEMO** banner and filter them out of real reports. Simulation actions are audited as `SYSTEM (simulation)`.

### 6.9 Admin (SYSTEM_ADMIN only), `/api/admin`
**Users**
| Method | Path | Notes |
|---|---|---|
| GET | `/users?q=&role=&isActive=&page=&limit=` | `{items,total,page,limit}` |
| POST | `/users` | `{name,email,password,role,hospitalId?,ambulanceId?}`. Password min 10 chars with a letter and a digit. STAFF needs `hospitalId`; PARAMEDIC needs `ambulanceId`; others need neither. 409 duplicate e-mail |
| GET | `/users/:id` | |
| PATCH | `/users/:id` | `name, role, hospitalId, ambulanceId, isActive` (at least one; e-mail cannot change). Cannot change own role or deactivate yourself; the last active admin is protected (409) |
| POST | `/users/:id/reset-password` | `{password}` |

**Fleet**
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/ambulances` | POST `{callSign (letters, digits, - _), lat, lng}` |
| PATCH | `/ambulances/:id` | `{lat,lng}` together (moves base) and/or `{isActive}` |
| GET/POST | `/hospitals` | POST `{name,address?,lat,lng,totalTraumaBays,totalIcuBeds?,totalVentilators?}` |
| PATCH | `/hospitals/:id` | totals, name, location, `isActive`. Lowering a total clamps availability |

Inactive hospitals and ambulances vanish from dispatcher lists but stay in admin lists.

**Audit log** (read-only, newest first)
- `GET /audit?actor=&role=&action=&entity=&entityId=&isSimulated=&from=&to=&page=&limit=`
- `GET /audit/facets` returns `{actions[], entities[]}` for filter dropdowns.
- `GET /audit/:id` returns `{entry}`. There is no edit or delete (PATCH/PUT/DELETE give 404).
- Entry: `{ id, at, actor:{id,name,email}|null, actorLabel, role, action, entity, entityId, before, after, isSimulated }`.
- Passwords and hashes are never stored in it.

**KPIs** `GET /analytics/kpis?from=&to=&includeSimulated=true|false` (default last 7 days, real data only) returns `{ window, incidents{total,active,completed,cancelled,byStatus,bySeverity,divertOverrides,avgDispatchSeconds,avgTransportSeconds,avgTotalToArrivalSeconds,avgHandoverSeconds}, clinical{criticalReadings,incidentsWithCriticalVitals,bloodHolds{placed,confirmed,released,expired}}, hospitals[], hospitalsOnDivert, fleet{total,utilizationPct,...}, generatedAt }`. Averages are `null` when there is no data.

---

## 7. Real-time (Socket.io)

Connect to the same origin: `io(BASE_URL, { auth: { token: accessToken } })`. (Tools without an auth payload may send `Authorization: Bearer <token>`.)

Rooms are joined automatically from the role: dispatcher/admin → `ops` (everything); staff → `hospital:<id>`; paramedic → `ambulance:<id>`; everyone → `user:<id>`. You never join manually, and you never receive another facility's data.

### Events (server → client)
| Event | Who receives it | Payload |
|---|---|---|
| `ready` | the connecting user | `{ role, rooms[] }` sent right after connect |
| `incident_updated` | ops, the assigned ambulance, the destination hospital | full incident. Used for **create, dispatch and every status change**: upsert by `id` (there is no separate "created" event) |
| `incident_unassigned` | previous ambulance/hospital after a reassignment; ops, ambulance and hospital when a simulation reset deletes its demo incident | `{ incidentId }`. **Remove it from the list** |
| `ambulance_location_update` | ops; the destination hospital (with live ETA fields) | ambulance object (+ `hospitalId`, ETA when a hospital is the target) |
| `ambulance_updated` | ops, the ambulance's own paramedic | ambulance (status/assignment changed) |
| `hospital_status_updated` | ops, own hospital staff | hospital object (capacity or status changed) |
| `vitals_update` | ops, destination hospital | `{ incidentId, hospitalId, vital }` |
| `urgent_clinical_alert` | ops, destination hospital | `{ incidentId, hospitalId, ambulanceId, trigger, reasons[], bloodGroup, hold, at, vital }`. Sound and flash |
| `blood_updated` | own hospital staff only | `{ hospitalId, incidentId, change }` where `change` is e.g. `HOLD_PLACED`, `HOLD_CONFIRMED`, `HOLD_RELEASED`, `SIMULATION_RESET`. It is a **notification only**: call `GET /api/hospitals/:id/blood` to get the new numbers |
| `simulation_status` | every connected client | simulation object |
| `session_revoked` | the affected user | none. The socket is closed right after: go to login |
| `token_expired` | the user, when the access token ends | none. Refresh the token and reconnect |

Events are emitted only after the database change is committed, so a UI that reacts to events never sees something that was rolled back.

### Reconnect recipe (important, FR-8)
There is **no event replay**. After any disconnect:
```js
socket.on('token_expired', async () => {
  const t = await refreshAccessToken();      // single-flight refresh (§3)
  socket.auth = { token: t };
  socket.connect();
});
socket.on('connect', async () => {           // fires on first connect AND every reconnect
  const snapshot = await api.get('/api/dashboard/state');
  store.replaceAll(snapshot);                 // replace, do not merge
});
```
Always refetch the snapshot on `connect`, then apply live events on top.

---

## 8. Frontend recipes

1. **Dispatch dialog**: load `GET /ambulances/nearest?lat&lng` and `GET /hospitals?lat&lng`. Show status badges. On 409 DIVERT, ask for a reason and resend with `overrideDivert:true, overrideReason`. On 409 "not available", refresh the ambulance list.
2. **Paramedic mission screen**: buttons follow the state machine (show only the next legal step). While not AVAILABLE, send GPS every 3 to 5 s. Show vitals form plus a big red **Critical Deterioration** button.
3. **Vitals chart (hospital)**: seed from `snapshot.vitals[incidentId]`, append on `vitals_update`, highlight `isCritical` points.
4. **Critical alert**: on `urgent_clinical_alert` play a sound, show a banner with `bloodGroup` and the units reserved.
5. **Blood bank**: table from `groups`; badge `lowStock` and `nearExpiry`; list `holds` with countdown to `expiresAt` and Confirm/Release buttons (hide when not PENDING).
6. **Capacity panel**: steppers for bays/ICU/ventilators capped at totals; a status override selector. Show `status` and `autoStatus` separately.
7. **Admin**: user table with filters, create dialog (bind hospital/ambulance by role), deactivate toggle, reset password; fleet tables; audit table with filters from `/audit/facets` and a before/after diff view; KPI cards.
8. **Simulation bar (admin, visible to all)**: Start/Pause/Speed/Crash/Reset driven by `simulation_status`; yellow DEMO banner whenever `status != IDLE` or an incident has `isSimulated`.
9. **Error mapping**: 422 → field errors; 409 → inline conflict message; 403 → hide control; 401 → refresh/login.

---

## 9. Business rules the UI should reflect

- **Hospital status** (automatic): 0 trauma bays = `DIVERT`; 20% or fewer free = `BUSY`; else `NORMAL`. A staff override pins it. `acceptingPatients` is false on DIVERT.
- **Ambulance claim is atomic**: two dispatchers cannot take the same ambulance (second gets 409).
- **Arrival consumes one trauma bay**; staff add it back manually via capacity (no automatic release).
- **Critical vitals** (`spo2 < 90` or `systolic < 90`) reserve **2 units** of the patient's group (else O-) for 30 minutes, once per incident.
- Cancelling or reassigning frees the ambulance. Cancelling releases blood holds.
- Every important change is written to the immutable audit log in the same transaction.

---

## 10. Known limitations

- No socket event replay; always re-fetch the snapshot after reconnect.
- Sessions are revoked from an in-memory list: single server instance (a restart clears the list; tokens still expire in 15 min).
- Rate limits: login allows 20 failed attempts per 15 min per IP; the general API limit is `API_RATE_LIMIT_PER_MIN` (default 600/min per IP). Expect 429 under heavy polling; use sockets instead of polling.
- Access tokens last 15 min; refresh cookies are rotated on every use.
- Validated with in-memory fakes and the Postman/Newman suite; run `npm run smoke` once against your Atlas database to verify real transactions.
