# Frontend Integration Guide — WI Self-Analog Data

Schema v2 · 72 counties · 5 timescales · 360 files · ~200 KB gzipped each

How to load the generated JSON, what's in it, and how to build the three graphs from it.

---

## 1. The mental model

The existing climate analog tool answers *"which county in the US has a climate most like Dane
County's 2012?"* This dataset answers a different question: *"which **period in Dane County's own
record** was most like Dane County's 2012?"*

Every comparison is within a single county, and always **like against like** — summer against other
summers, winters against other winters, whole years against whole years. Pick a county, pick a
timescale, pick a target year, and get every other year in that county's record ranked by similarity.

> `targets["2012"].analogs` is a list of ~130 years, each with how far it sat from 2012 (`diff`, in
> °F or inches) and where it placed (`rank`, 1 = closest).

Temperature and precipitation are computed **fully independently** and are meant to be toggled
between, not merged. There is no combined score — see §9.

---

## 2. Loading a county

Five timescales, one file each: `<FIPS>_<slug>_<timescale>.json` where timescale is
`yearly`, `winter`, `spring`, `summer`, or `fall`.

```
55025_dane_yearly.json    206 KB gz
55025_dane_winter.json    194 KB gz
55025_dane_spring.json    205 KB gz
55025_dane_summer.json    191 KB gz
55025_dane_fall.json      193 KB gz
index.json                 62 KB      ← all 72 counties + their year ranges
```

The FIPS code is the standard 5-digit county FIPS, so it joins directly against any county GeoJSON
you already have.

```js
// index.json is small — load it up front to build the county picker without
// fetching any of the large files.
const index = await (await fetch("/data/selfanalogs/index.json")).json();

// Fetch only the timescale on screen, and cache it. Switching season costs one
// small fetch the first time and nothing after.
const cache = new Map();
async function loadView(fips, slug, timescale) {
  const key = `${fips}_${timescale}`;
  if (!cache.has(key)) {
    const res = await fetch(`/data/selfanalogs/${fips}_${slug}_${timescale}.json`);
    cache.set(key, await res.json());
  }
  return cache.get(key);
}

const doc = await loadView("55025", "dane", "summer");
const target = doc.targets["1973"];   // instant from here on
```

### Serve them gzipped

Raw files are ~1.55 MB but compress **~8×** to under 210 KB — the JSON repeats identical keys
~17,000 times. Gzip is by far the biggest lever on load time; it matters more than anything else in
this document. Verify your host isn't serving these uncompressed.

Budget ~0.2 s transfer plus ~8 ms parse per file. Every interaction after that was measured at
**0.049 ms**. You don't need a spinner for anything except a first-time fetch.

---

## 3. Timescales and seasons

Every file has an identical shape. The only differences are which months were aggregated, and the
year range that survives.

| Timescale | Months | Years | Count |
|---|---|---|---|
| `yearly` | all 12 | 1895–2025 | 131 |
| `winter` | **Dec (prev year)**, Jan, Feb | 1896–2026 | 131 |
| `spring` | Mar, Apr, May | 1895–2026 | 132 |
| `summer` | Jun, Jul, Aug | 1895–2025 | 131 |
| `fall` | Sep, Oct, Nov | 1895–2025 | 131 |

Temperature is the **mean** of the constituent months; precipitation is the **sum**. Meteorological
seasons, matching the main pipeline.

### ⚠ Winter crosses the year boundary

**"Winter 2012" means December 2011 + January 2012 + February 2012.** The season is labelled by the
year its January falls in, which is the standard meteorological convention and what the main tool
does.

Three consequences:

- **Winter starts in 1896, not 1895** — winter 1895 would need December 1894, which predates the
  record entirely.
- **Winter and spring reach 2026 while summer and fall stop at 2025.** A period is included if its
  own months are complete, so the most recent finished seasons are available even though the
  calendar year isn't. `validYearCount` differs per timescale — spring has 132, the rest have 131.
- **Label it carefully in the UI.** "Winter 2012" is ambiguous to a reader; "Winter 2011–12" is not.
  `meta.periodMonths` is `["12","01","02"]` and `meta.seasonSpansYearBoundary` is `true` for winter
  and `false` for everything else, so you can drive that label off the data.

