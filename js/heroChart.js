// Hero chart: one bar per analog year, height is the difference from the
// selected year. renderHero() is the running order.

import { COLORS, POLES, RAMP, svg, append, linearScale } from "./theme.js";
import { bestMatches, maxAbsDiff, valueFor } from "./derive.js";
import { unitOf } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

// Room for the axis titles and tick labels on the left and bottom, and the
// color key on the right.
const MARGIN = { top: 26, right: 76, bottom: 60, left: 62 };

// Baselines below the plot, and the y title's distance from the left edge.
const DECADE_TICK_Y = 30;
const TARGET_YEAR_Y = 30;
const TARGET_SELECTED_Y = 41;
const X_TITLE_Y = 54;
const Y_TITLE_X = 13;

// The chart measures its own box, so one SVG unit is one CSS pixel.
const MIN_WIDTH = 420;
const MIN_HEIGHT = 320;
const MAX_HEIGHT = 900;
const FALLBACK_WIDTH = 940; // used when the host has not been laid out yet
const FALLBACK_HEIGHT = 396;

// Padding above and below the bars, as a share of the range.
const Y_PAD_RATIO = 0.04;

// The color-scale key, to the right of the plot.
const KEY_WIDTH = 15;
const KEY_GAP = 34;
const KEY_GRADIENT_STOPS = 17;

const MAX_BAR_WIDTH = 12;
const MIN_BAR_WIDTH = 1.5;
const MIN_BAR_HEIGHT = 1.5; // a near-zero diff still leaves a visible mark

// The gap between adjacent bars, proportional to the band.
const MIN_BAND_GAP = 1.2;
const MAX_BAND_GAP = 2.5;
const BAND_GAP_RATIO = 0.18;

// A label within this distance of either end anchors inward instead of centered.
const EDGE_INSET = 26;

// Rendered label widths. Keep in step with .annot-text / .tick-text in the CSS.
const TARGET_LABEL_W = 62; // the wider line of the mark: "1979–80", or "selected"
const TICK_HALF_W = 20; //   half a four-digit year at 13px

// Width of the best-match column, as a multiple of the band.
const BEST_BAND_RATIO = 3.2;
const BEST_BAND_MIN_W = 14;

// How much the bar under the pointer widens.
const ACTIVE_BAR_GROWTH = 1.6;
const ACTIVE_BAR_MIN_GROWTH = 3; // px

const LABEL_MIN_GAP = 38; // px between best-match labels before one drops a row
const LABEL_ROW_STEP = 17;
const LABEL_TOP_INSET = 15; // first label row, below the top of the plot
const LABEL_DOT_CLEARANCE = 12; // closest a label comes to its own dot
const LEADER_INSET = 5; // leader stops short of both label and dot

let gradientSeq = 0; // unique <linearGradient> ids, so re-renders don't collide

/**
 * @param {HTMLElement} host
 * @param {object} ctx {doc, variable, targetYear}
 */
export function renderHero(host, ctx) {
  const view = buildView(host, ctx);

  host.replaceChildren();
  const root = svg("svg", {
    viewBox: `0 0 ${view.frame.width} ${view.frame.height}`,
    width: "100%",
    height: "100%",
    preserveAspectRatio: "xMidYMid meet",
    role: "img",
    "aria-label":
      `Difference from ${yearLabel(view.doc, view.targetYear)} for each of the ${view.analogs.length} other ` +
      `years in ${view.doc.county.name}'s record, in ${view.unit}. Hover over or focus a bar for its value.`,
  });

  root.appendChild(drawGrid(view));
  root.appendChild(drawAxisTitles(view));
  appendColorKey(root, view);
  root.appendChild(drawDecadeTicks(view));
  root.appendChild(drawBestMatchBands(view));
  const bars = drawBars(view);
  root.appendChild(bars.layer);
  root.appendChild(drawZeroLine(view));
  appendTargetMark(root, view);
  const labels = drawBestMatchLabels(view);
  if (labels) root.appendChild(labels);
  root.appendChild(drawHitAreas(view, bars.byYear));

  host.appendChild(root);
}

