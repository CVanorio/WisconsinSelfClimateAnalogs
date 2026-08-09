// Number, unit and sentence formatting. Two decimals everywhere, matching the
// source values.

const MINUS = "−"; // U+2212 MINUS SIGN, not a hyphen

export const UNIT_SUFFIX = {
  degF: "°F",
  inches: "in",
};

/** Unit suffix for a variable, read from the document. */
export function unitOf(doc, variable) {
  return UNIT_SUFFIX[doc.meta.units[variable]] || doc.meta.units[variable];
}

/** "47.60 °F" */
export function fmtValue(v, doc, variable) {
  return `${v.toFixed(2)} ${unitOf(doc, variable)}`;
}

/** Signed, with a true minus sign: "+0.08 °F" / "−0.04 °F" */
export function fmtDiff(diff, doc, variable) {
  return `${fmtSigned(diff)} ${unitOf(doc, variable)}`;
}

/** Signed number only: "+0.08" / "−0.04" / "0.00" */
export function fmtSigned(diff) {
  if (diff === 0) return "0.00";
  return (diff > 0 ? "+" : MINUS) + Math.abs(diff).toFixed(2);
}

/** 1 -> "1st", 2 -> "2nd", 21 -> "21st", 111 -> "111th" */
export function ordinal(n) {
  // 11th, 12th and 13th break the last-digit rule.
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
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
  const parts = items.map(String);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/** "3 years" / "1 year" */
export function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** "0.04 °F cooler than 1973". diff = analogYear - targetYear. */
export function phraseDiff(targetLabel, diff, doc, variable, poles) {
  if (diff === 0) return `An exact match for ${targetLabel}`;
  const word = diff > 0 ? poles.aboveWord : poles.belowWord;
  return `${Math.abs(diff).toFixed(2)} ${unitOf(doc, variable)} ${word} than ${targetLabel}`;
}

export const MONTH_ABBR = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