```js
const label = doc.meta.seasonSpansYearBoundary
  ? `Winter ${year - 1}–${String(year).slice(2)}`   // "Winter 2011–12"
  : `${seasonName} ${year}`;
```

**Never hardcode a year range.** Read `meta.yearRange` from the loaded file, or `index.json` if you
need it before fetching. It differs by timescale and moves as NOAA publishes.

### Each season has its own normals and records

A summer normal is not an annual normal. Dane County, temperature:

| Timescale | 1991–2020 mean | Std dev | Record range |
|---|---|---|---|
| yearly | 46.84 °F | 1.68 | 41.27 – 50.73 |
| winter | 22.17 °F | 3.99 | 11.10 – 30.67 |
| spring | 46.06 °F | 2.56 | 40.57 – 53.07 |
| summer | 69.65 °F | 1.82 | 63.60 – 73.13 |
| fall | 49.40 °F | 2.35 | 43.67 – 54.60 |

Note winter's std dev is more than double summer's — Wisconsin winters vary far more from year to
year. This is why the position chart's axis must come from the *loaded file*, never from a shared
constant.

---

## 4. Schema

```jsonc
{
  "schemaVersion": 2,
  "county": { "name": "Dane County", "fips": "55025",
              "stateCode": "47", "countyCode": "025",
              "lat": 43.06, "lon": -89.42 },

  "meta": {
    "timeType":       "winter",             // yearly | winter | spring | summer | fall
    "periodMonths":   ["12", "01", "02"],   // null for yearly
    "seasonSpansYearBoundary": true,        // true only for winter
    "units":          { "temperature": "degF", "precipitation": "inches" },
    "yearRange":      [1896, 2026],
    "validYearCount": 131,
    "excludedYears":  [1895],
    "normalsWindow":  [1991, 2020],

    // 1991–2020 mean and population std dev, FOR THIS TIMESCALE
    "normals": { "temperature":   { "mean": 22.17, "stdDev": 3.99 },
                 "precipitation": { "mean": 4.57,  "stdDev": 1.55 } },

    // Axis endpoints for the position chart. *Years are ARRAYS — records can tie.
    "records": { "temperature":   { "high": 30.67, "highYears": [2024],
                                    "low":  11.10, "lowYears":  [1936] },
                 "precipitation": { "high": 9.14,  "highYears": [2008],
                                    "low":  1.35,  "lowYears":  [2003] } },

    // THE SOURCE OF TRUTH for actual values.
    // Monthly arrays hold ONLY this period's months, in periodMonths order —
    // 12 for yearly, 3 for a season. For winter the first entry is the PREVIOUS
    // December. Use them for tooltips.
    "series": {
      "2012": { "temperature": 27.90, "precipitation": 4.37,
                "temperatureMonths":   [29.6, 24.4, 29.7],   // Dec'11, Jan'12, Feb'12
                "precipitationMonths": [2.25, 1.14, 0.98] }
    }
  },

  "targets": {
    "1973": {
      // Precomputed. The only derived block that ships. See §8.
      "position": {
        "temperature":   { "linear": 0.5401, "centered": 0.4774,
                           "percentile": 65.65, "rankExtreme": 46 },
        "precipitation": { "linear": 0.4621, "centered": 0.5416,
                           "percentile": 74.81, "rankExtreme": 34 }
      },
      // validYearCount - 1 entries, SORTED BY YEAR ASCENDING (hero x-axis order).
      "analogs": [
        { "year": 1896,
          "temperature":   { "diff":  1.63, "rank": 52 },
          "precipitation": { "diff": -1.42, "rank": 70 } }
      ]
    }
  }
}
```

Everything above is real `55025_dane_winter.json` output. Note `excludedYears: [1895]` — winter 1895
can't exist because there is no December 1894.

### Field reference

