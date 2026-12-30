/**
 * What each theme adds to its style keys: type, inks, relief and the colors of
 * the page around the map. Presentation only; ownership and source colors stay
 * as saved.
 */
import {
  colorDistance,
  contrast,
  easeColor,
  fromOklch,
  isDark,
  mixColor,
  oklch,
  separateColors,
  shade,
  type ColorRange,
} from "./color.js";

const SANS = "'Segoe UI','Helvetica Neue',Arial,'DejaVu Sans',sans-serif";
const SERIF = "Georgia,'DejaVu Serif',serif";

export interface Theme {
  /** City names and small text. */
  font: string;
  /** Empire names and headings. */
  title: string;
  spacing: number;
  /** The two text colors; labels take whichever reads better on their land. */
  dark: string;
  pale: string;
  /** Always use one of them. */
  text?: "dark" | "pale";
  /** Outlines behind text. */
  halos: boolean;
  /** Empire names in the text color, or a deep or light tone of their own. */
  names?: "deep" | "light";
  heading: string;
  /** Names and labels on the globe. */
  globe: { name: string; nameHalo: string; city: string; cityHalo: string };
  /** How save colors are fitted to the style. */
  empires: ColorRange;
  /** Land is the empire color mixed toward paper, or deepened for dark maps. */
  land: { to: string; mix: number } | { deep: [number, number] };
  allied: { to: string; stripes: boolean };
  /** Color band inside each border. */
  ribbon?: {
    width: number;
    look: "edge" | "wash" | "glow";
    step: number;
    opacity: number;
  };
  claim: { tint: number; opacity: number; band: number; wash: boolean };
  /** Shallows around the coast: how far each step goes toward claimed water. */
  shallows?: { steps: number[]; width: number };
  shoreLines?: string;
  /** Where the coast differs from the borders; otherwise it is a bit wider. */
  coast?: { color: string; width: number };
  borderDash?: string;
  hatch: string;
  grid: { color: string; opacity: number };
  relief: "shaded" | "engraved";
  rock: string;
  snow: string;
  leaf: string;
  riverCase?: string;
  riverOpacity?: number;
  roadCase?: string;
  roadDash?: string;
  pillaged: string;
  ice: { fill: string; edge: string };
  /** Dot and ring of a city; "ink" follows the label color. */
  city: string;
  star: string;
  lights?: string;
  paper?: { fiber: string; edge: string; frame: string };
  /** Color behind the map where it differs from the sea. */
  backdrop?: string;
  globeIce: string;
  /**
   * Wrap the map's own drawing around the globe, over raised land with 3D
   * relief or as a flat sheet. Without it the globe builds its own version.
   */
  globeDrawing?: "raised" | "flat";
  /** Globe borders keep the empire color instead of darkening it. */
  globeBright?: boolean;
  interface: {
    scheme: "light" | "dark";
    page: string;
    panel: string;
    control: string;
    line: string;
    ink: string;
    soft: string;
    hover: string;
    accent: string;
    accentInk: string;
    notice: string;
  };
}

