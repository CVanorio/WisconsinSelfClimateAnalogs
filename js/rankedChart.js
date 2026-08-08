// Ranked chart -- the closest matches to the selected year. FRONTEND.md §6.
//
// Built from real HTML rather than SVG: this is a small table of numbers with a
// bar beside each row, so the text is selectable, wraps sanely, and reaches
// screen readers without ARIA scaffolding.
//
// Year and bar, nothing else. Rank and signed difference live in the hover
// tooltip: they answer a follow-up question, and printing them in the row as
// well only competes with the ranking the bars already show.
//
// One thing still has to survive at rest: bar length is magnitude only, so the
// hue carries the sign. 2002 and 2015 are equally good matches in opposite
// directions and equal-length bars alone cannot tell them apart, which is what
// the legend above the rows is for.

import { POLES, NEUTRAL } from "./theme.js";
import { similarityRows } from "./derive.js";
import { fmtDiff } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

// Exactly six rows, always: six fit the card at the shortest viewport the
// one-screen layout targets. A tie straddling rank 6 is cut, keeping the more
// recent years, and the note under the chart names the ones dropped.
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

  // Color legend. These bars encode direction, not magnitude -- length already
  // carries magnitude -- so the key is the two poles at full strength rather
  // than the hero chart's continuous ramp. A gradient here would imply a
  // gradation the bars don't have.
  //
  // The neutral entry only appears when a year actually matched exactly. A
  // legend key for a state that isn't on screen sends the reader hunting for it.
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

  // No column header row. With only two columns -- a year and a bar -- the
  // labels restate what the card title already says, and the row cost ~28px of
  // height in a layout that has to fit on one screen.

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

    // Just the year. Whether it ties, and for which place, is in the tooltip --
    // a badge on every tied row competes with the ranking the bars are showing.
    const year = document.createElement("span");
    year.className = "r-year";
    year.textContent = yearLabel(doc, r.year);

    const track = document.createElement("div");
    track.className = "r-track";
    const fill = document.createElement("div");
    fill.className = "r-fill";
    // Direction carries the hue, so a warmer match and a cooler match of equal
    // length are not confused with each other. An exact match has no direction,
    // so it gets the neutral gray rather than being arbitrarily assigned to the
    // warm pole by a `>= 0` test.
    fill.style.setProperty(
      "--r-color",
      r.diff === 0 ? NEUTRAL : r.diff > 0 ? poles.above : poles.below
    );
    fill.style.width = `${(r.fill * 100).toFixed(2)}%`;
    track.appendChild(fill);

    // Rank and signed difference are not repeated inline -- the hover tooltip
    // already carries both, and printing them twice is noise.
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

  // A scale under the rows. Without it the bars are just long shapes: they sit
  // at 97-99% of the track for most selections, and nothing on screen says what
  // the full width is worth. The ends are what make a near-full bar readable as
  // "0.04 of a possible 6.33 degrees away" rather than "nearly all the way".
  //
  // It reuses the row grid so the rule lines up with the track column exactly
  // rather than being positioned by eye.
  const axis = document.createElement("div");
  axis.className = "ranked-axis";

  // The spacer holds a hidden year in the same class as a real one. Both grids
  // size their first column to `auto`, so the only way they resolve to the same
  // width is for both to be measuring the same text. An empty span collapses to
  // zero and the rule ends up 40px left of the track it is labeling.
  const axisSpacer = document.createElement("span");
  axisSpacer.className = "r-year r-axis-spacer";
  axisSpacer.setAttribute("aria-hidden", "true");
  axisSpacer.textContent = "0000";

  const axisRule = document.createElement("div");
  axisRule.className = "r-axis";

  // Named, not numbered. The value at this end is the worst match in the record
  // and changes with every selection; naming it says what the end means without
  // asking the reader to hold a figure like "6.33 °F" in mind while comparing
  // bars. The number is still in the title's explainer and in the hero chart.
  const far = document.createElement("span");
  far.className = "r-axis-end r-axis-far";
  far.textContent = "least similar year";

  const near = document.createElement("span");
  near.className = "r-axis-end r-axis-near";
  near.textContent = "exact match";

  axisRule.append(far, near);
  axis.append(axisSpacer, axisRule);
  host.appendChild(axis);

  // No standing note about truncation. The list is cut at LIMIT even when a tie
  // straddles the cutoff, keeping the more recent years, and that fact is
  // carried by the title's explainer rather than by copy printed on the chart.
  // The row that survives a cut tie still says "Tied for Nth closest" on hover,
  // and the hero chart highlights every rank-1 year regardless of this list.
  // The explainer describes how the chart works and nothing about the current
  // selection. It is attached to a title the reader may hover at any time, so
  // anything selection-specific in it would go stale the moment it is read next
  // to a different year. Facts about this selection belong in the row tooltips.
  if (subEl) {
    subEl.textContent =
      "The six years closest to the selected year. A longer bar is a closer match, and a " +
      "full bar would be exact. Hover a row for its difference and rank.";
  }
}
