// State, controls and wiring.
//
// One state object, one render(). Controls mutate state and call render();
// there's no partial-update path. Redrawing three small charts from data that's
// already in memory is fast enough that it isn't worth the stale-view bugs.

import { loadIndex, loadCounty, isLoaded, fileNameFor } from "./data.js";
import { targetYears, bestMatches } from "./derive.js";
import { listAnd } from "./format.js";
import {
  TIMESCALES,
  DEFAULT_TIMESCALE,
  isTimescale,
  measurePhraseCap,
  yearLabel,
} from "./period.js";
import { renderHero } from "./heroChart.js";
import { renderRanked, ROW_LIMIT } from "./rankedChart.js";
import { renderPosition } from "./positionChart.js";
import * as tooltip from "./tooltip.js";

const dom = {
  grid: document.getElementById("grid"),
  headline: document.getElementById("headline"),
  hero: document.getElementById("hero"),
  heroSub: document.getElementById("hero-sub"),
  ranked: document.getElementById("ranked"),
  rankedSub: document.getElementById("ranked-sub"),
  position: document.getElementById("position"),
  positionSub: document.getElementById("position-sub"),
  countySelect: document.getElementById("county-select"),
  timescaleSelect: document.getElementById("timescale-select"),
  yearSelect: document.getElementById("year-select"),
  segmented: document.querySelector(".segmented"),
  about: document.getElementById("about"),
  aboutOpen: document.getElementById("about-open"),
};

const DEFAULT_FIPS = "55025"; // Dane County
const MEASURES = ["temperature", "precipitation"];

// Re-laying out the hero on every resize frame is wasted work, and a change
// smaller than this is not one anybody can see.
const RESIZE_DEBOUNCE_MS = 80;
const RESIZE_EPSILON_PX = 2;

const state = {
  fips: DEFAULT_FIPS,
  timescale: DEFAULT_TIMESCALE,
  year: null, // set on load -- the year range differs per timescale
  variable: "temperature",
  doc: null,
};

// From data/index.json. Filled in before the first render.
let counties = [];

function countyByFips(fips) {
  return counties.find((county) => county.fips === fips) || counties[0];
}

/** What every chart needs to draw the current selection. */
function currentContext() {
  return { doc: state.doc, variable: state.variable, targetYear: state.year };
}

/* ------------------------------------------------------------- URL state -- */
// The URL holds the whole view, so you can send someone the exact chart you're
// looking at. That matters for an office that publishes figures.

function readUrl() {
  const params = new URLSearchParams(location.search);

  const fips = params.get("county");
  if (fips && counties.some((county) => county.fips === fips)) state.fips = fips;

  const timescale = params.get("period");
  if (isTimescale(timescale)) state.timescale = timescale;

  const year = Number(params.get("year"));
  if (Number.isInteger(year)) state.year = year;

  const measure = params.get("measure");
  if (MEASURES.includes(measure)) state.variable = measure;
}

function writeUrl({ replace = false } = {}) {
  const params = new URLSearchParams({
    county: state.fips,
    period: state.timescale,
    year: String(state.year),
    measure: state.variable,
  });
  const url = `${location.pathname}?${params}`;
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
}

/* -------------------------------------------------------------- controls -- */

function buildCountySelect() {
  dom.countySelect.replaceChildren(
    ...counties.map((county) => new Option(county.name.replace(/ County$/, ""), county.fips))
  );
  dom.countySelect.value = state.fips;
}

function buildTimescaleSelect() {
  dom.timescaleSelect.replaceChildren(
    ...TIMESCALES.map((timescale) => new Option(timescale.label, timescale.id))
  );
  dom.timescaleSelect.value = state.timescale;
}

/**
 * Year options from the loaded document, newest first.
 *
 * Never hardcode this range -- it really does differ per timescale. Winter
 * starts in 1896 (December 1894 doesn't exist), and winter and spring already
 * reach 2026 while summer and fall don't. Labels go through yearLabel() so a
 * winter option reads "2011-12", but the value stays the single year the
 * schema keys on.
 */
function buildYearSelect(doc) {
  const years = targetYears(doc).reverse();
  dom.yearSelect.replaceChildren(
    ...years.map((year) => new Option(yearLabel(doc, year), String(year)))
  );
  // Keep the year across a timescale change where the new range still has it.
  if (!years.includes(state.year)) state.year = years[0];
  dom.yearSelect.value = String(state.year);
}

