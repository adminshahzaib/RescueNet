const { verifyAccessToken } = require('../utils/tokens');
const { unauthorized, forbidden } = require('../utils/errors');
const { PERMISSIONS } = require('../config/permissions');
const { ROLES } = require('../constants');

// 1) Who are you? Reads "Authorization: Bearer <token>" and sets req.user.
function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(unauthorized('Missing access token'));
  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      role: payload.role,
      hospitalId: payload.hospitalId || null,
      ambulanceId: payload.ambulanceId || null,
    };
    next();
  } catch (err) {
    next(unauthorized(err.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token'));
  }
}

// 2) Is your role allowed here?
const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden('Your role cannot perform this action'));
  next();
};

// Same idea, but by named permission (see config/permissions.js)
const requirePermission = (permission) => {
  if (!PERMISSIONS[permission]) throw new Error(`Unknown permission: ${permission}`);
  return requireRole(...PERMISSIONS[permission]);
};

// 3) Facility isolation. HOSPITAL_STAFF may only touch their own hospital,
// a paramedic only their own ambulance. Other roles pass; their access is decided by role/permission.
// `source` is the request part holding the id, `field` its name.
const requireOwnHospital = (field = 'hospitalId', source = 'params') => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role === ROLES.HOSPITAL_STAFF) {
    const target = req[source] && req[source][field];
    if (!req.user.hospitalId || String(target) !== req.user.hospitalId) {
      return next(forbidden('You can only access your own hospital'));
    }
  }
  next();
};

const requireOwnAmbulance = (field = 'ambulanceId', source = 'params') => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role === ROLES.PARAMEDIC) {
    const target = req[source] && req[source][field];
    if (!req.user.ambulanceId || String(target) !== req.user.ambulanceId) {
      return next(forbidden('You can only access your own ambulance'));
    }
  }
  next();
};

module.exports = { authenticate, requireRole, requirePermission, requireOwnHospital, requireOwnAmbulance };