/* ------------------------------------------------------------- geometry -- */

/** Everything the layers need, worked out once. */
function buildView(host, { doc, variable, targetYear }) {
  const target = doc.targets[String(targetYear)];
  const analogs = target.analogs; // already year-ascending
  const frame = measureFrame(host);
  const scale = buildScale(analogs, variable, frame);
  const bands = buildBands(analogs, frame);

  return {
    doc,
    variable,
    targetYear,
    target,
    analogs,
    frame,
    scale,
    bands,
    poles: POLES[variable],
    unit: unitOf(doc, variable),
    ramp: RAMP[variable],
    targetX: bands.bandMid(targetYear),
    /** Keeps a label near either edge from hanging off the plot. */
    anchorAt: (x) =>
      x < MARGIN.left + EDGE_INSET
        ? "start"
        : x > MARGIN.left + frame.plotWidth - EDGE_INSET
          ? "end"
          : "middle",
  };
}

/** Outer size from the host element, and the plot area inside the margins. */
function measureFrame(host) {
  const box = host.getBoundingClientRect();
  const width = Math.max(MIN_WIDTH, Math.round(box.width) || FALLBACK_WIDTH);
  const height = Math.min(
    MAX_HEIGHT,
    Math.max(MIN_HEIGHT, Math.round(box.height) || FALLBACK_HEIGHT)
  );
  return {
    width,
    height,
    plotWidth: width - MARGIN.left - MARGIN.right,
    plotHeight: height - MARGIN.top - MARGIN.bottom,
  };
}

/** The y-scale over the data's own range, plus the largest |diff| either way. */
function buildScale(analogs, variable, frame) {
  const diffs = analogs.map((analog) => analog[variable].diff);
  const rawMin = Math.min(0, ...diffs);
  const rawMax = Math.max(0, ...diffs);
  const pad = (rawMax - rawMin) * Y_PAD_RATIO || 1;
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;

  const toY = linearScale(yMin, yMax, MARGIN.top + frame.plotHeight, MARGIN.top);
  return { yMin, yMax, toY, zeroY: toY(0), extent: maxAbsDiff(analogs, variable) || 1 };
}

/** One slot per year, including the selected year's. */
function buildBands(analogs, frame) {
  const firstYear = analogs[0].year;
  const lastYear = analogs[analogs.length - 1].year;
  const band = frame.plotWidth / (lastYear - firstYear + 1);
  const gap = Math.max(MIN_BAND_GAP, Math.min(MAX_BAND_GAP, band * BAND_GAP_RATIO));
  const barWidth = Math.max(MIN_BAR_WIDTH, Math.min(MAX_BAR_WIDTH, band - gap));

  return {
    firstYear,
    lastYear,
    band,
    barWidth,
    bandLeft: (year) => MARGIN.left + (year - firstYear) * band,
    barLeft: (year) => MARGIN.left + (year - firstYear) * band + (band - barWidth) / 2,
    bandMid: (year) => MARGIN.left + (year - firstYear) * band + band / 2,
  };
}

/* --------------------------------------------------------------- layers -- */

/** Gridlines with their ticks and labels, then the vertical axis. */
function drawGrid({ frame, scale }) {
  const layer = svg("g", { "aria-hidden": "true" });
  for (const tick of yTicks(scale.yMin, scale.yMax)) {
    const y = scale.toY(tick);
    append(
      layer,
      svg("line", { class: "axis-line", x1: MARGIN.left, x2: MARGIN.left + frame.plotWidth, y1: y, y2: y }),
      svg("line", { class: "axis-tick", x1: MARGIN.left - 4, x2: MARGIN.left, y1: y, y2: y }),
      svg("text", { class: "tick-text", x: MARGIN.left - 8, y: y + 4, "text-anchor": "end" }, formatTick(tick))
    );
  }
  layer.appendChild(
    svg("line", {
      class: "axis-spine",
      x1: MARGIN.left,
      x2: MARGIN.left,
      y1: MARGIN.top,
      y2: MARGIN.top + frame.plotHeight,
    })
  );
  return layer;
}

