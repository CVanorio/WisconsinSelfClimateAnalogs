// selfAnalogs/aggregate.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// Aggregation to annual and seasonal values, plus climate normals and record extremes — per county,
// per timescale.
//
// Aggregation rules match the main pipeline (src/services/parse.service.js:115-179):
//   precipitation = SUM of the constituent months
//   temperature   = MEAN of the constituent months
//
// Missing-data rule is deliberately STRICTER than the main pipeline. That code skips sentinel
// months and sums what remains, then divides temperature by the month count regardless of how many
// were skipped — so a period missing months yields an understated precipitation total and a wrong
// temperature mean. Here a period is usable only if ALL its months are present for BOTH variables.
//
// Yearly requires all 12 months. Seasons are validated independently on their own 3 months, so the
// most recent complete seasons remain usable even while the calendar year is still in progress.
//
// Std dev is POPULATION (divide by N, not N-1), matching parse.service.js:207-214, so meta.normals
// lines up with the numbers the main tool produces.
////////////////////////////////////////////////////////////////////////////////////////////////////

const { roundToTwo, isMissing, parseLine } = require('./parse');
const {
  STATE_CODE,
  TIMESCALES,
  SEASONS,
  NORMALS_WINDOW,
  REQUIRE_FULL_YEAR,
  precipDatatype,
  tempDatatype,
} = require('./config');

const VARIABLES = ['temperature', 'precipitation'];
const MONTHS_KEY = { temperature: 'temperatureMonths', precipitation: 'precipitationMonths' };

/**
 * Bucket raw NOAA lines by county and year into monthly arrays.
 *
 * @param {string[]} lines
 * @param {Map} counties  keyed by county code
 * @param {'temperature'|'precipitation'} variable
 * @param {Map} store     accumulator: countyCode -> Map<year, {temperatureMonths, precipitationMonths}>
 */
function collectLines(lines, counties, variable, store) {
  const wantedDataType = variable === 'temperature' ? tempDatatype : precipDatatype;
  const monthsKey = MONTHS_KEY[variable];

  for (const line of lines) {
    // Cheap string check before any parsing work.
    if (line.substring(0, 2) !== STATE_CODE) continue;

    const parsed = parseLine(line);
    if (parsed.dataType !== wantedDataType) continue;
    if (!counties.has(parsed.countyCode)) continue;

    if (!store.has(parsed.countyCode)) store.set(parsed.countyCode, new Map());
    const byYear = store.get(parsed.countyCode);

    if (!byYear.has(parsed.year)) byYear.set(parsed.year, {});
    byYear.get(parsed.year)[monthsKey] = parsed.months;
  }
}

/**
 * Population standard deviation and mean of a numeric array.
 */
function meanAndPopulationStdDev(values) {
  const n = values.length;
  const mean = values.reduce((acc, v) => acc + v, 0) / n;
  const ss = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0);
  return { mean: roundToTwo(mean), stdDev: roundToTwo(Math.sqrt(ss / n)) };
}

/**
 * Find min/max of a year->value map, returning every year that ties the extreme.
 */
function extremes(valuesByYear) {
  let high = -Infinity;
  let low = Infinity;

  for (const value of valuesByYear.values()) {
    if (value > high) high = value;
    if (value < low) low = value;
  }

  const highYears = [];
  const lowYears = [];
  for (const [year, value] of valuesByYear) {
    if (value === high) highYears.push(year);
    if (value === low) lowYears.push(year);
  }

  highYears.sort((a, b) => a - b);
  lowYears.sort((a, b) => a - b);

  return { high, highYears, low, lowYears };
}

/**
 * Pull the months making up one period for one variable.
 * Returns null if any is missing, or if a required previous-year month is unavailable.
 *
 * @param {Map} byYear
 * @param {number} year
 * @param {string} variable
 * @param {number[]|null} monthIdx      indices within `year`; null means all 12
 * @param {number[]} prevMonthIdx       indices within `year - 1` (winter's December)
 * @param {boolean} allowPartial        drop missing months instead of rejecting the period
 */
