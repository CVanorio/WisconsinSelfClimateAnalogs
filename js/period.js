// Timescales and period labels. Winter spans two years and reads "2011-12";
// build that label with yearLabel() or periodLabel(), not by hand.

export const TIMESCALES = [
  { id: "yearly", label: "Annual", adjective: "annual" },
  { id: "winter", label: "Winter", adjective: "winter" },
  { id: "spring", label: "Spring", adjective: "spring" },
  { id: "summer", label: "Summer", adjective: "summer" },
  { id: "fall", label: "Fall", adjective: "fall" },
];

export const DEFAULT_TIMESCALE = "yearly";

const BY_ID = new Map(TIMESCALES.map((timescale) => [timescale.id, timescale]));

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

/** The year on its own: "2012", or "2011-12" for winter. */
export function yearLabel(doc, year) {
  if (!spansBoundary(doc)) return String(year);
  return `${year - 1}–${String(year).slice(2)}`;
}

/** The period with its season named: "2012", "Winter 2011-12", "Summer 2012". */
export function periodLabel(doc, year) {
  const timescale = timescaleOf(doc?.meta?.timeType);
  if (timescale.id === "yearly") return String(year);
  return `${timescale.label} ${yearLabel(doc, year)}`;
}

/** The measure with its timescale: "annual temperature", "summer precipitation". */
export function measurePhrase(doc, variable) {
  const timescale = timescaleOf(doc?.meta?.timeType);
  return `${timescale.adjective} ${variable}`;
}

/** Same thing, capitalized, for the start of a title or headline. */
export function measurePhraseCap(doc, variable) {
  const phrase = measurePhrase(doc, variable);
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

/** Which months a period covers. Winter's first entry is the previous December. */
const MONTH_NAMES = {
  "01": "January", "02": "February", "03": "March", "04": "April",
  "05": "May", "06": "June", "07": "July", "08": "August",
  "09": "September", "10": "October", "11": "November", "12": "December",
};

export function periodMonthsPhrase(doc) {
  const months = doc?.meta?.periodMonths;
  if (!months || !months.length) return "January through December";
  const names = months.map((month) => MONTH_NAMES[month] || month);
  if (spansBoundary(doc)) return `${names[0]} of the previous year, ${names[1]} and ${names[2]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
