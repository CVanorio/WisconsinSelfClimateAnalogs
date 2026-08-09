# WI Self-Analog Process

Computes, for each Wisconsin county, how **every year in that county's own record** compares to
every other year — a within-county *temporal* analog, as opposed to the main tool's cross-county
*spatial* analog.

> Dane County's closest temperature analog for 2012 was 2024 (+0.16 °F).

Output is **JSON files only**. Nothing here touches the database, the API, the cron job, or anything
under `src/`.

```
node selfAnalogs/index.js
```

Takes ~20 seconds and writes **360 files** (72 counties x 5 timescales, ~1.55 MB each, ~561 MB
total) plus an `index.json`, to `outputs/` — gitignored, since the data is fully reproducible.

---

## Why the main tool's formula could not be reused

The existing pipeline's distance is:

```
| analogCounty_1991-2020_Normal  −  targetCounty_ObservedYearValue |  /  analogCounty_StdDev
```

The analog side contributes a **30-year normal**, not a year value. A county has exactly one normal,
so if the analog is the county itself, every candidate year scores identically and nothing can be
ranked. This process compares **observed year value to observed year value** instead.

## Timescales

Five files per county: `yearly`, `winter`, `spring`, `summer`, `fall`. Comparisons are always
like against like — summers ranked against other summers, never against annual means.

| Timescale | Months | Years | Count |
|---|---|---|---|
| `yearly` | all 12 | 1895-2025 | 131 |
| `winter` | **Dec (prev year)**, Jan, Feb | 1896-2026 | 131 |
| `spring` | Mar, Apr, May | 1895-2026 | 132 |
| `summer` | Jun, Jul, Aug | 1895-2025 | 131 |
| `fall` | Sep, Oct, Nov | 1895-2025 | 131 |

Meteorological seasons matching `src/services/parse.service.js:389-453`. Temperature is the mean of
the constituent months, precipitation the sum. Each timescale gets its own normals and record
extremes — a summer normal is not an annual normal.

**Winter uses the previous December**, so "winter 2012" is Dec 2011 + Jan + Feb 2012. Winter 1895 is
impossible (no Dec 1894), which is why winter starts a year later than the other seasons.

## Metric

Signed difference in native units, ranked by absolute difference:

```
tempDiff   = temp[analogYear]   − temp[targetYear]      // °F,     + means the analog year was warmer
precipDiff = precip[analogYear] − precip[targetYear]    // inches, + means the analog year was wetter
```

**There is deliberately no z-score or normalization.** Dividing every difference by the same
per-county constant is a monotonic transform, so ranking by `|diff|` is order-identical to ranking by
z. Normalization only ever mattered for combining °F with inches, and there is no combined metric
here — temperature and precipitation stay fully independent and the UI toggles between them.

`meta.normals.stdDev` is still stored as descriptive context, but nothing computes with it.

## Ranking uses competition semantics

Ties share a rank and the rank after a *k*-way tie jumps by *k* (`1, 2, 2, 4, …`), matching
`RANK() OVER (...)` in the main pipeline. This matters: **ties are common and real.** Across the
360 files there are 17,988 tied-at-rank-1 groups, the largest being a 7-way tie (Brown County, fall,
target 1918, temperature: 1909, 1923, 1964, 1984, 1987, 1997, 2018). Seasons tie more often than
annual figures — a 3-month mean has less resolution than a 12-month one.

A tie-break that forced a strict order would have silently hidden 6 of those 7 years. Filtering
`rank === 1` returns all co-best matches, which is what the hero graph highlights.

## Missing-data rule (stricter than the main pipeline)

`src/services/parse.service.js` skips sentinel months and sums what remains, then divides
temperature by `MonthData.length` (always 12) regardless of how many were skipped — so a year
missing 3 months yields an understated precipitation total and a wrong temperature mean.

Here, **a year is usable only if all 12 months are present for both variables.** Sentinels guarded:
`-9.99`, `-99.90`, and `-99.99` (the third appears at `parse.service.js:411` but not elsewhere).

Yearly requires all 12 months. **Seasons are validated independently on their own 3 months**, so the
most recent finished seasons stay usable while the calendar year is still in progress — which is why
winter and spring reach 2026 while summer and fall stop at 2025.

All 72 counties yield identical year coverage per timescale (see the table above).

---

## Output schema

