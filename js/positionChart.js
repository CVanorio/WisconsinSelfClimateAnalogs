// Position chart -- where the selected year sits between the county's records.
// FRONTEND.md §7.
//
// One axis: record low, the 1991–2020 average, record high, and a marker for
// the selected year.
//
// The axis is LINEAR in measured units -- evenly spaced degrees (or inches)
// from record low to record high, with the average tick wherever it actually
// lands. The schema also ships `position.centered`, a piecewise scale that
// forces the average to exactly 0.5. We don't use it.
//
// The gap between the two is real: Dane's temperature record runs 41.27 →
// 50.73, midpoint 46.00, but the 1991–2020 average is 46.84 -- visibly right of
// center. Pinning the average to the middle compresses the cool half of the
// scale and stretches the warm half, so equal distances on screen would stand
// for unequal numbers of degrees.
//
// Never mix them. `centered` values on a linear axis (or the reverse) puts the
// marker and the average tick in visible contradiction.

import { COLORS, POLES, svg, append } from "./theme.js";
import { valueFor, anomalyVsNormal } from "./derive.js";
import { fmtValue, unitOf, ordinal, listAnd } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

const W = 460;

// Leaves room for the average's label to drop to a second row when it would
// collide with a record's. Most timescales never need it, but reserving the
// space always keeps the card from changing height as you switch season, which
// would shove the whole grid around.
const H = 112;
const ROW_DROP = 26;
const PAD = 34;
const RAIL_X = PAD;
const RAIL_W = W - PAD * 2;
const MID_Y = 24; // the rail's baseline
const CAP_H = 9; //  half-height of the serif end markers

// Values on one baseline, their captions on the next. The gap has to clear the
// font's em box rather than just the glyphs, or the rows touch.
//
// The selected year and its value are NOT repeated above the marker -- the
// headline says them and the hero chart is titled with them, and a third copy
// cost this card ~50px of height that the ranked chart wanted. They're still in
// the marker's tooltip.
const VALUE_Y = 54;
const LABEL_Y = 73;

/**
 * @param {HTMLElement} host
 * @param {object} ctx {doc, variable, targetYear}
 * @param {HTMLElement} subEl card subtitle
 */
