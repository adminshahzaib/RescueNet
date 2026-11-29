const { THRESHOLDS } = require('../constants');

const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;
const round1 = (n) => Math.round(n * 10) / 10;

// Great-circle ("straight line over the globe") distance between two {lat, lng} points
function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

// Straight-line distance / assumed average speed (50 km/h). Not road routing (see proposal 12.3).
const etaMinutes = (km) => Math.ceil((km / THRESHOLDS.AVG_SPEED_KMH) * 60);

// GeoJSON Point ([lng, lat]) <-> {lat, lng}
const fromPoint = (point) => ({ lat: point.coordinates[1], lng: point.coordinates[0] });
const toPoint = ({ lat, lng }) => ({ type: 'Point', coordinates: [lng, lat] });

module.exports = { haversineKm, etaMinutes, fromPoint, toPoint, round1 };
