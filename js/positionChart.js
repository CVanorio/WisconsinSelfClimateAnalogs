// Position chart: record low, the 1991–2020 average, record high, and the
// selected year. Uses position.linear, never position.centered.

import { COLORS, POLES, svg, append } from "./theme.js";
import { valueFor, anomalyVsNormal } from "./derive.js";
import { fmtValue, unitOf, ordinal, listAnd } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

const WIDTH = 460;

// Includes the second label row, so the card height never changes.
const HEIGHT = 112;
const ROW_DROP = 26;

const PAD = 34;
const RAIL_X = PAD;
const RAIL_W = WIDTH - PAD * 2;
const RAIL_Y = 24; // the rail's baseline
const CAP_HALF_H = 9; // half-height of the serif end markers

// Values on one baseline, their captions on the next.
const VALUE_Y = 54;
const LABEL_Y = 73;

const CENTER_TICK_OVERHANG = 7; // how far the average's tick passes the rail
const LEADER_TOP_GAP = 4; // leader starts below the tick
const LEADER_BOTTOM_GAP = 12; // and stops above the text it points to
const MIN_VISIBLE_SPAN = 0.5; // px; below this the colored span is not drawn

const MARKER_R = 7;
const HIT_SIZE = 32; // the marker itself is under the ~24px minimum target

// Mirrors .rail-value / .rail-label in dashboard.css, for width estimates.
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

  // Both come off the same linear scale.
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
  // Two segments meeting at the average, with serif markers at both records.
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

  // The stretch from the average to the selected year, in the pole color.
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

  // A larger hover target than the marker itself.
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

  // How to read the chart. Nothing selection-specific; that is in the tooltip.
  if (subEl) {
    const [from, to] = doc.meta.normalsWindow;
    subEl.textContent =
      "The line runs from the county's record low to its record high. The mark crossing it " +
      `shows the climatology normal (the average across ${from} to ${to}). ` +
      "The dot is the selected year. Hover over the dot for details.";
  }
}

/** The average's tick and the six labels. */
function drawChrome(doc, variable, labels, centerX) {
  const chrome = svg("g", { "aria-hidden": "true" });

  // The tick runs through the rail rather than stopping at it.
  chrome.appendChild(
    svg("line", {
      class: "rail-center",
      x1: centerX,
      x2: centerX,
      y1: RAIL_Y - CAP_HALF_H - CENTER_TICK_OVERHANG,
      y2: RAIL_Y + CAP_HALF_H + CENTER_TICK_OVERHANG,
    })
  );

  // The average's label drops a row when it would collide with a record's.
  // Temperature decides for both measures, so the toggle does not move it.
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

/** Where the average falls on the rail, in SVG units. */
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

/** Rough width of a string, in SVG units. Runs a little wide. */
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
