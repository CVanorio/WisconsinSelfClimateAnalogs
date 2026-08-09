// pipeline/config.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// Configuration for the WI self-analog process.
// - All tunables live here
// - Fixed-width NOAA offsets and datatype codes were COPIED from the ClimateAnalogDBandAPI repo
//   (src/config/constants.js) so this pipeline is fully standalone
////////////////////////////////////////////////////////////////////////////////////////////////////

const path = require('path');

/* ===== Target selection ===== */

// NOAA climdiv state code for Wisconsin. NOT the FIPS code (WI FIPS is 55).
const STATE_CODE = '47';

// One output file per county per timescale. Each is self-contained.
const TIMESCALES = ['yearly', 'winter', 'spring', 'summer', 'fall'];

// Meteorological seasons, matching src/services/parse.service.js:389-453.
// Temperature is the MEAN of the 3 months, precipitation the SUM.
//
// Winter is DJF using the PREVIOUS year's December — "winter 2012" is
// Dec 2011 + Jan 2012 + Feb 2012. That means the first year in the record has no
// winter (there is no Dec 1894), so winter always starts one year later.
const SEASONS = {
  winter: { prevMonths: [11], months: [0, 1],    labels: ['12', '01', '02'] },
  spring: { prevMonths: [],   months: [2, 3, 4], labels: ['03', '04', '05'] },
  summer: { prevMonths: [],   months: [5, 6, 7], labels: ['06', '07', '08'] },
  fall:   { prevMonths: [],   months: [8, 9, 10], labels: ['09', '10', '11'] },
};

// Climate normals window, matching the main pipeline's climateNormalYears.
const NORMALS_WINDOW = [1991, 2020];

// null = every valid year acts as a target year. Or [start, end] to restrict.
const TARGET_YEARS = null;

// Whether a year appears as its own analog (distance 0). Off: a degenerate self-match.
const INCLUDE_SELF_PAIR = false;

// Require all 12 months present for a YEARLY value to be usable. See README for why this is
// stricter than the main pipeline.
//
// Seasons are validated independently: a season counts if its own 3 months are complete,
// regardless of whether the rest of that calendar year is. That way the most recent complete
// seasons (e.g. winter and spring of the in-progress year) are still usable.
const REQUIRE_FULL_YEAR = true;

/* ===== Output ===== */

// Writes straight into the site's data/ directory, so there is no copy step after a run.
// Override with SELF_ANALOGS_OUT to stage a run elsewhere first — useful when you want to diff
// before overwriting 361 committed files:
//
//   SELF_ANALOGS_OUT=./tmp-out node pipeline/index.js
//
// Absolute by construction, so the pipeline runs correctly from any working directory.
const OUTPUT_DIR = process.env.SELF_ANALOGS_OUT || path.join(__dirname, '..', 'data');

// Include the 12 raw monthly values per year in meta.series (for frontend tooltips).
const INCLUDE_MONTHLY_RAW = true;

// Shorten JSON field names to reduce file size. Off by default for readability.
const COMPACT_KEYS = false;

/* ===== NOAA fixed-width format (copied from src/config/constants.js:18-36) ===== */

// Column offsets for the 12 monthly values on each fixed-width line.
const monthPositions = [
  { start: 11, end: 18 },  // January
  { start: 18, end: 25 },  // February
  { start: 25, end: 32 },  // March
  { start: 32, end: 39 },  // April
  { start: 39, end: 46 },  // May
  { start: 46, end: 53 },  // June
  { start: 53, end: 60 },  // July
  { start: 60, end: 67 },  // August
  { start: 67, end: 74 },  // September
  { start: 74, end: 81 },  // October
  { start: 81, end: 88 },  // November
  { start: 88, end: 95 },  // December
];

const precipDatatype = '01';
const tempDatatype   = '02';

// NOAA missing-value sentinels. The main pipeline checks -9.99 / -99.90 in most places but
// -99.99 in one (src/services/parse.service.js:411); we guard all three.
const MISSING_SENTINELS = [-9.99, -99.90, -99.99];

module.exports = {
  STATE_CODE,
  TIMESCALES,
  SEASONS,
  NORMALS_WINDOW,
  TARGET_YEARS,
  INCLUDE_SELF_PAIR,
  REQUIRE_FULL_YEAR,
  OUTPUT_DIR,
  INCLUDE_MONTHLY_RAW,
  COMPACT_KEYS,
  monthPositions,
  precipDatatype,
  tempDatatype,
  MISSING_SENTINELS,
};
