// Ranked chart: the closest matches, one row each. Bar length is magnitude,
// hue is direction. Built from HTML rather than SVG.

import { POLES, NEUTRAL } from "./theme.js";
import { similarityRows } from "./derive.js";
import { fmtDiff } from "./format.js";
import { yearLabel } from "./period.js";
import * as tooltip from "./tooltip.js";

// Rows shown. Exported because the card title counts them.
export const ROW_LIMIT = 6;

const AXIS_SPACER_TEXT = "0000"; // a four-digit year, to size the axis spacer

/**
 * @param {HTMLElement} host
 * @param {object} ctx {doc, variable, targetYear}
 * @param {HTMLElement} subEl the card subtitle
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

  for (const match of matches) {
    grid.appendChild(buildRow(match, { doc, variable, targetYear, poles, analogsByYear }));
  }
  host.appendChild(grid);
  host.appendChild(buildAxis());

  // How to read the chart. Nothing selection-specific; that is in the tooltips.
  if (subEl) {
    subEl.textContent =
      "The six years closest to the selected year. A longer bar is a closer match, and a " +
      "full bar would be exact. Hover over a row for its difference and rank. Only the top six " +
      "are shown; where a tie would push the list past six, the more recent years are kept.";
  }
}

/** The two poles, plus neutral when a year on screen is an exact match. */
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

/** One row: the year, and a bar sized by closeness and colored by direction. */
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

  const year = document.createElement("span");
  year.className = "r-year";
  year.textContent = yearLabel(doc, match.year);

  const track = document.createElement("div");
  track.className = "r-track";
  const fill = document.createElement("div");
  fill.className = "r-fill";
  // An exact match has no direction, so it takes the neutral gray.
  fill.style.setProperty(
    "--r-color",
    match.diff === 0 ? NEUTRAL : match.diff > 0 ? poles.above : poles.below
  );
  fill.style.width = `${(match.fill * 100).toFixed(2)}%`;
  track.appendChild(fill);

  row.append(year, track);

  // Focus lands on the row; the tooltip comes off the end of its bar.
  const analog = analogsByYear.get(match.year);
  tooltip.bindHover(
    row,
    (x, y) => tooltip.showAnalog({ doc, variable, poles, targetYear }, analog, x, y),
    { anchor: tooltip.anchors.topRight, measure: track }
  );
  return row;
}

/** The labeled scale under the rows. Reuses the row grid so it lines up. */
function buildAxis() {
  const axis = document.createElement("div");
  axis.className = "ranked-axis";

  // A hidden year, so this grid's first column matches the rows' first column.
  const spacer = document.createElement("span");
  spacer.className = "r-year r-axis-spacer";
  spacer.setAttribute("aria-hidden", "true");
  spacer.textContent = AXIS_SPACER_TEXT;

  const rule = document.createElement("div");
  rule.className = "r-axis";

  // Named, not numbered: the value at this end changes with every selection.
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
