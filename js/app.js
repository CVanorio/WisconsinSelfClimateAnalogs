// State, controls and wiring.
//
// One state object, one render(). Every control writes to state and calls
// render() -- there is no partial-update path, because a full re-render of three
// small charts off already-loaded data is imperceptible and a partial one is
// where stale-view bugs live.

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
  year: null, // set from the loaded document -- ranges differ per timescale
  variable: "temperature",
  doc: null,
};

// The county manifest from data/index.json. Populated before the first render.
let counties = [];

function countyByFips(fips) {
  return counties.find((c) => c.fips === fips) || counties[0];
}

/* ------------------------------------------------------------- URL state -- */
// Shareable links matter for an office that publishes figures: a colleague
// should be able to open the exact view you were looking at.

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
 * Year options come from the loaded document, newest first.
 *
 * The range genuinely differs per timescale and must not be hardcoded: winter
 * starts in 1896 because December 1894 does not exist, while winter and spring
 * already reach 2026 because their months are complete when summer's and fall's
 * are not. Option labels go through yearLabel(), so a winter option reads
 * "2011-12" while its value stays the single year the schema keys on.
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
 * The two side cards name the measure in their own titles, written into the
 * sentence rather than tacked on as a badge: either can be lifted into a slide
 * deck on its own, and "Closest matches" alone would not say of what.
 */
function setTitles(doc) {
  const m = measurePhrase(doc, state.variable);
  const y = yearLabel(doc, state.year);
  // The hero title stays short: the headline directly above it already reads
  // "Annual temperature for 1973 in Dane County, WI...", and repeating that on
  // the card underneath is the same sentence twice in two type sizes. The two
  // side cards keep the full naming, since they sit away from the headline and
  // have to be self-describing on their own.
  const titles = {
    // "Difference" rather than "compared to": the bars are a subtraction, and
    // the measure is not repeated here because the headline sits directly above
    // this card and already names it. The two side cards do name it, since
    // either can be lifted out on its own.
    hero: `Every year's difference from ${y}`,
    ranked: `Closest ${m} matches to ${y}`,
    position: `${measurePhraseCap(doc, state.variable)} for ${y} compared to normal`,
  };
  for (const node of document.querySelectorAll(".card-title-text")) {
    node.textContent = titles[node.dataset.title];
  }
}

/**
 * "Dane County, WI". The state has to be on the page somewhere a reader will
 * actually see it: a chart lifted into a slide deck otherwise says only "Dane
 * County", and there are Dane counties, Jackson counties and Monroe counties in
 * several states. Every county in this dataset is Wisconsin by construction.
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

  // One sentence, carrying the measure, the year, the county and the answer.
  // This is the line a reader quotes, so it has to stand alone; the qualifier
  // that used to sit beneath it is gone, since the tooltips carry the numbers.
  el.headline.replaceChildren();
  el.headline.append(
    `${measurePhraseCap(doc, state.variable)} for ${yearLabel(doc, state.year)} in ` +
      `${countyPlace(doc)} was most similar to `,
    Object.assign(document.createElement("em"), {
      textContent: listAnd(best.map((a) => yearLabel(doc, a.year))),
    })
  );

  // Deliberately free of the current county, year and measure. The explainer
  // hangs off a title the reader can hover at any time, so anything specific to
  // the selection would read as stale the moment the selection changes. What is
  // specific belongs in the bar tooltips.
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
 * Load whatever county and timescale `state` currently names, then render.
 * Both controls route through here, because both change which file is needed.
 */
async function loadCurrent({ pushUrl = true } = {}) {
  const county = countyByFips(state.fips);
  const token = ++loadToken;

  // Hold the previous render at reduced opacity rather than blanking to a
  // skeleton -- no layout jump, and the old numbers stay readable while the new
  // ones arrive. Skipped entirely when the file is already in memory, which is
  // what makes switching back to a season you have already seen instant.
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

// Chart subheads live in the title's tooltip rather than as standing text under
// it. They explain how to read the chart, which is a question you ask once --
// permanent copy for a once-asked question is what makes a dashboard feel busy.
// The text stays in the DOM (visually hidden, wired up with aria-describedby),
// so screen readers and keyboard users get it without hovering.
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

// A scrolled page moves the chart under a pinned tooltip; drop it rather than
// letting it point at the wrong bar.
window.addEventListener("scroll", tooltip.hide, { passive: true });

// The hero chart measures its own box rather than scaling a fixed viewBox, so a
// resize has to re-lay it out. Debounced, and only when the box really changed --
// re-rendering feeds back into the observer otherwise.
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

// index.json first: 62 KB of county names and per-timescale year ranges, enough
// to build the pickers without touching a 1.5 MB document.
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
