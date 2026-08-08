// Hero chart -- every year in the record vs. the selected target year.
// FRONTEND.md §5.
//
// One thin bar per analog year, x ascending across the full record, y = the
// signed diff. Above the baseline means that year was warmer/wetter than the
// selected year; below means cooler/drier.
//
// The y-domain is the data's own range, so the bars use the full height of the
// frame. The zero line is drawn, labeled and carries a tick, so an off-center
// baseline is not ambiguous -- see the note at the scales below.
//
// Labels are placed in two separate bands so they cannot collide: best-match
// years ride above the plot with hairline leaders down to their bars, and the
// selected year sits on the x-axis with the nearby decade ticks suppressed.
// Best matches are by definition close to zero, so labeling them at the bar tip
// would stack them straight on top of the zero line.

import { COLORS, POLES, RAMP, svg, append, linearScale } from "./theme.js";
import { bestMatches, maxAbsDiff, valueFor } from "./derive.js";
import { unitOf } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

// `top` is only what the color key's "warmer" label needs -- the best-match year
// labels sit inside the plot, beside their own bars, rather than in a band above
// it. That band cost 24px of plot height for two words.
// `right` holds the color scale; `left` a signed one-decimal tick.
// `left` fits a signed one-decimal tick and its tick mark, nothing more.
// `right` is exactly the color key plus the width its widest pole word
// ("precipitation"'s "wetter") overhangs the strip by. Every pixel taken out of
// these margins goes straight into bar width.
const M = { top: 26, right: 76, bottom: 42, left: 40 };

// The color-scale key. The gap stays wide: sitting close to the plot the strip
// reads as a 131st bar rather than as a legend.
const SCALE_W = 15;
const SCALE_GAP = 34;

let gradientSeq = 0; // unique <linearGradient> ids, so re-renders don't collide

const MAX_BAR_W = 12; // never let a bar fill its whole band -- the leftover is air

// The gap that keeps adjacent bars from touching. It scales with the band
// rather than sitting at a fixed 2px: with 131 bands across ~800px the band is
// under 7px, and a fixed 2px gap spends nearly a third of it on air, which is
// what was keeping the bars looking like hairlines. The floor guarantees the
// bars still read as separate marks rather than as one filled area.
const MIN_BAND_GAP = 1.2;
const BAND_GAP_RATIO = 0.18;

// The chart is measured, not fixed. One SVG unit is one CSS pixel, so label
// sizes stay exactly as specified instead of scaling with the viewport, and the
// plot grows to fill whatever height the card actually has.
const MIN_H = 320;
const MAX_H = 900;

const LABEL_MIN_GAP = 38; // px between best-match labels before one drops a row

/**
 * @param {HTMLElement} host
 * @param {object} ctx {doc, variable, targetYear}
 */
