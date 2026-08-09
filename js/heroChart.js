// Hero chart -- every year in the record against the selected target year.
// FRONTEND.md §5.
//
// One thin bar per analog year, x ascending across the record, y = signed diff.
// Above the baseline that year was warmer/wetter than the selected one, below
// it was cooler/drier.
//
// The y-domain is the data's own range so the bars use the full frame height.
// That leaves the baseline off-center, which is fine: the zero line is drawn,
// labeled and ticked. See the note in buildScale().
//
// Labels sit in two bands that can't collide -- best-match years above the plot
// with hairline leaders down to their bars, the selected year on the x-axis with
// nearby decade ticks suppressed. Best matches are near zero by definition, so
// labeling them at the bar tip would pile them onto the zero line.
//
// renderHero() is the running order; everything under it draws one layer.

import { COLORS, POLES, RAMP, svg, append, linearScale } from "./theme.js";
import { bestMatches, maxAbsDiff, valueFor } from "./derive.js";
import { unitOf } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

// Every pixel trimmed here goes straight into bar width, so these are as tight
// as they go. `top` is only what the color key's "warmer" label needs -- the
// best-match labels live inside the plot now, since a band above it cost 24px of
// height for two words. `left` fits a signed one-decimal tick plus its tick
// mark. `right` is the color key plus however far its widest pole word
// (precipitation's "wetter") overhangs the strip.
const MARGIN = { top: 26, right: 76, bottom: 42, left: 40 };

// The chart measures itself instead of scaling a fixed viewBox. One SVG unit is
// one CSS pixel, so label sizes stay put instead of growing with the viewport,
// and the plot fills whatever height the card actually got.
const MIN_WIDTH = 420;
const MIN_HEIGHT = 320;
const MAX_HEIGHT = 900;
const FALLBACK_WIDTH = 940; // used only when the host has not been laid out yet
const FALLBACK_HEIGHT = 396;

// Breathing room above the tallest bar and below the deepest, as a share of the
// data's range, so no bar touches the frame.
const Y_PAD_RATIO = 0.04;

// The color-scale key. Keep the gap wide -- any closer to the plot and the strip
// reads as a 131st bar instead of a legend.
const KEY_WIDTH = 15;
const KEY_GAP = 34;
const KEY_GRADIENT_STOPS = 17;

const MAX_BAR_WIDTH = 12; // a bar never fills its whole band; the rest is air
const MIN_BAR_WIDTH = 1.5;
const MIN_BAR_HEIGHT = 1.5; // so a near-zero diff still leaves a visible mark

// Keeps adjacent bars from touching. Proportional to the band rather than a
// fixed 2px: at 131 bands across ~800px the band is under 7px, so a fixed gap
// eats nearly a third of it and the bars come out looking like hairlines. The
// floor keeps them reading as separate marks instead of one filled area.
const MIN_BAND_GAP = 1.2;
const MAX_BAND_GAP = 2.5;
const BAND_GAP_RATIO = 0.18;

// A label this close to either end of the plot is anchored inward instead of
// centered, so it cannot hang off the edge.
const EDGE_INSET = 26;

// Rendered label widths, used to decide which decade ticks the selected year's
// label would cover. Keep in step with .annot-text / .tick-text in
// dashboard.css -- a type-size change there silently brings back the overlap
// these exist to prevent.
const TARGET_LABEL_W = 112; // "1973 · selected" at 14px semibold
const TICK_HALF_W = 20; //     half a four-digit year at 13px

// The tinted column behind a best match: wider than a bar, or it reads as a
// stray rule rather than a highlight.
const BEST_BAND_RATIO = 2.4;
const BEST_BAND_MIN_W = 13;

