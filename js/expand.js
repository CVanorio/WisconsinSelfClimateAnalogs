// Rebuilds the `targets` block from `meta.series` on load. `position` is not
// recomputed; it ships in `positions` and is copied across.
//
// The rounding and ranking must match the pipeline exactly or ranks drift.

const VARIABLES = ["temperature", "precipitation"];

/** The pipeline's rounding. */
function roundToTwo(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Competition ranks over |diff|: ties share a rank, the next rank skips. */
function competitionRanks(entries) {
  const sorted = [...entries].sort((a, b) => a.magnitude - b.magnitude);
  const ranks = new Map();
  let previousMagnitude = null;
  let previousRank = 0;

  sorted.forEach((entry, index) => {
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

/** Adds `targets` to a slim document, in place. No-op if it already has one. */
export function expandTargets(doc) {
  if (doc.targets) return doc;

  const series = doc.meta.series;
  const years = Object.keys(series)
    .map(Number)
    .sort((a, b) => a - b);

  const targets = {};

  for (const targetYear of years) {
    const target = series[String(targetYear)];

    // Year-ascending. The target year is left out.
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
