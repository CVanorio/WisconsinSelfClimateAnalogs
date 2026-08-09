// pipeline/counties.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// Wisconsin county lookup.
// - Reads modified_counties.json READ-ONLY (never written)
// - Keyed by NOAA climdiv county code (COUNTYFP), which matches columns [2,5) of a NOAA line
//
// This is why the process needs no database: that GeoJSON already carries the climdiv state code,
// county code, name, FIPS, and lat/long for all 72 WI counties.
//
// The file is a COPY of ClimateAnalogDBandAPI/InitialSetup/modified_counties.json, which that repo
// still uses for its own seeding script. Copied rather than referenced so this pipeline has no
// dependency on the other repo being present.
////////////////////////////////////////////////////////////////////////////////////////////////////

const fs = require('fs');
const path = require('path');

const { STATE_CODE } = require('./config');

const COUNTIES_GEOJSON = path.join(__dirname, 'modified_counties.json');

/**
 * Load the target state's counties, keyed by NOAA county code.
 * @returns {Map<string, {name, fips, stateCode, countyCode, lat, lon}>}
 */
function loadCounties() {
  const raw = fs.readFileSync(COUNTIES_GEOJSON, 'utf8');
  const geo = JSON.parse(raw);

  const counties = new Map();

  for (const feature of geo.features) {
    const p = feature.properties;
    if (p.STATECODE !== STATE_CODE) continue;

    counties.set(p.COUNTYFP, {
      name: p.COUNTYNAME,
      fips: p.FIPSCODE,
      stateCode: p.STATECODE,
      countyCode: p.COUNTYFP,
      lat: parseFloat(p.LAT),
      lon: parseFloat(p.LONG),
    });
  }

  if (counties.size === 0) {
    throw new Error(`No counties found for STATECODE '${STATE_CODE}' in ${COUNTIES_GEOJSON}`);
  }

  return counties;
}

/**
 * Filesystem-safe output basename, e.g. "55025_dane_summer".
 * @param {{fips: string, name: string}} county
 * @param {string} timescale
 * @returns {string}
 */
function outputBasename(county, timescale) {
  const slug = county.name
    .replace(/\s+County$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${county.fips}_${slug}_${timescale}`;
}

module.exports = {
  COUNTIES_GEOJSON,
  loadCounties,
  outputBasename,
};