export const THEMES: Record<string, Theme> = {
  atlas: {
    font: SANS,
    title: SERIF,
    spacing: 0.06,
    dark: "#1a2329",
    pale: "#fffaf0",
    halos: true,
    heading: "#f3ead3",
    globe: {
      name: "#fffaf0",
      nameHalo: "#1a2329",
      city: "#fffaf0",
      cityHalo: "#1a2329",
    },
    empires: {
      light: [0.38, 0.9],
      chroma: 0.17,
      gain: 0.9,
      apart: 0.15,
      turn: 14,
    },
    land: { to: "#f3ead3", mix: 0 },
    allied: { to: "#fff6e0", stripes: true },
    ribbon: { width: 1.7, look: "edge", step: -0.1, opacity: 0.85 },
    claim: { tint: 0, opacity: 0.8, band: 3, wash: true },
    shallows: { steps: [0.17, 0.34, 0.56], width: 17 },
    hatch: "#c9bd9f",
    grid: { color: "#0d2230", opacity: 0.13 },
    relief: "shaded",
    rock: "#928d82",
    snow: "#fdfbf5",
    leaf: "#2f5a3c",
    riverCase: "#eaf4f6",
    roadCase: "#f7ecd2",
    pillaged: "#b23a26",
    ice: { fill: "#a9c5d1", edge: "#8fb1c0" },
    city: "#fffaf0",
    star: "#f0b63c",
    globeIce: "#e3edf1",
    globeDrawing: "raised",
    interface: {
      scheme: "light",
      page: "#e7e1d2",
      panel: "#f8f4e9",
      control: "#fffdf7",
      line: "#c6bca4",
      ink: "#1f333d",
      soft: "#56676f",
      hover: "#ece5d3",
      accent: "#1f4a63",
      accentInk: "#fffaf0",
      notice: "#fff3d2",
    },
  },
  wall: {
    font: SANS,
    title: SERIF,
    spacing: 0.07,
    dark: "#22292d",
    pale: "#ffffff",
    halos: true,
    names: "deep",
    heading: "#22404f",
    globe: {
      name: "#22292d",
      nameHalo: "#ffffff",
      city: "#22292d",
      cityHalo: "#ffffff",
    },
    empires: {
      light: [0.42, 0.84],
      chroma: 0.19,
      gain: 1,
      apart: 0.16,
      turn: 14,
    },
    land: { to: "#fbf6ea", mix: 0.62 },
    allied: { to: "#ffffff", stripes: false },
    ribbon: { width: 7, look: "wash", step: 0, opacity: 0.9 },
    claim: { tint: 0, opacity: 0.85, band: 3, wash: true },
    shallows: { steps: [0.35, 0.68, 1], width: 13 },
    coast: { color: "#4f7f97", width: 1.2 },
    hatch: "#d8d0bb",
    grid: { color: "#5c6a70", opacity: 0.13 },
    relief: "shaded",
    rock: "#8f8b82",
    snow: "#fdfbf5",
    leaf: "#6c9a63",
    riverCase: "#ffffff",
    roadCase: "#ffffff",
    pillaged: "#8a8278",
    ice: { fill: "#dcebf1", edge: "#c8dfe8" },
    city: "#ffffff",
    star: "#c8202f",
    globeIce: "#f4f9fb",
    globeBright: true,
    interface: {
      scheme: "light",
      page: "#e4ecef",
      panel: "#fcfbf7",
      control: "#ffffff",
      line: "#c9cfcc",
      ink: "#22343d",
      soft: "#596a72",
      hover: "#eef0ea",
      accent: "#a63a2e",
      accentInk: "#ffffff",
      notice: "#fdf0cf",
    },
  },
  parchment: {
    font: SERIF,
    title: SERIF,
    spacing: 0.08,
    dark: "#2f2115",
    pale: "#f7ecd0",
    halos: true,
    heading: "#3d2c1c",
    globe: {
      name: "#2f2115",
      nameHalo: "#f7ecd0",
      city: "#2f2115",
      cityHalo: "#f7ecd0",
    },
    empires: {
      light: [0.42, 0.82],
      chroma: 0.13,
      gain: 0.72,
      apart: 0.13,
      turn: 7,
    },
    land: { to: "#f0e2bd", mix: 0.42 },
    allied: { to: "#f0e2bd", stripes: false },
    ribbon: { width: 5, look: "wash", step: -0.03, opacity: 0.7 },
    claim: { tint: 0.16, opacity: 0.65, band: 2.4, wash: false },
    shoreLines: "#6f7f78",
    borderDash: "5 2.2 1.2 2.2",
    hatch: "#cbb98a",
    grid: { color: "#6b5233", opacity: 0.1 },
    relief: "engraved",
    rock: "#a3916d",
    snow: "#fbf0d2",
    leaf: "#5b5a34",
    roadDash: "4.5 2.6",
    pillaged: "#a03a22",
    ice: { fill: "#e9dfbf", edge: "#c6b991" },
    city: "#f7ecd0",
    star: "#8f2a1b",
    paper: { fiber: "#7b5d33", edge: "#6b431a", frame: "#5a4128" },
    backdrop: "#a98b5a",
    globeIce: "#efe6cc",
    globeDrawing: "flat",
    interface: {
      scheme: "light",
      page: "#d9c79c",
      panel: "#f3e8cb",
      control: "#faf2dc",
      line: "#bfa877",
      ink: "#3a2a1b",
      soft: "#6b5133",
      hover: "#eadab2",
      accent: "#7c2f1e",
      accentInk: "#faf2dc",
      notice: "#f8e3a8",
    },
  },
  minimalist: {
    font: SANS,
    title: SANS,
    spacing: 0.01,
    dark: "#20292e",
    pale: "#ffffff",
    text: "dark",
    halos: false,
    heading: "#20292e",
    globe: {
      name: "#20292e",
      nameHalo: "#ffffff",
      city: "#20292e",
      cityHalo: "#ffffff",
    },
    empires: {
      light: [0.64, 0.94],
      chroma: 0.135,
      gain: 0.68,
      apart: 0.1,
      turn: 5,
    },
    land: { to: "#ffffff", mix: 0 },
    allied: { to: "#ffffff", stripes: false },
    claim: { tint: 0.24, opacity: 1, band: 0, wash: false },
    hatch: "#c3c8c6",
    grid: { color: "#516570", opacity: 0.14 },
    relief: "shaded",
    rock: "#a9aeac",
    snow: "#ffffff",
    leaf: "#6f9a68",
    riverOpacity: 0.6,
    pillaged: "#c0452f",
    ice: { fill: "#f2f6f7", edge: "#f2f6f7" },
    city: "ink",
    star: "ink",
    globeIce: "#f8fafb",
    globeDrawing: "flat",
    interface: {
      scheme: "light",
      page: "#eef1f2",
      panel: "#ffffff",
      control: "#ffffff",
      line: "#d3dade",
      ink: "#20292e",
      soft: "#5d6a71",
      hover: "#eff3f4",
      accent: "#20292e",
      accentInk: "#ffffff",
      notice: "#fdf3d6",
    },
  },
  midnight: {
    font: SANS,
    title: SANS,
    spacing: 0.06,
    dark: "#0a121a",
    pale: "#f2f6f8",
    text: "pale",
    halos: true,
    names: "light",
    heading: "#dbe7ee",
    globe: {
      name: "#f2f6f8",
      nameHalo: "#0a121a",
      city: "#f2f6f8",
      cityHalo: "#0a121a",
    },
    empires: {
      light: [0.46, 0.86],
      chroma: 0.18,
      gain: 1,
      apart: 0.16,
      turn: 14,
    },
    land: { deep: [0.29, 0.47] },
    allied: { to: "#0e1822", stripes: true },
    ribbon: { width: 3.6, look: "glow", step: 0.03, opacity: 0.95 },
    claim: { tint: 0.16, opacity: 0.8, band: 1.8, wash: false },
    shallows: { steps: [0.2, 0.42, 0.7], width: 14 },
    coast: { color: "#5e8aa3", width: 0.9 },
    hatch: "#35424c",
    grid: { color: "#a8c4d6", opacity: 0.07 },
    relief: "shaded",
    rock: "#74838e",
    snow: "#dfe9ef",
    leaf: "#3f7a5c",
    riverOpacity: 0.85,
    roadCase: "#0a121a",
    pillaged: "#ff6b4a",
    ice: { fill: "#22323f", edge: "#3a5163" },
    city: "#ffe9b8",
    star: "#ffc94d",
    lights: "#ffd27a",
    globeIce: "#30434f",
    globeBright: true,
    interface: {
      scheme: "dark",
      page: "#0a121a",
      panel: "#14202b",
      control: "#1b2a37",
      line: "#33454f",
      ink: "#e3ecf1",
      soft: "#9db0bc",
      hover: "#21323f",
      accent: "#e8b64c",
      accentInk: "#141b21",
      notice: "#3a3115",
    },
  },
};

