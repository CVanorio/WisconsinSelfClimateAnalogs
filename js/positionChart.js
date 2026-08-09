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

const WIDTH = 460;

// Leaves room for the average's label to drop to a second row when it would
// collide with a record's. Most timescales never need it, but reserving the
// space always keeps the card from changing height as you switch season, which
// would shove the whole grid around.
const HEIGHT = 112;
const ROW_DROP = 26;

const PAD = 34;
const RAIL_X = PAD;
const RAIL_W = WIDTH - PAD * 2;
const RAIL_Y = 24; // the rail's baseline
const CAP_HALF_H = 9; // half-height of the serif end markers

// Values on one baseline, their captions on the next. The gap has to clear the
// font's em box rather than just the glyphs, or the rows touch.
//
// The selected year and its value are NOT repeated above the marker -- the
// headline says them and the hero chart is titled with them, and a third copy
// cost this card ~50px of height that the ranked chart wanted. They're still in
// the marker's tooltip.
const VALUE_Y = 54;
const LABEL_Y = 73;

const CENTER_TICK_OVERHANG = 7; // how far the average's tick passes the rail
const LEADER_TOP_GAP = 4; // leader starts below the tick
const LEADER_BOTTOM_GAP = 12; // and stops above the text it points to
const MIN_VISIBLE_SPAN = 0.5; // px; below this the colored span is not worth drawing

const MARKER_R = 7;
const HIT_SIZE = 32; // the marker is 14px, under the ~24px minimum target

// Mirrors .rail-value / .rail-label in dashboard.css. Only used to estimate
// label widths, but a type-size change there wants matching here.
const VALUE_FONT_PX = 15;
const LABEL_FONT_PX = 13.5;
const LABEL_CLEARANCE = 6; // px that must remain between two labels

const toX = (fraction) => RAIL_X + fraction * RAIL_W;

/**
 * @param {HTMLElement} host
 * @param {object} ctx {doc, variable, targetYear}
 * @param {HTMLElement} subEl card subtitle
 */