function syncSegmented() {
  for (const button of dom.segmented.querySelectorAll("button")) {
    button.setAttribute("aria-checked", String(button.dataset.variable === state.variable));
  }
}

/* ------------------------------------------------------------------ copy -- */

function fillSlots(doc) {
  fillSlot("target-year", yearLabel(doc, state.year));
  fillSlot("county-name", doc.county.name);
  fillSlot("normals-window", `${doc.meta.normalsWindow[0]}–${doc.meta.normalsWindow[1]}`);
  setTitles(doc);
}

function fillSlot(name, value) {
  for (const node of document.querySelectorAll(`[data-slot="${name}"]`)) {
    node.textContent = String(value);
  }
}

/**
 * The measure is named once, in the headline directly above these cards. Three
 * cards each repeating "annual temperature" put the same phrase on screen four
 * times, and the measure toggle in the controls already says which one is live.
 *
 * The tradeoff is that a card screenshotted on its own no longer says which
 * measure it shows -- the headline has to come with it.
 */
function setTitles(doc) {
  const year = yearLabel(doc, state.year);
  const titles = {
    hero: `How each year compares to ${year}`,
    // Counted from the chart's own limit, so the two can't drift apart.
    ranked: `Top ${ROW_LIMIT} matches`,
    position: `${year} compared to normal`,
  };
  for (const node of document.querySelectorAll(".card-title-text")) {
    node.textContent = titles[node.dataset.title];
  }
}

/**
 * "Dane County, WI". Several states have a Dane, a Jackson and a Monroe county,
 * so the state has to appear somewhere a reader will see it -- otherwise a
 * chart pulled into a slide deck just says "Dane County". Everything in this
 * dataset is Wisconsin by construction.
 */
function countyPlace(doc) {
  return `${doc.county.name}, WI`;
}

function renderHeadline(doc) {
  const target = doc.targets[String(state.year)];
  const best = bestMatches(target, state.variable);

  // One sentence: measure, year, county, answer. This is the line a reader
  // quotes, so it has to stand on its own. The numbers are in the tooltips.
  dom.headline.replaceChildren();
  dom.headline.append(
    `${measurePhraseCap(doc, state.variable)} for ${yearLabel(doc, state.year)} in ` +
      `${countyPlace(doc)} was most similar to `,
    Object.assign(document.createElement("em"), {
      textContent: listAnd(best.map((analog) => yearLabel(doc, analog.year))),
    })
  );

  // Says nothing about the current county, year or measure. This explainer
  // hangs off a title you can hover at any time, so anything selection-specific
  // would go stale the moment the selection changes -- that lives in tooltips.
  dom.heroSub.textContent =
    "Each bar is one year's value minus the selected year's. Above the line is warmer or " +
    "wetter, below is cooler or drier. Hover over a bar for its value and difference.";
}

/* ---------------------------------------------------------------- render -- */

function render() {
  const ctx = currentContext();
  fillSlots(ctx.doc);
  renderHeadline(ctx.doc);
  renderHero(dom.hero, ctx);
  renderRanked(dom.ranked, ctx, dom.rankedSub);
  renderPosition(dom.position, ctx, dom.positionSub);
}

/* ----------------------------------------------------------- county load -- */

// Bumped on every load so a slow fetch that lost the race can tell it lost.
let loadToken = 0;

/**
 * Load whatever county and timescale `state` names, then render. The county and
 * timescale controls both come through here, since both change the file needed.
 */
async function loadCurrent({ pushUrl = true } = {}) {
  const county = countyByFips(state.fips);
  const token = ++loadToken;

  // Dim the previous render instead of blanking to a skeleton: no layout jump,
  // and the old numbers stay readable until the new ones land. Skipped when the
  // file is already cached, so revisiting a season is instant and silent.
  if (!isLoaded(county, state.timescale)) dom.grid.classList.add("is-loading");

  try {
    const doc = await loadCounty(county, state.timescale);
    if (token !== loadToken) return; // a newer selection won the race
    state.doc = doc;
    buildYearSelect(doc);
    render();
    writeUrl({ replace: !pushUrl });
  } catch (err) {
    if (token !== loadToken) return;
    showError(county, err);
  } finally {
    if (token === loadToken) dom.grid.classList.remove("is-loading");
  }
}