export function renderHero(host, ctx) {
  const { doc, variable, targetYear } = ctx;
  const target = doc.targets[String(targetYear)];
  const poles = POLES[variable];
  const analogs = target.analogs; // already year-ascending
  const unit = unitOf(doc, variable);

  const box = host.getBoundingClientRect();
  const W = Math.max(420, Math.round(box.width) || 940);
  const H = Math.min(MAX_H, Math.max(MIN_H, Math.round(box.height) || 396));
  const PLOT_W = W - M.left - M.right;
  const PLOT_H = H - M.top - M.bottom;

  host.replaceChildren();

  const root = svg("svg", {
    viewBox: `0 0 ${W} ${H}`,
    width: "100%",
    height: "100%",
    preserveAspectRatio: "xMidYMid meet",
    role: "img",
    "aria-label":
      `Difference from ${yearLabel(doc, targetYear)} for each of the ${analogs.length} other ` +
      `years in ${doc.county.name}'s record, in ${unit}. Hover or focus a bar for its value.`,
  });

  // ---------------------------------------------------------------- scales --
  // The domain is the data's own range, not a symmetric ±extent. A symmetric
  // domain keeps the zero line dead center, which is the more conservative
  // choice, but most target years are lopsided -- 1973 in Dane runs -6.3 to
  // +3.2 -- so half the plot ends up empty and every bar is drawn at half the
  // height it could be. The zero line is drawn and labeled, so its position is
  // never in doubt; what changes is only how much of the frame the data uses.
  const diffs = analogs.map((a) => a[variable].diff);
  const rawMin = Math.min(0, ...diffs);
  const rawMax = Math.max(0, ...diffs);
  const pad = (rawMax - rawMin) * 0.04 || 1;
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;

  const y = linearScale(yMin, yMax, M.top + PLOT_H, M.top);
  const zeroY = y(0);

  // Color stays keyed to the largest magnitude in either direction, so a bar
  // 2 °F warmer and a bar 2 °F cooler are equally saturated even though the
  // domain is lopsided.
  const extent = maxAbsDiff(analogs, variable) || 1;

  const firstYear = analogs[0].year;
  const lastYear = analogs[analogs.length - 1].year;
  // Bands run across the whole record including the target year's own slot, so
  // the gap where the target sits lines up with its axis marker.
  const slots = lastYear - firstYear + 1;
  const band = PLOT_W / slots;
  const gap = Math.max(MIN_BAND_GAP, Math.min(2.5, band * BAND_GAP_RATIO));
  const barW = Math.max(1.5, Math.min(MAX_BAR_W, band - gap));
  const xLeft = (yr) => M.left + (yr - firstYear) * band + (band - barW) / 2;
  const xMid = (yr) => M.left + (yr - firstYear) * band + band / 2;

  /** Keep an edge label from hanging off the plot. */
  const anchorAt = (x) =>
    x < M.left + 26 ? "start" : x > M.left + PLOT_W - 26 ? "end" : "middle";

  // ------------------------------------------------------------ y gridlines --
  // Solid hairlines, one step off the surface. Never dashed -- dashing reads as
  // a threshold when it is only a grid.
  const gridLayer = svg("g", { "aria-hidden": "true" });
  for (const t of yTicks(yMin, yMax)) {
    const gy = y(t);
    append(
      gridLayer,
      svg("line", { class: "axis-line", x1: M.left, x2: M.left + PLOT_W, y1: gy, y2: gy }),
      // Tick mark on the axis itself, so the axis reads as an axis.
      svg("line", { class: "axis-tick", x1: M.left - 4, x2: M.left, y1: gy, y2: gy }),
      svg(
        "text",
        { class: "tick-text", x: M.left - 8, y: gy + 4, "text-anchor": "end" },
        formatTick(t)
      )
    );
  }
  // The vertical axis. Drawn after the gridlines and heavier than them, so the
  // frame of the chart is unambiguous.
  gridLayer.appendChild(
    svg("line", {
      class: "axis-spine",
      x1: M.left,
      x2: M.left,
      y1: M.top,
      y2: M.top + PLOT_H,
    })
  );
  root.appendChild(gridLayer);

  // ------------------------------------------------------- color scale key --
  // A continuous diverging ramp keyed to the same domain as the y-axis, so hue
  // and height say the same thing twice. The strip doubles as the legend:
  // warm/cool at the poles, neutral gray at zero.
  const ramp = RAMP[variable];
  const gradId = `heroRamp${++gradientSeq}`;
  const grad = svg("linearGradient", {
    id: gradId,
    x1: 0,
    y1: 1, // y flipped: the top of the strip is the "above" pole
    x2: 0,
    y2: 0,
    gradientUnits: "objectBoundingBox",
  });
  // Stops are sampled across the plot's own y-domain, not across a generic
  // -1..1. The domain is asymmetric, so a generic ramp would put the strip's
  // neutral band somewhere other than the plot's zero line and the key would
  // quietly disagree with the chart it is keying.
  const STOPS = 17;
  for (let i = 0; i < STOPS; i++) {
    const f = i / (STOPS - 1); // 0 at the bottom of the strip, 1 at the top
    const value = yMin + f * (yMax - yMin);
    grad.appendChild(svg("stop", { offset: f, "stop-color": ramp(value / extent) }));
  }
  const defs = svg("defs");
  defs.appendChild(grad);
  root.appendChild(defs);

  const scaleX = M.left + PLOT_W + SCALE_GAP;
  const scaleMid = scaleX + SCALE_W / 2;
  append(
    root,
    svg("rect", {
      x: scaleX,
      y: M.top,
      width: SCALE_W,
      height: PLOT_H,
      rx: 2,
      fill: `url(#${gradId})`,
      // A hairline edge: the middle of the ramp is near-white and would
      // otherwise dissolve into the card.
      stroke: COLORS.line,
      "stroke-width": 1,
    }),
    // Zero on the key lines up with the zero line in the plot.
    svg("line", {
      class: "scale-zero",
      x1: scaleX - 3,
      x2: scaleX + SCALE_W + 3,
      y1: zeroY,
      y2: zeroY,
    }),
    svg(
      "text",
      { class: "pole-text", x: scaleMid, y: M.top - 12, "text-anchor": "middle" },
      poles.aboveWord
    ),
    svg(
      "text",
      { class: "pole-text", x: scaleMid, y: M.top + PLOT_H + 20, "text-anchor": "middle" },
      poles.belowWord
    )
  );

  // ------------------------------------------------------------ decade ticks --
  // The selected year owns its slot on the axis; any decade tick that would
  // collide with its label is dropped rather than overprinted. The collision
  // zone follows the label's anchor -- near the left edge the label extends
  // rightwards, so a symmetric radius would miss the tick it actually covers.
  const targetX = xMid(targetYear);
  const targetAnchor = anchorAt(targetX);
  // Keep these in step with .annot-text / .tick-text in dashboard.css -- they are
  // the rendered label widths, and a type-size change silently reintroduces the
  // overlap they exist to prevent.
  const TARGET_LABEL_W = 112; // "1973 · selected" at 14px semibold
  const TICK_HALF_W = 20; //     half a four-digit year at 13px
  const zone =
    targetAnchor === "start"
      ? [targetX - TICK_HALF_W, targetX + TARGET_LABEL_W + TICK_HALF_W]
      : targetAnchor === "end"
        ? [targetX - TARGET_LABEL_W - TICK_HALF_W, targetX + TICK_HALF_W]
        : [targetX - TARGET_LABEL_W / 2 - TICK_HALF_W, targetX + TARGET_LABEL_W / 2 + TICK_HALF_W];

  const axisLayer = svg("g", { "aria-hidden": "true" });
  const firstDecade = Math.ceil(firstYear / 10) * 10;
  for (let yr = firstDecade; yr <= lastYear; yr += 10) {
    const tickX = xMid(yr);
    if (tickX > zone[0] && tickX < zone[1]) continue;
    axisLayer.appendChild(
      svg(
        "text",
        { class: "tick-text", x: tickX, y: M.top + PLOT_H + 30, "text-anchor": "middle" },
        String(yr)
      )
    );
  }
  root.appendChild(axisLayer);

  // ------------------------------------------------------------------- bars --
  // Color comes off the same ramp as the key, evaluated at the bar's own share
  // of the extent -- so hue reinforces height rather than only carrying the sign.
  //
  // Best matches sit near zero by definition, which puts them at the pale end of
  // the ramp. Their contrast comes from the ink dot and label instead, and from
  // everything else in the record stepping back. No stroke outline: at ~4px wide
  // an outline would be most of the mark.
  // A tinted column behind each best match. Under the ramp a rank-1 bar is
  // almost neutral -- that is honest, since its difference really is near zero,
  // but it means hue can't carry the highlight. The band, the ink dot and the
  // label do it instead.
  const bestYears = new Set(bestMatches(target, variable).map((a) => a.year));
  const bandLayer = svg("g", { "aria-hidden": "true" });
  const bandW = Math.max(band * 2.4, 13); // wider than one bar, or it reads as a stray rule
  for (const yr of bestYears) {
    bandLayer.appendChild(
      svg("rect", {
        class: "best-band",
        x: xMid(yr) - bandW / 2,
        y: M.top,
        width: bandW,
        height: PLOT_H,
        rx: 2,
      })
    );
  }
  root.appendChild(bandLayer);

  const barLayer = svg("g");
  for (const a of analogs) {
    const d = a[variable].diff;
    barLayer.appendChild(
      svg("rect", {
        class: "bar",
        x: xLeft(a.year),
        y: d >= 0 ? y(d) : zeroY,
        width: barW,
        height: Math.max(1.5, Math.abs(y(d) - zeroY)),
        fill: ramp(d / extent),
      })
    );
  }
  root.appendChild(barLayer);

  // -------------------------------------------------------------- zero line --
  // The neutral midpoint of the diverging scale. Drawn after the bars so it
  // stays readable where bars are tall.
  root.appendChild(
    svg("line", { class: "zero-line", x1: M.left, x2: M.left + PLOT_W, y1: zeroY, y2: zeroY })
  );

  // ------------------------------------------------------- target-year mark --
  // The target year has no bar. A year compared to itself is a trivial zero, so
  // it is excluded from `analogs` -- but it still needs a place on the axis, or
  // the gap in the bars reads as missing data.
  append(
    root,
    svg("line", {
      class: "target-rule",
      x1: targetX,
      x2: targetX,
      y1: M.top - 2,
      y2: M.top + PLOT_H + 6,
    }),
    svg("circle", {
      cx: targetX,
      cy: zeroY,
      r: 4,
      fill: COLORS.ink,
      stroke: COLORS.surface,
      "stroke-width": 2, // surface ring, so the dot survives crossing the bars
    }),
    svg(
      "text",
      { class: "annot-text", x: targetX, y: M.top + PLOT_H + 30, "text-anchor": targetAnchor },
      `${yearLabel(doc, targetYear)} · selected`
    )
  );

  // ------------------------------------------------- best-match annotations --
  // Labeled selectively. 130 labels would be noise; these are the ones the
  // chart is about, and hover carries the rest.
  //
  // The label rides just inside the top edge of the plot, with a leader running
  // down to its dot. Two other placements were worse: in a band above the axis
  // it floats free of the chart and costs real plot height, and pinned to the
  // dot it sits wherever the bar happens to be -- which, since best matches are
  // near zero by definition, is right on the zero line.
  //
  // Inside the plot it crosses gridlines and bars, so `.annot-text` carries a
  // surface-colored halo to stay readable over them.
  const bestList = bestMatches(target, variable);
  if (bestList.length && bestList.length <= 6) {
    const annot = svg("g");
    let prevX = -Infinity;
    let row = 0;
    for (const a of bestList) {
      const d = a[variable].diff;
      const bx = xMid(a.year);
      const by = y(d);

      // A second row, alternating, when neighbours would overprint each other.
      row = bx - prevX < LABEL_MIN_GAP ? 1 - row : 0;
      prevX = bx;

      // Clamped so a label never drops below its own dot -- at that point the
      // leader would double back on itself.
      const labelY = Math.min(M.top + 15 + row * 17, by - 12);

      append(
        annot,
        svg("line", {
          class: "leader",
          x1: bx,
          x2: bx,
          y1: labelY + 5,
          y2: by - 5,
        }),
        svg("circle", {
          cx: bx,
          cy: by,
          r: 3.5,
          fill: COLORS.ink,
          stroke: COLORS.surface,
          "stroke-width": 2,
        }),
        svg(
          "text",
          { class: "annot-text", x: bx, y: labelY, "text-anchor": anchorAt(bx) },
          yearLabel(doc, a.year)
        )
      );
    }
    root.appendChild(annot);
  }

  // -------------------------------------------------------- hover hit areas --
  // Full-height targets over each band, so a 4px bar does not require a
  // pixel-perfect landing. Focusable, so keyboard reaches the same values.
  const hitLayer = svg("g");
  const addHit = (yr, label, show) => {
    // Focusable so the values are reachable without a pointer, but NOT a
    // button: nothing here is clickable, and role="button" promises a
    // selection that does not happen.
    const rect = svg("rect", {
      class: "hit",
      x: M.left + (yr - firstYear) * band,
      y: M.top,
      width: band,
      height: PLOT_H,
      tabindex: "0",
      role: "img",
      "aria-label": label,
    });
    bindTooltip(rect, show);
    hitLayer.appendChild(rect);
  };

  for (const a of analogs) {
    addHit(a.year, ariaFor(a, variable, targetYear, poles, unit), (x, yy) =>
      tooltip.showAnalog({ doc, variable, poles, targetYear }, a, x, yy)
    );
  }
  addHit(
    targetYear,
    `${yearLabel(doc, targetYear)}, the selected period: ` +
      `${valueFor(doc, targetYear, variable).toFixed(2)} ${unit}`,
    (x, yy) => tooltip.showTarget({ doc, variable, targetYear }, x, yy)
  );
  root.appendChild(hitLayer);

  host.appendChild(root);
}

