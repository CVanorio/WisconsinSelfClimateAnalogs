# Wisconsin Climate Analogs -- self-analog dashboard

A prototype dashboard for the Wisconsin State Climatology Office. It answers one question:

> **Which year in this county's own record was most like the year I picked?**

Every comparison stays inside a single county, over the full year or over a single season. There is
no map, no cross-county distance, and no combined temperature + precipitation score.

It is a companion to the [Climate Analog Interactive
Map](https://github.com/CVanorio/ClimateAnalogInteractiveMap), which answers the other version of the
question: which county elsewhere in the country has a climate like this one's. The two share a data
source and an audience but no code. This repository is static HTML, inline SVG, no build step and no
dependencies.

---

## Running it

The page needs a static web server. Opening `index.html` from the filesystem will not work --
browsers block `fetch()` of local JSON from `file://`.

```powershell
python -m http.server 8080
# then open http://localhost:8080
```

Any static server does: `npx serve`, `php -S localhost:8080`, VS Code's Live Server, or dropping the
folder onto a real web host.

## Deploying

Live at **https://cvanorio.github.io/WisconsinSelfClimateAnalogs/**, served by GitHub Pages from
`main` at the repository root. There is no build step, so a push is a deploy.

Two things make that work, and both are easy to undo by accident:

- **Every path in the app is relative** -- `css/dashboard.css`, `js/app.js`, `data/index.json`. A
  project Pages site is served from `/WisconsinSelfClimateAnalogs/`, not from the domain root, so a
  single leading slash anywhere would 404 in production while still working locally.
- **`.nojekyll`** turns off Jekyll. Without it Pages runs a Jekyll build over 361 JSON files on every
  push, for a site that needs no templating and would rather not spend the build minutes.

Pages caps a published site at 1 GB, so 561 MB leaves room but not unlimited room; a second measure
or a finer time frame is the kind of change that would need this rechecked.

## The data

`data/` holds the pipeline's output from the backend repo: **361 files, 561 MB** -- one `index.json`
plus five documents per county, one per time frame. It is **committed**, because GitHub Pages serves
the site straight out of the repo and a static site has nowhere else to keep it.

561 MB is the working tree, not the download. The documents are repetitive JSON and delta to about
**12%**, so a clone pulls roughly **67 MB**.

To refresh it, regenerate from the
[`ClimateAnalogDBandAPI`](https://github.com/CVanorio/ClimateAnalogDBandAPI) repo root and copy the
output over:

```powershell
node selfAnalogs/index.js      # re-downloads the newest NOAA release
Copy-Item "..\ClimateAnalogDBandAPI\selfAnalogs\outputs\*.json" data\
```

That assumes the pipeline repo sits beside this one. There is no generated county list to keep in
step: the app reads `data/index.json` at startup, which carries all 72 counties and their
per-time-frame year ranges in 62 KB.

### It is 98% derived, if that ever becomes a problem

Every `targets` entry -- `diff`, `rank` and all four `position` fields -- is exactly reproducible from
the 28 KB `meta` block. Checked, not assumed: 136,764 diff/rank pairs across four counties and four
time frames reproduce with zero mismatches, tie structure included, and

```
diff        = series[analog][v] − series[target][v]     rounded to 2dp
rank        = competition rank of |diff|
linear      = (x − low) / (high − low)
centered    = piecewise about the mean, pinning it to 0.5
rankExtreme = count of years above x, plus 1
percentile  = 100 × (n − rankExtreme + 1) / n
```

So `targets` is 1,578 KB of the 1,606 KB in a typical file, and dropping it would take the repo from
561 MB to about 10 MB. That was rejected on purpose: `js/derive.js` does no climate math, the
pipeline is the single verified source of every number on screen, and 67 MB is an affordable price
for keeping it that way. If the repo ever does need to shrink, this is the lever, and the formulas
above are the whole job.

## Compression

Each document is minified JSON that compresses to roughly **200 KB gzipped** -- it repeats the same
key names ~17,000 times, which is exactly what gzip eats. This is by far the biggest lever on load
time. GitHub Pages gzips `application/json` automatically, so production gets this for free.
`python -m http.server` does not compress, so local loads feel slower than the deployed site.

Only the time frame on screen is ever fetched, and every file is cached by name, so switching season
costs one small fetch the first time and nothing afterwards.

---

## What's in a county document

Schema **v2**. Files are named `<FIPS>_<slug>_<timescale>.json` -- `55025_dane_winter.json` -- with one
per county for each of `yearly`, `winter`, `spring`, `summer` and `fall`. The full field reference is
in `ClimateAnalogDBandAPI/selfAnalogs/FRONTEND.md` in the pipeline repo; the short version:

```jsonc
{
  "county": { "name": "Dane County", "fips": "55025", "lat": …, "lon": … },
  "meta": {
    "timeType":                 "winter",        // which file this is
    "periodMonths":             ["12","01","02"], // null for yearly
    "seasonSpansYearBoundary":  true,             // winter only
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

`diff`, `rank` and `position` are all precomputed. This dashboard never recalculates a climate
value -- `js/derive.js` only selects and shapes what already ships.

### The time frames

| Time frame | Range | Years | Months |
|---|---|---|---|
| `yearly` | 1895–2025 | 131 | January through December |
| `winter` | 1896–2026 | 131 | December of the **previous** year, January, February |
| `spring` | 1895–2026 | 132 | March, April, May |
| `summer` | 1895–2025 | 131 | June, July, August |
| `fall` | 1895–2025 | 131 | September, October, November |

The ranges are genuinely different and must be read from `meta.yearRange`, never hardcoded. Winter
starts in 1896 because December 1894 is not in the record. Winter and spring already reach 2026 while
summer and fall stop at 2025, because a period is included as soon as its own months are complete.

**`normals` and `records` are per time frame.** A summer normal is not an annual normal: Dane's
1991–2020 temperature mean is 46.84 annually, 22.17 in winter and 69.65 in summer. The position
chart's axis endpoints come from the loaded document and never from a shared constant.

### Six things that will bite you

- **Ties are real and common, and worse in the seasonal files.** 17,988 rank-1 tie groups across
  all files; the largest is a seven-way tie (Waukesha County, spring 2022, temperature). A three-month
  mean has less resolution than a twelve-month one, so each season ties roughly 60% more often than
  the annual file does. Always `analogs.filter(a => a[v].rank === 1)` -- never `find()` or
  `analogs[0]`. Ranks are competition ranks, so `1, 1, 3` and `4, 4, 6` are correct.
- **Year keys are strings, but `analogs[].year` is a number.** Coerce at every crossing.
- **`diff = analogYear − targetYear`.** A negative temperature diff means the *analog* year was
  cooler. Copy reads "1941 was 0.04 °F cooler than 1973" -- never "1973 was cooler."
- **The current calendar year is absent.** A period is included only when all of its months are
  present for both variables. Read the range from `meta.yearRange`; it moves every year, and it
  differs per time frame.
- **Winter crosses the year boundary.** "Winter 2012" is December 2011 plus January and February
  2012, so it is labelled **2011–12** everywhere in the UI. `meta.seasonSpansYearBoundary` is the
  flag; `js/period.js` owns the one rule that turns a year into a label, and nothing else should be
  building that string.
- **Seasonal `meta.series` monthly arrays hold three entries, not twelve**, in `periodMonths` order.
  For winter the first entry is the previous December.

---

## The three charts

The dashboard is a **single screen**: header, headline, three charts and controls fit one viewport
with no page scroll, so the charts are read together. The hero chart measures its own box and
re-renders on resize; the two side charts are fixed-height. Below ~720px tall the layout gives up and
lets the page scroll rather than clipping anything.

| File | Chart | Notes |
|---|---|---|
| `js/heroChart.js` | One thin bar per year, 130 of them | y-domain scaled to the data, vertical axis, diverging ramp with a color-scale key on the right. |
| `js/rankedChart.js` | The six closest matches | Year and bar only; rank and difference are in the hover tooltip. |
| `js/positionChart.js` | Record low → average → record high | A **linear** scale in measured units. |

Each chart title names the measure, the county (with `, WI`) and the year, so a card lifted into a
slide is self-describing. How to read a chart lives in a tooltip on its title rather than as standing
text -- the text stays in the DOM, visually hidden and wired with `aria-describedby`, so it is not
hover-only for screen readers. Nothing in any chart is clickable; marks are hover and focus targets
only, and none carries a pointer cursor.

### Hero chart -- the y-domain is scaled to the data

Not a symmetric ±extent. Most target years are lopsided (Dane 1973 runs −6.3 to +3.2 °F), so a
symmetric domain leaves half the frame empty and halves every bar. The zero line is drawn heavy, sits
on a labeled tick and has a vertical axis beside it, so an off-center baseline is not ambiguous.

Color is a separate question from height: it stays keyed to `max(|diff|)` in either direction, so a
bar 2 °F warmer and one 2 °F cooler are equally saturated even though the domain is not. The
color-scale key samples its gradient stops **across the plot's own y-domain**, not across a generic
−1…1 -- otherwise the key's neutral band would sit somewhere other than the chart's zero line and
quietly disagree with it.

Best matches are highlighted by a **tinted column behind the bar**, plus an ink dot and a labeled
leader line down to it. Under the ramp a rank-1 bar sits near neutral -- correct, since its difference
really is near zero -- so hue cannot carry the highlight.

### Ranked chart -- how bar length is computed

```
scale = max(|diff|) across ALL 130 analogs for this county, year and measure
fill  = 1 - |diff| / scale
```

Both ends are real quantities and nothing is invented to spread the bars out:

- **A full bar is a `diff` of 0**, an exact match.
- **An empty bar is the least similar year in that county's record** for the selected year.

Worked example, Dane County 1973 temperature. The worst analog on record sits 6.33 °F away, so that
is the empty end:

| rank | year | diff | bar |
|---|---|---|---|
| 1 | 2007 | -0.04 | 99.4% |
| 1 | 1941 | -0.04 | 99.4% |
| 3 | 1990 | +0.08 | 98.7% |
| 4 | 2015 | -0.13 | 97.9% |
| 4 | 2002 | +0.13 | 97.9% |
| 6 | 1938 | -0.16 | 97.5% |

**Be clear-eyed about what this costs.** All six bars land between 97% and 100%, about 1.9
percentage points apart, which is roughly 9px at the card's width. You cannot rank these years by
comparing bar lengths, and you are not meant to: the ranking is carried by row order and by the
hover tooltip. What the bars say instead is *"every one of these six is an excellent match"*, which
is true and is the more important fact.

That flatness is typical, not a Dane quirk. The median top-6 spread across all 18,864
county-year-measure combinations is about 1% of the full range. The six closest years really are
almost always effectively tied.

**How much the bars spread is itself signal.** Because the anchor is the county-year's own worst
analog, a selection with tight analogs looks different from one with loose analogs:

| | Dane 1973 | Milwaukee 2012 |
|---|---|---|
| worst analog on record | 6.33 °F | 8.51 °F |
| top bar | 99.4% | 96.8% |
| sixth bar | 97.5% | 88.4% |
| spread | 1.9 pp | **8.5 pp** |

Milwaukee 2012's matches are visibly looser than Dane 1973's, and the chart now shows that. Note the
anchor still differs between the two views, so bar length is not strictly comparable across
selections; it is comparable *in kind*, since both denominators are the same real quantity.

**The alternative that was rejected.** `FRONTEND.md` §6 argued for scaling against only the six shown,
times 1.15 headroom. That spreads the bars across the full width and reads beautifully as a ranking,
but its baseline is invented (the 1.15 is chosen for looks), and bar length then means something
different in every single view with nothing on screen saying so. Two charts whose top bars looked
identical differed by 7x in reality. Anchoring to the record trades legibility of the ranking for a
baseline that is actually true.

### Position chart -- the average sits where it really falls

The rail is **linear in measured units**: evenly-spaced degrees (or inches) from the record low to
the record high, with `position.linear` placing the year and the average tick drawn at
`(mean − low) / (high − low)`.

The schema also ships `position.centered`, a piecewise scale that forces the average to exactly 0.5.
This chart does not use it. Dane's temperature record runs 41.27 → 50.73, whose midpoint is 46.00,
but the 1991–2020 average is 46.84 -- noticeably right of center. Pinning it to the middle would
compress the cool half of the scale and stretch the warm half, so equal distances on screen would
mean unequal numbers of degrees. **Never mix the two:** a `centered` position on a linear axis, or
the reverse, puts the marker and the average tick in visible contradiction.

The rail is two thin segments meeting at the average, with serif end markers at both records and
butt line caps throughout -- a round cap overhangs by half its stroke width and pushes the colored
span past the tick it is meant to stop at.

---

## Color

From `FRONTEND.md` §9, re-validated against a white surface with the `dataviz` palette validator:

| Role | Hex | Used for |
|---|---|---|
| Warm | `#C2410C` | temperature generally; the "warmer" pole |
| Cool | `#0A7EA4` | precipitation generally; "cooler" / "wetter" |
| Dry | `#A16207` | the "drier" pole |
| Neutral | `#AEB7BD` | the diverging midpoint, and an exact match |
| Track | `#EDF0F2` | unfilled bar tracks, the best-match highlight band |

Two details in `js/color.js` and `js/theme.js` that are easy to undo:

- **The ramp mixes in Oklab, not sRGB.** Interpolating two saturated hues directly in sRGB dips
  through a muddy dark middle; Oklab is perceptually uniform, so the midpoint reads as the midpoint.
  A gamma below 1 pushes color outward from zero, or most of the record sits in a washed-out band
  where the sign is unreadable at a 6px bar width.
- **The neutral midpoint is a real gray, not a near-white.** A near-white midpoint disappears against
  the card, so the bars closest to zero -- which include every best match -- vanish, and the ramp looks
  like two separate scales with a hole between them.

| Pair | Worst-case CVD ΔE | |
|---|---|---|
| Temperature `#C2410C` ↔ `#0A7EA4` | 20.3 (protanopia) | pass |
| Precipitation `#0A7EA4` ↔ `#A16207` | 18.9 (protanopia) | pass |
| Warm `#C2410C` ↔ dry `#A16207` | **0.6 (deuteranopia)** | would fail |

**Warm and dry must never appear in the same frame.** They can't, by construction: temperature draws
warm/cool, precipitation draws cool/dry, and the measure toggle shows exactly one at a time. Don't
put either hue on the toggle buttons, the header, or anything else that is always visible -- the page
accent (`#002FA3`) is deliberately not a data color.

---

## Known limits

- **Annual data only.** The project design also calls for a month / season / year time-frame filter,
  but the pipeline produced `meta.timeType: "yearly"`. The control is deliberately absent rather than
  faked; the controls row in `index.html` has a marked seam where it drops in. The 12 monthly values
  in `meta.series` are enough to derive sub-annual comparisons in the browser, but sub-annual
  normals, records and `position` would then be computed here instead of coming from the verified
  pipeline -- the cleaner path is to regenerate with sub-annual support in the backend.
- **No dual-axis view, by design.** Overlaying precipitation on temperature would make the crossings
  and gaps artifacts of how each axis was scaled. Toggle between them, or stack two charts sharing an
  x-axis.
- **No table view, and no monthly values in the tooltip.** Both were built and then removed to keep
  the dashboard to its three charts. The consequence worth knowing: the full 130-year list is
  reachable only by hovering the hero chart, and only six of the closest matches are listed. The 12
  monthly values in `meta.series` are still in the data -- nothing was lost from the files, only from
  the UI. `derive.js` still exposes `flatRows()`, which an export or a table would build on.
- **No combined score.** Combining °F with inches requires normalizing both into standard
  deviations, which is hard to explain and easy to misread. Both variables' diffs sit in every
  record, so it could be added later -- it isn't there now.

## Layout note

The controls sit **below** the charts, matching the project design wireframe. If they'd read better
above the charts, it's a single change: move the `.controls` block in `index.html` to just after the
header -- nothing in the JS depends on document order.

---

## File map

```
index.html            markup and layout
css/dashboard.css     tokens, layout, chart chrome
js/
  app.js              state, controls, URL sync, render loop
  period.js           time frames; winter's two-year labelling
  data.js             index.json, per-time-frame fetch + cache
  derive.js           the reading recipes; no climate math
  format.js           numbers, units, sentences
  color.js            Oklab mixing, the diverging ramp
  theme.js            palette, ramps + SVG helpers
  heroChart.js        every year vs. the selected year
  rankedChart.js      the six closest matches
  positionChart.js    record low -> average -> record high
  tooltip.js          one shared tooltip
data/                 index.json + 360 county documents (committed; 561 MB)
.nojekyll             tell GitHub Pages to skip the Jekyll build
```
