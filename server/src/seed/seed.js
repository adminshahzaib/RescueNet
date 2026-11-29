/**
 * FILE: src/seed/seed.js
 * WHAT IT DOES:
 *   RUN WITH: npm run seed. Clears and refills the database with hospitals, ambulances, blood stock
 *   and the six demo users (password from SEED_DEMO_PASSWORD, default Password123!).
 * USES:      config/db.js, config/env.js, constants.js, models/index.js, seed/seedData.js
 * USED BY:   (started directly: entry point / script)
 */
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const models = require('../models');
const { ROLES } = require('../constants');
const { hospitals, ambulances, buildBloodUnits } = require('./seedData');

const point = (coords) => ({ type: 'Point', coordinates: coords });

// Wipes all collections and recreates demo data. Safe to run repeatedly.
async function seedDatabase({ log = console.log } = {}) {
  // AuditLog blocks deletes through Mongoose, so use the raw collection for the wipe
  await mongoose.connection.collection('auditlogs').deleteMany({});
  for (const [name, model] of Object.entries(models)) {
    if (name === 'AuditLog') continue;
    await model.deleteMany({});
  }

  const hospitalDocs = await models.Hospital.insertMany(
    hospitals.map((h) => ({
      name: h.name,
      address: h.address,
      location: point(h.coords),
      totalTraumaBays: h.bays,
      availableTraumaBays: h.bays,
      totalIcuBeds: h.icu,
      availableIcuBeds: h.icu,
      totalVentilators: h.vent,
      availableVentilators: h.vent,
    }))
  );
  const hospitalIds = {};
  hospitals.forEach((h, i) => { hospitalIds[h.key] = hospitalDocs[i]._id; });

  const ambulanceDocs = await models.Ambulance.insertMany(
    ambulances.map((a) => ({
      callSign: a.callSign,
      baseLocation: point(a.base),
      currentLocation: point(a.base),
      status: 'AVAILABLE',
    }))
  );
  const ambByCallSign = Object.fromEntries(ambulanceDocs.map((a) => [a.callSign, a]));

  const unitDocs = await models.BloodUnit.insertMany(buildBloodUnits(hospitalIds));

  const passwordHash = await bcrypt.hash(env.SEED_DEMO_PASSWORD, 10);
  const users = [
    { name: 'Demo Admin', email: 'admin@rescuenet.demo', role: ROLES.ADMIN },
    { name: 'Demo Dispatcher', email: 'dispatcher@rescuenet.demo', role: ROLES.DISPATCHER },
    { name: 'Demo Paramedic (AMB-12)', email: 'paramedic@rescuenet.demo', role: ROLES.PARAMEDIC, ambulance: ambByCallSign['AMB-12']._id },
    { name: 'Demo Paramedic (AMB-01)', email: 'paramedic2@rescuenet.demo', role: ROLES.PARAMEDIC, ambulance: ambByCallSign['AMB-01']._id },
    { name: 'City General ER Staff', email: 'staff.citygeneral@rescuenet.demo', role: ROLES.HOSPITAL_STAFF, hospital: hospitalIds.cityGeneral },
    { name: 'Capital Medical ER Staff', email: 'staff.capital@rescuenet.demo', role: ROLES.HOSPITAL_STAFF, hospital: hospitalIds.capital },
  ];
  // create() runs validation hooks (role bindings) for each user
  for (const u of users) await models.User.create({ ...u, passwordHash });

  const summary = {
    hospitals: hospitalDocs.length,
    ambulances: ambulanceDocs.length,
    bloodUnits: unitDocs.length,
    users: users.length,
  };
  log('Seed complete:', summary);
  return summary;
}

module.exports = { seedDatabase };

if (require.main === module) {
  (async () => {
    await connectDB();
    await seedDatabase();
    console.log(`\nDemo logins (password: ${env.SEED_DEMO_PASSWORD}):`);
    console.log('  admin@rescuenet.demo | dispatcher@rescuenet.demo | paramedic@rescuenet.demo | staff.citygeneral@rescuenet.demo');
    await disconnectDB();
  })().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
