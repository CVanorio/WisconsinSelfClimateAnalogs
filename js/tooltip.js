// One tooltip element, shared by every chart.

import { fmtValue, phraseDiff, ordinal } from "./format.js";
import { valueFor, rankTieCount } from "./derive.js";
import { yearLabel } from "./period.js";

const POINTER_GAP = 14; // how far the card sits from the cursor
const VIEWPORT_MARGIN = 8; // closest the card may come to the window edge

let tooltipEl = null;

function ensureElement() {
  if (!tooltipEl) {
    tooltipEl = document.createElement("div");
    tooltipEl.className = "tooltip";
    tooltipEl.setAttribute("role", "tooltip");
    tooltipEl.hidden = true;
    document.body.appendChild(tooltipEl);
  }
  return tooltipEl;
}

/** Sit near the pointer, flipping sides before running off the viewport. */
function place(node, pointerX, pointerY) {
  const box = node.getBoundingClientRect();
  let left = pointerX + POINTER_GAP;
  let top = pointerY + POINTER_GAP;
  if (left + box.width > window.innerWidth - VIEWPORT_MARGIN) left = pointerX - box.width - POINTER_GAP;
  if (top + box.height > window.innerHeight - VIEWPORT_MARGIN) top = pointerY - box.height - POINTER_GAP;
  node.style.left = `${Math.max(VIEWPORT_MARGIN, left)}px`;
  node.style.top = `${Math.max(VIEWPORT_MARGIN, top)}px`;
}

/** Where a focused element's tooltip points. */
export const anchors = {
  center: (box) => [box.left + box.width / 2, box.top + box.height / 2],
  below: (box) => [box.left + box.width / 2, box.bottom],
  topRight: (box) => [box.right, box.top],
};

/** Show on hover and on focus, hide on the way out. */
export function bindHover(element, show, { anchor = anchors.center, measure = element } = {}) {
  element.addEventListener("pointerenter", (e) => show(e.clientX, e.clientY));
  element.addEventListener("pointermove", (e) => move(e.clientX, e.clientY));
  element.addEventListener("pointerleave", hide);
  element.addEventListener("focus", () => show(...anchor(measure.getBoundingClientRect())));
  element.addEventListener("blur", hide);
}

/** "Best match" / "Tied for best match" / "4th closest" / "Tied for 4th closest". */
function rankPhrase(target, variable, rank) {
  const tied = rankTieCount(target, variable, rank) > 1;
  if (rank === 1) return tied ? "Tied for best match" : "Best match";
  return `${tied ? "Tied for " : ""}${ordinal(rank)} closest`;
}

/** The tooltip for one analog year. */
export function showAnalog(ctx, analog, pointerX, pointerY) {
  const { doc, variable, poles, targetYear } = ctx;
  const node = ensureElement();
  const measured = analog[variable];

  node.innerHTML = `
    <div class="tt-head">
      <span class="tt-year">${yearLabel(doc, analog.year)}</span>
      <span class="tt-value">${fmtValue(valueFor(doc, analog.year, variable), doc, variable)}</span>
    </div>
    <div class="tt-phrase">${phraseDiff(yearLabel(doc, targetYear), measured.diff, doc, variable, poles)}</div>
    <div class="tt-meta">
      <span>${rankPhrase(doc.targets[String(targetYear)], variable, measured.rank)}</span>
    </div>
  `;
  node.hidden = false;
  place(node, pointerX, pointerY);
}

/** The target year itself, which has no analog record to read from. */
export function showTarget(ctx, pointerX, pointerY) {
  const { doc, variable, targetYear } = ctx;
  const node = ensureElement();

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
  place(node, pointerX, pointerY);
}

/** For callers that build their own body. */
export function showHtml(html, pointerX, pointerY) {
  const node = ensureElement();
  node.innerHTML = html;
  node.hidden = false;
  place(node, pointerX, pointerY);
}

export function hide() {
  if (tooltipEl) tooltipEl.hidden = true;
}

/** Reposition an already-visible tooltip as the pointer moves. */
export function move(pointerX, pointerY) {
  if (tooltipEl && !tooltipEl.hidden) place(tooltipEl, pointerX, pointerY);
}
