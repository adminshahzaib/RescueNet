const { z } = require('zod');

// Reusable Zod pieces shared by the route files
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const lat = z.coerce.number().min(-90).max(90);
const lng = z.coerce.number().min(-180).max(180);
const idParam = z.object({ id: objectId });

module.exports = { objectId, lat, lng, idParam };
