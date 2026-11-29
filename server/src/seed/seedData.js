/**
 * FILE: src/seed/seedData.js
 * WHAT IT DOES:
 *   Fictional demo data (hospitals, ambulances, starting blood stock) around Rawalpindi/Islamabad
 *   used by the seed script.
 * USES:      constants.js
 * USED BY:   seed/seed.js
 */
// Fictional demo data around Rawalpindi / Islamabad. GeoJSON order is [longitude, latitude].
const { BLOOD_GROUPS } = require('../constants');

const hospitals = [
  { key: 'cityGeneral', name: 'City General Hospital', address: 'Saddar, Rawalpindi (demo)', coords: [73.0551, 33.5973], bays: 6, icu: 12, vent: 8 },
  { key: 'capital', name: 'Capital Medical Center', address: 'F-8, Islamabad (demo)', coords: [73.0369, 33.7077], bays: 8, icu: 16, vent: 10 },
  { key: 'margalla', name: 'Margalla Trauma Institute', address: 'Margalla Road, Islamabad (demo)', coords: [73.0905, 33.7294], bays: 5, icu: 10, vent: 6 },
  { key: 'rawal', name: 'Rawal Emergency Hospital', address: 'Murree Road, Rawalpindi (demo)', coords: [73.0169, 33.5651], bays: 4, icu: 8, vent: 5 },
  { key: 'cantt', name: 'Cantt Community Hospital', address: 'Cantt, Rawalpindi (demo)', coords: [73.0690, 33.5840], bays: 3, icu: 6, vent: 4 },
];

const ambulances = [
  { callSign: 'AMB-01', base: [73.0400, 33.6900] },
  { callSign: 'AMB-02', base: [73.0100, 33.5700] },
  { callSign: 'AMB-05', base: [73.0850, 33.7200] },
  { callSign: 'AMB-08', base: [73.0650, 33.5900] },
  { callSign: 'AMB-12', base: [73.0480, 33.6300] }, // used by the simulation scenario
];

// Default number of units per blood group (varied so low-stock shows up in the UI)
const stockPlan = {
  cityGeneral: { O_NEG: 6, O_POS: 10, A_NEG: 5, A_POS: 9, B_NEG: 5, B_POS: 8, AB_NEG: 2, AB_POS: 4 },
  capital:     { O_NEG: 8, O_POS: 12, A_NEG: 6, A_POS: 10, B_NEG: 6, B_POS: 9, AB_NEG: 4, AB_POS: 6 },
  margalla:    { O_NEG: 5, O_POS: 8, A_NEG: 4, A_POS: 8, B_NEG: 4, B_POS: 7, AB_NEG: 3, AB_POS: 5 },
  rawal:       { O_NEG: 4, O_POS: 7, A_NEG: 3, A_POS: 7, B_NEG: 3, B_POS: 6, AB_NEG: 2, AB_POS: 3 },
  cantt:       { O_NEG: 3, O_POS: 6, A_NEG: 3, A_POS: 6, B_NEG: 3, B_POS: 5, AB_NEG: 2, AB_POS: 3 },
};

// Spread bag expiry dates: the first unit of each group is near expiry (3 days), others 10-40 days
function expiryFor(index, now = Date.now()) {
  const days = index === 0 ? 3 : 10 + ((index * 7) % 31);
  return new Date(now + days * 24 * 60 * 60 * 1000);
}

function buildBloodUnits(hospitalIdsByKey) {
  const units = [];
  for (const [key, plan] of Object.entries(stockPlan)) {
    for (const group of BLOOD_GROUPS) {
      for (let i = 0; i < plan[group]; i++) {
        units.push({
          hospital: hospitalIdsByKey[key],
          bloodGroup: group,
          expiryDate: expiryFor(i),
          status: 'AVAILABLE',
        });
      }
    }
  }
  return units;
}

module.exports = { hospitals, ambulances, stockPlan, buildBloodUnits };
