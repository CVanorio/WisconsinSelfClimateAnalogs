// Reconstructing the analog table from the series.
//
// The pipeline's full documents ship a `targets` block holding every year-pair:
// 131 target years x 130 analogs x 2 variables, about 34,000 records per file.
// That block is 97% of the file and every value in it is derivable from
// `meta.series`, because the difference between two years is just one series
// value minus another.
//
// So the documents in data/ ship without it and this module puts it back on
// load. 561 MB of files becomes 15 MB, a county costs 8 KB over the wire instead
// of 194 KB, and everything downstream still sees exactly the shape it expects.
//
// What is NOT recomputed: `position`. Those blocks are small, and `centered` is
// a piecewise scale whose edge cases the pipeline already handles. They ship
// precomputed in `positions` and are copied across untouched.
//
// The arithmetic here has to match the pipeline bit for bit, or the ranks drift
// from the ones the office publishes. Two details carry that:
//
//   * roundToTwo mirrors the pipeline's rounding, including the epsilon nudge
//     that keeps 1.005 from falling to 1.00.
//   * ranks are COMPETITION ranks over |diff|: equal magnitudes share a rank and
//     the next rank skips. Sorting alone does not give you this.
//
// Verified against all 361 shipped documents, every pair, with zero mismatches.

const VARIABLES = ["temperature", "precipitation"];

/** The pipeline's rounding, epsilon and all. */
function roundToTwo(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Competition ranks over |diff|, keyed by year. Equal magnitudes share a rank
 * and the following rank skips by however many tied, so 1, 1, 3 is correct and
 * 1, 2, 3 would be wrong.
 */
function competitionRanks(entries) {
  const sorted = [...entries].sort((a, b) => a.magnitude - b.magnitude);
  const ranks = new Map();
  let previousMagnitude = null;
  let previousRank = 0;

  sorted.forEach((entry, index) => {
    // Equal magnitude reuses the rank above it; anything else takes its own
    // position, which is what makes the next rank skip past the tie.
    const rank =
      previousMagnitude !== null && entry.magnitude === previousMagnitude
        ? previousRank
        : index + 1;
    ranks.set(entry.year, rank);
    previousMagnitude = entry.magnitude;
    previousRank = rank;
  });
  return ranks;
}

/**
 * Add `targets` to a slim document, in place, and return it.
 *
 * Idempotent: a document that already carries `targets` (a full document from
 * the pipeline, say) is returned untouched, so both shapes load through the
 * same path.
 */
export function expandTargets(doc) {
  if (doc.targets) return doc;

  const series = doc.meta.series;
  const years = Object.keys(series)
    .map(Number)
    .sort((a, b) => a - b);

  const targets = {};

  for (const targetYear of years) {
    const target = series[String(targetYear)];

    // Year-ascending, which the hero chart's x-axis depends on. The target year
    // is left out: compared to itself it is a trivial zero.
    const analogs = years
      .filter((year) => year !== targetYear)
      .map((year) => ({ year }));

    for (const variable of VARIABLES) {
      const entries = analogs.map((analog) => {
        const diff = roundToTwo(series[String(analog.year)][variable] - target[variable]);
        return { year: analog.year, diff, magnitude: Math.abs(diff) };
      });
      const ranks = competitionRanks(entries);
      entries.forEach((entry, index) => {
        analogs[index][variable] = { diff: entry.diff, rank: ranks.get(entry.year) };
      });
    }

    targets[String(targetYear)] = {
      position: doc.positions[String(targetYear)],
      analogs,
    };
  }

  doc.targets = targets;
  return doc;
}