const LABEL_MIN_GAP = 38; // px between best-match labels before one drops a row
const LABEL_ROW_STEP = 17;
const LABEL_TOP_INSET = 15; // first label row, below the top of the plot
const LABEL_DOT_CLEARANCE = 12; // a label never comes closer than this to its dot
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
  appendColorKey(root, view);
  root.appendChild(drawDecadeTicks(view));
  root.appendChild(drawBestMatchBands(view));
  root.appendChild(drawBars(view));
  root.appendChild(drawZeroLine(view));
  appendTargetMark(root, view);
  const labels = drawBestMatchLabels(view);
  if (labels) root.appendChild(labels);
  root.appendChild(drawHitAreas(view));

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
    /** Stops a label near either edge from hanging off the plot. */
    anchorAt: (x) =>
      x < MARGIN.left + EDGE_INSET
        ? "start"
        : x > MARGIN.left + frame.plotWidth - EDGE_INSET
          ? "end"
          : "middle",
  };
}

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

/**
 * The y-domain is the data's own range, not a symmetric ±extent. Symmetric
 * would pin zero to the center, but most target years are lopsided -- Dane 1973
 * runs -6.3 to +3.2 -- so half the plot sits empty and every bar draws at half
 * the height it could. Zero is drawn and labeled either way, so all that
 * changes is how much of the frame the data gets to use.
 *
 * `extent` is deliberately NOT the domain: color keys off the largest magnitude
 * in either direction, so a bar 2 °F warmer and one 2 °F cooler come out
 * equally saturated even though the domain is lopsided.
 */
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

/**
 * One slot per year across the whole record, INCLUDING the target year's own,
 * so the gap where the target sits lines up with its axis marker.
 */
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

/**
 * Gridlines, their ticks and labels, then the vertical axis. Solid hairlines,
 * never dashed: a dashed line reads as a threshold, and this is only a grid.
 * The axis goes on last and heavier, so the frame of the chart is unmistakable.
 */
function drawGrid({ frame, scale }) {
  const layer = svg("g", { "aria-hidden": "true" });
  for (const tick of yTicks(scale.yMin, scale.yMax)) {
    const y = scale.toY(tick);
    append(
      layer,
      svg("line", { class: "axis-line", x1: MARGIN.left, x2: MARGIN.left + frame.plotWidth, y1: y, y2: y }),
      // A tick on the axis itself, so it reads as an axis and not a stray rule.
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

/**
 * A continuous ramp over the same domain as the y-axis, so hue and height
 * agree. The strip is the legend: warm/cool at the poles, gray at zero.
 *
 * The stops are sampled across the plot's own y-domain rather than a generic
 * -1..1. The domain is asymmetric, so a generic ramp would put the strip's
 * neutral band somewhere other than the plot's zero line, and the key would
 * quietly disagree with the chart it's keying.
 */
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
    const offset = i / (KEY_GRADIENT_STOPS - 1); // 0 at the bottom of the strip, 1 at the top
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
      // A hairline edge -- the middle of the ramp is pale enough to dissolve
      // into the card without it.
      stroke: COLORS.line,
      "stroke-width": 1,
    }),
    // Zero on the key, at the same height as the zero line in the plot.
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

/**
 * A tick every ten years, except where the selected year's label would cover
 * one -- those are dropped rather than overprinted. The exclusion zone follows
 * that label's anchor: near the left edge it runs rightwards, so a symmetric
 * radius would miss the tick it actually covers.
 */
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
        { class: "tick-text", x, y: MARGIN.top + frame.plotHeight + 30, "text-anchor": "middle" },
        String(year)
      )
    );
  }
  return layer;
}

function labelExclusionZone(x, anchor) {
  if (anchor === "start") return [x - TICK_HALF_W, x + TARGET_LABEL_W + TICK_HALF_W];
  if (anchor === "end") return [x - TARGET_LABEL_W - TICK_HALF_W, x + TICK_HALF_W];
  return [x - TARGET_LABEL_W / 2 - TICK_HALF_W, x + TARGET_LABEL_W / 2 + TICK_HALF_W];
}

/**
 * A tinted column behind each best match. Under the ramp a rank-1 bar is nearly
 * neutral -- honest, since its difference really is near zero -- so hue can't
 * carry the highlight and this does it instead, with the ink dot and label.
 */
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

