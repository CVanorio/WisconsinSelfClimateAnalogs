// Loading the index and the county documents.
//
// Schema v2 ships five files per county, one per timescale, named
// <fips>_<slug>_<timescale>.json. Only the timescale on screen is ever fetched,
// and every file is cached by name, so switching season costs one small fetch
// the first time and nothing afterwards.
//
// index.json is the manifest: 72 counties with their per-timescale year ranges,
// 62 KB. It is loaded up front so the county picker and the year picker can be
// built without touching a large file.

const cache = new Map(); // file -> Promise<doc>
const resolved = new Set(); // files whose promise has settled successfully

let indexPromise = null;

/** The county manifest. Fetched once; every later caller gets the same promise. */
export function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetchJson("data/index.json").catch((err) => {
      indexPromise = null; // let a retry actually retry
      throw err;
    });
  }
  return indexPromise;
}

/** `55025_dane_winter.json` -- the one rule for building a document's name. */
export function fileNameFor(county, timescale) {
  return `${county.fips}_${slugFor(county)}_${timescale}.json`;
}

/**
 * The generator's slug rule: drop a trailing " County", lowercase, collapse
 * every run of non-alphanumerics to a single hyphen, trim the ends. "St. Croix
 * County" becomes "st-croix", not "st.-croix", which is the case that catches a
 * naive slugifier.
 */
export function slugFor(county) {
  return county.name
    .replace(/\s+County$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Load (or return the cached) document for a county and timescale. Concurrent
 * callers share one in-flight promise, so a fast double-click on a control
 * cannot start two fetches for the same file.
 */
export function loadCounty(county, timescale) {
  const file = fileNameFor(county, timescale);
  if (!cache.has(file)) {
    const p = fetchJson(`data/${file}`)
      .then((doc) => {
        resolved.add(file);
        return doc;
      })
      .catch((err) => {
        cache.delete(file); // cache the data, never the failure
        throw err;
      });
    cache.set(file, p);
  }
  return cache.get(file);
}

/**
 * True only once a document is in memory. Used to decide whether a change of
 * county or season needs the loading state at all -- going back to something
 * already viewed should be instant and silent.
 */
export function isLoaded(county, timescale) {
  return resolved.has(fileNameFor(county, timescale));
}

function fetchJson(url) {
  return fetch(url).then((res) => {
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    return res.json();
  });
}
