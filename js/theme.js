// Palette and shared SVG helpers.
//
// Colors come from the pipeline's FRONTEND.md §9, re-checked with the dataviz
// palette validator against a white chart surface:
//
//   temperature pair  #C2410C <-> #0A7EA4   worst-case CVD dE 20.3 (protan)  PASS
//   precipitation pair #0A7EA4 <-> #A16207  worst-case CVD dE 18.9 (protan)  PASS
//   warm #C2410C <-> dry #A16207            dE 0.6 (deutan)                  FAIL
//
// That last row is the constraint: warm and dry are indistinguishable to a
// deuteranope, so they must never share a frame. Today they can't -- temperature
// draws warm/cool, precipitation draws cool/dry, one at a time. Which means
// neither hue can go on the toggle buttons, legend chrome, or anything else
// that's always on screen.

import { diverging } from "./color.js";

export const COLORS = {
  warm: "#C2410C", // temperature generally; the "warmer" pole
  cool: "#0A7EA4", // precipitation generally; "cooler" and "wetter"
  dry: "#A16207", //  the "drier" pole
  track: "#EDF0F2", // unfilled tracks, the position rail
  grid: "#E3E7EA", //  hairline gridlines, one step off surface
  surface: "#ffffff",
  line: "#D3DADE",
  ink: "#14181C",
  ink2: "#414A52",
  ink3: "#6B757E",
};

// Diverging poles per variable. `above` is a positive diff (the analog year was
// warmer or wetter than the target), `below` is negative, and the zero midpoint
// is always neutral gray, never a hue.
//
// Two sets of words because English needs both: `aboveWord`/`belowWord` are
// comparatives for one year against another ("cooler than 1973"), while
// `aboveMost`/`belowMost` are superlatives for ranking against the whole record
// ("21st warmest of 131"). "21st warmer" isn't a thing.
export const POLES = {
  temperature: {
    above: COLORS.warm,
    below: COLORS.cool,
    aboveWord: "warmer",
    belowWord: "cooler",
    aboveMost: "warmest",
    belowMost: "coolest",
  },
  precipitation: {
    above: COLORS.cool,
    below: COLORS.dry,
    aboveWord: "wetter",
    belowWord: "drier",
    aboveMost: "wettest",
    belowMost: "driest",
  },
};

// The neutral midpoint of every diverging ramp. It has to read as "nothing" --
// put a hue here and zero starts to look like a value.
//
// A real gray, not a near-white. Near-white disappears against the card, which
// wipes out the bars closest to zero -- every best match, in other words -- and
// leaves the ramp looking like two scales with a hole between them. This one is
// light enough to stay neutral and dark enough to survive at 6px wide.
export const NEUTRAL = "#AEB7BD";

// One continuous ramp per variable, "below" pole through neutral to "above".
// Built once -- Oklab mixing is cheap but not free, and the hero chart calls
// these 130 times a render.
export const RAMP = {
  temperature: diverging(COLORS.cool, NEUTRAL, COLORS.warm),
  precipitation: diverging(COLORS.dry, NEUTRAL, COLORS.cool),
};

export const VARIABLE_LABEL = {
  temperature: "Temperature",
  precipitation: "Precipitation",
};

// The one hue that stands for a variable where there's no sign to show.
export const IDENTITY = {
  temperature: COLORS.warm,
  precipitation: COLORS.cool,
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** An SVG element with its attributes set. Skips null/undefined values. */
export function svg(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) node.setAttribute(name, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Append several children at once, ignoring falsy ones. Returns the parent. */
export function append(parent, ...children) {
  for (const child of children) if (child) parent.appendChild(child);
  return parent;
}

/**
 * Maps the domain [domainMin, domainMax] onto the range [rangeMin, rangeMax].
 * A zero-width domain would divide by zero, so it lands on the range's middle.
 */
export function linearScale(domainMin, domainMax, rangeMin, rangeMax) {
  const span = domainMax - domainMin;
  if (span === 0) return () => (rangeMin + rangeMax) / 2;
  return (value) => rangeMin + ((value - domainMin) / span) * (rangeMax - rangeMin);
}
