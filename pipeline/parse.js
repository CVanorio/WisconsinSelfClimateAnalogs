// selfAnalogs/parse.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// NOAA nClimDiv fixed-width line parsing.
// - Mirrors the column layout used by src/services/parse.service.js:60-77
// - Deliberately does NOT resolve CountyID via the database: this process is standalone and
//   resolves counties from the GeoJSON instead (see counties.js). That also removes the
//   one-DB-round-trip-per-line bottleneck the main ingest has.
//
// roundToTwo is copied from src/utils/math.js.
////////////////////////////////////////////////////////////////////////////////////////////////////

const { monthPositions, MISSING_SENTINELS } = require('./config');

/**
 * Round a number to two decimal places. (Copied from src/utils/math.js)
 * @param {number} num
 * @returns {number}
 */
function roundToTwo(num) {
  return Math.round(num * 100) / 100;
}

/**
 * True if a parsed monthly value is one of NOAA's missing-data sentinels, or unparseable.
 * @param {number} value
 * @returns {boolean}
 */
function isMissing(value) {
  if (!Number.isFinite(value)) return true;
  // Sentinels are exact 2-decimal literals; compare with a small epsilon to be safe against
  // float representation rather than relying on ==.
  return MISSING_SENTINELS.some((s) => Math.abs(value - s) < 0.001);
}

/**
 * Parse the 12 monthly values out of a fixed-width line.
 * Values may include missing-data sentinels; callers decide what to do with them.
 * @param {string} line
 * @returns {number[]} length 12
 */
function parseMonthValues(line) {
  const values = [];
  for (let i = 0; i < monthPositions.length; i++) {
    const { start, end } = monthPositions[i];
    values.push(parseFloat(line.substring(start, end)));
  }
  return values;
}

/**
 * Parse one fixed-width line into its identifying fields plus monthly values.
 *
 * Layout (JS substring offsets):
 *   [0,2)   StateCode   - NOAA climdiv state code (WI = 47), NOT FIPS
 *   [2,5)   CountyCode  - 3-digit county FIPS within the state
 *   [5,7)   DataType    - '01' precipitation, '02' temperature
 *   [7,11)  Year
 *   [11,95) 12 x 7-char monthly values
 *
 * @param {string} line
 * @returns {{stateCode: string, countyCode: string, dataType: string, year: number, months: number[]}}
 */
function parseLine(line) {
  return {
    stateCode: line.substring(0, 2),
    countyCode: line.substring(2, 5),
    dataType: line.substring(5, 7),
    year: parseInt(line.substring(7, 11), 10),
    months: parseMonthValues(line),
  };
}

module.exports = {
  roundToTwo,
  isMissing,
  parseMonthValues,
  parseLine,
};
