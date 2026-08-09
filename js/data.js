// Loads index.json and the county documents, one file per county per
// timescale. Only the timescale on screen is fetched; files are cached by name.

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

/** `55025_dane_winter.json`. The only place a document name is built. */
export function fileNameFor(county, timescale) {
  return `${county.fips}_${slugFor(county)}_${timescale}.json`;
}

/** Drops " County", lowercases, hyphenates. "St. Croix County" -> "st-croix". */
export function slugFor(county) {
  return county.name
    .replace(/\s+County$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The document for a county and timescale. Concurrent callers share one fetch. */
export function loadCounty(county, timescale) {
  const file = fileNameFor(county, timescale);
  if (!cache.has(file)) {
    const pending = fetchJson(`data/${file}`)
      .then((doc) => {
        resolved.add(file);
        return doc;
      })
      .catch((err) => {
        cache.delete(file); // cache the data, not the failure
        throw err;
      });
    cache.set(file, pending);
  }
  return cache.get(file);
}

/** True once a document is in memory, so the caller can skip the loading state. */
export function isLoaded(county, timescale) {
  return resolved.has(fileNameFor(county, timescale));
}

function fetchJson(url) {
  return fetch(url).then((response) => {
    if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
    return response.json();
  });
}