| Field | Type | Meaning |
|---|---|---|
| `analogs[].year` | number | The analog year being compared to the target |
| `analogs[].<v>.diff` | number | **Signed.** `analogYear − targetYear`. Positive = that year was warmer / wetter. Units are °F or inches. |
| `analogs[].<v>.rank` | number | Competition rank by `\|diff\|`. 1 = closest match. **Ties share a rank.** |
| `position.<v>.linear` | 0–1 | Where the target year sits from record low to record high, evenly spaced |
| `position.<v>.centered` | 0–1 | Same, but piecewise so the climatology mean lands at exactly 0.5 |
| `position.<v>.percentile` | 0–100 | Share of years at or below this value |
| `position.<v>.rankExtreme` | number | 1 = warmest / wettest year on record |
| `meta.series[y]` | object | Actual period values + this period's raw months. Nothing else duplicates these. |

`<v>` is `"temperature"` or `"precipitation"`. Both have identical structure everywhere, so your
toggle is `record[activeVariable]` — no branching.

---

## 5. Reading recipes

`diff`, `rank`, and `position` are all precomputed — you never calculate them. What you derive is
only presentation, and it's cheap.

```js
const V = "temperature";              // or "precipitation"
const t = doc.targets[String(year)];

// --- stored, zero work ---
t.analogs                             // validYearCount-1 records, year-ascending
t.analogs[i][V].diff                  // signed difference
t.analogs[i][V].rank                  // 1 = best
t.position[V]                         // position chart placement
doc.meta.series[String(year)][V]      // the target year's own value

// --- derived, one pass each ---
const absDiff = a => Math.abs(a[V].diff);

// ALL best matches — there is often more than one
const best = t.analogs.filter(a => a[V].rank === 1);

// Top N. May return more than N when a tie straddles the cutoff — that's correct.
const top = t.analogs
  .filter(a => a[V].rank <= 8)
  .sort((a, b) => a[V].rank - b[V].rank || a.year - b.year);

// Anomaly vs the 1991–2020 normal
const anomaly = doc.meta.series[String(year)][V] - doc.meta.normals[V].mean;

// Tooltip payload for an analog year
function tooltip(a) {
  const s = doc.meta.series[String(a.year)];
  return {
    year:   a.year,
    value:  s[V],                     // actual measurement
    months: V === "temperature" ? s.temperatureMonths : s.precipitationMonths,
    diff:   a[V].diff,
    rank:   a[V].rank,
    unit:   doc.meta.units[V]
  };
}
```

**Why values aren't inside analog records:** 1895's temperature is one number. Storing it inside all
131 target-year lists would write it 131 times per county and roughly double the file. It lives once
in `meta.series`; `diff` plus that lookup gives you everything.

---

## 6. Hero graph — every year vs. the selected target

X-axis is the full record for this timescale, one bar per period. Bar length and direction are `diff` — above the
baseline means warmer/wetter than the target, below means cooler/drier. The target year is marked,
and every year tied for rank 1 is highlighted.

```
  +4 ┤        ▐              ▐        ▐         ▐   ▐
     │    ▐   ▐   ▐      ▐   ▐    ▐   ▐    ▐    ▐▐  ▐▐▐
   0 ┼─▌▌──▐─▌─▐─▌─▐─●──▌─▐─┊─▐──▌─▐──▐───▐─▐───▐▐──▐▐▐─
     │ ▌▌    ▌   ▌      ▌   ┊   ▌   ▌    ▌
  -4 ┤ ▌         ▌          ┊
     └──────────────────────┊──────────────────────────
      1895      1941       1973(target)        2007  2025
                 ●  tied best match             ●

     ▐ warmer than 1973      ▌ cooler than 1973
```

```js
const bars = t.analogs.map(a => ({
  year:      a.year,                     // already year-ascending
  value:     a[V].diff,                  // signed → bar direction
  isBest:    a[V].rank === 1,            // highlight — may be several
  direction: a[V].diff >= 0 ? "above" : "below"
}));

// Symmetric domain keeps the zero line visually centered and honest
const extent = Math.max(...bars.map(b => Math.abs(b.value)));
const domain = [-extent, extent];
```

**Details that matter**

- **Diverging color, not one hue.** The sign carries meaning, so warmer and cooler get different
  hues with the zero line as the neutral midpoint. Same for wetter/drier.
- **Mark the target year** on the axis. It has no bar of its own — it's excluded from `analogs`
  because a year compared to itself is a trivial zero.