function collectPeriodMonths(byYear, year, variable, monthIdx, prevMonthIdx, allowPartial = false) {
  const key = MONTHS_KEY[variable];

  const current = byYear.get(year)?.[key];
  if (!current) return null;

  const values = [];

  for (const i of prevMonthIdx) {
    const prev = byYear.get(year - 1)?.[key];
    if (!prev) return null;                     // no prior year in the record at all
    values.push(prev[i]);
  }

  const idx = monthIdx || current.map((_, i) => i);
  for (const i of idx) values.push(current[i]);

  if (allowPartial) {
    const present = values.filter((v) => !isMissing(v));
    return present.length ? present : null;
  }

  if (values.some(isMissing)) return null;
  return values;
}

/**
 * Aggregate one period's months into a single value.
 * Temperature averages; precipitation sums.
 */
function aggregateMonths(months, variable) {
  const sum = months.reduce((a, v) => a + v, 0);
  return roundToTwo(variable === 'temperature' ? sum / months.length : sum);
}

/**
 * Build the series, normals, and records for ONE timescale of ONE county.
 *
 * @param {Map} byYear
 * @param {string} timescale  'yearly' | 'winter' | 'spring' | 'summer' | 'fall'
 */
function buildTimescale(byYear, timescale) {
  const season = SEASONS[timescale] || null;
  const monthIdx = season ? season.months : null;      // null = all 12
  const prevMonthIdx = season ? season.prevMonths : [];

  const series = new Map();
  const excludedYears = [];
  const warnings = [];

  const years = [...byYear.keys()].sort((a, b) => a - b);

  // Seasons are always all-or-nothing on their own 3 months. Only the yearly timescale can be
  // relaxed, and only by explicitly turning REQUIRE_FULL_YEAR off.
  const allowPartial = !season && !REQUIRE_FULL_YEAR;

  for (const year of years) {
    const tMonths = collectPeriodMonths(byYear, year, 'temperature', monthIdx, prevMonthIdx, allowPartial);
    const pMonths = collectPeriodMonths(byYear, year, 'precipitation', monthIdx, prevMonthIdx, allowPartial);

    // Both variables must be usable so the two series stay aligned and every analog record
    // can carry both.
    if (!tMonths || !pMonths) {
      excludedYears.push(year);
      continue;
    }

    series.set(year, {
      temperature: aggregateMonths(tMonths, 'temperature'),
      precipitation: aggregateMonths(pMonths, 'precipitation'),
      temperatureMonths: tMonths,
      precipitationMonths: pMonths,
    });
  }

  /* ===== Normals over the 1991-2020 window ===== */

  const [normStart, normEnd] = NORMALS_WINDOW;
  const normValues = { temperature: [], precipitation: [] };

  for (const [year, values] of series) {
    if (year >= normStart && year <= normEnd) {
      for (const v of VARIABLES) normValues[v].push(values[v]);
    }
  }

  let normals = null;
  if (normValues.temperature.length === 0) {
    warnings.push(`${timescale}: no valid periods inside the normals window ${normStart}-${normEnd}`);
  } else {
    normals = {
      temperature: meanAndPopulationStdDev(normValues.temperature),
      precipitation: meanAndPopulationStdDev(normValues.precipitation),
    };

    // The main pipeline enforces StdDev > 0 with a CHECK constraint on its norms tables; warn
    // rather than silently carrying a zero that would produce Infinity if used as a divisor.
    for (const v of VARIABLES) {
      if (!(normals[v].stdDev > 0)) {
        warnings.push(`${timescale} ${v}: stdDev is ${normals[v].stdDev} over ${normStart}-${normEnd}`);
      }
    }
  }

  /* ===== Record extremes over the full valid record ===== */

  let records = null;
  if (series.size) {
    records = {};
    for (const v of VARIABLES) {
      const byYearValue = new Map();
      for (const [year, values] of series) byYearValue.set(year, values[v]);
      records[v] = extremes(byYearValue);
    }
  }

  excludedYears.sort((a, b) => a - b);

  return { timescale, series, excludedYears, normals, records, warnings };
}

/**
 * Build every timescale for one county.
 * @returns {Object<string, ReturnType<typeof buildTimescale>>}
 */
function buildAllTimescales(byYear) {
  const out = {};
  for (const timescale of TIMESCALES) {
    out[timescale] = buildTimescale(byYear, timescale);
  }
  return out;
}

module.exports = {
  VARIABLES,
  collectLines,
  buildTimescale,
  buildAllTimescales,
  meanAndPopulationStdDev,
  extremes,
  collectPeriodMonths,
  aggregateMonths,
};
