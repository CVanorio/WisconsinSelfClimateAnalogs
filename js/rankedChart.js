// Ranked chart -- the closest matches to the selected year. FRONTEND.md §6.
//
// HTML, not SVG. It's a small table of numbers with a bar beside each row, so
// the text stays selectable, wraps sanely, and reaches screen readers without
// ARIA scaffolding.
//
// Year and bar, nothing else. Rank and signed difference are follow-up
// questions, so they live in the hover tooltip.
//
// One thing has to survive without hover, though: bar length is magnitude only,
// so hue carries the sign. 2002 and 2015 can be equally good matches in
// opposite directions, and equal-length bars can't tell you which is which --
// hence the legend above the rows.

import { POLES, NEUTRAL } from "./theme.js";
import { similarityRows } from "./derive.js";
import { fmtDiff } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

// Always six rows -- that's what fits the card at the shortest viewport the
// one-screen layout targets. A tie straddling rank 6 gets cut, keeping the more
// recent years.
const LIMIT = 6;

/**
 * @param {HTMLElement} host
 * @param {object} ctx {doc, variable, targetYear}
 * @param {HTMLElement} subEl the card subtitle, updated with the tie count
 */
export function renderRanked(host, ctx, subEl) {
  const { doc, variable, targetYear } = ctx;
  const target = doc.targets[String(targetYear)];
  const poles = POLES[variable];
  const rows = similarityRows(target, variable, LIMIT);
  const byYear = new Map(target.analogs.map((a) => [a.year, a]));

  host.replaceChildren();

  // Color legend. Here hue means direction and length means magnitude, so the
  // key is the two poles at full strength rather than the hero chart's
  // continuous ramp -- a gradient would imply a gradation the bars don't have.
  //
  // The neutral entry shows up only when some year really is an exact match. A
  // key for a state that isn't on screen just sends the reader hunting for it.
  const legend = document.createElement("div");
  legend.className = "legend";
  const targetLabel = yearLabel(doc, targetYear);
  const entries = [
    [poles.below, `${poles.belowWord} than ${targetLabel}`],
    [poles.above, `${poles.aboveWord} than ${targetLabel}`],
  ];
  if (rows.some((r) => r.diff === 0)) entries.push([NEUTRAL, "exact match"]);
  for (const [color, label] of entries) {
    const item = document.createElement("span");
    item.className = "legend-item";
    const swatch = document.createElement("i");
    swatch.style.background = color;
    item.append(swatch, label);
    legend.appendChild(item);
  }
  host.appendChild(legend);

  const grid = document.createElement("div");
  grid.className = "ranked";

  // No header row. With two columns -- a year and a bar -- the labels only
  // restate the card title, and the row cost ~28px in a layout that has to fit
  // on one screen.

  for (const r of rows) {
    const row = document.createElement("div");
    row.className = "ranked-row" + (r.isBest ? " is-best" : "");
    row.tabIndex = 0;
    row.setAttribute("role", "group");
    row.setAttribute(
      "aria-label",
      `Rank ${r.rank}, ${yearLabel(doc, r.year)}, ${fmtDiff(r.diff, doc, variable)} ` +
        `from ${yearLabel(doc, targetYear)}`
    );

    // Just the year. Whether it ties, and for what place, is in the tooltip.
    const year = document.createElement("span");
    year.className = "r-year";
    year.textContent = yearLabel(doc, r.year);

    const track = document.createElement("div");
    track.className = "r-track";
    const fill = document.createElement("div");
    fill.className = "r-fill";
    // Hue is direction, so equal-length warm and cool bars stay distinguishable.
    // An exact match has no direction and gets the neutral gray -- a `>= 0` test
    // would quietly file it under the warm pole.
    fill.style.setProperty(
      "--r-color",
      r.diff === 0 ? NEUTRAL : r.diff > 0 ? poles.above : poles.below
    );
    fill.style.width = `${(r.fill * 100).toFixed(2)}%`;
    track.appendChild(fill);

    row.append(year, track);

    const a = byYear.get(r.year);
    const show = (x, y) =>
      tooltip.showAnalog({ doc, variable, poles, targetYear }, a, x, y);
    row.addEventListener("pointerenter", (e) => show(e.clientX, e.clientY));
    row.addEventListener("pointermove", (e) => tooltip.move(e.clientX, e.clientY));
    row.addEventListener("pointerleave", tooltip.hide);
    row.addEventListener("focus", () => {
      const b = track.getBoundingClientRect();
      show(b.right, b.top);
    });
    row.addEventListener("blur", tooltip.hide);

    grid.appendChild(row);
  }

  host.appendChild(grid);

  // A scale under the rows. Without it the bars are just long shapes -- they sit
  // at 97-99% of the track for most selections and nothing says what the full
  // width is worth. The labeled ends are what turn a near-full bar into "0.04 of
  // a possible 6.33 degrees away" instead of "nearly all the way".
  //
  // Reuses the row grid, so the rule lands under the track column exactly rather
  // than being nudged into place by eye.
  const axis = document.createElement("div");
  axis.className = "ranked-axis";

  // A hidden year in the same class as a real one. Both grids size their first
  // column `auto`, so they only line up if both are measuring the same text --
  // an empty span collapses and the rule ends up 40px left of its track.
  const axisSpacer = document.createElement("span");
  axisSpacer.className = "r-year r-axis-spacer";
  axisSpacer.setAttribute("aria-hidden", "true");
  axisSpacer.textContent = "0000";

  const axisRule = document.createElement("div");
  axisRule.className = "r-axis";

  // Named, not numbered. This end is the worst match in the record and changes
  // with every selection, so a word says what it means without asking anyone to
  // hold "6.33 °F" in their head while comparing bars.
  const far = document.createElement("span");
  far.className = "r-axis-end r-axis-far";
  far.textContent = "least similar year";

  const near = document.createElement("span");
  near.className = "r-axis-end r-axis-near";
  near.textContent = "exact match";

  axisRule.append(far, near);
  axis.append(axisSpacer, axisRule);
  host.appendChild(axis);

  // Nothing printed about truncation. A row that survived a cut tie still says
  // "Tied for Nth closest" on hover, and the hero chart highlights every rank-1
  // year no matter what this list shows.
  //
  // Like the other explainers, this describes how the chart works and says
  // nothing about the current selection -- it hangs off a title you can hover
  // at any time, so selection-specific copy would go stale. That's tooltip work.
  if (subEl) {
    subEl.textContent =
      "The six years closest to the selected year. A longer bar is a closer match, and a " +
      "full bar would be exact. Hover a row for its difference and rank.";
  }
}
