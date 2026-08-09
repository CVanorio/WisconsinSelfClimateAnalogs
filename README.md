# Wisconsin Climate Analogs

Prototype. Pick a Wisconsin county, a time frame and a year; it finds the years in that county's own
record that were most similar, for temperature or precipitation. Three charts: every year's
difference from the selected year, the six closest matches, and where the selected year sits between
the county's record low and record high.

**https://cvanorio.github.io/WisconsinSelfClimateAnalogs/**

## Running locally

```powershell
python -m http.server 8080
# http://localhost:8080
```

## Data

`data/` is pipeline output: `index.json` plus five documents per county, one per time frame. 361
files, 561 MB. Committed because GitHub Pages serves the site out of the repo.

To regenerate, from the pipeline repo root:

```powershell
node selfAnalogs/index.js      # re-downloads the newest NOAA release
Copy-Item "..\ClimateAnalogDBandAPI\selfAnalogs\outputs\*.json" data\
```

The app reads `data/index.json` at startup, 72 counties and their per-time-frame year ranges, 62 KB.
Only the time frame on screen is fetched, and every file is cached by name.

### JSON shape


```jsonc
{
  "county": { "name": "Dane County", "fips": "55025", "lat": …, "lon": … },
  "meta": {
    "timeType":                "winter",
    "periodMonths":            ["12","01","02"],  // null for yearly
    "seasonSpansYearBoundary": true,              // winter only
    "units":     { "temperature": "degF", "precipitation": "inches" },
    "yearRange": [1896, 2026],                    // differs per time frame
    "normals":   { "temperature": { "mean": 46.84, "stdDev": 1.68 }, … },
    "records":   { "temperature": { "high": 50.73, "highYears": [2024], … }, … },
    "series":    { "1973": { "temperature": 47.60, "temperatureMonths": [ …12… ], … } }
  },
  "targets": {
    "1973": {
      "position": { "temperature": { "linear": …, "centered": …, "percentile": …, "rankExtreme": … } },
      "analogs":  [ { "year": 1895, "temperature": { "diff": -3.42, "rank": 97 }, … } ]
    }
  }
}
```

`diff`, `rank` and `position` are precomputed. `js/derive.js` only selects and shapes them.

### Time frames

| Time frame | Range | Years | Months |
|---|---|---|---|
| `yearly` | 1895–2025 | 131 | January through December |
| `winter` | 1896–2026 | 131 | December of the **previous** year, January, February |
| `spring` | 1895–2026 | 132 | March, April, May |
| `summer` | 1895–2025 | 131 | June, July, August |
| `fall` | 1895–2025 | 131 | September, October, November |

Ranges differ, read them from `meta.yearRange`, never hardcode. Winter starts in 1896 because
December 1894 is not in the record; winter and spring reach 2026 while summer and fall stop at 2025,
because a period is included as soon as its own months are complete.

`normals` and `records` are per time frame. Dane's 1991–2020 temperature mean is 46.84 annually,
22.17 in winter, 69.65 in summer.


## Files

```
index.html            markup and layout
css/dashboard.css     tokens, layout, chart chrome
js/
  app.js              state, controls, URL sync, render loop
  period.js           time frames; winter's two-year labelling
  data.js             fetch and cache
  derive.js           reading recipes; no climate math
  format.js           numbers, units, sentences
  color.js            Oklab mixing, the diverging ramp
  theme.js            palette, ramps, SVG helpers
  heroChart.js        every year vs. the selected year
  rankedChart.js      the six closest matches
  positionChart.js    record low → average → record high
  tooltip.js          one shared tooltip
data/                 index.json + 360 county documents
```
