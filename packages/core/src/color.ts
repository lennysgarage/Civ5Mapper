/** Color math for the map styles: OKLCH conversion, mixing and contrast. */
type Triple = [number, number, number];

const linear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const encoded = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
const channels = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Triple;
const toHex = (rgb: number[]) =>
  "#" +
  rgb
    .map((n) =>
      Math.round(Math.max(0, Math.min(1, n)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

/** Lightness 0–1, chroma, and hue in degrees. */
export function oklch(hex: string): Triple {
  const [r, g, b] = channels(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    c = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    Math.hypot(a, c),
    (Math.atan2(c, a) * 180) / Math.PI,
  ];
}
function linearRgb([lightness, chroma, hue]: Triple): Triple {
  const a = chroma * Math.cos((hue * Math.PI) / 180),
    b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
/** Gives up chroma, never hue or lightness, to fit what a screen can show. */
export function fromOklch([lightness, chroma, hue]: Triple): string {
  let rgb = linearRgb([lightness, chroma, hue]);
  for (let i = 0; i < 60 && rgb.some((n) => n < -0.002 || n > 1.002); i++)
    rgb = linearRgb([lightness, (chroma *= 0.95), hue]);
  return toHex(rgb.map((n) => encoded(Math.max(0, n))));
}
export function mixColor(from: string, to: string, amount: number): string {
  const end = channels(to);
  return toHex(
    channels(from).map((n, i) => n * (1 - amount) + end[i] * amount),
  );
}
/** Lighter or darker by a step of OKLCH lightness, with chroma scaled. */
export function shade(hex: string, step: number, chroma = 1): string {
  const [l, c, h] = oklch(hex);
  return fromOklch([Math.max(0, Math.min(1, l + step)), c * chroma, h]);
}
function luminance(hex: string) {
  const [r, g, b] = channels(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const isDark = (hex: string) => luminance(hex) < 0.12;
/** WCAG contrast ratio, 1–21. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
/** Perceptual distance in OKLab; about 0.02 is the smallest visible step. */
export function colorDistance(a: string, b: string): number {
  return separation(oklch(a), oklch(b));
}
function separation(p: Triple, q: Triple) {
  const radians = Math.PI / 180;
  return Math.hypot(
    p[0] - q[0],
    p[1] * Math.cos(p[2] * radians) - q[1] * Math.cos(q[2] * radians),
    p[1] * Math.sin(p[2] * radians) - q[1] * Math.sin(q[2] * radians),
  );
}

export interface ColorRange {
  /** Lightness limits. Mid tones pass through; only extremes are eased in. */
  light: [number, number];
  chroma: number;
  /** Chroma multiplier before the limit. */
  gain: number;
  /** Closest that two empires may stay, as a colorDistance. */
  apart: number;
  /** Most degrees of hue a color may turn to get there. */
  turn: number;
}
/** Most lightness a color may give up to get away from another. */
const DRIFT = 0.1;

export function easeColor(hex: string, range: ColorRange): Triple {
  const [low, high] = range.light,
    knee = 0.12;
  let [l, c, h] = oklch(hex);
  if (l < low + knee) l = low + knee * Math.exp((l - low - knee) / knee / 1.6);
  else if (l > high - knee)
    l = high - knee * Math.exp((high - knee - l) / knee / 1.6);
  c *= range.gain;
  const soft = range.chroma * 0.8,
    room = range.chroma - soft;
  if (c > soft) c = range.chroma - room * Math.exp((soft - c) / room);
  return [l, c, h];
}
/**
 * Fit save colors to a style, then nudge look-alikes apart: the darker one
 * down, the lighter one up, and hues further along the gap they already have.
 * `fixed` colors stay as given while the others make room for them.
 */
export function separateColors(
  colors: Map<number, string>,
  range: ColorRange,
  fixed: string[] = [],
): Map<number, string> {
  const list = [...colors].map(([id, hex]) => {
    const start = easeColor(hex, range);
    return { id, source: oklch(hex), start, now: [...start] as Triple };
  });
  const anchors = [...new Set(fixed)].map((hex) => {
    const at = oklch(hex);
    return { id: null, source: at, start: at, now: at };
  });
  const all = [...list, ...anchors];
  const [low, high] = range.light;
  const clamp = (n: number, a: number, b: number) =>
    Math.max(a, Math.min(b, n));
  for (let pass = 0, moved = true; moved && pass < 60; pass++) {
    moved = false;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i],
          b = all[j];
        if (separation(a.now, b.now) >= range.apart) continue;
        const darker = a.source[0] <= b.source[0] ? a : b;
        const gap = ((b.source[2] - a.source[2] + 540) % 360) - 180;
        const chromatic = a.now[1] > 0.03 && b.now[1] > 0.03;
        for (const color of [a, b]) {
          if (color.id === null) continue;
          const { start, now } = color;
          now[0] = clamp(
            now[0] + (color === darker ? -0.006 : 0.004),
            Math.max(low, start[0] - DRIFT),
            Math.min(high, start[0] + DRIFT),
          );
          if (!chromatic) continue;
          // Near-identical hues have no gap to widen, so darker turns away.
          const away =
            Math.abs(gap) > 4
              ? Math.sign(gap) * (color === a ? -1 : 1)
              : color === darker
                ? -1
                : 1;
          now[2] = clamp(
            now[2] + away * 1.2,
            start[2] - range.turn,
            start[2] + range.turn,
          );
        }
        moved = true;
      }
  }
  return new Map(list.map(({ id, now }) => [id, fromOklch(now)]));
}
