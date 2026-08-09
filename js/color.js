// Color interpolation for the diverging ramp.
//
// Mix in Oklab, not sRGB. sRGB is gamma-encoded and not perceptually uniform,
// so interpolating two saturated hues in it dips through a muddy middle --
// orange to blue comes out dirty brown halfway. Oklab keeps the midpoint
// looking like a midpoint.

/** "#C2410C" -> [r, g, b], each 0..1. */
function hexToRgb(hex) {
  const digits = hex.replace("#", "");
  return [
    parseInt(digits.slice(0, 2), 16) / 255,
    parseInt(digits.slice(2, 4), 16) / 255,
    parseInt(digits.slice(4, 6), 16) / 255,
  ];
}

/** [r, g, b] each 0..1 -> "#c2410c", clamping anything out of gamut. */
function rgbToHex([r, g, b]) {
  const toByte = (channel) =>
    Math.max(0, Math.min(255, Math.round(channel * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

// Undo and redo the sRGB transfer function. Mixing has to happen on linear
// light; averaging the gamma-encoded values directly is what darkens midpoints.
const toLinear = (channel) =>
  channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
const toSrgb = (channel) =>
  channel <= 0.0031308 ? 12.92 * channel : 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;

// The matrices below are Oklab's published constants. `l`, `m` and `s` are the
// long/medium/short cone responses the space is built on -- standard names in
// the literature, so they stay as they are.
function srgbToOklab(rgb) {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToSrgb([L, A, B]) {
  const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s = Math.pow(L - 0.0894841775 * A - 1.291485548 * B, 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toSrgb);
}

/** Perceptual mix of two hex colors. t = 0 gives a, t = 1 gives b. */
export function mix(aHex, bHex, t) {
  const a = srgbToOklab(hexToRgb(aHex));
  const b = srgbToOklab(hexToRgb(bHex));
  return rgbToHex(oklabToSrgb(a.map((v, i) => v + (b[i] - v) * t)));
}

/**
 * A diverging ramp: `low` at t = -1, `mid` at t = 0, `high` at t = +1.
 *
 * `gamma` under 1 pushes color away from the midpoint, so a bar at half the
 * extent still reads as clearly warm or cool. A linear ramp leaves most of the
 * record in a washed-out middle where you can't tell the sign at 4px wide.
 */
export function diverging(lowHex, midHex, highHex, gamma = 0.62) {
  return (t) => {
    const clamped = Math.max(-1, Math.min(1, t));
    const shaped = Math.sign(clamped) * Math.pow(Math.abs(clamped), gamma);
    return shaped >= 0 ? mix(midHex, highHex, shaped) : mix(midHex, lowHex, -shaped);
  };
}

/** Evenly spaced stops across a ramp, for an SVG <linearGradient>. */
export function rampStops(ramp, steps = 11) {
  return Array.from({ length: steps }, (_, i) => {
    const offset = i / (steps - 1); // 0..1 across the strip
    return { offset, color: ramp(offset * 2 - 1) }; // ramp wants -1..1
  });
}
