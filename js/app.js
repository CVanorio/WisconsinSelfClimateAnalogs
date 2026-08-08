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
  measurePhrase,
  measurePhraseCap,
  yearLabel,
} from "./period.js";
import { renderHero } from "./heroChart.js";
import { renderRanked } from "./rankedChart.js";
import { renderPosition } from "./positionChart.js";
import * as tooltip from "./tooltip.js";

const el = {
  grid: document.getElementById("grid"),
  headline: document.getElementById("headline"),
  hero: document.getElementById("hero"),
  ranked: document.getElementById("ranked"),
  rankedSub: document.getElementById("ranked-sub"),
  heroSub: document.getElementById("hero-sub"),
  position: document.getElementById("position"),
  positionSub: document.getElementById("position-sub"),
  county: document.getElementById("county-select"),
  timescale: document.getElementById("timescale-select"),
  year: document.getElementById("year-select"),
  segmented: document.querySelector(".segmented"),
  about: document.getElementById("about"),
  aboutOpen: document.getElementById("about-open"),
};

const DEFAULT_FIPS = "55025"; // Dane County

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
  return counties.find((c) => c.fips === fips) || counties[0];
}

/* ------------------------------------------------------------- URL state -- */
// The URL holds the whole view, so you can send someone the exact chart you're
// looking at. That matters for an office that publishes figures.

function readUrl() {
  const q = new URLSearchParams(location.search);
  const fips = q.get("county");
  if (fips && counties.some((c) => c.fips === fips)) state.fips = fips;
  const t = q.get("period");
  if (isTimescale(t)) state.timescale = t;
  const year = Number(q.get("year"));
  if (Number.isInteger(year)) state.year = year;
  const v = q.get("measure");
  if (v === "temperature" || v === "precipitation") state.variable = v;
}

function writeUrl(replace) {
  const q = new URLSearchParams({
    county: state.fips,
    period: state.timescale,
    year: String(state.year),
    measure: state.variable,
  });
  const url = `${location.pathname}?${q}`;
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
}

/* -------------------------------------------------------------- controls -- */

function buildCountySelect() {
  el.county.replaceChildren(
    ...counties.map((c) => new Option(c.name.replace(/ County$/, ""), c.fips))
  );
  el.county.value = state.fips;
}

function buildTimescaleSelect() {
  el.timescale.replaceChildren(...TIMESCALES.map((t) => new Option(t.label, t.id)));
  el.timescale.value = state.timescale;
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
  el.year.replaceChildren(
    ...years.map((y) => new Option(yearLabel(doc, y), String(y)))
  );
  // Keep the year across a timescale change where the new range still has it.
  if (!years.includes(state.year)) state.year = years[0];
  el.year.value = String(state.year);
}

function syncSegmented() {
  for (const b of el.segmented.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(b.dataset.variable === state.variable));
  }
}

function fillSlots(doc) {
  set("target-year", yearLabel(doc, state.year));
  set("county-name", doc.county.name);
  set("normals-window", `${doc.meta.normalsWindow[0]}–${doc.meta.normalsWindow[1]}`);
  setTitles(doc);
}

/**
 * The side cards name the measure inside their own titles -- either one can be
 * lifted into a slide deck alone, and "Closest matches" wouldn't say of what.
 * The hero title stays short because the headline sits directly above it and
 * already reads "Annual temperature for 1973 in Dane County, WI".
 */
