// Reading recipes -- FRONTEND.md §4.
//
// Nothing here computes a climate value. diff, rank and position ship
// precomputed in the county documents; these helpers just pick and shape them
// for display.
//
// Three things to keep straight, which is mostly why this module exists:
//   1. Year keys in `targets` and `meta.series` are STRINGS, but `analogs[].year`
//      is a NUMBER. Coerce explicitly every time you cross between them.
//   2. Ranks are competition ranks: ties share a rank and the next one skips.
//      Best matches are a filter, never analogs[0] or find().
//   3. diff = analogYear - targetYear. The analog year is the subject.

/** The target-year record. Coerces to the string key the schema uses. */
export function targetFor(doc, year) {
  return doc.targets[String(year)];
}

/** Actual measured value for a year, from the single source of truth. */
export function valueFor(doc, year, variable) {
  const series = doc.meta.series[String(year)];
  return series ? series[variable] : undefined;
}

/** The 12 monthly values (Jan..Dec) for a year. */
export function monthsFor(doc, year, variable) {
  const series = doc.meta.series[String(year)];
  if (!series) return null;
  return variable === "temperature" ? series.temperatureMonths : series.precipitationMonths;
}

/** Every target year available, ascending. */
export function targetYears(doc) {
  return Object.keys(doc.targets)
    .map(Number)
    .sort((a, b) => a - b);
}

/**
 * ALL years tied for rank 1, ascending -- there is very often more than one.
 * The dataset has 2,355 rank-1 tie groups, the biggest a five-way tie.
 */
export function bestMatches(target, variable) {
  return target.analogs
    .filter((analog) => analog[variable].rank === 1)
    .sort((a, b) => a.year - b.year);
}

/**
 * Exactly `limit` rows, by rank, MOST RECENT FIRST within a tie.
 *
 * Tied years are equally good matches, so that tiebreak is editorial, not
 * statistical -- a reader is likelier to remember the recent one. It also
 * settles what happens when a tie straddles the cutoff: the list is cut at
 * `limit` and the more recent year survives.
 *
 * So this can drop a year exactly as close as one it shows. Callers should say
 * so; the hero chart highlights every rank-1 year either way.
 */
export function topMatches(target, variable, limit = 6) {
  return target.analogs
    .filter((analog) => analog[variable].rank <= limit)
    .sort((a, b) => a[variable].rank - b[variable].rank || b.year - a.year)
    .slice(0, limit);
}

/**
 * How many years share a rank, counted across the whole record rather than
 * whatever a chart happens to show. A tie whose other half was cut by a row
 * limit is still a tie, and the UI has to be able to say so.
 */
export function rankTieCount(target, variable, rank) {
  return target.analogs.reduce(
    (count, analog) => count + (analog[variable].rank === rank ? 1 : 0),
    0
  );
}

/** Largest |diff| in a set of analog records. */
export function maxAbsDiff(analogs, variable) {
  return analogs.reduce(
    (largest, analog) => Math.max(largest, Math.abs(analog[variable].diff)),
    0
  );
}

/**
 * Bar-length scale for the ranked chart. Runs from an exact match to the least
 * close year in this county's record for this target year and variable:
 *
 *     scale = max(|diff|) across all 130 analogs
 *     fill  = 1 - |diff| / scale
 *
 * Full bar = a diff of 0, empty bar = the worst match on record. Both ends are
 * real quantities; nothing is stretched to make the bars spread out.
 *
 * The cost: the top six are usually within ~1% of each other on that scale --
 * Dane 1973's span 0.04-0.16 degF against a worst match of 6.33 degF -- so all
 * six bars land between 97% and 100% and look nearly identical. They really are
 * effectively tied, so the ranking is carried by row order and the tooltip
 * rather than by comparing bar lengths.
 *
 * FRONTEND.md §6 wanted to scale against the six shown instead, which spreads
 * them across the full width. Reads better as a ranking, but the baseline is
 * invented and bar length would mean something different in every view.
 */
export function similarityRows(target, variable, limit = 6) {
  const top = topMatches(target, variable, limit);
  const scale = maxAbsDiff(target.analogs, variable);
  return top.map((analog) => ({
    year: analog.year,
    rank: analog[variable].rank,
    diff: analog[variable].diff,
    fill: scale > 0 ? 1 - Math.abs(analog[variable].diff) / scale : 1,
    isBest: analog[variable].rank === 1,
  }));
}

/** The target year's own value minus the 1991-2020 normal. */
export function anomalyVsNormal(doc, year, variable) {
  return valueFor(doc, year, variable) - doc.meta.normals[variable].mean;
}

/**
 * Every analog year flattened to plain values. Unused right now -- the table
 * view it was written for got cut -- but it's the one place that knows how to
 * turn a document into rows, so an export or a table would start here.
 */
export function flatRows(doc, target, variable) {
  return target.analogs.map((analog) => ({
    year: analog.year,
    value: valueFor(doc, analog.year, variable),
    diff: analog[variable].diff,
    rank: analog[variable].rank,
  }));
}