One file per county PER TIMESCALE: `outputs/<FIPS>_<name>_<timescale>.json`, e.g.
`55025_dane_summer.json`. Plus `outputs/index.json` listing every county and its per-timescale year
ranges, so a frontend can build a county picker without fetching any large file.

The example below is real `55025_dane_winter.json` output.

```jsonc
{
  "schemaVersion": 2,
  "county": { "name": "Dane County", "fips": "55025", "stateCode": "47",
              "countyCode": "025", "lat": 43.06, "lon": -89.42 },

  "meta": {
    "generatedAt": "...",
    "sourceFiles": { "temp": "climdiv-tmpccy-v1.0.0-...", "precip": "climdiv-pcpncy-v1.0.0-..." },
    "timeType": "winter",                    // yearly | winter | spring | summer | fall
    "periodMonths": ["12", "01", "02"],      // null for yearly
    "seasonSpansYearBoundary": true,         // true only for winter
    "units": { "temperature": "degF", "precipitation": "inches" },
    "yearRange": [1896, 2026],
    "validYearCount": 131,
    "excludedYears": [1895],                 // no Dec 1894, so no winter 1895
    "normalsWindow": [1991, 2020],

    // 1991-2020 mean and POPULATION std dev (÷N), FOR THIS TIMESCALE
    "normals": { "temperature":   { "mean": 22.17, "stdDev": 3.99 },
                 "precipitation": { "mean": 4.57,  "stdDev": 1.55 } },

    // Record extremes over the full record. *Years are ARRAYS — records can tie.
    // These are the position chart's axis endpoints.
    "records": { "temperature":   { "high": 30.67, "highYears": [2024],
                                    "low": 11.10,  "lowYears": [1936] },
                 "precipitation": { "high": 9.14,  "highYears": [2008],
                                    "low": 1.35,   "lowYears": [2003] } },

    // THE SINGLE SOURCE OF RAW TRUTH. Nothing elsewhere duplicates a value found here.
    // Monthly arrays hold ONLY this period's months, in periodMonths order.
    // For winter the first entry is the PREVIOUS December.
    "series": {
      "2012": { "temperature": 27.90, "precipitation": 4.37,
                "temperatureMonths":   [29.6, 24.4, 29.7],   // Dec 2011, Jan, Feb 2012
                "precipitationMonths": [2.25, 1.14, 0.98] }
    }
  },

  "targets": {
    "1973": {
      // Precomputed — the only derived block that is stored. See "position chart" below.
      "position": {
        "temperature":   { "linear": 0.5401, "centered": 0.4774, "percentile": 65.65, "rankExtreme": 46 },
        "precipitation": { "linear": 0.4621, "centered": 0.5416, "percentile": 74.81, "rankExtreme": 34 }
      },
      // Sorted BY YEAR ASCENDING — the hero chart's x-axis order. validYearCount-1 entries.
      "analogs": [
        { "year": 1896,
          "temperature":   { "diff":  1.63, "rank": 52 },
          "precipitation": { "diff": -1.42, "rank": 70 } }
      ]
    }
  }
}
```

Both variables have identical structure everywhere, so a temp/precip toggle is a single key lookup:
`record[activeVariable]`.

---

## Deriving what is not stored

The schema stores only what cannot be cheaply derived. Everything below is one array operation over
~130 records — **measured at 0.049 ms**, against 8.3 ms to parse the file. Precomputing these would
have grown the file ~80% to save a twentieth of a millisecond.

```js
const V = 'temperature';                       // or 'precipitation'
const t = doc.targets[year];

const absDiff   = a => Math.abs(a[V].diff);
const maxAbs    = Math.max(...t.analogs.map(absDiff));

// similarity: 1.0 = exact match (full bar), 0 = worst year on record
const matchPct  = a => 100 * (1 - absDiff(a) / maxAbs);

const bestMatch = t.analogs.filter(a => a[V].rank === 1);        // all ties included
const top8      = t.analogs.filter(a => a[V].rank <= 8)          // ties may yield >8; that's intended
                           .sort((a, b) => a[V].rank - b[V].rank);

const targetVal = doc.meta.series[year][V];                       // target year's own value
const anomaly   = targetVal - doc.meta.normals[V].mean;
const zLike     = absDiff(a) / doc.meta.normals[V].stdDev;        // if ever wanted
```

## The position chart, and why it is the one precomputed block

