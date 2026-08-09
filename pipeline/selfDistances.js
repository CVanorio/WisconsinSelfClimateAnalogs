// selfAnalogs/selfDistances.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// The self-analog matrix: for each target year, how every other year in the county's own record
// compares to it.
//
// Metric is the signed difference in native units (degF, inches), ranked by absolute difference.
// There is deliberately NO normalization: dividing every difference by the same per-county
// constant is a monotonic transform, so ranking by |diff| is order-identical to ranking by
// z-score. Normalization only mattered for combining degF with inches, and there is no combined
// metric here.
//
// Ranking uses COMPETITION semantics (1, 2, 2, 4, ...), matching RANK() OVER (...) in the main
// pipeline (docs/db-dump.sql:707-734). Tied years must share a rank so that filtering rank === 1
// returns every co-best match — the hero graph highlights all of them.
////////////////////////////////////////////////////////////////////////////////////////////////////

const { roundToTwo } = require('./parse');
const { TARGET_YEARS, INCLUDE_SELF_PAIR } = require('./config');

const VARIABLES = ['temperature', 'precipitation'];

function roundTo(num, places) {
  const f = Math.pow(10, places);
  return Math.round(num * f) / f;
}

/**
 * Assign competition ranks in place: ties share a rank, and the rank after a k-way tie jumps by k.
 *
 * @param {object[]} items    ranked in place via the setter
 * @param {(item) => number} valueOf   ascending sort key
 * @param {(item, rank) => void} setRank
 */
function assignCompetitionRanks(items, valueOf, setRank) {
  const sorted = [...items].sort((a, b) => valueOf(a) - valueOf(b));

  let prevValue = null;
  let prevRank = 0;

  sorted.forEach((item, index) => {
    const value = valueOf(item);
    const rank = prevValue !== null && value === prevValue ? prevRank : index + 1;
    setRank(item, rank);
    prevValue = value;
    prevRank = rank;
  });
}

/**
 * Precompute everything the position chart needs for one variable, once per county.
 *
 * @param {Map<number, object>} series
 * @param {object} normals
 * @param {object} records
 * @param {string} variable
 */
function buildPositionContext(series, normals, records, variable) {
  const rec = records[variable];
  const mean = normals[variable].mean;

  const valuesAsc = [];
  const entries = [];
  for (const [year, values] of series) {
    valuesAsc.push(values[variable]);
    entries.push({ year, value: values[variable] });
  }
  valuesAsc.sort((a, b) => a - b);

  // rankExtreme: 1 = warmest / wettest on record, competition-ranked so tied extremes agree.
  const extremeRankByYear = new Map();
  assignCompetitionRanks(
    entries,
    (e) => -e.value,                       // negate for descending
    (e, rank) => extremeRankByYear.set(e.year, rank)
  );

  return {
    variable,
    low: rec.low,
    high: rec.high,
    mean,
    valuesAsc,
    extremeRankByYear,
    count: series.size,
  };
}

/**
 * Where a year's value sits on the county's historical range.
 *
 * `linear` spaces the axis honestly from record low to record high.
 * `centered` pins the climatology mean to exactly 0.5 and stretches each half independently —
 * which is what "min | climatology average | max" actually requires, because the mean is
 * generally NOT the geometric midpoint of the record range.
 *
 * @returns {{linear, centered, percentile, rankExtreme}}
 */
function computePosition(year, value, ctx, warnings) {
  const { low, high, mean, valuesAsc, extremeRankByYear, count } = ctx;

  let linear;
  if (high === low) {
    warnings.push(`${ctx.variable}: record high equals record low; linear position is degenerate`);
    linear = 0.5;
  } else {
    linear = (value - low) / (high - low);
  }

  let centered;
  if (mean <= low || mean >= high) {
    // Degenerate data only. Fall back rather than divide by zero or invert the scale.
    warnings.push(
      `${ctx.variable}: climatology mean ${mean} is outside the record range (${low}, ${high}); ` +
      `centered position falls back to linear`
    );
    centered = linear;
  } else if (value <= mean) {
    centered = 0.5 * ((value - low) / (mean - low));
  } else {
    centered = 0.5 + 0.5 * ((value - mean) / (high - mean));
  }

  let atOrBelow = 0;
  for (const v of valuesAsc) {
    if (v <= value) atOrBelow++;
    else break;                            // valuesAsc is sorted
  }

  return {
    linear: roundTo(linear, 4),
    centered: roundTo(centered, 4),
    percentile: roundTo((100 * atOrBelow) / count, 2),
    rankExtreme: extremeRankByYear.get(year),
  };
}

/**
 * Build the full target-year -> analogs matrix for one county.
 *
 * @param {Map<number, object>} series
 * @param {object} normals
 * @param {object} records
 * @returns {{targets: object, warnings: string[]}}
 */
function buildTargets(series, normals, records) {
  const warnings = [];
  const years = [...series.keys()].sort((a, b) => a - b);

  const positionCtx = {};
  for (const variable of VARIABLES) {
    positionCtx[variable] = buildPositionContext(series, normals, records, variable);
  }

  const targetYears = TARGET_YEARS
    ? years.filter((y) => y >= TARGET_YEARS[0] && y <= TARGET_YEARS[1])
    : years;

  const targets = {};

  for (const targetYear of targetYears) {
    const targetValues = series.get(targetYear);

    // Built from the year-sorted list and never reordered, so analogs stay in x-axis order.
    // Ranking below only writes a field; it does not sort this array.
    const analogs = [];
    for (const analogYear of years) {
      if (!INCLUDE_SELF_PAIR && analogYear === targetYear) continue;

      const analogValues = series.get(analogYear);
      const record = { year: analogYear };

      for (const variable of VARIABLES) {
        record[variable] = {
          diff: roundToTwo(analogValues[variable] - targetValues[variable]),
        };
      }

      analogs.push(record);
    }

    for (const variable of VARIABLES) {
      assignCompetitionRanks(
        analogs,
        (a) => Math.abs(a[variable].diff),
        (a, rank) => { a[variable].rank = rank; }
      );
    }

    const position = {};
    for (const variable of VARIABLES) {
      position[variable] = computePosition(
        targetYear,
        targetValues[variable],
        positionCtx[variable],
        warnings
      );
    }

    targets[targetYear] = { position, analogs };
  }

  // Degenerate-data warnings repeat once per target year; report each distinct one only once.
  return { targets, warnings: [...new Set(warnings)] };
}

module.exports = {
  VARIABLES,
  assignCompetitionRanks,
  buildPositionContext,
  computePosition,
  buildTargets,
  roundTo,
};
