// Hero chart -- every year in the record against the selected target year.
// FRONTEND.md §5.
//
// One thin bar per analog year, x ascending across the record, y = signed diff.
// Above the baseline that year was warmer/wetter than the selected one, below
// it was cooler/drier.
//
// The y-domain is the data's own range so the bars use the full frame height.
// That leaves the baseline off-center, which is fine: the zero line is drawn,
// labeled and ticked. See the note at the scales below.
//
// Labels sit in two bands that can't collide -- best-match years above the plot
// with hairline leaders down to their bars, the selected year on the x-axis with
// nearby decade ticks suppressed. Best matches are near zero by definition, so
// labeling them at the bar tip would pile them onto the zero line.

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
const M = { top: 26, right: 76, bottom: 42, left: 40 };

// The color-scale key. Keep the gap wide -- any closer to the plot and the strip
// reads as a 131st bar instead of a legend.
const SCALE_W = 15;
const SCALE_GAP = 34;

let gradientSeq = 0; // unique <linearGradient> ids, so re-renders don't collide

const MAX_BAR_W = 12; // a bar never fills its whole band; the rest is air

// Keeps adjacent bars from touching. Proportional to the band rather than a
// fixed 2px: at 131 bands across ~800px the band is under 7px, so a fixed gap
// eats nearly a third of it and the bars come out looking like hairlines. The
// floor keeps them reading as separate marks instead of one filled area.
const MIN_BAND_GAP = 1.2;
const BAND_GAP_RATIO = 0.18;

