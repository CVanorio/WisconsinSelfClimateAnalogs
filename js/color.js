// Color interpolation for the diverging ramp.
//
// Mixing happens in Oklab, not sRGB. Interpolating two saturated hues directly
// in sRGB dips through a muddy dark middle -- orange to blue passes through a
// dirty brown -- because sRGB is gamma-encoded and not perceptually uniform.
// Oklab is, so a midpoint reads as the midpoint.

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

function rgbToHex([r, g, b]) {
  const c = (v) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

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
 * `gamma` below 1 pushes color outward from the midpoint, so a bar at half the
 * extent still reads as clearly warm or cool. Without it, a linear ramp leaves
 * most of the record in a washed-out middle where the sign is hard to read at
 * a 4px bar width.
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
    const f = i / (steps - 1); // 0..1 across the strip
    return { offset: f, color: ramp(f * 2 - 1) };
  });
}