export function renderPosition(host, ctx, subEl) {
  const { doc, variable, targetYear } = ctx;
  const p = doc.targets[String(targetYear)].position[variable];
  const rec = doc.meta.records[variable];
  const normals = doc.meta.normals[variable];
  const poles = POLES[variable];
  const unit = unitOf(doc, variable);

  const value = valueFor(doc, targetYear, variable);
  const anomaly = anomalyVsNormal(doc, targetYear, variable);
  const aboveNormal = anomaly >= 0;
  const markerColor = aboveNormal ? poles.above : poles.below;

  host.replaceChildren();

  const root = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label":
      `${yearLabel(doc, targetYear)} measured ${value.toFixed(2)} ${unit}, the ${ordinal(p.rankExtreme)} ` +
      `${poles.aboveMost} of ${doc.meta.validYearCount} years on record, at the ` +
      `${ordinal(Math.round(p.percentile))} percentile. Record low ${rec.low} ${unit} in ` +
      `${listAnd(rec.lowYears)}; record high ${rec.high} ${unit} in ${listAnd(rec.highYears)}.`,
  });

  const x = (t) => RAIL_X + t * RAIL_W;

  // Both positions come off the same linear scale -- `p.linear` for the target
  // year, and the average computed the same way from the records, so the two
  // can't drift apart.
  const span = rec.high - rec.low;
  const meanT = span > 0 ? (normals.mean - rec.low) / span : 0.5;
  const centerX = x(clamp01(meanT));
  const markerX = x(clamp01(p.linear));

  // ------------------------------------------------------------------ rail --
  // A ruled line with serif ends, so both ends of the record are unmistakable.
  // A filled pill would read as a progress bar, as if the value accumulated
  // from the left, when this is a position on a scale.
  //
  // Two segments meeting at the average rather than one rule straight through.
  // The break is what makes the average read as the hinge: this side of it is
  // cooler than normal, that side is warmer.
  append(
    root,
    svg("line", { class: "rail-line", x1: RAIL_X, x2: centerX, y1: MID_Y, y2: MID_Y }),
    svg("line", { class: "rail-line", x1: centerX, x2: RAIL_X + RAIL_W, y1: MID_Y, y2: MID_Y }),
    svg("line", { class: "rail-cap", x1: RAIL_X, x2: RAIL_X, y1: MID_Y - CAP_H, y2: MID_Y + CAP_H }),
    svg("line", {
      class: "rail-cap",
      x1: RAIL_X + RAIL_W,
      x2: RAIL_X + RAIL_W,
      y1: MID_Y - CAP_H,
      y2: MID_Y + CAP_H,
    })
  );

  // The stretch from the average to the selected year, in the pole color: how
  // far from normal and which way. Everything outside it stays neutral.
  if (Math.abs(markerX - centerX) > 0.5) {
    root.appendChild(
      svg("line", {
        class: "rail-span",
        x1: centerX,
        x2: markerX,
        y1: MID_Y,
        y2: MID_Y,
        stroke: markerColor,
      })
    );
  }

  // ------------------------------------------------------------ center tick --
  // Runs through the rail rather than stopping at it, so the average reads as a
  // threshold instead of just another labeled point.
  const chrome = svg("g", { "aria-hidden": "true" });
  chrome.appendChild(
    svg("line", {
      class: "rail-center",
      x1: centerX,
      x2: centerX,
      y1: MID_Y - CAP_H - 7,
      y2: MID_Y + CAP_H + 7,
    })
  );

  // Records under the ends, the average under its tick, all on one row where
  // they fit. They don't always fit: the average sits at its true position,
  // which for some timescales crowds an end -- winter's mean is 22.17 on an
  // 11.10-to-30.67 record, 57% along, with wider labels since the record years
  // read "2023-24". When it would collide, the average's label drops to a
  // second row with a short leader rather than sliding off the tick it marks.
  const lowLabel = `${cap(poles.belowMost)} · ${listAnd(rec.lowYears.map((y) => yearLabel(doc, y)))}`;
  const highLabel = `${cap(poles.aboveMost)} · ${listAnd(rec.highYears.map((y) => yearLabel(doc, y)))}`;
  const meanValue = `${normals.mean.toFixed(2)} ${unit}`;
  const meanLabel = `${doc.meta.normalsWindow[0]}–${doc.meta.normalsWindow[1]} average`;

  const centerHalf = Math.max(estWidth(meanValue, 15), estWidth(meanLabel, 13.5)) / 2;
  const leftEnd = RAIL_X + Math.max(estWidth(`${rec.low.toFixed(2)} ${unit}`, 15), estWidth(lowLabel, 13.5));
  const rightEnd =
    RAIL_X + RAIL_W - Math.max(estWidth(`${rec.high.toFixed(2)} ${unit}`, 15), estWidth(highLabel, 13.5));
  const crowded = centerX - centerHalf < leftEnd + 6 || centerX + centerHalf > rightEnd - 6;

  const meanValueY = crowded ? VALUE_Y + ROW_DROP : VALUE_Y;
  const meanLabelY = crowded ? LABEL_Y + ROW_DROP : LABEL_Y;

  if (crowded) {
    chrome.appendChild(
      svg("line", {
        class: "leader",
        x1: centerX,
        x2: centerX,
        y1: MID_Y + CAP_H + 4,
        y2: meanValueY - 12,
      })
    );
  }

  append(
    chrome,
    svg("text", { class: "rail-value", x: centerX, y: meanValueY, "text-anchor": "middle" }, meanValue),
    svg("text", { class: "rail-label", x: centerX, y: meanLabelY, "text-anchor": "middle" }, meanLabel),
    svg("text", { class: "rail-value", x: RAIL_X, y: VALUE_Y, "text-anchor": "start" }, `${rec.low.toFixed(2)} ${unit}`),
    svg("text", { class: "rail-label", x: RAIL_X, y: LABEL_Y, "text-anchor": "start" }, lowLabel),
    svg("text", { class: "rail-value", x: RAIL_X + RAIL_W, y: VALUE_Y, "text-anchor": "end" }, `${rec.high.toFixed(2)} ${unit}`),
    svg("text", { class: "rail-label", x: RAIL_X + RAIL_W, y: LABEL_Y, "text-anchor": "end" }, highLabel)
  );
  root.appendChild(chrome);

  // ---------------------------------------------------------------- marker --
  root.appendChild(
    svg("circle", {
      cx: markerX,
      cy: MID_Y,
      r: 7,
      fill: markerColor,
      stroke: COLORS.surface,
      "stroke-width": 2, // a surface ring keeps the dot legible over the span
    })
  );

  // A generous hit target; the marker itself is 14px, under the ~24px minimum.
  const hit = svg("rect", {
    class: "hit",
    x: Math.max(RAIL_X - 12, markerX - 16),
    y: MID_Y - 16,
    width: 32,
    height: 32,
    tabindex: "0",
    role: "img", // hoverable and focusable, but nothing to click
    "aria-label": `${yearLabel(doc, targetYear)}: ${value.toFixed(2)} ${unit}`,
  });
  // All the numbers that used to be standing copy under the chart.
  const html = `
    <div class="tt-head"><span class="tt-year">${yearLabel(doc, targetYear)}</span>
      <span class="tt-value">${fmtValue(value, doc, variable)}</span></div>
    <div class="tt-phrase">${describeAnomaly(anomaly, unit, poles, doc)}</div>
    <div class="tt-meta">
      <span>${ordinal(Math.round(p.percentile))} percentile</span>
      <span>${ordinal(p.rankExtreme)} ${poles.aboveMost} of ${doc.meta.validYearCount} years</span>
    </div>`;
  hit.addEventListener("pointerenter", (e) => tooltip.showHtml(html, e.clientX, e.clientY));
  hit.addEventListener("pointermove", (e) => tooltip.move(e.clientX, e.clientY));
  hit.addEventListener("pointerleave", tooltip.hide);
  hit.addEventListener("focus", () => {
    const r = hit.getBoundingClientRect();
    tooltip.showHtml(html, r.left + r.width / 2, r.bottom);
  });
  hit.addEventListener("blur", tooltip.hide);
  root.appendChild(hit);

  host.appendChild(root);

  // General, never selection-specific -- this hangs off a title that can be
  // hovered at any time. This year's numbers are in the marker's tooltip.
  if (subEl) {
    subEl.textContent =
      "The line runs from the county's record low to its record high. The mark crossing it is " +
      "the 1991 to 2020 average, placed where it actually falls rather than at the midpoint. " +
      "The dot is the selected year. Hover the dot for details.";
  }
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function describeAnomaly(anomaly, unit, poles, doc) {
  const mag = Math.abs(anomaly);
  const window = `${doc.meta.normalsWindow[0]}–${doc.meta.normalsWindow[1]} average`;
  if (mag < 0.005) return `Right at the ${window}`;
  const word = anomaly > 0 ? poles.aboveWord : poles.belowWord;
  return `${mag.toFixed(2)} ${unit} ${word} than the ${window}`;
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

/**
 * Rough width of a rendered string, in SVG units. Only used to guess whether
 * two labels would collide -- measuring for real means rendering, reading back
 * and re-rendering on every draw. Runs a little wide on purpose, so the check
 * errs toward separating labels.
 */
function estWidth(text, fontSize) {
  return text.length * fontSize * 0.56;
}
