// Reads values out of a county document. diff, rank and position ship
// precomputed.
//
// Year keys are strings, analogs[].year is a number. Ranks are competition
// ranks, so best matches are a filter, not analogs[0]. diff = analog - target.

/** The target-year record, keyed by the string year the schema uses. */
export function targetFor(doc, year) {
  return doc.targets[String(year)];
}

/** The measured value for a year. */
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

/** ALL years tied for rank 1, ascending. There is often more than one. */
export function bestMatches(target, variable) {
  return target.analogs
    .filter((analog) => analog[variable].rank === 1)
    .sort((a, b) => a.year - b.year);
}

/** `limit` rows by rank, most recent first within a tie. */
export function topMatches(target, variable, limit = 6) {
  return target.analogs
    .filter((analog) => analog[variable].rank <= limit)
    .sort((a, b) => a[variable].rank - b[variable].rank || b.year - a.year)
    .slice(0, limit);
}

/** How many years share a rank, across the whole record. */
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
 * Rows for the ranked chart. fill = 1 - |diff| / max(|diff|), so a full bar is
 * an exact match and an empty bar is the worst match on record.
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

/** The year's value minus the 1991-2020 normal. */
export function anomalyVsNormal(doc, year, variable) {
  return valueFor(doc, year, variable) - doc.meta.normals[variable].mean;
}

/** Every analog year flattened to plain values. Unused; for a table or export. */
export function flatRows(doc, target, variable) {
  return target.analogs.map((analog) => ({
    year: analog.year,
    value: valueFor(doc, analog.year, variable),
    diff: analog[variable].diff,
    rank: analog[variable].rank,
  }));
}
