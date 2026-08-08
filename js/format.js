// Number, unit and sentence formatting.
//
// Source values carry two decimals, so display carries two -- rounding further
// would make ties look like they aren't ties (Dane 1973 has two analogs at
// -0.04 degF; at one decimal they'd both read -0.0).

const MINUS = "−"; // U+2212 MINUS SIGN, not a hyphen

export const UNIT_SUFFIX = {
  degF: "°F",
  inches: "in",
};

/** Unit suffix for a variable, read from the document rather than hardcoded. */
export function unitOf(doc, variable) {
  return UNIT_SUFFIX[doc.meta.units[variable]] || doc.meta.units[variable];
}

/** "47.60 °F" */
export function fmtValue(v, doc, variable) {
  return `${v.toFixed(2)} ${unitOf(doc, variable)}`;
}

/** Signed, with a true minus sign: "+0.08 °F" / "−0.04 °F" */
export function fmtDiff(d, doc, variable) {
  return `${fmtSigned(d)} ${unitOf(doc, variable)}`;
}

/** Signed number only: "+0.08" / "−0.04" / "0.00" */
export function fmtSigned(d) {
  if (d === 0) return "0.00";
  return (d > 0 ? "+" : MINUS) + Math.abs(d).toFixed(2);
}

/** 1 -> "1st", 2 -> "2nd", 21 -> "21st", 111 -> "111th" */
export function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** [1941] -> "1941"; [1941,2007] -> "1941 and 2007"; 3+ -> Oxford comma list. */
export function listAnd(items) {
  const a = items.map(String);
  if (a.length === 0) return "";
  if (a.length === 1) return a[0];
  if (a.length === 2) return `${a[0]} and ${a[1]}`;
  return `${a.slice(0, -1).join(", ")}, and ${a[a.length - 1]}`;
}

/** "3 years" / "1 year" */
export function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * Phrase a diff, per the sign convention diff = analogYear - targetYear.
 *   "0.04 °F cooler than 1973"        (yearly)
 *   "0.04 °F cooler than 2011-12"     (winter)
 *
 * `targetLabel` is already formatted, so this never has to know how a period is
 * named -- see period.js for that.
 *
 * The analog year is the implied subject and is deliberately not repeated: this
 * only ever appears directly under that year in a tooltip header, so naming it
 * again reads as stutter. The target period stays, because dropping it is what
 * makes the sign ambiguous -- "0.04 °F cooler" alone invites the reader to
 * assume the target is the cooler one, which is backwards.
 */
export function phraseDiff(targetLabel, diff, doc, variable, poles) {
  const unit = unitOf(doc, variable);
  if (diff === 0) return `An exact match for ${targetLabel}`;
  const word = diff > 0 ? poles.aboveWord : poles.belowWord;
  return `${Math.abs(diff).toFixed(2)} ${unit} ${word} than ${targetLabel}`;
}

export const MONTH_ABBR = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
