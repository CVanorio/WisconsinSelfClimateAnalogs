// Palette and shared SVG helpers.
//
// Colors come from the pipeline's FRONTEND.md §9 and were re-validated with the
// dataviz palette validator against a white chart surface:
//
//   temperature pair  #C2410C <-> #0A7EA4   worst-case CVD dE 20.3 (protan)  PASS
//   precipitation pair #0A7EA4 <-> #A16207  worst-case CVD dE 18.9 (protan)  PASS
//   warm #C2410C <-> dry #A16207            dE 0.6 (deutan)                  FAIL
//
// That last pair is why WARM and DRY must never appear in the same frame. They
// don't: temperature draws warm/cool, precipitation draws cool/dry, and the
// variable toggle shows exactly one at a time. Do not put either hue on the
// toggle buttons, the legend chrome, or anything else that is always visible.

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
// warmer / wetter than the target); `below` is negative. The midpoint is the
// zero line, drawn neutral gray -- never a hue.
// `aboveWord`/`belowWord` are comparatives, for phrasing one year against
// another ("cooler than 1973"). `aboveMost`/`belowMost` are superlatives, for
// ranking against the whole record ("21st warmest of 131") -- "21st warmer"
// isn't English.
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

// The neutral midpoint of every diverging ramp. A diverging scale needs a
// midpoint that reads as "nothing" -- put a hue there and zero starts to look
// like a value.
//
// It has to be a real gray, not a near-white. Near-white disappears against the
// card, so the bars closest to zero -- which include every best match -- vanish
// entirely, and the ramp looks like two separate scales with a hole between
// them. This gray is light enough to stay clearly neutral and dark enough to
// hold its own at a 6px bar width.
export const NEUTRAL = "#AEB7BD";

// Continuous diverging ramps, one per variable, running from the "below" pole
// through neutral to the "above" pole. Built once: mixing in Oklab is cheap but
// not free, and the hero chart evaluates this 130 times per render.
export const RAMP = {
  temperature: diverging(COLORS.cool, NEUTRAL, COLORS.warm),
  precipitation: diverging(COLORS.dry, NEUTRAL, COLORS.cool),
};

export const VARIABLE_LABEL = {
  temperature: "Temperature",
  precipitation: "Precipitation",
};

// The single hue that identifies a variable when there is no sign to show.
export const IDENTITY = {
  temperature: COLORS.warm,
  precipitation: COLORS.cool,
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** Create an SVG element with attributes applied. */
export function svg(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Append many children at once and return the parent. */
export function append(parent, ...children) {
  for (const c of children) if (c) parent.appendChild(c);
  return parent;
}

/** A linear scale mapping [d0,d1] onto [r0,r1]. */
export function linearScale(d0, d1, r0, r1) {
  const span = d1 - d0;
  return (v) => (span === 0 ? (r0 + r1) / 2 : r0 + ((v - d0) / span) * (r1 - r0));
}
