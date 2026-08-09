// Palette and shared SVG helpers. Warm and dry are indistinguishable under
// deuteranopia and must never share a frame.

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

// Diverging poles per variable, with comparative and superlative wording.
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

// The neutral midpoint of every diverging ramp.
export const NEUTRAL = "#AEB7BD";

// One continuous ramp per variable, "below" pole through neutral to "above".
export const RAMP = {
  temperature: diverging(COLORS.cool, NEUTRAL, COLORS.warm),
  precipitation: diverging(COLORS.dry, NEUTRAL, COLORS.cool),
};

export const VARIABLE_LABEL = {
  temperature: "Temperature",
  precipitation: "Precipitation",
};

// The single hue for a variable, where there is no sign to show.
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

/** Maps [domainMin, domainMax] onto [rangeMin, rangeMax]. */
export function linearScale(domainMin, domainMax, rangeMin, rangeMax) {
  const span = domainMax - domainMin;
  if (span === 0) return () => (rangeMin + rangeMax) / 2;
  return (value) => rangeMin + ((value - domainMin) / span) * (rangeMax - rangeMin);
}
