// Loading the index and the county documents.
//
// Schema v2 ships five files per county, one per timescale, named
// <fips>_<slug>_<timescale>.json. We only ever fetch the timescale on screen,
// and cache by filename, so switching season costs one small fetch the first
// time and nothing after.
//
// index.json is the manifest -- 72 counties and their per-timescale year
// ranges, 62 KB -- loaded up front so both pickers can be built without
// touching a big file.

const cache = new Map(); // file -> Promise<doc>
const resolved = new Set(); // files whose promise has settled successfully

let indexPromise = null;

/** The county manifest. Fetched once; later callers get the same promise. */
export function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetchJson("data/index.json").catch((err) => {
      indexPromise = null; // let a retry actually retry
      throw err;
    });
  }
  return indexPromise;
}

/** `55025_dane_winter.json`. The only place a document name gets built. */
export function fileNameFor(county, timescale) {
  return `${county.fips}_${slugFor(county)}_${timescale}.json`;
}

/**
 * Mirrors the generator's slug rule: drop a trailing " County", lowercase,
 * collapse runs of non-alphanumerics to one hyphen, trim the ends. The case to
 * watch is "St. Croix County" -- it has to come out "st-croix", not "st.-croix".
 */
export function slugFor(county) {
  return county.name
    .replace(/\s+County$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The document for a county and timescale, cached. Concurrent callers share the
 * in-flight promise, so hammering a control can't start two fetches for the
 * same file.
 */
export function loadCounty(county, timescale) {
  const file = fileNameFor(county, timescale);
  if (!cache.has(file)) {
    const pending = fetchJson(`data/${file}`)
      .then((doc) => {
        resolved.add(file);
        return doc;
      })
      .catch((err) => {
        cache.delete(file); // cache the data, never the failure
        throw err;
      });
    cache.set(file, pending);
  }
  return cache.get(file);
}

/**
 * True once a document is actually in memory. Lets the caller skip the loading
 * state -- going back to something you've already viewed should be instant.
 */
export function isLoaded(county, timescale) {
  return resolved.has(fileNameFor(county, timescale));
}

function fetchJson(url) {
  return fetch(url).then((response) => {
    if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
    return response.json();
  });
}