// The chart measures itself instead of scaling a fixed viewBox. One SVG unit is
// one CSS pixel, so label sizes stay put instead of growing with the viewport,
// and the plot fills whatever height the card actually got.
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
  // The data's own range, not a symmetric ±extent. Symmetric would pin zero to
  // the center, but most target years are lopsided -- Dane 1973 runs -6.3 to
  // +3.2 -- so half the plot sits empty and every bar draws at half the height
  // it could. Zero is drawn and labeled either way, so all that changes is how
  // much of the frame the data gets to use.
  const diffs = analogs.map((a) => a[variable].diff);
  const rawMin = Math.min(0, ...diffs);
  const rawMax = Math.max(0, ...diffs);
  const pad = (rawMax - rawMin) * 0.04 || 1;
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;

  const y = linearScale(yMin, yMax, M.top + PLOT_H, M.top);
  const zeroY = y(0);

  // Color keys off the largest magnitude in either direction, so a bar 2 °F
  // warmer and one 2 °F cooler come out equally saturated even though the
  // y-domain is lopsided.
  const extent = maxAbsDiff(analogs, variable) || 1;

  const firstYear = analogs[0].year;
  const lastYear = analogs[analogs.length - 1].year;
  // Bands cover the whole record including the target year's own slot, so the
  // gap where the target sits lines up with its axis marker.
  const slots = lastYear - firstYear + 1;
  const band = PLOT_W / slots;
  const gap = Math.max(MIN_BAND_GAP, Math.min(2.5, band * BAND_GAP_RATIO));
  const barW = Math.max(1.5, Math.min(MAX_BAR_W, band - gap));
  const xLeft = (yr) => M.left + (yr - firstYear) * band + (band - barW) / 2;
  const xMid = (yr) => M.left + (yr - firstYear) * band + band / 2;

  /** Stops a label near either edge from hanging off the plot. */
  const anchorAt = (x) =>
    x < M.left + 26 ? "start" : x > M.left + PLOT_W - 26 ? "end" : "middle";

  // ------------------------------------------------------------ y gridlines --
  // Solid hairlines a step off the surface. Never dashed: a dashed line reads as
  // a threshold, and this is only a grid.
  const gridLayer = svg("g", { "aria-hidden": "true" });
  for (const t of yTicks(yMin, yMax)) {
    const gy = y(t);
    append(
      gridLayer,
      svg("line", { class: "axis-line", x1: M.left, x2: M.left + PLOT_W, y1: gy, y2: gy }),
      // A tick on the axis itself, so it reads as an axis and not a stray rule.
      svg("line", { class: "axis-tick", x1: M.left - 4, x2: M.left, y1: gy, y2: gy }),
      svg(
        "text",
        { class: "tick-text", x: M.left - 8, y: gy + 4, "text-anchor": "end" },
        formatTick(t)
      )
    );
  }
  // The vertical axis, drawn after the gridlines and heavier than them so the
  // frame of the chart is unmistakable.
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
  // A continuous ramp over the same domain as the y-axis, so hue and height
  // agree. The strip is the legend: warm/cool at the poles, gray at zero.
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
  // Sample the stops across the plot's own y-domain rather than a generic
  // -1..1. The domain is asymmetric, so a generic ramp would put the strip's
  // neutral band somewhere other than the plot's zero line, and the key would
  // quietly disagree with the chart it's keying.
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
      // A hairline edge -- the middle of the ramp is pale enough to dissolve
      // into the card without it.
      stroke: COLORS.line,
      "stroke-width": 1,
    }),
    // Zero on the key, at the same height as the zero line in the plot.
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
  // The selected year owns its slot on the axis, so any decade tick that would
  // collide with its label gets dropped rather than overprinted. The exclusion
  // zone follows the label's anchor: near the left edge the label runs
  // rightwards, and a symmetric radius would miss the tick it actually covers.
  const targetX = xMid(targetYear);
  const targetAnchor = anchorAt(targetX);
  // Keep these in step with .annot-text / .tick-text in dashboard.css. They're
  // the rendered label widths, so a type-size change over there silently brings
  // back the overlap they exist to prevent.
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
  // Color comes off the same ramp as the key, evaluated at the bar's share of
  // the extent, so hue reinforces height instead of only carrying the sign. No
  // stroke outline -- at ~4px wide the outline would be most of the mark.
  //
  // Best matches land at the pale end of that ramp, since they sit near zero by
  // definition. Honest, but it means hue can't carry the highlight, so a tinted
  // column goes behind each one and the ink dot and label do the rest.
  const bestYears = new Set(bestMatches(target, variable).map((a) => a.year));
  const bandLayer = svg("g", { "aria-hidden": "true" });
  const bandW = Math.max(band * 2.4, 13); // wider than a bar, or it looks like a stray rule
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
  // The midpoint of the diverging scale. Drawn after the bars so it stays
  // readable where they're tall.
  root.appendChild(
    svg("line", { class: "zero-line", x1: M.left, x2: M.left + PLOT_W, y1: zeroY, y2: zeroY })
  );

  // ------------------------------------------------------- target-year mark --
  // The target year has no bar -- compared to itself it's a trivial zero, so
  // it's not in `analogs` at all. It still needs a place on the axis, though,
  // or the gap in the bars reads as missing data.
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
      "stroke-width": 2, // a surface ring, so the dot survives crossing the bars
    }),
    svg(
      "text",
      { class: "annot-text", x: targetX, y: M.top + PLOT_H + 30, "text-anchor": targetAnchor },
      `${yearLabel(doc, targetYear)} · selected`
    )
  );

  // ------------------------------------------------- best-match annotations --
  // Only these years get labels -- 130 of them would be noise, and hover covers
  // the rest.
  //
  // The label rides just inside the top edge of the plot with a leader down to
  // its dot. Both alternatives were worse: a band above the axis floats free of
  // the chart and costs plot height, and pinning the label to the dot puts it
  // wherever the bar is, which for a best match means right on the zero line.
  //
  // Inside the plot it crosses gridlines and bars, so `.annot-text` carries a
  // surface-colored halo to stay legible over them.
  const bestList = bestMatches(target, variable);
  if (bestList.length && bestList.length <= 6) {
    const annot = svg("g");
    let prevX = -Infinity;
    let row = 0;
    for (const a of bestList) {
      const d = a[variable].diff;
      const bx = xMid(a.year);
      const by = y(d);

      // Drop to a second row, alternating, when neighbours would overprint.
      row = bx - prevX < LABEL_MIN_GAP ? 1 - row : 0;
      prevX = bx;

      // Clamped so the label never falls below its own dot, which would leave
      // the leader doubling back on itself.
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
  // Full-height targets over each band, so hitting a 4px bar doesn't take a
  // pixel-perfect landing.
  const hitLayer = svg("g");
  const addHit = (yr, label, show) => {
    // Focusable, so the values are reachable without a pointer -- but not a
    // button. Nothing here is clickable, and role="button" would promise a
    // selection that never happens.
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

/** Ticks stepping outward from zero on a round interval, clipped to the domain. */
function yTicks(min, max) {
  const step = niceStep(Math.max(max - min, 1e-6) / 5);
  const out = [0];
  for (let v = step; v <= max * 1.0001; v += step) out.push(v);
  for (let v = -step; v >= min * 1.0001; v -= step) out.push(v);
  return out;
}

/** Round a raw step up to the nearest 1, 2 or 5 times a power of ten. */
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