/** Used when a save has no color for an empire. */
export const FALLBACK_COLORS = [
  "#d99572",
  "#9ab77a",
  "#c5a6c7",
  "#dec479",
  "#86b6ba",
  "#8d9fc3",
];

export interface EmpireColors {
  /** Land fill. */
  land: Map<number, string>;
  /** Borders, outlines and swatches; stronger than the land in some themes. */
  line: Map<number, string>;
}

/** Civilization V slot states for a computer or human player in the game. */
const PLAYING = new Set([1, 3]);

/**
 * Territory colors for the map and the globe. They depend on who is in the
 * game rather than on who holds land, so a replay keeps them from turn to turn.
 */
export function empireColors(
  world: { civilizations: any[]; tiles: any[] },
  config: Record<string, any>,
): EmpireColors {
  const theme = THEMES[config.theme] ?? THEMES.atlas;
  const { empires, ribbon, allied } = theme;
  const overrides = config.colorOverrides ?? {};
  const civs = [...world.civilizations].sort((a, b) => a.id - b.id);
  const sources = new Map<number, string>(
    civs.map((civ, i) => [
      civ.id,
      overrides[civ.id] ||
        civ.color ||
        FALLBACK_COLORS[i % FALLBACK_COLORS.length],
    ]),
  );
  const holders = new Set(world.tiles.map((t) => t.owner));
  const rivals = civs.filter(
    (c) =>
      c.kind === "major" &&
      !overrides[c.id] &&
      (c.setupSlotStatus == null ||
        PLAYING.has(c.setupSlotStatus) ||
        holders.has(c.id)),
  );
  const strong = separateColors(
    new Map(rivals.map((c) => [c.id, sources.get(c.id)!])),
    empires,
    civs
      .filter((c) => overrides[c.id] || c.kind === "city-state")
      .map((c) =>
        overrides[c.id]
          ? sources.get(c.id)!
          : fromOklch(easeColor(sources.get(c.id)!, empires)),
      ),
  );
  const land = new Map<number, string>(),
    line = new Map<number, string>();
  for (const { id } of civs) {
    const color =
      strong.get(id) ??
      // A chosen color is used as given.
      (overrides[id] || fromOklch(easeColor(sources.get(id)!, empires)));
    land.set(id, landColor(color, theme.land));
    line.set(id, ribbon?.step ? shade(color, ribbon.step, 1.06) : color);
  }
  if (config.shadeAlliedCityStates !== false)
    for (const civ of civs) {
      if (!isAlly(civ) || overrides[civ.id] || !land.has(civ.ally)) continue;
      const lighter = config.allyShade ?? 0.35;
      land.set(civ.id, mixColor(land.get(civ.ally)!, allied.to, lighter));
      line.set(civ.id, mixColor(line.get(civ.ally)!, allied.to, lighter * 0.7));
    }
  return { land, line };
}
export const isAlly = (civ: any): boolean =>
  civ?.kind === "city-state" &&
  civ.allianceKnown === true &&
  civ.ally !== null &&
  civ.ally !== undefined;

