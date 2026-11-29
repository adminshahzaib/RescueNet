/**
 * FILE: src/config/permissions.js
 * WHAT IT DOES:
 *   The RBAC table: maps each permission name (e.g. "incident:assign") to the roles allowed to use
 *   it. Routes check these via middleware/auth.js, so access rules live in one place.
 * USES:      constants.js
 * USED BY:   middleware/auth.js
 */
const { ROLES } = require('../constants');
const { DISPATCHER, PARAMEDIC, HOSPITAL_STAFF, ADMIN } = ROLES;

// One place that says which role may do what. Routes use requirePermission('name').
// Edit this table (not the routes) when the access rules change.
// Scope limits (own hospital / own ambulance) are enforced separately by the facility middleware.
const PERMISSIONS = {
  'incident:create':        [DISPATCHER],
  'incident:assign':        [DISPATCHER],
  'incident:cancel':        [DISPATCHER],
  'incident:read':          [DISPATCHER, PARAMEDIC, HOSPITAL_STAFF, ADMIN],
  'incident:transition':    [PARAMEDIC],        // DISPATCHED -> ... -> ARRIVED_AT_ER
  'incident:handover':      [HOSPITAL_STAFF],   // ARRIVED_AT_ER -> CLOSED
  'ambulance:list':         [DISPATCHER, ADMIN],   // whole fleet (hospital staff must not see it)
  'ambulance:read':         [DISPATCHER, PARAMEDIC, ADMIN],  // paramedic: own ambulance only (facility check)
  'ambulance:update-location': [PARAMEDIC],
  'vitals:submit':          [PARAMEDIC],
  'vitals:read':            [DISPATCHER, HOSPITAL_STAFF, PARAMEDIC, ADMIN],
  'hospital:list':          [DISPATCHER, ADMIN],   // city-wide capacity board
  'hospital:read':          [DISPATCHER, PARAMEDIC, HOSPITAL_STAFF, ADMIN],  // hospital staff: own hospital only
  'hospital:update-capacity': [HOSPITAL_STAFF],
  'blood:read':             [HOSPITAL_STAFF, ADMIN],
  'blood:manage':           [HOSPITAL_STAFF],
  'user:manage':            [ADMIN],
  'fleet:manage':           [ADMIN],
  'audit:read':             [ADMIN],
  'analytics:read':         [ADMIN],
  'simulation:control':     [ADMIN],
};

module.exports = { PERMISSIONS };