- **Bars are thin.** ~130 across a normal-width chart is ~4 px each. Don't add stroke outlines; they
  would swamp the fill.
- **No legend needed** if the title names the variable. Two direct labels near the axis
  ("warmer" / "cooler") do more than a legend box.

---

## 7. Side chart 1 — top 8 ranked matches, full bar = exact match

A horizontal bar per year, ordered by rank, where bar length reads as *similarity*: longer is a
closer match.

### ⚠ The scaling trap

The obvious formula is to scale against the worst year in the record. **Don't** — it produces a flat
chart. For Dane County 1973, the worst temperature analog is ~6.33 °F away while the top eight are
0.04–0.22 °F away:

```
1 − 0.04/6.33 = 99.4%   ← rank 1
1 − 0.22/6.33 = 96.5%   ← rank 8
```

All eight bars land within three percentage points of each other. Truthful, but unreadable as a
ranking.

Scale against the **shown set** instead, with a little headroom so the last bar isn't empty. This
keeps the property you want — an exact match still fills the bar completely, because a `diff` of 0
always gives 100% — while spreading the eight bars across the full width.

```js
const top = t.analogs
  .filter(a => a[V].rank <= 8)
  .sort((a, b) => a[V].rank - b[V].rank || a.year - b.year);

// Headroom factor: 1.0 makes the last bar exactly empty; ~1.15 leaves a stub.
const scale = Math.max(...top.map(a => Math.abs(a[V].diff))) * 1.15;

const rows = top.map(a => ({
  year:   a.year,
  rank:   a[V].rank,
  diff:   a[V].diff,
  fill:   scale > 0 ? 1 - Math.abs(a[V].diff) / scale : 1,   // 1 = exact match
  isBest: a[V].rank === 1
}));
```

Real Dane County output for target 1973, temperature:

```
 rank  year                                                        diff
   1   1941  ████████████████████████████████████░░░░░░░░░░░░   −0.04 °F
   1   2007  ████████████████████████████████████░░░░░░░░░░░░   −0.04 °F
   3   1990  █████████████████████████████░░░░░░░░░░░░░░░░░░░   +0.08 °F
   4   2002  ████████████████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░   +0.13 °F
   4   2015  ████████████████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░   −0.13 °F
   6   1938  ███████████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░   −0.16 °F
   7   1953  ██████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░   −0.19 °F
   8   1946  █████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░   −0.22 °F
```

Note the rank column reads `1, 1, 3, 4, 4, 6, 7, 8`. That is correct, not a bug — see §8.

- **Show the rank number** in its own column. It's the only way a tie is legible — two bars of
  identical length otherwise look like a rendering mistake.
- **Show the signed `diff`** at the end of each row. Bar length is magnitude only; the sign is the
  part that says *warmer* or *cooler*. 2002 and 2015 above are equally good matches in opposite
  directions.
- **Expect more than 8 rows sometimes.** A tie at the boundary means `rank <= 8` returns 9 or 10.
  Render them all; truncating mid-tie drops an equally good year for no reason.

---

## 8. Side chart 2 — position from record low to record high

A single axis running record low → climatology average → record high, with a marker for the target
year. Everything you need is precomputed in `position`; the axis labels come from `meta.records` and
`meta.normals`.

```
        1991–2020 average
             46.84 °F
                 ┊
  ├──────────────┊─────●───────────────────────────────┤
41.27 °F         ┊  47.60 °F                     50.73 °F
record low       ┊  1973                       record high
1917             ┊  85th pct · 21st warmest            2024
```

```js
const p = t.position[V];
const r = doc.meta.records[V];

const markerPct = p.centered * 100;   // or p.linear — see below

// Axis furniture
r.low + " " + doc.meta.units[V]       // left end
r.lowYears.join(", ")                 // ARRAY — records can tie
doc.meta.normals[V].mean              // centre tick
r.high, r.highYears                   // right end

// Supporting copy
`${p.percentile}th percentile · ${p.rankExtreme} of ${doc.meta.validYearCount}`
```

### ⚠ Pick `centered` or `linear` deliberately