function landColor(color: string, land: Theme["land"]) {
  if ("to" in land)
    return land.mix ? mixColor(color, land.to, land.mix) : color;
  const [l, c, h] = oklch(color),
    [low, high] = land.deep;
  // Dark yellows read as olive; turning them toward amber keeps them warm.
  const warm = h > 80 && h < 125 ? 22 * Math.sin(((h - 80) / 45) * Math.PI) : 0;
  const t = Math.max(0, Math.min(1, (l - 0.46) / 0.4));
  return fromOklch([low + (high - low) * t, c * 0.64, h - warm]);
}
/** Water inside an empire's borders. */
export function claimedWater(
  config: Record<string, any>,
  colors: EmpireColors,
  owner: number,
) {
  const { claim } = THEMES[config.theme] ?? THEMES.atlas;
  const line = colors.line.get(owner),
    water = config.ownedWaterColor;
  if (!claim.tint || !line) return water;
  // A color as pale or dark as the sea needs a deeper tone to tint it at all.
  const tone =
    colorDistance(line, water) > 0.12
      ? line
      : shade(line, isDark(water) ? 0.3 : -0.3);
  return mixColor(water, tone, claim.tint);
}

/** Land in the army view steps back, so that unit tokens lead. */
export function viewColors(
  world: { civilizations: any[]; tiles: any[] },
  config: Record<string, any>,
  mode: string,
): EmpireColors {
  const colors = empireColors(world, config);
  if (mode !== "army") return colors;
  const { land } = THEMES[config.theme] ?? THEMES.atlas;
  const [paper, amount] =
    "to" in land ? [land.to, 0.38] : [config.unownedColor as string, 0.25];
  for (const [id, color] of colors.land)
    colors.land.set(id, mixColor(color, paper, amount));
  return colors;
}
/** Land outside a highlighted empire or faith. */
export const fadedLand = (config: Record<string, any>) =>
  mixColor(config.unownedColor, config.oceanColor, 0.42);

export interface Ink {
  color: string;
  /** Outline color, or "none". */
  halo: string;
}
/** Text for a background. A `measured` view may recolor its land at any time. */
export function labelInk(
  theme: Theme,
  background: string,
  measured = false,
): Ink {
  const { dark, pale, text, halos } = theme;
  if (measured)
    return text === "pale"
      ? { color: pale, halo: dark }
      : { color: dark, halo: pale };
  const color = text
    ? theme[text]
    : contrast(dark, background) >= contrast(pale, background) * 0.95
      ? dark
      : pale;
  if (!halos) return { color, halo: "none" };
  // A halo near the land color hides lines behind the text, not the land.
  if (text === "pale") return { color, halo: dark };
  return {
    color,
    halo:
      color === dark
        ? mixColor(background, pale, 0.35)
        : mixColor(background, dark, 0.3),
  };
}
/** Empire names, which some themes set in a deep or light tone of their own. */
export function empireInk(
  theme: Theme,
  land: string,
  line: string,
  measured = false,
): Ink {
  const ink = labelInk(theme, land, measured);
  if (measured || !theme.names) return ink;
  const [lightness] = oklch(line);
  return {
    ...ink,
    color:
      theme.names === "deep"
        ? shade(line, Math.min(0, 0.36 - lightness), 0.85)
        : shade(line, Math.max(0, 0.9 - lightness), 0.45),
  };
}

/** Custom properties for the page around the map; both stylesheets use them. */
export function interfaceCss(name: string): string {
  const theme = THEMES[name] ?? THEMES.atlas,
    ui = theme.interface;
  // A serif page suits the chart; elsewhere the system font stays quieter.
  const body = theme.font === SERIF ? SERIF : "system-ui,sans-serif";
  return (
    `:root{color-scheme:${ui.scheme};--page:${ui.page};--panel:${ui.panel};` +
    `--control:${ui.control};--line:${ui.line};--ink:${ui.ink};` +
    `--soft:${ui.soft};--hover:${ui.hover};--accent:${ui.accent};` +
    `--accent-ink:${ui.accentInk};--notice:${ui.notice};` +
    `--title-font:${theme.title};--body-font:${body}}`
  );
}
