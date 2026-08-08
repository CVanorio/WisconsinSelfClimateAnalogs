// Timescales, and how a period is named.
//
// Schema v2 splits each county into five files: one annual and one per season.
// Everything downstream reads identically -- diff, rank and position mean the
// same things, and analogs is still year-ascending. Only the file you load, and
// the words you put around a year, change.
//
// The awkward one is winter, which spans the year boundary: "winter 2012" is
// December 2011 plus January and February 2012. Calling that "Winter 2012" in
// the UI is ambiguous, so it is always written "Winter 2011-12". Nothing else
// in the codebase should be constructing that string by hand -- use
// periodLabel() and yearLabel() so the one rule lives in one place.

export const TIMESCALES = [
  { id: "yearly", label: "Annual", adjective: "annual" },
  { id: "winter", label: "Winter", adjective: "winter" },
  { id: "spring", label: "Spring", adjective: "spring" },
  { id: "summer", label: "Summer", adjective: "summer" },
  { id: "fall", label: "Fall", adjective: "fall" },
];

export const DEFAULT_TIMESCALE = "yearly";

const BY_ID = new Map(TIMESCALES.map((t) => [t.id, t]));

export function isTimescale(id) {
  return BY_ID.has(id);
}

export function timescaleOf(id) {
  return BY_ID.get(id) || BY_ID.get(DEFAULT_TIMESCALE);
}

/** True when a period is labelled across two years, i.e. winter. */
function spansBoundary(doc) {
  return doc?.meta?.seasonSpansYearBoundary === true;
}

/**
 * The year on its own, as the reader should see it.
 *   yearly / spring / summer / fall -> "2012"
 *   winter                          -> "2011-12"
 *
 * Used wherever a year appears without its season named: axis annotations, the
 * year picker, the rows of the closest-matches chart.
 */
export function yearLabel(doc, year) {
  if (!spansBoundary(doc)) return String(year);
  return `${year - 1}–${String(year).slice(2)}`;
}

/**
 * The period with its season named: "2012", "Winter 2011-12", "Summer 2012".
 * Used where the period stands alone and the season would not otherwise be
 * obvious from context.
 */
export function periodLabel(doc, year) {
  const t = timescaleOf(doc?.meta?.timeType);
  if (t.id === "yearly") return String(year);
  return `${t.label} ${yearLabel(doc, year)}`;
}

/**
 * "annual temperature", "winter temperature", "summer precipitation" -- the
 * measure with its timescale, for use inside a sentence.
 */
export function measurePhrase(doc, variable) {
  const t = timescaleOf(doc?.meta?.timeType);
  return `${t.adjective} ${variable}`;
}

/** Sentence-case form of the above, for the start of a title or headline. */
export function measurePhraseCap(doc, variable) {
  const s = measurePhrase(doc, variable);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Which months a period covers, spelled out. Yearly has no month list; seasons
 * carry three, and winter's first entry is the PREVIOUS December.
 */
const MONTH_NAMES = {
  "01": "January", "02": "February", "03": "March", "04": "April",
  "05": "May", "06": "June", "07": "July", "08": "August",
  "09": "September", "10": "October", "11": "November", "12": "December",
};

export function periodMonthsPhrase(doc) {
  const months = doc?.meta?.periodMonths;
  if (!months || !months.length) return "January through December";
  const names = months.map((m) => MONTH_NAMES[m] || m);
  if (spansBoundary(doc)) return `${names[0]} of the previous year, ${names[1]} and ${names[2]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
