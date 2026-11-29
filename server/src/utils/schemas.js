/**
 * FILE: src/utils/schemas.js
 * WHAT IT DOES:
 *   Small shared Zod building blocks: 24-hex ObjectId, latitude, longitude and the { id } params
 *   schema used by many routes.
 * USES:      (only external packages)
 * USED BY:   routes/admin.routes.js, routes/ambulance.routes.js, routes/blood.routes.js, routes/hospital.routes.js, routes/incident.routes.js, routes/vitals.routes.js
 */
const { z } = require('zod');

// Reusable Zod pieces shared by the route files
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-180).max(180);
const idParam = z.object({ id: objectId });

module.exports = { objectId, lat, lng, idParam };
