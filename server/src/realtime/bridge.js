/**
 * FILE: src/realtime/bridge.js
 * WHAT IT DOES:
 *   Connects the internal event bus to Socket.io: decides, per event, which rooms (ops, hospital,
 *   ambulance, user) receive it, so every client only gets data it is allowed to see.
 * USES:      realtime/routing.js
 * USED BY:   realtime/index.js, realtime/socketServer.js
 */
const routing = require('./routing');

// Room names. A socket joins the rooms its role allows (see socketServer.js).
const rooms = {
  ops: 'ops',                                  // dispatchers + system admins: city-wide view
  hospital: (id) => `hospital:${id}`,          // hospital staff of ONE hospital
  ambulance: (id) => `ambulance:${id}`,        // the paramedic of ONE ambulance
  user: (id) => `user:${id}`,                  // every socket of ONE user (not listed in 'ready')
};

// Connects the internal event bus (emitted by the services after a change has been saved)
// to Socket.io rooms. Each event goes only to the rooms that are allowed to see it.
// `io.to([a, b])` delivers once to every socket in a OR b.
function attachEventBridge(io, bus) {
  const send = (targets, event, payload) => {
    const list = targets.filter(Boolean);
    if (list.length) io.to(list).emit(event, payload);
  };

  const handlers = {
    // Incident created / dispatched / any status change
    'incident:updated': (inc) => {
      const previous = routing.update(inc);
      const ambulanceRoom = inc.ambulance && rooms.ambulance(inc.ambulance.id);
      const hospitalRoom = inc.hospital && rooms.hospital(inc.hospital.id);
      send([rooms.ops, ambulanceRoom, hospitalRoom], 'incident_updated', inc);
      // Reassigned: tell the old ambulance / hospital to drop it from their lists
      if (previous) {
        const gone = [];
        if (previous.ambulanceId && previous.ambulanceId !== inc.ambulance?.id) gone.push(rooms.ambulance(previous.ambulanceId));
        if (previous.hospitalId && previous.hospitalId !== inc.hospital?.id) gone.push(rooms.hospital(previous.hospitalId));
        send(gone, 'incident_unassigned', { incidentId: inc.id });
      }
    },

    // GPS ping. Dispatchers see every ambulance; a hospital sees only the one heading to it, with a live ETA.
    'ambulance:location': (amb) => {
      const hospitalId = routing.hospitalForAmbulance(amb.id);
      const payload = hospitalId ? { ...amb, hospitalId, ...routing.etaFor(amb.id, amb.location) } : amb;
      send([rooms.ops, hospitalId && rooms.hospital(hospitalId)], 'ambulance_location_update', payload);
    },

    // Ambulance status / assignment changed
    'ambulance:updated': (amb) => send([rooms.ops, rooms.ambulance(amb.id)], 'ambulance_updated', amb),

    // Capacity or DIVERT status changed (FR-4). Dispatchers need every hospital; staff only their own.
    'hospital:updated': (h) => send([rooms.ops, rooms.hospital(h.id)], 'hospital_status_updated', h),

    // New vitals reading: the receiving hospital and the dispatchers
    'vitals:recorded': (e) => send([rooms.ops, e.hospitalId && rooms.hospital(e.hospitalId)], 'vitals_update', e),

    // Critical deterioration (FR-5): urgent alert to the target hospital's room and dispatchers
    'clinical:alert': (a) => send([rooms.ops, a.hospitalId && rooms.hospital(a.hospitalId)], 'urgent_clinical_alert', a),

    // Simulation status (running / paused / progress): not sensitive, every signed-in client may show the demo banner
    'simulation:updated': (st) => io.emit('simulation_status', st),

    // Simulation reset removed its demo incident: drop it everywhere it was visible
    'simulation:removed': (e) => {
      routing.update({ id: e.incidentId, status: 'CANCELLED', ambulance: e.ambulanceId ? { id: e.ambulanceId } : null, hospital: null });
      send([rooms.ops, e.ambulanceId && rooms.ambulance(e.ambulanceId), e.hospitalId && rooms.hospital(e.hospitalId)],
        'incident_unassigned', { incidentId: e.incidentId });
    },

    // An admin deactivated an account or changed its role: end that user's live connections now
    'user:revoked': ({ userId }) => {
      io.to(rooms.user(userId)).emit('session_revoked');
      io.in(rooms.user(userId)).disconnectSockets(true);
    },

    // Blood bank changes: facility data, only that hospital's staff
    'blood:updated': (b) => send([b.hospitalId && rooms.hospital(b.hospitalId)], 'blood_updated', b),
  };

  for (const [name, fn] of Object.entries(handlers)) bus.on(name, fn);
  return () => { for (const [name, fn] of Object.entries(handlers)) bus.off(name, fn); };
}

module.exports = { attachEventBridge, rooms };
