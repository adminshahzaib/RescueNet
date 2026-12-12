// LiveContext.jsx: the live data of the whole app.
//
// 1. On connect (and on EVERY reconnect) it loads GET /api/dashboard/state and REPLACES local data.
//    The backend has no event replay, so this snapshot is how we recover missed updates (FR-8).
// 2. Then it applies live Socket.io events on top (incident_updated, vitals_update, ...).
// 3. Screens just read: hospitals, ambulances, incidents, vitals, blood, simulation, alert.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { get, getToken, refreshSession } from './api.js';
import { useAuth } from './AuthContext.jsx';
import { beep } from './sound.js';

const LiveContext = createContext(null);
export const useLive = () => useContext(LiveContext);

// Insert or update one item (by id) in a list.
const upsert = (list, item) => {
  const found = list.some((x) => x.id === item.id);
  return found ? list.map((x) => (x.id === item.id ? { ...x, ...item } : x)) : [...list, item];
};
const ACTIVE_END = ['CLOSED', 'CANCELLED']; // finished incidents leave the live board

export function LiveProvider({ children }) {
  const { user, logout } = useAuth();

  const [connected, setConnected] = useState(false);
  const [hospitals, setHospitals] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [vitals, setVitals] = useState({});        // { incidentId: [reading, ...] } oldest first
  const [blood, setBlood] = useState(null);        // hospital staff only
  const [simulation, setSimulation] = useState({ status: 'IDLE' });
  const [alert, setAlert] = useState(null);        // last urgent_clinical_alert
  const [touched, setTouched] = useState({});      // ids that just changed (for the row highlight)

  const socketRef = useRef(null);

  // Mark an id as "just updated" for 2.5 seconds so its row/card flashes.
  const touch = (id) => {
    setTouched((t) => ({ ...t, [id]: true }));
    setTimeout(() => setTouched((t) => { const n = { ...t }; delete n[id]; return n; }), 2500);
  };

  // Replace everything with a fresh snapshot from the server.
  async function loadSnapshot() {
    const s = await get('/api/dashboard/state');
    // Each role gets a different shape (see Action.md 6.7); we normalise it into lists.
    setHospitals(s.hospitals || (s.hospital ? [s.hospital] : []));
    setAmbulances(s.ambulances || (s.ambulance ? [s.ambulance] : []));
    setIncidents(s.incidents || []);
    setVitals(s.vitals || {});
    setBlood(s.blood || null);
  }

  // Add one reading to an incident's list (ignored if we already have it).
  function addVital(incidentId, vital) {
    setVitals((v) => {
      const old = v[incidentId] || [];
      return old.some((x) => x.id === vital.id) ? v : { ...v, [incidentId]: [...old, vital] };
    });
  }

  async function reloadBlood(hospitalId) {
    const data = await get(`/api/hospitals/${hospitalId}/blood`);
    setBlood(data.blood);
  }

  useEffect(() => {
    if (!user) return undefined;

    get('/api/simulate/status').then((d) => setSimulation(d.simulation)).catch(() => {});

    // auth is a FUNCTION so each reconnect sends the newest token.
    const socket = io('/', {
      auth: (cb) => cb({ token: getToken() }),
    });
    socketRef.current = socket;

    socket.on('connect', () => { setConnected(true); loadSnapshot().catch(() => {}); });
    socket.on('disconnect', () => setConnected(false));

    // Token ended: get a new one, then reconnect (the snapshot reloads on 'connect').
    socket.on('token_expired', async () => {
      try { await refreshSession(); socket.connect(); } catch { logout(); }
    });
    socket.on('session_revoked', () => logout());

    socket.on('incident_updated', (inc) => {
      touch(inc.id);
      setIncidents((list) => (ACTIVE_END.includes(inc.status)
        ? list.filter((x) => x.id !== inc.id)
        : upsert(list, inc)));
    });
    socket.on('incident_unassigned', ({ incidentId }) => {
      setIncidents((list) => list.filter((x) => x.id !== incidentId));
    });
    socket.on('ambulance_location_update', (a) => {
      setAmbulances((l) => upsert(l, a));
      // The server adds a fresh ETA to the position update: copy it onto the incident card.
      if (a.etaMinutes != null && a.currentIncident) {
        setIncidents((l) => l.map((i) => (i.id === a.currentIncident
          ? { ...i, etaMinutes: a.etaMinutes, distanceToHospitalKm: a.distanceToHospitalKm } : i)));
      }
    });
    socket.on('ambulance_updated', (a) => { touch(a.id); setAmbulances((l) => upsert(l, a)); });
    socket.on('hospital_status_updated', (h) => { touch(h.id); setHospitals((l) => upsert(l, h)); });

    socket.on('vitals_update', ({ incidentId, vital }) => {
      touch(incidentId);
      addVital(incidentId, vital);
    });

    socket.on('urgent_clinical_alert', (a) => {
      setAlert({ ...a, receivedAt: Date.now() });
      touch(a.incidentId);
      beep();
    });

    // blood_updated only says "something changed": ask the server for the new numbers.
    socket.on('blood_updated', ({ hospitalId }) => {
      if (user.role === 'HOSPITAL_STAFF') reloadBlood(hospitalId).catch(() => {});
    });
    socket.on('simulation_status', setSimulation);

    return () => { socket.disconnect(); setConnected(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const value = {
    connected, hospitals, ambulances, incidents, vitals, blood, simulation, alert, touched,
    dismissAlert: () => setAlert(null),
    reloadBlood, loadSnapshot, addVital,
  };
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
