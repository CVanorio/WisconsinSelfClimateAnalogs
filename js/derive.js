// Reading recipes -- FRONTEND.md §4.
//
// Nothing here computes a climate value. diff, rank and position all ship
// precomputed in the county documents; these helpers only select and shape them
// for presentation.
//
// Three traps this module exists to contain:
//   1. Year keys in `targets` and `meta.series` are STRINGS, but `analogs[].year`
//      is a NUMBER. Every crossing between them coerces explicitly.
//   2. Ranks are competition ranks, so ties share a rank and the next rank skips.
//      Best matches are always a filter, never analogs[0] or find().
//   3. diff = analogYear - targetYear. The analog year is the subject.

/** The target-year record. Coerces the year to the string key the schema uses. */
export function targetFor(doc, year) {
  return doc.targets[String(year)];
}

/** Actual measured value for a year, from the single source of truth. */
export function valueFor(doc, year, variable) {
  const s = doc.meta.series[String(year)];
  return s ? s[variable] : undefined;
}

/** The 12 monthly values (Jan..Dec) for a year. */
export function monthsFor(doc, year, variable) {
  const s = doc.meta.series[String(year)];
  if (!s) return null;
  return variable === "temperature" ? s.temperatureMonths : s.precipitationMonths;
}

/** Every target year available, ascending. */
export function targetYears(doc) {
  return Object.keys(doc.targets)
    .map(Number)
    .sort((a, b) => a - b);
}

/**
 * ALL years tied for rank 1 -- there is very often more than one. The dataset
 * has 2,355 rank-1 tie groups; the largest is a five-way tie. Ascending by year.
 */
export function bestMatches(target, variable) {
  return target.analogs
    .filter((a) => a[variable].rank === 1)
    .sort((a, b) => a.year - b.year);
}

/**
 * Exactly `limit` rows: the closest ranks, ordered by rank and then MOST RECENT
 * FIRST within a tie.
 *
 * Tied years are equally good matches, so the tiebreak is editorial rather than
 * statistical -- the recent one is the one a reader is more likely to remember.
 * That also decides what happens when a tie straddles the cutoff: the list is
 * cut at `limit` and the more recent of the tied years is what survives.
 *
 * The cut does drop years that are exactly as close as ones shown. Callers
 * should say so when it happens -- see the note the ranked chart renders -- and
 * the hero chart still highlights every rank-1 year regardless.
 */
export function topMatches(target, variable, limit = 6) {
  return target.analogs
    .filter((a) => a[variable].rank <= limit)
    .sort((a, b) => a[variable].rank - b[variable].rank || b.year - a.year)
    .slice(0, limit);
}

/**
 * How many years share a given rank. Counted across the whole record, not just
 * whatever a chart is showing: a tie whose other half was cut by a row limit is
 * still a tie, and calling it one is what makes the "not shown" note coherent.
 */
export function rankTieCount(target, variable, rank) {
  return target.analogs.reduce((n, a) => n + (a[variable].rank === rank ? 1 : 0), 0);
}

/** Largest |diff| in a set of analog records. */
export function maxAbsDiff(analogs, variable) {
  return analogs.reduce((m, a) => Math.max(m, Math.abs(a[variable].diff)), 0);
}

/**
 * Bar-length scale for the ranked chart.
 *
 * The scale runs from an exact match to the LEAST close year in this county's
 * record for this target year and variable:
 *
 *     scale = max(|diff|) across all 130 analogs
 *     fill  = 1 - |diff| / scale
 *
 * so a full bar is a diff of 0 and an empty bar is the worst match on record.
 * Both ends are real quantities. Nothing is invented to make the bars spread
 * out, which is the whole point of anchoring it this way.
 *
 * Be clear-eyed about what that costs. The six closest years are typically
 * within ~1% of the full range of each other -- Dane 1973's top six span
 * 0.04-0.16 degF against a worst match of 6.33 degF -- so all six bars land
 * between 97% and 100% and look nearly identical. That is the honest reading:
 * the closest six really are all effectively tied. The ranking is carried by row
 * order and the hover tooltip, not by comparing bar lengths.
 *
 * FRONTEND.md §6 argued for scaling against the shown six instead, which spreads
 * the bars across the full width. That reads better as a ranking but invents its
 * baseline, and makes bar length mean something different in every view.
 */
export function similarityRows(target, variable, limit = 6) {
  const top = topMatches(target, variable, limit);
  const scale = maxAbsDiff(target.analogs, variable);
  return top.map((a) => ({
    year: a.year,
    rank: a[variable].rank,
    diff: a[variable].diff,
    fill: scale > 0 ? 1 - Math.abs(a[variable].diff) / scale : 1,
    isBest: a[variable].rank === 1,
  }));
}

/** The target year's own value minus the 1991-2020 normal. */
export function anomalyVsNormal(doc, year, variable) {
  return valueFor(doc, year, variable) - doc.meta.normals[variable].mean;
}

/**
 * Every analog year flattened to plain values. Nothing renders this today -- the
 * table view it was written for was cut -- but it is the one place that knows
 * how to turn the document into rows, and it is what an export or a table would
 * be built on.
 */
export function flatRows(doc, target, variable) {
  return target.analogs.map((a) => ({
    year: a.year,
    value: valueFor(doc, a.year, variable),
    diff: a[variable].diff,
    rank: a[variable].rank,
  }));
}