function showError(county, err) {
  const file = county ? fileNameFor(county, state.timescale) : "data/index.json";
  const box = document.createElement("div");
  box.className = "error";
  box.innerHTML =
    `<b>Could not load ${county ? county.name : "the county index"}.</b> ` +
    `Expected <code>data/${file}</code>. ` +
    `If the <code>data/</code> folder is empty, copy it from the pipeline output; see the README. ` +
    `Opening this page directly from the filesystem will also fail; it needs a local web server.` +
    `<br /><small>${String(err.message || err)}</small>`;
  dom.grid.replaceWith(box);
  dom.headline.textContent = "";
  console.error(err);
}

/* ------------------------------------------------------------- listeners -- */

function selectMeasure(measure) {
  state.variable = measure;
  syncSegmented();
  render();
  writeUrl();
}

function wireControls() {
  dom.countySelect.addEventListener("change", () => {
    tooltip.hide();
    state.fips = dom.countySelect.value;
    loadCurrent();
  });

  dom.timescaleSelect.addEventListener("change", () => {
    tooltip.hide();
    state.timescale = dom.timescaleSelect.value;
    loadCurrent();
  });

  dom.yearSelect.addEventListener("change", () => {
    tooltip.hide();
    state.year = Number(dom.yearSelect.value);
    render();
    writeUrl();
  });

  dom.segmented.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-variable]");
    if (!button || button.dataset.variable === state.variable) return;
    tooltip.hide();
    selectMeasure(button.dataset.variable);
  });

  // Arrow keys move between the two radio buttons, per the radiogroup role.
  dom.segmented.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const other = state.variable === "temperature" ? "precipitation" : "temperature";
    selectMeasure(other);
    dom.segmented.querySelector(`button[data-variable="${other}"]`).focus();
  });

  dom.aboutOpen.addEventListener("click", () => dom.about.showModal());

  window.addEventListener("popstate", () => {
    readUrl();
    dom.countySelect.value = state.fips;
    dom.timescaleSelect.value = state.timescale;
    syncSegmented();
    loadCurrent({ pushUrl: false });
  });
}

/**
 * Chart subheads hang off the title on hover instead of sitting under it as
 * standing text. How to read a chart is a question you ask once, and permanent
 * copy for it is what makes a dashboard feel busy. The text is still in the DOM
 * (visually hidden, aria-describedby), so screen readers get it without hover.
 */
function wireTitleExplainers() {
  for (const title of document.querySelectorAll(".card-title")) {
    const sub = document.getElementById(title.getAttribute("aria-describedby"));
    tooltip.bindHover(
      title,
      (x, y) => tooltip.showHtml(`<div class="tt-note">${sub.textContent.trim()}</div>`, x, y),
      { anchor: tooltip.anchors.below }
    );
  }
}

/**
 * The hero measures its own box instead of scaling a fixed viewBox, so a resize
 * means a re-layout. Debounced, and only on a real size change -- otherwise the
 * re-render feeds straight back into the observer.
 */
function wireHeroResize() {
  let lastSize = { width: 0, height: 0 };
  let timer = 0;

  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (
      Math.abs(width - lastSize.width) < RESIZE_EPSILON_PX &&
      Math.abs(height - lastSize.height) < RESIZE_EPSILON_PX
    ) {
      return;
    }
    lastSize = { width, height };
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!state.doc) return;
      tooltip.hide();
      renderHero(dom.hero, currentContext());
    }, RESIZE_DEBOUNCE_MS);
  }).observe(dom.hero);
}

/* ------------------------------------------------------------------ boot -- */

function boot() {
  wireControls();
  wireTitleExplainers();
  wireHeroResize();

  // Scrolling slides the chart out from under a pinned tooltip, so drop it
  // rather than leave it pointing at the wrong bar.
  window.addEventListener("scroll", tooltip.hide, { passive: true });

  // index.json first: 62 KB of county names and year ranges, enough to build the
  // pickers without pulling down a 1.5 MB county document.
  return loadIndex()
    .then((index) => {
      counties = index.counties.slice().sort((a, b) => a.name.localeCompare(b.name));
      readUrl(); // needs `counties` to validate the county in the URL
      buildCountySelect();
      buildTimescaleSelect();
      syncSegmented();
      return loadCurrent({ pushUrl: false });
    })
    .catch((err) => showError(null, err));
}

boot();