/* ------------------------------------------------------------------ utils -- */

function bindTooltip(el, show) {
  el.addEventListener("pointerenter", (e) => show(e.clientX, e.clientY));
  el.addEventListener("pointermove", (e) => tooltip.move(e.clientX, e.clientY));
  el.addEventListener("pointerleave", tooltip.hide);
  el.addEventListener("focus", () => {
    const r = el.getBoundingClientRect();
    show(r.left + r.width / 2, r.top + r.height / 2);
  });
  el.addEventListener("blur", tooltip.hide);
}

function ariaFor(a, variable, targetYear, poles, unit) {
  const d = a[variable].diff;
  const dir = d === 0 ? "same as" : `${poles[d > 0 ? "aboveWord" : "belowWord"]} than`;
  return `${a.year}: ${Math.abs(d).toFixed(2)} ${unit} ${dir} ${targetYear}, rank ${
    a[variable].rank
  }`;
}

/** Clean ticks stepping outward from zero, clipped to the domain. */
function yTicks(min, max) {
  const step = niceStep(Math.max(max - min, 1e-6) / 5);
  const out = [0];
  for (let v = step; v <= max * 1.0001; v += step) out.push(v);
  for (let v = -step; v >= min * 1.0001; v -= step) out.push(v);
  return out;
}

function niceStep(raw) {
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  return (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
}

function formatTick(t) {
  if (t === 0) return "0";
  const abs = Math.abs(t);
  const s = abs >= 1 ? abs.toFixed(abs % 1 === 0 ? 0 : 1) : abs.toFixed(2);
  return (t > 0 ? "+" : "−") + s;
}