export function renderPosition(host, ctx, subEl) {
  const { doc, variable, targetYear } = ctx;
  const position = doc.targets[String(targetYear)].position[variable];
  const records = doc.meta.records[variable];
  const poles = POLES[variable];
  const unit = unitOf(doc, variable);
  const labels = labelsFor(doc, variable);

  const value = valueFor(doc, targetYear, variable);
  const anomaly = anomalyVsNormal(doc, targetYear, variable);
  const markerColor = anomaly >= 0 ? poles.above : poles.below;

  // Both come off the same linear scale -- `position.linear` for the target
  // year, and the average computed the same way from the records, so the two
  // can't drift apart.
  const centerX = railCenterX(doc, variable);
  const markerX = toX(clamp01(position.linear));

  host.replaceChildren();

  const root = svg("svg", {
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    role: "img",
    "aria-label":
      `${yearLabel(doc, targetYear)} measured ${value.toFixed(2)} ${unit}, the ${ordinal(position.rankExtreme)} ` +
      `${poles.aboveMost} of ${doc.meta.validYearCount} years on record, at the ` +
      `${ordinal(Math.round(position.percentile))} percentile. Record low ${records.low} ${unit} in ` +
      `${listAnd(records.lowYears)}; record high ${records.high} ${unit} in ${listAnd(records.highYears)}.`,
  });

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
    svg("line", { class: "rail-line", x1: RAIL_X, x2: centerX, y1: RAIL_Y, y2: RAIL_Y }),
    svg("line", { class: "rail-line", x1: centerX, x2: RAIL_X + RAIL_W, y1: RAIL_Y, y2: RAIL_Y }),
    svg("line", { class: "rail-cap", x1: RAIL_X, x2: RAIL_X, y1: RAIL_Y - CAP_HALF_H, y2: RAIL_Y + CAP_HALF_H }),
    svg("line", {
      class: "rail-cap",
      x1: RAIL_X + RAIL_W,
      x2: RAIL_X + RAIL_W,
      y1: RAIL_Y - CAP_HALF_H,
      y2: RAIL_Y + CAP_HALF_H,
    })
  );

  // The stretch from the average to the selected year, in the pole color: how
  // far from normal and which way. Everything outside it stays neutral.
  if (Math.abs(markerX - centerX) > MIN_VISIBLE_SPAN) {
    root.appendChild(
      svg("line", {
        class: "rail-span",
        x1: centerX,
        x2: markerX,
        y1: RAIL_Y,
        y2: RAIL_Y,
        stroke: markerColor,
      })
    );
  }

  root.appendChild(drawChrome(doc, variable, labels, centerX));

  // ---------------------------------------------------------------- marker --
  root.appendChild(
    svg("circle", {
      cx: markerX,
      cy: RAIL_Y,
      r: MARKER_R,
      fill: markerColor,
      stroke: COLORS.surface,
      "stroke-width": 2, // a surface ring keeps the dot legible over the span
    })
  );

  const hit = svg("rect", {
    class: "hit",
    x: Math.max(RAIL_X - 12, markerX - HIT_SIZE / 2),
    y: RAIL_Y - HIT_SIZE / 2,
    width: HIT_SIZE,
    height: HIT_SIZE,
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
      <span>${ordinal(Math.round(position.percentile))} percentile</span>
      <span>${ordinal(position.rankExtreme)} ${poles.aboveMost} of ${doc.meta.validYearCount} years</span>
    </div>`;
  tooltip.bindHover(hit, (x, y) => tooltip.showHtml(html, x, y), { anchor: tooltip.anchors.below });
  root.appendChild(hit);

  host.appendChild(root);

  // General, never selection-specific -- this hangs off a title that can be
  // hovered at any time. This year's numbers are in the marker's tooltip. The
  // normals window comes from the document rather than being typed out, so the
  // copy can't drift from the data if the window ever moves.
  if (subEl) {
    const [from, to] = doc.meta.normalsWindow;
    subEl.textContent =
      "The line runs from the county's record low to its record high. The mark crossing it " +
      `shows the climatology normal (the average across ${from} to ${to}). ` +
      "The dot is the selected year. Hover over the dot for details.";
  }
}

/**
 * The average's tick and all six labels. Everything here is chrome: it depends
 * on the county and measure but never on the selected year, so it does not move
 * as you step through years.
 */
function drawChrome(doc, variable, labels, centerX) {
  const chrome = svg("g", { "aria-hidden": "true" });

  // The tick runs through the rail rather than stopping at it, so the average
  // reads as a threshold instead of just another labeled point.
  chrome.appendChild(
    svg("line", {
      class: "rail-center",
      x1: centerX,
      x2: centerX,
      y1: RAIL_Y - CAP_HALF_H - CENTER_TICK_OVERHANG,
      y2: RAIL_Y + CAP_HALF_H + CENTER_TICK_OVERHANG,
    })
  );

  // Records under the ends, the average under its tick, all on one row where
  // they fit. They don't always fit: the average sits at its true position,
  // which for some timescales crowds an end -- winter's mean is 22.17 on an
  // 11.10-to-30.67 record, 57% along, with wider labels since the record years
  // read "2023-24". When it would collide, the average's label drops to a
  // second row with a short leader rather than sliding off the tick it marks.
  //
  // Decided by TEMPERATURE for both measures, so the card is laid out the same
  // whichever one is selected. They disagree in 164 of the 360 views if you ask
  // each separately, because precipitation is right-skewed: a few very wet years
  // stretch the high end, putting its mean at 33-43% of the record where
  // temperature's sits near 50%. That made the average's label jump a row every
  // time you touched the toggle.
  //
  // The cost of following temperature rather than the worst case: in 39 views
  // precipitation would have dropped on its own and now doesn't, so its average
  // label can overlap the "Driest" label at the left end. Swap in
  // isCrowded(doc, variable) to go back to deciding per measure.
  const crowded = isCrowded(doc, "temperature");
  const meanValueY = crowded ? VALUE_Y + ROW_DROP : VALUE_Y;
  const meanLabelY = crowded ? LABEL_Y + ROW_DROP : LABEL_Y;

  if (crowded) {
    chrome.appendChild(
      svg("line", {
        class: "leader",
        x1: centerX,
        x2: centerX,
        y1: RAIL_Y + CAP_HALF_H + LEADER_TOP_GAP,
        y2: meanValueY - LEADER_BOTTOM_GAP,
      })
    );
  }

  append(
    chrome,
    svg("text", { class: "rail-value", x: centerX, y: meanValueY, "text-anchor": "middle" }, labels.meanValue),
    svg("text", { class: "rail-label", x: centerX, y: meanLabelY, "text-anchor": "middle" }, labels.meanLabel),
    svg("text", { class: "rail-value", x: RAIL_X, y: VALUE_Y, "text-anchor": "start" }, labels.lowValue),
    svg("text", { class: "rail-label", x: RAIL_X, y: LABEL_Y, "text-anchor": "start" }, labels.lowLabel),
    svg("text", { class: "rail-value", x: RAIL_X + RAIL_W, y: VALUE_Y, "text-anchor": "end" }, labels.highValue),
    svg("text", { class: "rail-label", x: RAIL_X + RAIL_W, y: LABEL_Y, "text-anchor": "end" }, labels.highLabel)
  );
  return chrome;
}

/* ---------------------------------------------------------------- layout -- */

/** Where the 1991–2020 average falls on the rail, in SVG units. */
function railCenterX(doc, variable) {
  const records = doc.meta.records[variable];
  const span = records.high - records.low;
  const fraction = span > 0 ? (doc.meta.normals[variable].mean - records.low) / span : 0.5;
  return toX(clamp01(fraction));
}

/** Every string on the rail, for either measure. */
function labelsFor(doc, variable) {
  const records = doc.meta.records[variable];
  const poles = POLES[variable];
  const unit = unitOf(doc, variable);
  return {
    lowValue: `${records.low.toFixed(2)} ${unit}`,
    highValue: `${records.high.toFixed(2)} ${unit}`,
    lowLabel: `${cap(poles.belowMost)} · ${listAnd(records.lowYears.map((y) => yearLabel(doc, y)))}`,
    highLabel: `${cap(poles.aboveMost)} · ${listAnd(records.highYears.map((y) => yearLabel(doc, y)))}`,
    meanValue: `${doc.meta.normals[variable].mean.toFixed(2)} ${unit}`,
    meanLabel: `${doc.meta.normalsWindow[0]}–${doc.meta.normalsWindow[1]} average`,
  };
}

/** Would the average's label run into a record's, for this measure? */
function isCrowded(doc, variable) {
  const labels = labelsFor(doc, variable);
  const centerX = railCenterX(doc, variable);

  const centerHalf = widestOf(labels.meanValue, labels.meanLabel) / 2;
  const leftEnd = RAIL_X + widestOf(labels.lowValue, labels.lowLabel);
  const rightEnd = RAIL_X + RAIL_W - widestOf(labels.highValue, labels.highLabel);

  return centerX - centerHalf < leftEnd + LABEL_CLEARANCE || centerX + centerHalf > rightEnd - LABEL_CLEARANCE;
}

/** Width of the wider of a stacked value/caption pair. */
function widestOf(value, label) {
  return Math.max(estWidth(value, VALUE_FONT_PX), estWidth(label, LABEL_FONT_PX));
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

/* ----------------------------------------------------------------- text -- */

function describeAnomaly(anomaly, unit, poles, doc) {
  const magnitude = Math.abs(anomaly);
  const window = `${doc.meta.normalsWindow[0]}–${doc.meta.normalsWindow[1]} average`;
  if (magnitude < 0.005) return `Right at the ${window}`;
  const word = anomaly > 0 ? poles.aboveWord : poles.belowWord;
  return `${magnitude.toFixed(2)} ${unit} ${word} than the ${window}`;
}

function cap(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}
