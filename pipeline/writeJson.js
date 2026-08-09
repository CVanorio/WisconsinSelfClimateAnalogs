// selfAnalogs/writeJson.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// Per-county, per-timescale JSON assembly and emit.
//
// One file per (county, timescale) — 72 x 5 = 360 files. Each is self-contained: the frontend
// fetches only the timescale on screen and caches it, so switching season costs one small fetch
// the first time and nothing thereafter.
//
// Schema principle: store only what cannot be cheaply derived. meta.series is the single source of
// raw truth and nothing duplicates a value found there. The frontend derives absolute differences,
// best-match sets, top-N lists, similarity percentages, and anomalies with one array operation
// each — cheaper than the extra bytes precomputing them would cost.
//
// The one exception is the position block, precomputed in selfDistances.js because its piecewise
// scale is easy to get subtly wrong.
////////////////////////////////////////////////////////////////////////////////////////////////////

const fs = require('fs');
const path = require('path');

const {
  OUTPUT_DIR,
  INCLUDE_MONTHLY_RAW,
  COMPACT_KEYS,
  NORMALS_WINDOW,
  SEASONS,
} = require('./config');
const { outputBasename } = require('./counties');
const { VARIABLES } = require('./selfDistances');

const SCHEMA_VERSION = 2;

// Applied to analog records only — they are ~99% of the payload, so this is where shortening pays.
const COMPACT_KEY_MAP = {
  year: 'y',
  temperature: 't',
  precipitation: 'p',
  diff: 'd',
  rank: 'r',
};

function compactAnalogs(analogs) {
  return analogs.map((a) => {
    const out = { [COMPACT_KEY_MAP.year]: a.year };
    for (const variable of VARIABLES) {
      out[COMPACT_KEY_MAP[variable]] = {
        [COMPACT_KEY_MAP.diff]: a[variable].diff,
        [COMPACT_KEY_MAP.rank]: a[variable].rank,
      };
    }
    return out;
  });
}

/**
 * Convert the year->values Map into a plain object for JSON, honoring INCLUDE_MONTHLY_RAW.
 */
function serializeSeries(series) {
  const out = {};
  for (const [year, values] of series) {
    const entry = {
      temperature: values.temperature,
      precipitation: values.precipitation,
    };
    if (INCLUDE_MONTHLY_RAW) {
      entry.temperatureMonths = values.temperatureMonths;
      entry.precipitationMonths = values.precipitationMonths;
    }
    out[year] = entry;
  }
  return out;
}

/**
 * Assemble one county-timescale document.
 */
function buildDocument({
  county, timescale, series, excludedYears, normals, records, targets,
  sourceFiles, generatedAt,
}) {
  const years = [...series.keys()].sort((a, b) => a - b);
  const season = SEASONS[timescale] || null;

  const outTargets = {};
  for (const [targetYear, target] of Object.entries(targets)) {
    outTargets[targetYear] = {
      position: target.position,
      analogs: COMPACT_KEYS ? compactAnalogs(target.analogs) : target.analogs,
    };
  }

  const doc = {
    schemaVersion: SCHEMA_VERSION,
    county,
    meta: {
      generatedAt,
      sourceFiles,
      timeType: timescale,
      // Which calendar months make up each period, in the order the monthly arrays use.
      // Winter's leading '12' comes from the PREVIOUS calendar year.
      periodMonths: season ? season.labels : null,
      seasonSpansYearBoundary: timescale === 'winter',
      units: { temperature: 'degF', precipitation: 'inches' },
      yearRange: [years[0], years[years.length - 1]],
      validYearCount: years.length,
      excludedYears,
      normalsWindow: NORMALS_WINDOW,
      normals,
      records,
      series: serializeSeries(series),
    },
    targets: outTargets,
  };

  if (COMPACT_KEYS) {
    doc.meta.keyMap = COMPACT_KEY_MAP;
  }

  return doc;
}

function ensureOutputDir() {
  const dir = path.resolve(OUTPUT_DIR);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Write one county-timescale document. Returns the path and byte size written.
 */
function writeCounty(dir, county, timescale, doc) {
  const filePath = path.join(dir, `${outputBasename(county, timescale)}.json`);
  const json = JSON.stringify(doc);
  fs.writeFileSync(filePath, json, 'utf8');
  return { filePath, bytes: Buffer.byteLength(json, 'utf8') };
}

/**
 * Write a small index listing every county and the timescales available for it, so the frontend
 * can render a county picker without fetching any of the large files.
 */
function writeIndex(dir, entries, { sourceFiles, generatedAt, timescales }) {
  const filePath = path.join(dir, 'index.json');
  const json = JSON.stringify({
    schemaVersion: SCHEMA_VERSION,
    generatedAt,
    sourceFiles,
    timescales,
    fileNamePattern: '<fips>_<slug>_<timescale>.json',
    counties: entries,
  }, null, 2);
  fs.writeFileSync(filePath, json, 'utf8');
  return { filePath, bytes: Buffer.byteLength(json, 'utf8') };
}

module.exports = {
  SCHEMA_VERSION,
  COMPACT_KEY_MAP,
  buildDocument,
  ensureOutputDir,
  writeCounty,
  writeIndex,
  serializeSeries,
};
