// State, controls and wiring. One state object, one render().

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
import { createCombobox } from "./combobox.js";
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
  countyInput: document.getElementById("county-input"),
  countyToggle: document.getElementById("county-toggle"),
  countyList: document.getElementById("county-list"),
  timescaleSelect: document.getElementById("timescale-select"),
  yearInput: document.getElementById("year-input"),
  yearToggle: document.getElementById("year-toggle"),
  yearList: document.getElementById("year-list"),
  yearPrev: document.getElementById("year-prev"),
  yearNext: document.getElementById("year-next"),
  segmented: document.querySelector(".segmented"),
  about: document.getElementById("about"),
  aboutOpen: document.getElementById("about-open"),
};

const DEFAULT_FIPS = "55025"; // Dane County
const MEASURES = ["temperature", "precipitation"];

const RESIZE_DEBOUNCE_MS = 80;
const RESIZE_EPSILON_PX = 2; // size changes smaller than this are ignored

const state = {
  fips: DEFAULT_FIPS,
  timescale: DEFAULT_TIMESCALE,
  year: null, // set on load; the range differs per timescale
  variable: "temperature",
  doc: null,
};

// From data/index.json, filled in before the first render.
let counties = [];

// Target years for the loaded document, ascending. What the step buttons walk.
let years = [];

function countyByFips(fips) {
  return counties.find((county) => county.fips === fips) || counties[0];
}

/** "Dane County" -> "Dane". */
function countyName(county) {
  return county.name.replace(/ County$/, "");
}

/** Dashes are folded together: winter labels use an en dash, nobody types one. */
function foldDashes(text) {
  return text.trim().toLowerCase().replace(/[‐-―]/g, "-");
}

const countyCombo = createCombobox({
  input: dom.countyInput,
  toggle: dom.countyToggle,
  list: dom.countyList,
  onPick: (fips) => {
    tooltip.hide();
    state.fips = fips;
    loadCurrent();
  },
});

const yearCombo = createCombobox({
  input: dom.yearInput,
  toggle: dom.yearToggle,
  list: dom.yearList,
  normalize: foldDashes,
  onPick: selectYear,
});

/** What the charts need to draw the current selection. */
function currentContext() {
  return { doc: state.doc, variable: state.variable, targetYear: state.year };
}

/* ------------------------------------------------------------- URL state -- */
// The URL stores the current view, so a link opens the same chart.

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

function buildCountyPicker() {
  countyCombo.setOptions(
    counties.map((county) => ({ value: county.fips, label: countyName(county) })),
    state.fips
  );
}

function buildTimescaleSelect() {
  dom.timescaleSelect.replaceChildren(
    ...TIMESCALES.map((timescale) => new Option(timescale.label, timescale.id))
  );
  dom.timescaleSelect.value = state.timescale;
}

/** Year options, newest first. The range differs per timescale. */
function buildYearPicker(doc) {
  years = targetYears(doc);
  // Keep the year across a timescale change when the new range still has it.
  if (!years.includes(state.year)) state.year = years[years.length - 1];

  yearCombo.setOptions(
    [...years].reverse().map((year) => ({ value: year, label: yearLabel(doc, year) })),
    state.year
  );
  syncYearPicker();
}

/** Show the current year and grey out a step button at the end of the range. */
function syncYearPicker() {
  yearCombo.setValue(state.year);
  dom.yearPrev.disabled = state.year <= years[0];
  dom.yearNext.disabled = state.year >= years[years.length - 1];
}

/** Move `delta` places through the years available for this timescale. */
function stepYear(delta) {
  const next = years[years.indexOf(state.year) + delta];
  if (next !== undefined) selectYear(next);
}

function selectYear(year) {
  tooltip.hide();
  state.year = year;
  syncYearPicker();
  render();
  writeUrl();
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

/** Write a value into every [data-slot="name"] element. */
function fillSlot(name, value) {
  for (const node of document.querySelectorAll(`[data-slot="${name}"]`)) {
    node.textContent = String(value);
  }
}

/** The three card titles. The measure is named in the headline. */
function setTitles(doc) {
  const year = yearLabel(doc, state.year);
  const titles = {
    hero: `How each year compares to ${year}`,
    ranked: `Top ${ROW_LIMIT} matches`, // from the chart's own row limit
    position: `${year} compared to normal`,
  };
  for (const node of document.querySelectorAll(".card-title-text")) {
    node.textContent = titles[node.dataset.title];
  }
}

/** Adds the state: "Dane County, WI". */
function countyPlace(doc) {
  return `${doc.county.name}, WI`;
}

function renderHeadline(doc) {
  const target = doc.targets[String(state.year)];
  const best = bestMatches(target, state.variable);

  // One sentence: measure, year, county, answer.
  dom.headline.replaceChildren();
  dom.headline.append(
    `${measurePhraseCap(doc, state.variable)} for ${yearLabel(doc, state.year)} in ` +
      `${countyPlace(doc)} was most similar to `,
    Object.assign(document.createElement("em"), {
      textContent: listAnd(best.map((analog) => yearLabel(doc, analog.year))),
    })
  );

  // How to read the hero chart.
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

// Identifies the newest load; earlier ones bail out.
let loadToken = 0;

/** Load the county and timescale named in `state`, then render. */
async function loadCurrent({ pushUrl = true } = {}) {
  const county = countyByFips(state.fips);
  const token = ++loadToken;

  // Dim the previous render while loading. Skipped when the file is cached.
  if (!isLoaded(county, state.timescale)) dom.grid.classList.add("is-loading");

  try {
    const doc = await loadCounty(county, state.timescale);
    if (token !== loadToken) return; // a newer selection won the race
    state.doc = doc;
    buildYearPicker(doc);
    render();
    writeUrl({ replace: !pushUrl });
  } catch (err) {
    if (token !== loadToken) return;
    showError(county, err);
  } finally {
    if (token === loadToken) dom.grid.classList.remove("is-loading");
  }
}

/** Replace the chart grid with a load failure message. */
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
  dom.timescaleSelect.addEventListener("change", () => {
    tooltip.hide();
    state.timescale = dom.timescaleSelect.value;
    loadCurrent();
  });

  dom.yearPrev.addEventListener("click", () => stepYear(-1));
  dom.yearNext.addEventListener("click", () => stepYear(1));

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
    countyCombo.setValue(state.fips);
    dom.timescaleSelect.value = state.timescale;
    syncSegmented();
    loadCurrent({ pushUrl: false });
  });
}

/** Shows each card's hidden subtitle as a tooltip on its title. */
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

/** Re-renders the hero on resize, debounced and only on a real size change. */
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

  // Scrolling moves the chart out from under a pinned tooltip.
  window.addEventListener("scroll", tooltip.hide, { passive: true });

  // index.json holds the county names and year ranges the pickers need.
  return loadIndex()
    .then((index) => {
      counties = index.counties.slice().sort((a, b) => a.name.localeCompare(b.name));
      readUrl(); // needs `counties` to validate the county in the URL
      buildCountyPicker();
      buildTimescaleSelect();
      syncSegmented();
      return loadCurrent({ pushUrl: false });
    })
    .catch((err) => showError(null, err));
}

boot();