/** What each axis is: "Year" along the bottom, the unit up the side. */
function drawAxisTitles({ frame, unit }) {
  const midX = MARGIN.left + frame.plotWidth / 2;
  const midY = MARGIN.top + frame.plotHeight / 2;
  return append(
    svg("g", { "aria-hidden": "true" }),
    svg(
      "text",
      {
        class: "axis-title",
        x: midX,
        y: MARGIN.top + frame.plotHeight + X_TITLE_Y,
        "text-anchor": "middle",
      },
      "Year"
    ),
    svg(
      "text",
      {
        class: "axis-title",
        x: Y_TITLE_X,
        y: midY,
        "text-anchor": "middle",
        transform: `rotate(-90 ${Y_TITLE_X} ${midY})`,
      },
      `Difference (${unit})`
    )
  );
}

/** The gradient strip beside the plot. Doubles as the legend. */
function appendColorKey(root, { frame, scale, ramp, poles }) {
  const gradientId = `heroRamp${++gradientSeq}`;
  const gradient = svg("linearGradient", {
    id: gradientId,
    x1: 0,
    y1: 1, // y flipped: the top of the strip is the "above" pole
    x2: 0,
    y2: 0,
    gradientUnits: "objectBoundingBox",
  });
  for (let i = 0; i < KEY_GRADIENT_STOPS; i++) {
    const offset = i / (KEY_GRADIENT_STOPS - 1);
    const value = scale.yMin + offset * (scale.yMax - scale.yMin);
    gradient.appendChild(svg("stop", { offset, "stop-color": ramp(value / scale.extent) }));
  }
  const defs = svg("defs");
  defs.appendChild(gradient);
  root.appendChild(defs);

  const keyX = MARGIN.left + frame.plotWidth + KEY_GAP;
  const keyMidX = keyX + KEY_WIDTH / 2;
  append(
    root,
    svg("rect", {
      x: keyX,
      y: MARGIN.top,
      width: KEY_WIDTH,
      height: frame.plotHeight,
      rx: 2,
      fill: `url(#${gradientId})`,
      stroke: COLORS.line, // the middle of the ramp is pale
      "stroke-width": 1,
    }),
    // Zero on the key, level with the zero line in the plot.
    svg("line", {
      class: "scale-zero",
      x1: keyX - 3,
      x2: keyX + KEY_WIDTH + 3,
      y1: scale.zeroY,
      y2: scale.zeroY,
    }),
    svg("text", { class: "pole-text", x: keyMidX, y: MARGIN.top - 12, "text-anchor": "middle" }, poles.aboveWord),
    svg(
      "text",
      { class: "pole-text", x: keyMidX, y: MARGIN.top + frame.plotHeight + 20, "text-anchor": "middle" },
      poles.belowWord
    )
  );
}

/** A tick every ten years, minus any the selected year's label would cover. */
function drawDecadeTicks({ frame, bands, targetX, anchorAt }) {
  const zone = labelExclusionZone(targetX, anchorAt(targetX));
  const layer = svg("g", { "aria-hidden": "true" });

  const firstDecade = Math.ceil(bands.firstYear / 10) * 10;
  for (let year = firstDecade; year <= bands.lastYear; year += 10) {
    const x = bands.bandMid(year);
    if (x > zone[0] && x < zone[1]) continue;
    layer.appendChild(
      svg(
        "text",
        { class: "tick-text", x, y: MARGIN.top + frame.plotHeight + DECADE_TICK_Y, "text-anchor": "middle" },
        String(year)
      )
    );
  }
  return layer;
}

/** The x range a label occupies, given where it is anchored. */
function labelExclusionZone(x, anchor) {
  if (anchor === "start") return [x - TICK_HALF_W, x + TARGET_LABEL_W + TICK_HALF_W];
  if (anchor === "end") return [x - TARGET_LABEL_W - TICK_HALF_W, x + TICK_HALF_W];
  return [x - TARGET_LABEL_W / 2 - TICK_HALF_W, x + TARGET_LABEL_W / 2 + TICK_HALF_W];
}