/**
 * Color comes off the same ramp as the key, evaluated at the bar's share of the
 * extent, so hue reinforces height instead of only carrying the sign. No stroke
 * outline -- at ~4px wide the outline would be most of the mark.
 */
function drawBars({ analogs, variable, scale, bands, ramp }) {
  const layer = svg("g");
  for (const analog of analogs) {
    const diff = analog[variable].diff;
    layer.appendChild(
      svg("rect", {
        class: "bar",
        x: bands.barLeft(analog.year),
        y: diff >= 0 ? scale.toY(diff) : scale.zeroY,
        width: bands.barWidth,
        height: Math.max(MIN_BAR_HEIGHT, Math.abs(scale.toY(diff) - scale.zeroY)),
        fill: ramp(diff / scale.extent),
      })
    );
  }
  return layer;
}

/** The midpoint of the diverging scale. Drawn after the bars so it stays
 *  readable where they're tall. */
function drawZeroLine({ frame, scale }) {
  return svg("line", {
    class: "zero-line",
    x1: MARGIN.left,
    x2: MARGIN.left + frame.plotWidth,
    y1: scale.zeroY,
    y2: scale.zeroY,
  });
}

/**
 * The target year has no bar -- compared to itself it's a trivial zero, so it's
 * not in `analogs` at all. It still needs a place on the axis, though, or the
 * gap in the bars reads as missing data.
 */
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
      stroke: COLORS.surface,
      "stroke-width": 2, // a surface ring, so the dot survives crossing the bars
    }),
    svg(
      "text",
      {
        class: "annot-text",
        x: targetX,
        y: MARGIN.top + frame.plotHeight + 30,
        "text-anchor": anchorAt(targetX),
      },
      `${yearLabel(doc, targetYear)} · selected`
    )
  );
}

/**
 * Only best matches get labels -- 130 of them would be noise, and hover covers
 * the rest.
 *
 * The label rides just inside the top edge of the plot with a leader down to
 * its dot. Both alternatives were worse: a band above the axis floats free of
 * the chart and costs plot height, and pinning the label to the dot puts it
 * wherever the bar is, which for a best match means right on the zero line.
 *
 * Inside the plot it crosses gridlines and bars, so `.annot-text` carries a
 * surface-colored halo to stay legible over them.
 *
 * @returns {SVGElement|null} null when there is nothing to label, or so many
 *   ties that labelling them all would be its own kind of noise.
 */
function drawBestMatchLabels({ doc, target, variable, scale, bands, anchorAt }) {
  const best = bestMatches(target, variable);
  if (!best.length || best.length > 6) return null;

  const layer = svg("g");
  let previousX = -Infinity;
  let row = 0;

  for (const analog of best) {
    const dotX = bands.bandMid(analog.year);
    const dotY = scale.toY(analog[variable].diff);

    // Drop to a second row, alternating, when neighbours would overprint.
    row = dotX - previousX < LABEL_MIN_GAP ? 1 - row : 0;
    previousX = dotX;

    // Clamped so the label never falls below its own dot, which would leave the
    // leader doubling back on itself.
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

/**
 * Full-height targets over each band, so hitting a 4px bar doesn't take a
 * pixel-perfect landing. Focusable, so the values are reachable without a
 * pointer -- but not buttons: nothing here is clickable, and role="button"
 * would promise a selection that never happens.
 */
function drawHitAreas(view) {
  const { doc, variable, targetYear, analogs, poles, unit, frame, bands } = view;
  const layer = svg("g");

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

/* ---------------------------------------------------------------- utils -- */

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

/** Round a raw step up to the nearest 1, 2 or 5 times a power of ten. */
function niceStep(raw) {
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / magnitude;
  return (normalized >= 5 ? 5 : normalized >= 2 ? 2 : 1) * magnitude;
}

function formatTick(tick) {
  if (tick === 0) return "0";
  const abs = Math.abs(tick);
  const text = abs >= 1 ? abs.toFixed(abs % 1 === 0 ? 0 : 1) : abs.toFixed(2);
  return (tick > 0 ? "+" : "−") + text;
}