function setTitles(doc) {
  const m = measurePhrase(doc, state.variable);
  const y = yearLabel(doc, state.year);
  const titles = {
    // "Difference", not "compared to" -- the bars are a subtraction.
    hero: `Every year's difference from ${y}`,
    ranked: `Closest ${m} matches to ${y}`,
    position: `${measurePhraseCap(doc, state.variable)} for ${y} compared to normal`,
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

function set(slot, value) {
  for (const node of document.querySelectorAll(`[data-slot="${slot}"]`)) {
    node.textContent = String(value);
  }
}

/* -------------------------------------------------------------- headline -- */

function renderHeadline(doc) {
  const target = doc.targets[String(state.year)];
  const best = bestMatches(target, state.variable);

  // One sentence: measure, year, county, answer. This is the line a reader
  // quotes, so it has to stand on its own. The numbers are in the tooltips.
  el.headline.replaceChildren();
  el.headline.append(
    `${measurePhraseCap(doc, state.variable)} for ${yearLabel(doc, state.year)} in ` +
      `${countyPlace(doc)} was most similar to `,
    Object.assign(document.createElement("em"), {
      textContent: listAnd(best.map((a) => yearLabel(doc, a.year))),
    })
  );

  // Says nothing about the current county, year or measure. This explainer
  // hangs off a title you can hover at any time, so anything selection-specific
  // would go stale the moment the selection changes -- that lives in tooltips.
  el.heroSub.textContent =
    "Each bar is one year's value minus the selected year's. Above the line is warmer or " +
    "wetter, below is cooler or drier. Hover a bar for its value and difference.";
}

/* ---------------------------------------------------------------- render -- */

function render() {
  const doc = state.doc;
  const ctx = { doc, variable: state.variable, targetYear: state.year };

  fillSlots(doc);
  renderHeadline(doc);
  renderHero(el.hero, ctx);
  renderRanked(el.ranked, ctx, el.rankedSub);
  renderPosition(el.position, ctx, el.positionSub);
}

/* ----------------------------------------------------------- county load -- */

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
  if (!isLoaded(county, state.timescale)) el.grid.classList.add("is-loading");

  try {
    const doc = await loadCounty(county, state.timescale);
    if (token !== loadToken) return; // a newer selection won the race
    state.doc = doc;
    buildYearSelect(doc);
    render();
    writeUrl(!pushUrl);
  } catch (err) {
    if (token !== loadToken) return;
    showError(county, err);
  } finally {
    if (token === loadToken) el.grid.classList.remove("is-loading");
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
  el.grid.replaceWith(box);
  el.headline.textContent = "";
  console.error(err);
}

/* ------------------------------------------------------------- listeners -- */

el.county.addEventListener("change", () => {
  tooltip.hide();
  state.fips = el.county.value;
  loadCurrent();
});

el.timescale.addEventListener("change", () => {
  tooltip.hide();
  state.timescale = el.timescale.value;
  loadCurrent();
});

el.year.addEventListener("change", () => {
  tooltip.hide();
  state.year = Number(el.year.value);
  render();
  writeUrl(false);
});

el.segmented.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-variable]");
  if (!btn || btn.dataset.variable === state.variable) return;
  tooltip.hide();
  state.variable = btn.dataset.variable;
  syncSegmented();
  render();
  writeUrl(false);
});

// Arrow keys move between the two radio buttons, per the radiogroup role.
el.segmented.addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
  e.preventDefault();
  const other = state.variable === "temperature" ? "precipitation" : "temperature";
  state.variable = other;
  syncSegmented();
  el.segmented.querySelector(`button[data-variable="${other}"]`).focus();
  render();
  writeUrl(false);
});

el.aboutOpen.addEventListener("click", () => el.about.showModal());

window.addEventListener("popstate", () => {
  readUrl();
  el.county.value = state.fips;
  el.timescale.value = state.timescale;
  syncSegmented();
  loadCurrent({ pushUrl: false });
});

// Chart subheads hang off the title on hover instead of sitting under it as
// standing text. How to read a chart is a question you ask once, and permanent
// copy for it is what makes a dashboard feel busy. The text is still in the DOM
// (visually hidden, aria-describedby), so screen readers get it without hover.
for (const title of document.querySelectorAll(".card-title")) {
  const sub = document.getElementById(title.getAttribute("aria-describedby"));
  const show = (x, y) => tooltip.showHtml(`<div class="tt-note">${sub.textContent.trim()}</div>`, x, y);
  title.addEventListener("pointerenter", (e) => show(e.clientX, e.clientY));
  title.addEventListener("pointermove", (e) => tooltip.move(e.clientX, e.clientY));
  title.addEventListener("pointerleave", tooltip.hide);
  title.addEventListener("focus", () => {
    const r = title.getBoundingClientRect();
    show(r.left + r.width / 2, r.bottom);
  });
  title.addEventListener("blur", tooltip.hide);
}

// Scrolling slides the chart out from under a pinned tooltip, so drop it rather
// than leave it pointing at the wrong bar.
window.addEventListener("scroll", tooltip.hide, { passive: true });

// The hero measures its own box instead of scaling a fixed viewBox, so a resize
// means a re-layout. Debounced, and only on a real size change -- otherwise the
// re-render feeds straight back into the observer.
let heroBox = { w: 0, h: 0 };
let resizeTimer = 0;
new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  if (Math.abs(width - heroBox.w) < 2 && Math.abs(height - heroBox.h) < 2) return;
  heroBox = { w: width, h: height };
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!state.doc) return;
    tooltip.hide();
    renderHero(el.hero, { doc: state.doc, variable: state.variable, targetYear: state.year });
  }, 80);
}).observe(el.hero);

/* ------------------------------------------------------------------ boot -- */

// index.json first: 62 KB of county names and year ranges, enough to build the
// pickers without pulling down a 1.5 MB county document.
loadIndex()
  .then((index) => {
    counties = index.counties.slice().sort((a, b) => a.name.localeCompare(b.name));
    readUrl(); // needs `counties` to validate the county in the URL
    buildCountySelect();
    buildTimescaleSelect();
    syncSegmented();
    return loadCurrent({ pushUrl: false });
  })
  .catch((err) => showError(null, err));