/** The tinted column behind each best match. */
function drawBestMatchBands({ frame, bands, target, variable }) {
  const layer = svg("g", { "aria-hidden": "true" });
  const width = Math.max(bands.band * BEST_BAND_RATIO, BEST_BAND_MIN_W);
  for (const analog of bestMatches(target, variable)) {
    layer.appendChild(
      svg("rect", {
        class: "best-band",
        x: bands.bandMid(analog.year) - width / 2,
        y: MARGIN.top,
        width,
        height: frame.plotHeight,
        rx: 2,
      })
    );
  }
  return layer;
}

/** The bars, plus a map of year -> bar for the hover emphasis. */
function drawBars({ analogs, variable, scale, bands, ramp }) {
  const layer = svg("g");
  const byYear = new Map();
  for (const analog of analogs) {
    const diff = analog[variable].diff;
    const x = bands.barLeft(analog.year);
    const bar = svg("rect", {
      class: "bar",
      x,
      y: diff >= 0 ? scale.toY(diff) : scale.zeroY,
      width: bands.barWidth,
      height: Math.max(MIN_BAR_HEIGHT, Math.abs(scale.toY(diff) - scale.zeroY)),
      fill: ramp(diff / scale.extent),
    });
    // Resting geometry, so the hover can put the bar back.
    byYear.set(analog.year, { el: bar, x, width: bands.barWidth });
    layer.appendChild(bar);
  }
  return { layer, byYear };
}

/** The baseline, drawn after the bars so it stays readable where they are tall. */
function drawZeroLine({ frame, scale }) {
  return svg("line", {
    class: "zero-line",
    x1: MARGIN.left,
    x2: MARGIN.left + frame.plotWidth,
    y1: scale.zeroY,
    y2: scale.zeroY,
  });
}

/** The selected year's place on the axis. It has no bar. */
function appendTargetMark(root, { doc, targetYear, frame, scale, targetX, anchorAt }) {
  append(
    root,
    svg("line", {
      class: "target-rule",
      x1: targetX,
      x2: targetX,
      y1: MARGIN.top - 2,
      y2: MARGIN.top + frame.plotHeight + 6,
    }),
    svg("circle", {
      cx: targetX,
      cy: scale.zeroY,
      r: 4,
      fill: COLORS.ink,
      stroke: COLORS.surface, // a surface ring, so the dot survives the bars
      "stroke-width": 2,
    }),
    // On two lines, so the mark is only as wide as the year itself.
    svg(
      "text",
      {
        class: "annot-text",
        x: targetX,
        y: MARGIN.top + frame.plotHeight + TARGET_YEAR_Y,
        "text-anchor": anchorAt(targetX),
      },
      yearLabel(doc, targetYear)
    ),
    svg(
      "text",
      {
        class: "annot-sub",
        x: targetX,
        y: MARGIN.top + frame.plotHeight + TARGET_SELECTED_Y,
        "text-anchor": anchorAt(targetX),
      },
      "selected"
    )
  );
}

/** Dot and year label for each best match. Null when there is nothing to label. */
function drawBestMatchLabels({ doc, target, variable, scale, bands, anchorAt }) {
  const best = bestMatches(target, variable);
  if (!best.length || best.length > 6) return null;

  const layer = svg("g");
  let previousX = -Infinity;
  let row = 0;

  for (const analog of best) {
    const dotX = bands.bandMid(analog.year);
    const dotY = scale.toY(analog[variable].diff);

    // Alternate to a second row when neighbours would overprint.
    row = dotX - previousX < LABEL_MIN_GAP ? 1 - row : 0;
    previousX = dotX;

    // Clamped so the label never falls below its own dot.
    const labelY = Math.min(MARGIN.top + LABEL_TOP_INSET + row * LABEL_ROW_STEP, dotY - LABEL_DOT_CLEARANCE);

    append(
      layer,
      svg("line", {
        class: "leader",
        x1: dotX,
        x2: dotX,
        y1: labelY + LEADER_INSET,
        y2: dotY - LEADER_INSET,
      }),
      svg("circle", {
        cx: dotX,
        cy: dotY,
        r: 3.5,
        fill: COLORS.ink,
        stroke: COLORS.surface,
        "stroke-width": 2,
      }),
      svg("text", { class: "annot-text", x: dotX, y: labelY, "text-anchor": anchorAt(dotX) }, yearLabel(doc, analog.year))
    );
  }
  return layer;
}

