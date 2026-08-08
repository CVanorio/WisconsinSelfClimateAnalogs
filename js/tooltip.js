// One tooltip element, shared by every chart.
//
// Deliberately terse: year, value, a plain-English phrasing of the difference,
// and the rank. The 12 monthly values in meta.series are not shown -- a hover
// card is read in about a second, and a 12-cell grid is not.

import { fmtValue, phraseDiff, ordinal } from "./format.js";
import { valueFor, rankTieCount } from "./derive.js";
import { yearLabel } from "./period.js";

/**
 * "Best match" / "Tied for best match" / "4th closest" / "Tied for 4th closest".
 * The tie belongs here rather than on the row: it is a detail about one year,
 * and a badge on every tied row competes with the ranking the bars are showing.
 */
function rankPhrase(target, variable, rank) {
  const tied = rankTieCount(target, variable, rank) > 1;
  if (rank === 1) return tied ? "Tied for best match" : "Best match";
  return `${tied ? "Tied for " : ""}${ordinal(rank)} closest`;
}

let el = null;

function ensure() {
  if (!el) {
    el = document.createElement("div");
    el.className = "tooltip";
    el.setAttribute("role", "tooltip");
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}

/** Position near the pointer, flipping before the tooltip can leave the viewport. */
function place(node, x, y) {
  const pad = 14;
  const r = node.getBoundingClientRect();
  let left = x + pad;
  let top = y + pad;
  if (left + r.width > window.innerWidth - 8) left = x - r.width - pad;
  if (top + r.height > window.innerHeight - 8) top = y - r.height - pad;
  node.style.left = `${Math.max(8, left)}px`;
  node.style.top = `${Math.max(8, top)}px`;
}

/**
 * Show the tooltip for one analog year.
 * @param {object} ctx {doc, variable, poles, targetYear}
 * @param {object} a   the analog record from targets[y].analogs
 */
export function showAnalog(ctx, a, x, y) {
  const { doc, variable, poles, targetYear } = ctx;
  const node = ensure();
  const d = a[variable];

  // The difference appears once, in the sentence. Repeating it as a signed
  // number in the corner says the same thing twice in two notations.
  node.innerHTML = `
    <div class="tt-head">
      <span class="tt-year">${yearLabel(doc, a.year)}</span>
      <span class="tt-value">${fmtValue(valueFor(doc, a.year, variable), doc, variable)}</span>
    </div>
    <div class="tt-phrase">${phraseDiff(yearLabel(doc, targetYear), d.diff, doc, variable, poles)}</div>
    <div class="tt-meta">
      <span>${rankPhrase(doc.targets[String(targetYear)], variable, d.rank)}</span>
    </div>
  `;
  node.hidden = false;
  place(node, x, y);
}

/** Show the tooltip for the target year itself, which has no analog record. */
export function showTarget(ctx, x, y) {
  const { doc, variable, targetYear } = ctx;
  const node = ensure();

  node.innerHTML = `
    <div class="tt-head">
      <span class="tt-year">${yearLabel(doc, targetYear)}</span>
      <span class="tt-value">${fmtValue(
        valueFor(doc, targetYear, variable),
        doc,
        variable
      )}</span>
    </div>
    <div class="tt-phrase">The selected period. Every other year is compared against this one.</div>
  `;
  node.hidden = false;
  place(node, x, y);
}

/** Show arbitrary HTML -- used by the position chart's marker. */
export function showHtml(html, x, y) {
  const node = ensure();
  node.innerHTML = html;
  node.hidden = false;
  place(node, x, y);
}

export function hide() {
  if (el) el.hidden = true;
}

/** Reposition an already-visible tooltip as the pointer moves. */
export function move(x, y) {
  if (el && !el.hidden) place(el, x, y);
}
