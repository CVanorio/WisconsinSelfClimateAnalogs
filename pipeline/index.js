// pipeline/index.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// Entry point for the WI self-analog process.
//
//   cd pipeline && npm install      (once)
//   node pipeline/index.js          (writes ../data, overwriting it)
//
//   SELF_ANALOGS_OUT=./tmp-out node pipeline/index.js    (stage elsewhere instead)
//
// Pipeline:
//   1. discover + download the two newest NOAA nClimDiv county files
//   2. filter to Wisconsin, parse fixed-width lines, bucket by county and year
//   3. aggregate each timescale (yearly + 4 meteorological seasons), compute 1991-2020 normals
//      and record extremes per timescale
//   4. build the period x period self-analog matrix with competition ranks and position placements
//   5. write one JSON file per county per timescale, plus a small index.json
//
// Standalone by design: no database, no server, no dependency on the ClimateAnalogDBandAPI repo.
// Its only inputs are the NOAA files it downloads and the local modified_counties.json.
////////////////////////////////////////////////////////////////////////////////////////////////////

const { getLatestNOAAFileLinks, downloadLines } = require('./noaa');
const { loadCounties } = require('./counties');
const { collectLines, buildAllTimescales } = require('./aggregate');
const { buildTargets } = require('./selfDistances');
const { buildDocument, ensureOutputDir, writeCounty, writeIndex } = require('./writeJson');
const { STATE_CODE, TIMESCALES } = require('./config');

function formatMB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function main() {
  const startedAt = Date.now();
  const generatedAt = new Date().toISOString();

  console.log('=== WI self-analog process ===');
  console.log(`Timescales: ${TIMESCALES.join(', ')}`);

  /* ===== 1. Counties ===== */

  const counties = loadCounties();
  console.log(`Loaded ${counties.size} counties for state code ${STATE_CODE}`);

  /* ===== 2. NOAA files ===== */

  console.log('Discovering latest NOAA files...');
  const links = await getLatestNOAAFileLinks();
  console.log(`  temp:   ${links.tempFilename}`);
  console.log(`  precip: ${links.precipFilename}`);

  console.log('Downloading...');
  const [tempLines, precipLines] = await Promise.all([
    downloadLines(links.tempURL),
    downloadLines(links.precipURL),
  ]);
  console.log(`  temp:   ${tempLines.length.toLocaleString()} lines`);
  console.log(`  precip: ${precipLines.length.toLocaleString()} lines`);

  /* ===== 3. Parse + bucket ===== */

  const store = new Map();
  collectLines(tempLines, counties, 'temperature', store);
  collectLines(precipLines, counties, 'precipitation', store);
  console.log(`Parsed data for ${store.size} counties`);

  /* ===== 4. Aggregate per timescale, build matrices, write ===== */

  const dir = ensureOutputDir();
  const sourceFiles = { temp: links.tempFilename, precip: links.precipFilename };
  console.log(`Writing to ${dir}`);

  let filesWritten = 0;
  let totalBytes = 0;
  let countiesDone = 0;
  const allWarnings = [];
  const indexEntries = [];
  const bytesByTimescale = {};

  for (const [countyCode, county] of counties) {
    const byYear = store.get(countyCode);
    if (!byYear) {
      allWarnings.push(`${county.name}: no NOAA data found`);
      continue;
    }

    const timescales = buildAllTimescales(byYear);
    const indexEntry = { ...county, timescales: {} };

    for (const timescale of TIMESCALES) {
      const { series, excludedYears, normals, records, warnings } = timescales[timescale];

      if (!series.size || !normals || !records) {
        allWarnings.push(`${county.name} / ${timescale}: insufficient valid data, skipped`);
        continue;
      }
      warnings.forEach((w) => allWarnings.push(`${county.name}: ${w}`));

      const { targets, warnings: targetWarnings } = buildTargets(series, normals, records);
      targetWarnings.forEach((w) => allWarnings.push(`${county.name} / ${timescale}: ${w}`));

      const doc = buildDocument({
        county, timescale, series, excludedYears, normals, records, targets,
        sourceFiles, generatedAt,
      });

      const { bytes } = writeCounty(dir, county, timescale, doc);
      filesWritten++;
      totalBytes += bytes;
      bytesByTimescale[timescale] = (bytesByTimescale[timescale] || 0) + bytes;

      const years = [...series.keys()].sort((a, b) => a - b);
      indexEntry.timescales[timescale] = {
        yearRange: [years[0], years[years.length - 1]],
        validYearCount: years.length,
      };
    }

    indexEntries.push(indexEntry);
    countiesDone++;

    if (countiesDone === 1 || countiesDone % 20 === 0 || countiesDone === counties.size) {
      console.log(`  [${countiesDone}/${counties.size}] ${county.name}`);
    }
  }

  const idx = writeIndex(dir, indexEntries, { sourceFiles, generatedAt, timescales: TIMESCALES });
  totalBytes += idx.bytes;

  /* ===== 5. Summary ===== */

  console.log('--- Done ---');
  console.log(`Counties:      ${countiesDone}`);
  console.log(`Files written: ${filesWritten} (+ index.json, ${(idx.bytes / 1024).toFixed(0)} KB)`);
  for (const timescale of TIMESCALES) {
    if (!bytesByTimescale[timescale]) continue;
    const avg = bytesByTimescale[timescale] / countiesDone;
    console.log(`  ${timescale.padEnd(7)} avg ${formatMB(avg)} per county`);
  }
  console.log(`Total size:    ${formatMB(totalBytes)}`);
  console.log(`Elapsed:       ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);

  if (allWarnings.length) {
    console.log(`\nWarnings (${allWarnings.length}):`);
    allWarnings.slice(0, 30).forEach((w) => console.log(`  ! ${w}`));
    if (allWarnings.length > 30) console.log(`  ... and ${allWarnings.length - 30} more`);
  }
}

main().catch((err) => {
  console.error('Self-analog process failed:', err);
  process.exitCode = 1;
});
