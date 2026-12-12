// CityMap.jsx: the live map (Leaflet + OpenStreetMap tiles).
// Draws hospitals (H), ambulances (call sign) and incidents (!) as labelled coloured pins.
// A line joins each active incident's ambulance to its hospital.
// Optional: onPick(lat, lng) makes a map click report a position (used when creating an incident).
import { useEffect } from 'react';
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';

// Same colours as the status badges.
const COLORS = {
  ok: '#15803D', warn: '#B45309', crit: '#B91C1C', divert: '#6D28D9', grey: '#475569', ink: '#0F172A',
};
const AMBULANCE_COLOR = { AVAILABLE: COLORS.ok, DISPATCHED: COLORS.warn, ON_SCENE: COLORS.warn, TRANSPORTING: COLORS.divert };
const HOSPITAL_COLOR = { NORMAL: COLORS.ok, BUSY: COLORS.warn, DIVERT: COLORS.divert };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// A pin is just a small coloured label.
const pin = (text, color, outline = false) => L.divIcon({
  className: '',
  iconSize: [0, 0],
  html: `<div class="pin" style="background:${color};${outline ? 'outline:3px solid #FACC15;' : ''}">${esc(text)}</div>`,
});

// Zoom the map to show all hospitals the first time they arrive.
function FitOnce({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length) map.fitBounds(points.map((p) => [p.lat, p.lng]), { padding: [40, 40] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points.length > 0]);
  return null;
}

function ClickPicker({ onPick }) {
  useMapEvents({ click: (e) => onPick && onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

export default function CityMap({
  hospitals = [], ambulances = [], incidents = [],
  layers = { incidents: true, ambulances: true, hospitals: true },
  selectedId, onSelectIncident, onPick, picked,
}) {
  const ambById = Object.fromEntries(ambulances.map((a) => [a.id, a]));
  const hospById = Object.fromEntries(hospitals.map((h) => [h.id, h]));

  return (
    <MapContainer center={[33.65, 73.05]} zoom={11} className="w-full h-full z-0" style={{ cursor: onPick ? 'crosshair' : '' }}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitOnce points={hospitals.map((h) => h.location).filter(Boolean)} />
      <ClickPicker onPick={onPick} />

      {layers.hospitals && hospitals.filter((h) => h.location).map((h) => (
        <Marker key={h.id} position={[h.location.lat, h.location.lng]}
          icon={pin(`H ${h.name}${h.status === 'DIVERT' ? ' · DIVERT' : ''}`, HOSPITAL_COLOR[h.status] || COLORS.grey)} />
      ))}

      {layers.ambulances && ambulances.filter((a) => a.location).map((a) => (
        <Marker key={a.id} position={[a.location.lat, a.location.lng]}
          icon={pin(a.callSign, AMBULANCE_COLOR[a.status] || COLORS.grey)} />
      ))}

      {layers.incidents && incidents.filter((i) => i.location).map((i) => (
        <Marker key={i.id} position={[i.location.lat, i.location.lng]}
          icon={pin(`! ${i.type}`, i.severity === 'CRITICAL' ? COLORS.crit : COLORS.warn, i.id === selectedId)}
          eventHandlers={{ click: () => onSelectIncident && onSelectIncident(i.id) }} />
      ))}

      {/* line ambulance -> hospital for every assigned incident */}
      {layers.incidents && incidents.map((i) => {
        const a = i.ambulance && (ambById[i.ambulance.id] || i.ambulance);
        const h = i.hospital && (hospById[i.hospital.id] || i.hospital);
        if (!a?.location || !h?.location) return null;
        return <Polyline key={`line-${i.id}`} positions={[[a.location.lat, a.location.lng], [h.location.lat, h.location.lng]]}
          pathOptions={{ color: COLORS.ink, weight: 2, dashArray: '6 6' }} />;
      })}

      {picked && <Marker position={[picked.lat, picked.lng]} icon={pin('New incident here', COLORS.ink)} />}
    </MapContainer>
  );
}
