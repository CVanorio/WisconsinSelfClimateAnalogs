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
//
// Exported because the card title counts these rows out loud ("Top 6 matches").
// The explainer below spells the same number as a word.
export const ROW_LIMIT = 6;

const AXIS_SPACER_TEXT = "0000"; // see buildAxis()

/**
 * @param {HTMLElement} host
 * @param {object} ctx {doc, variable, targetYear}
 * @param {HTMLElement} subEl the card subtitle, updated with the tie count
 */
export function renderRanked(host, ctx, subEl) {
  const { doc, variable, targetYear } = ctx;
  const target = doc.targets[String(targetYear)];
  const poles = POLES[variable];
  const matches = similarityRows(target, variable, ROW_LIMIT);
  const analogsByYear = new Map(target.analogs.map((analog) => [analog.year, analog]));

  host.replaceChildren();
  host.appendChild(buildLegend(doc, targetYear, poles, matches));

  const grid = document.createElement("div");
  grid.className = "ranked";

  // No header row. With two columns -- a year and a bar -- the labels only
  // restate the card title, and the row cost ~28px in a layout that has to fit
  // on one screen.
  for (const match of matches) {
    grid.appendChild(buildRow(match, { doc, variable, targetYear, poles, analogsByYear }));
  }
  host.appendChild(grid);
  host.appendChild(buildAxis());

  // Like the other explainers, this describes how the chart works and says
  // nothing about the current selection -- it hangs off a title you can hover
  // at any time, so selection-specific copy would go stale. That's tooltip work.
  //
  // The tie sentence is the one piece of small print worth carrying: the list
  // really can drop a year exactly as close as one it shows, and a reader
  // comparing this card against the hero chart's highlights would otherwise be
  // left to wonder why the counts disagree.
  if (subEl) {
    subEl.textContent =
      "The six years closest to the selected year. A longer bar is a closer match, and a " +
      "full bar would be exact. Hover over a row for its difference and rank. Only the top six " +
      "are shown; where a tie would push the list past six, the more recent years are kept.";
  }
}

/**
 * Color legend. Here hue means direction and length means magnitude, so the key
 * is the two poles at full strength rather than the hero chart's continuous
 * ramp -- a gradient would imply a gradation the bars don't have.
 *
 * The neutral entry shows up only when some year really is an exact match. A
 * key for a state that isn't on screen just sends the reader hunting for it.
 */
function buildLegend(doc, targetYear, poles, matches) {
  const targetLabel = yearLabel(doc, targetYear);
  const entries = [
    [poles.below, `${poles.belowWord} than ${targetLabel}`],
    [poles.above, `${poles.aboveWord} than ${targetLabel}`],
  ];
  if (matches.some((m) => m.diff === 0)) entries.push([NEUTRAL, "exact match"]);

  const legend = document.createElement("div");
  legend.className = "legend";
  for (const [color, label] of entries) {
    const item = document.createElement("span");
    item.className = "legend-item";
    const swatch = document.createElement("i");
    swatch.style.background = color;
    item.append(swatch, label);
    legend.appendChild(item);
  }
  return legend;
}

/** One row: the year, and a bar whose length is closeness and whose hue is direction. */
function buildRow(match, { doc, variable, targetYear, poles, analogsByYear }) {
  const row = document.createElement("div");
  row.className = "ranked-row" + (match.isBest ? " is-best" : "");
  row.tabIndex = 0;
  row.setAttribute("role", "group");
  row.setAttribute(
    "aria-label",
    `Rank ${match.rank}, ${yearLabel(doc, match.year)}, ${fmtDiff(match.diff, doc, variable)} ` +
      `from ${yearLabel(doc, targetYear)}`
  );

  // Just the year. Whether it ties, and for what place, is in the tooltip.
  const year = document.createElement("span");
  year.className = "r-year";
  year.textContent = yearLabel(doc, match.year);

  const track = document.createElement("div");
  track.className = "r-track";
  const fill = document.createElement("div");
  fill.className = "r-fill";
  // Hue is direction, so equal-length warm and cool bars stay distinguishable.
  // An exact match has no direction and gets the neutral gray -- a `>= 0` test
  // would quietly file it under the warm pole.
  fill.style.setProperty(
    "--r-color",
    match.diff === 0 ? NEUTRAL : match.diff > 0 ? poles.above : poles.below
  );
  fill.style.width = `${(match.fill * 100).toFixed(2)}%`;
  track.appendChild(fill);

  row.append(year, track);

  // Focus lands on the row, but the tooltip comes off the end of its bar.
  const analog = analogsByYear.get(match.year);
  tooltip.bindHover(
    row,
    (x, y) => tooltip.showAnalog({ doc, variable, poles, targetYear }, analog, x, y),
    { anchor: tooltip.anchors.topRight, measure: track }
  );
  return row;
}

/**
 * A scale under the rows. Without it the bars are just long shapes -- they sit
 * at 97-99% of the track for most selections and nothing says what the full
 * width is worth. The labeled ends are what turn a near-full bar into "0.04 of
 * a possible 6.33 degrees away" instead of "nearly all the way".
 *
 * Reuses the row grid, so the rule lands under the track column exactly rather
 * than being nudged into place by eye.
 */
function buildAxis() {
  const axis = document.createElement("div");
  axis.className = "ranked-axis";

  // A hidden year in the same class as a real one. Both grids size their first
  // column `auto`, so they only line up if both are measuring the same text --
  // an empty span collapses and the rule ends up 40px left of its track.
  const spacer = document.createElement("span");
  spacer.className = "r-year r-axis-spacer";
  spacer.setAttribute("aria-hidden", "true");
  spacer.textContent = AXIS_SPACER_TEXT;

  const rule = document.createElement("div");
  rule.className = "r-axis";

  // Named, not numbered. This end is the worst match in the record and changes
  // with every selection, so a word says what it means without asking anyone to
  // hold "6.33 °F" in their head while comparing bars.
  const far = document.createElement("span");
  far.className = "r-axis-end r-axis-far";
  far.textContent = "least similar year";

  const near = document.createElement("span");
  near.className = "r-axis-end r-axis-near";
  near.textContent = "exact match";

  rule.append(far, near);
  axis.append(spacer, rule);
  return axis;
}