**The climatology average is not the midpoint of the record range.** Dane's temperature runs
41.27 → 50.73, whose geometric midpoint is 46.00 — but the 1991–2020 average is 46.84. So the two
scales disagree: a value sitting exactly at the average gives `centered = 0.5` and
`linear = 0.5888`.

- Use **`centered`** if you draw the average as a fixed centre tick — otherwise your marker and your
  tick will contradict each other.
- Use **`linear`** if you want honest, evenly-spaced degrees and are happy for the average tick to
  sit off-centre.

Both are stored. Just don't mix one with the other's axis.

---

## 9. What will bite you

### Ties are real and common — never assume one best match

Across all 360 files there are **17,988** groups where two or more years tie for rank 1. The largest
is a seven-way tie (Brown County, fall, target 1918, temperature: 1909, 1923, 1964, 1984, 1987,
1997, 2018). Dane County's yearly 1973 has a two-way tie. Seasons tie more often than the annual
figures, because a 3-month mean has less resolution than a 12-month one.

Always use `filter(rank === 1)` — never `find()` or `analogs[0]`. Ranks follow competition
semantics, so `1, 1, 3` or `4, 4, 6` is correct; the skipped number is how many years tied.

### Never build a dual-axis chart

It's tempting to overlay precipitation as a line on top of temperature bars. Resist it: two
independent y-scales make the crossings and gaps between the series pure artifacts of how you scaled
each axis, and readers reliably misread them as relationships. Toggling between the two variables —
which is what this schema is shaped for — avoids the problem entirely. If you ever need them
side by side, stack two charts sharing an x-axis instead.

### There is no combined temperature + precipitation score

Deliberately. Combining °F with inches requires normalizing both into standard deviations, which
makes the result hard to explain and easy to misread. Both variables' diffs sit in every record, so
a combined view could be added later — but it isn't there now, and `rank` for temperature has
nothing to do with `rank` for precipitation.

### Watch the sign convention

`diff = analogYear − targetYear`. A *negative* temperature diff means the analog year was *cooler*
than the year you selected. Write tooltip copy as "1941 was 0.04 °F cooler than 1973" — not "1973
was cooler."

### Year keys are strings

`doc.targets["1973"]` and `doc.meta.series["1973"]` — but `analogs[i].year` is a **number**. Coerce
when crossing between them.

### 2026 doesn't exist, and that's intentional

A year is only included if all 12 months are present for both variables, so the in-progress calendar
year is excluded. It's listed in `meta.excludedYears`. Read the range from `meta.yearRange` rather
than hardcoding it — it moves each year.

---

## 10. Color & form

These have been checked for colorblind separation (protanopia, deuteranopia, tritanopia) against a
white chart surface. Worst-case adjacent separation is ΔE 20.3 for the temperature pair and ΔE 18.9
for the precipitation pair — comfortably above the ΔE 8 threshold.

| Role | Hex | Used for |
|---|---|---|
| Warm | `#C2410C` | Temperature generally; the "warmer" pole of a diverging temperature scale |
| Cool | `#0A7EA4` | Precipitation generally; "cooler" on temperature, "wetter" on precipitation |
| Dry | `#A16207` | The "drier" pole of a diverging precipitation scale |
| Track | `#EDF0F2` | Unfilled bar tracks, grid lines, the position chart rail |

**Form notes**

- **Hero and top-matches are diverging** — signed values around a zero baseline, two hues, neutral
  at zero. Never a single-hue gradient; it would hide the sign.
- **Never put a number on every bar.** ~130 labels is noise. Label the target, the best matches, and
  the axis ends; let hover carry the rest.
- **Keep grid and axes recessive** — hairline weight in the track color. The data should be the
  darkest thing in the frame.
- **Values and labels wear text colors, not series colors.** A small colored swatch beside a number
  carries the identity; tinting the number itself costs contrast.
- **Ship hover.** These are HTML charts; a per-bar tooltip with year, actual value, diff, rank, and
  the 12 monthly values is what `meta.series` is there for.

---

Generated from NOAA nClimDiv county files (`climdiv-tmpccy` / `climdiv-pcpncy`).
360 files + index.json. Regenerate with `node selfAnalogs/index.js`.
See [README.md](README.md) for pipeline details.