**The climatology average is not the midpoint of the record range.** Dane County temperature: low
41.27, high 50.73 — geometric midpoint 46.00 — but the 1991–2020 mean is 46.84. So an axis reading
`record low | climatology average | record high` requires a **piecewise** scale, not a linear one.

Both placements are stored so either can be trialled:

| Field | Meaning |
|---|---|
| `linear` | `(v − low) / (high − low)`. Honest spacing; the mean lands wherever it lands. |
| `centered` | Piecewise, pinning the climatology mean to exactly 0.5. Each half stretches independently. |
| `percentile` | Share of years at or below this value. |
| `rankExtreme` | 1 = warmest / wettest on record (competition-ranked). |

A value sitting exactly at the mean gives `centered === 0.5` but `linear === 0.5888` — that
divergence is the entire reason both exist, and it is asserted in the verification suite.

---

## Verification status

**69 automated checks pass** (33 structural + 36 seasonal), including:

- 12 monthly values sum/average to the stored annual value across all **9,432 county-years**
- Column offsets validated by re-downloading the raw NOAA line and slicing it independently
- All **2,452,320** rank assignments match competition semantics; `|diff|` non-decreasing with rank
- Full antisymmetry: `diff(T→A) === −diff(A→T)` across all 34,060 Dane pairs
- Ties at rank 1 occur and every tied member shares an identical `|diff|`
- **Winter genuinely uses the prior December**: winter[y] temp == mean(Dec[y-1], Jan[y], Feb[y]),
  verified 130/130 against the yearly file's raw monthly arrays
- Spring/summer/fall map to months 3-5 / 6-8 / 9-11, verified 131/131 each
- Competition ranks and position ranges correct across **all 360 files**
- Seasonal physics sanity: summer normal (69.65 °F) > winter (22.17 °F), and winter std dev (3.99)
  exceeds summer (1.82) — Wisconsin winters really do vary more
- `linear`/`centered` in [0,1]; record-high year has `linear === 1` and `rankExtreme === 1`
- Every field omitted from the schema is reconstructible from what is stored
- Measured: 8.3 ms parse, 0.049 ms per view-render pass, 191-206 KB gzipped (~8× compression)

**One check is outstanding:** cross-checking the annual aggregates against
`yearly_temperature_data_TargetState` in the live MySQL database. It requires VPN access and timed
out (`ETIMEDOUT`). Worth running when connected — note that any mismatch is *most likely* a year the
old pipeline aggregated with missing months (see the missing-data rule above), not a bug here.

---

## Serving these files

**Serve them gzipped.** The JSON repeats identical keys ~17,000 times and compresses **~8×**
(1.55 MB → ~200 KB). That single lever beats every schema decision in this folder.

The intended access pattern is one fetch per county per timescale, cached. After that, changing target year or toggling
variable is a pure in-memory read — no fetch, no recomputation.

---

## Design constraints

This folder is **strictly additive**. No existing file is modified — not `package.json`, not the
root `.gitignore`, nothing under `src/`. Helpers were *copied* from `src/` and adapted here rather
than imported, so the folder is standalone and immune to changes in `src/`.

The one existing file it reads is `InitialSetup/modified_counties.json` (read-only), which supplies
all 72 WI counties keyed by NOAA climdiv code. That is why no database connection is needed.

> Note: `STATECODE` in that GeoJSON is the **NOAA climdiv** state code — Wisconsin is `47`, not
> FIPS `55`. `COUNTYFP` does match the county FIPS used in NOAA columns [2,5).

## Files

| File | Role |
|---|---|
| `config.js` | All tunables; copied NOAA column offsets and sentinels |
| `noaa.js` | Scrape NCEI listing for the newest files; download them |
| `parse.js` | Fixed-width line parsing, `roundToTwo`, sentinel detection |
| `counties.js` | Load the 72 WI counties from the GeoJSON |
| `aggregate.js` | Annual aggregation, 1991–2020 normals, record extremes |
| `selfDistances.js` | Year × year diffs, competition ranking, position placements |
| `writeJson.js` | Document assembly and emit |
| `index.js` | Entry point |

## Out of scope

- **Monthly** analogs (raw monthly values are stored for tooltips, nothing is computed from them)
- Any combined temperature+precipitation metric. Both diffs sit in every record, so an overlay or
  combined view could be added later without changing the pipeline.
- DB tables, stored procedures, API endpoints
- The frontend itself (separate workspace)
