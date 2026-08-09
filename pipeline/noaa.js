// selfAnalogs/noaa.js

////////////////////////////////////////////////////////////////////////////////////////////////////
// NOAA nClimDiv file discovery and download.
// - Scrapes the NCEI directory listing to find the newest county temperature/precipitation files
// - Downloads both as plain text
//
// COPIED from src/cron/syncData.js:27-69 and adapted: the cron scheduling, the lastNoaaFile.json
// watermark, and the HTTP self-trigger are all left behind. This process always reads the full
// record from the newest file, so it needs no watermark.
////////////////////////////////////////////////////////////////////////////////////////////////////

const axios = require('axios');
const cheerio = require('cheerio');

// Public directory listing for NCEI nclimdiv monthly access files
const BASE_URL = 'https://www.ncei.noaa.gov/data/nclimdiv-monthly/access/';

// Filenames end with an 8-digit yyyymmdd stamp; extract it.
function extractDateFromFilename(filename) {
  const match = filename.match(/(\d{8})$/);
  return match ? match[1] : null;
}

/**
 * Scrape the NCEI listing and return the newest temperature and precipitation county files.
 * @returns {Promise<{tempURL, precipURL, tempFilename, precipFilename, tempDate, precipDate}>}
 */
async function getLatestNOAAFileLinks() {
  const { data } = await axios.get(BASE_URL);
  const $ = cheerio.load(data);

  const tempFiles = [];
  const precipFiles = [];

  $('a').each((i, elem) => {
    const href = $(elem).attr('href');
    const date = extractDateFromFilename(href);
    if (!date) return;

    // Partition by variable type
    if (href.startsWith('climdiv-tmpccy-v1.0.0-')) {
      tempFiles.push({ filename: href, date });
    } else if (href.startsWith('climdiv-pcpncy-v1.0.0-')) {
      precipFiles.push({ filename: href, date });
    }
  });

  if (!tempFiles.length || !precipFiles.length) {
    throw new Error('No NOAA data files found in the NCEI directory listing.');
  }

  // Pick the max date per type, in case multiple files exist
  const latestTemp = tempFiles.sort((a, b) => b.date.localeCompare(a.date))[0];
  const latestPrecip = precipFiles.sort((a, b) => b.date.localeCompare(a.date))[0];

  return {
    tempFilename: latestTemp.filename,
    precipFilename: latestPrecip.filename,
    tempDate: latestTemp.date,
    precipDate: latestPrecip.date,
    tempURL: BASE_URL + latestTemp.filename,
    precipURL: BASE_URL + latestPrecip.filename,
  };
}

/**
 * Download a NOAA fixed-width file and return its lines, with any trailing blank dropped.
 * @param {string} url
 * @returns {Promise<string[]>}
 */
async function downloadLines(url) {
  // responseType 'text' matters: axios would otherwise try to JSON-parse some responses.
  const { data } = await axios.get(url, { responseType: 'text' });
  const lines = String(data).split('\n');
  while (lines.length && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines;
}

module.exports = {
  BASE_URL,
  getLatestNOAAFileLinks,
  downloadLines,
};
