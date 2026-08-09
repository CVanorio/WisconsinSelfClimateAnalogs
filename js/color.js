// Color interpolation for the diverging ramp.

/** "#C2410C" -> [r, g, b], each 0..255. */
function hexToRgb(hex) {
  const digits = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
}

/** [r, g, b] -> "#c2410c", clamped to the byte range. */
function rgbToHex(rgb) {
  return (
    "#" +
    rgb
      .map((channel) =>
        Math.max(0, Math.min(255, Math.round(channel)))
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}

/** Mix two hex colors. t = 0 gives a, t = 1 gives b. */
export function mix(aHex, bHex, t) {
  const a = hexToRgb(aHex);
  const b = hexToRgb(bHex);
  return rgbToHex(a.map((channel, i) => channel + (b[i] - channel) * t));
}

/** Diverging ramp: `low` at t = -1, `mid` at t = 0, `high` at t = +1. */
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