/** Full-height hover targets over each band. Focusable, but not buttons. */
function drawHitAreas(view, barsByYear) {
  const { doc, variable, targetYear, analogs, poles, unit, frame, bands } = view;
  const layer = svg("g");
  const setActiveBar = barEmphasis();

  const addHit = (year, label, show) => {
    const rect = svg("rect", {
      class: "hit",
      x: bands.bandLeft(year),
      y: MARGIN.top,
      width: bands.band,
      height: frame.plotHeight,
      tabindex: "0",
      role: "img",
      "aria-label": label,
    });
    tooltip.bindHover(rect, show);
    // The target year has no bar, so its slot clears the emphasis.
    const bar = barsByYear.get(year) || null;
    rect.addEventListener("pointerenter", () => setActiveBar(bar));
    rect.addEventListener("pointerleave", () => setActiveBar(null));
    rect.addEventListener("focus", () => setActiveBar(bar));
    rect.addEventListener("blur", () => setActiveBar(null));
    layer.appendChild(rect);
  };

  for (const analog of analogs) {
    addHit(analog.year, ariaForAnalog(analog, variable, targetYear, poles, unit), (x, y) =>
      tooltip.showAnalog({ doc, variable, poles, targetYear }, analog, x, y)
    );
  }
  addHit(
    targetYear,
    `${yearLabel(doc, targetYear)}, the selected period: ` +
      `${valueFor(doc, targetYear, variable).toFixed(2)} ${unit}`,
    (x, y) => tooltip.showTarget({ doc, variable, targetYear }, x, y)
  );
  return layer;
}

/**
 * Widens the bar under the pointer or focus. One bar at a time; x and width are
 * rewritten so it grows about its own centre, and it is raised above its
 * neighbours because it now overlaps them.
 */
function barEmphasis() {
  let active = null;

  return (bar) => {
    const next = bar || null;
    if (active === next) return;

    if (active) {
      active.el.setAttribute("x", active.x);
      active.el.setAttribute("width", active.width);
      active.el.classList.remove("is-active");
    }

    active = next;
    if (active) {
      const grown = Math.max(active.width * ACTIVE_BAR_GROWTH, active.width + ACTIVE_BAR_MIN_GROWTH);
      active.el.setAttribute("width", grown);
      active.el.setAttribute("x", active.x - (grown - active.width) / 2);
      active.el.classList.add("is-active");
      active.el.parentNode.appendChild(active.el);
    }
  };
}

/* ---------------------------------------------------------------- utils -- */

/** The screen-reader text for one bar. */
function ariaForAnalog(analog, variable, targetYear, poles, unit) {
  const { diff, rank } = analog[variable];
  const direction = diff === 0 ? "same as" : `${poles[diff > 0 ? "aboveWord" : "belowWord"]} than`;
  return `${analog.year}: ${Math.abs(diff).toFixed(2)} ${unit} ${direction} ${targetYear}, rank ${rank}`;
}

/** Ticks stepping outward from zero on a round interval, clipped to the domain. */
function yTicks(min, max) {
  const step = niceStep(Math.max(max - min, 1e-6) / 5);
  const ticks = [0];
  for (let v = step; v <= max * 1.0001; v += step) ticks.push(v);
  for (let v = -step; v >= min * 1.0001; v -= step) ticks.push(v);
  return ticks;
}

/** Rounds a step up to 1, 2 or 5 times a power of ten. */
function niceStep(raw) {
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / magnitude;
  return (normalized >= 5 ? 5 : normalized >= 2 ? 2 : 1) * magnitude;
}

/** Axis tick text: "0", "+2", "−0.25". */
function formatTick(tick) {
  if (tick === 0) return "0";
  const abs = Math.abs(tick);
  const text = abs >= 1 ? abs.toFixed(abs % 1 === 0 ? 0 : 1) : abs.toFixed(2);
  return (tick > 0 ? "+" : "−") + text;
}
