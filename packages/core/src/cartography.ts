/**
 * Draws a validated world as SVG. render.ts checks the inputs and adds
 * captions and summaries; this module decides what the map looks like.
 *
 * Class names and data attributes are the viewer's hooks (layers, focus,
 * filters and tooltips), so they matter as much as the drawing.
 */
import * as compat from "./compat.js";
import { colorDistance, contrast, isDark, mixColor, shade } from "./color.js";
import { boundary_edges, largest_component } from "./geometry.js";
import {
  flowingLine,
  hexPaths,
  joinEdges,
  round as f,
  tileCorners,
  type Edge,
  type Point,
} from "./hexpath.js";
import type { City, Tile, World } from "./index.js";
import {
  ROLE_LABELS,
  army_symbol,
  detailed_symbol,
  military_role,
} from "./military.js";
import { naturalWonderLabelTiles } from "./natural_wonders.js";
import {
  THEMES,
  claimedWater,
  empireInk,
  fadedLand,
  isAlly,
  labelInk,
  viewColors,
} from "./presentation.js";
import { CULTURE_PATTERN } from "./culture_present.js";
import {
  layoutReligionLegend,
  religionMarker,
  religionTerritories,
  territoryRegion,
} from "./religion.js";
import { drawnRoutes, type DrawnRoute } from "./routes.js";

export type MapMode =
  "political" | "physical" | "army" | "culture" | "religion";
export interface ArmyStack {
  owner: number;
  x: number;
  y: number;
  units: Record<string, any>[];
}
interface Options {
  mode: MapMode;
  interactive: boolean;
  /** Only the ground, for wrapping around the globe; see drawSurface. */
  surface?: { raised: boolean; pad: number; routes: DrawnRoute[] };
  /** Document title; synthetic worlds show it on the map as well. */
  title: string;
  synthetic: boolean;
  armies: ArmyStack[];
  terrainColors: Record<string, string>;
  label(civ: any): string;
}
type Box = [left: number, top: number, right: number, bottom: number];

const RADIUS = 16,
  HEX = Math.sqrt(3) * RADIUS,
  MARGIN = 40,
  HEADER = 24;
export const escapeXml = (s: unknown) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
/** Repeatable variety from 0 to 1, so a save always draws the same way. */
function vary(x: number, y: number, salt: number) {
  let n =
    Math.imul(x + 1, 73856093) ^
    Math.imul(y + 1, 19349663) ^
    Math.imul(salt + 1, 83492791);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
/** Close enough to lay out labels without a font at hand. */
function textWidth(text: string, size: number, spacing = 0) {
  let units = 0;
  for (const c of text)
    units += /[ilIj.,'| ]/.test(c)
      ? 0.34
      : /[mwMW@]/.test(c)
        ? 0.94
        : /[A-Z0-9]/.test(c)
          ? 0.72
          : 0.615;
  return (units + text.length * spacing) * size;
}
function starPoints(x: number, y: number, r: number, tips = 5, waist = 0.45) {
  return Array.from({ length: tips * 2 }, (_, i) => {
    const angle = (i * Math.PI) / tips - Math.PI / 2,
      reach = i % 2 ? r * waist : r;
    return `${f(x + reach * Math.cos(angle))},${f(y + reach * Math.sin(angle))}`;
  }).join(" ");
}
const diamond = (x: number, y: number, r: number) =>
  `M${f(x)},${f(y - r)}L${f(x + r)},${f(y)}L${f(x)},${f(y + r)}L${f(x - r)},${f(y)}Z`;
function group<T>(items: Iterable<T>, key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(item);
  }
  return groups;
}

export function drawMap(
  world: World,
  config: Record<string, any>,
  options: Options,
): { parts: string[]; width: number; height: number; colors: any } {
  const { mode, interactive, armies, surface } = options;
  const theme = THEMES[config.theme];
  const { width: columns, height: rows, wrapX } = world.game;
  const physical = mode === "physical";
  /** Land shows a measurement, which the viewer may recolor at any time. */
  const measured = mode === "religion" || mode === "culture";
  const sheet = (2 * columns + 1) * (HEX / 2) + 2 * MARGIN;
  const faiths =
    mode === "religion"
      ? layoutReligionLegend(world, sheet - 2 * MARGIN)
      : null;
  const top = MARGIN + HEADER + (faiths ? faiths.height + 20 : 0);
  const height = ((3 * rows + 1) * RADIUS) / 2 + top + MARGIN;
  const project = ([x, y]: Point): Point => [
    ((x + 1) * HEX) / 2 + MARGIN,
    ((3 * (rows - 1) + 2 - y) * RADIUS) / 2 + top,
  ];
  const center = ({ x, y }: { x: number; y: number }) =>
    project([2 * x + (y & 1), 3 * y]);

  const tiles = [...world.tiles].sort((a, b) => a.y - b.y || a.x - b.x);
  const isLand = (t: Tile) => t.landWater === "land";
  const isIce = (t: Tile) => t.feature === "FEATURE_ICE";
  const place = (t: { x: number; y: number }) => `${t.x},${t.y}`;
  const land = tiles.filter(isLand);
  const civs = new Map(world.civilizations.map((c) => [c.id, c]));
  const cityTiles = new Set(world.cities.map(place));
  const nameOf = (id: number | null) =>
    id === null ? "Unowned land" : options.label(civs.get(id));
  const isState = (id: number) => civs.get(id)?.kind === "city-state";

  const colors = viewColors(world, config, mode);
  const landColor = (id: number | null) =>
    (id !== null && colors.land.get(id)) || config.unownedColor;
  const terrainColor = (type: string): string =>
    ({
      ...options.terrainColors,
      TERRAIN_OCEAN: config.oceanColor,
      TERRAIN_COAST: config.ownedWaterColor,
      ...config.terrainColors,
    })[type] ?? config.unknownTerrainColor;
  /** What lies under a symbol, so that relief and text can suit it. */
  const ground = (t: Tile): string =>
    physical
      ? terrainColor(t.terrain)
      : !isLand(t)
        ? config.oceanColor
        : measured
          ? config.unownedColor
          : landColor(t.owner);

  const paths = hexPaths(
    world,
    project,
    (t) =>
      physical
        ? t.terrain
        : !isLand(t)
          ? t.owner === null || !config.showOwnedWater
            ? "sea"
            : `water:${t.owner}`
          : mode === "religion"
            ? `land:${territoryRegion(world, t).key}`
            : `land:${t.owner}`,
    config.smoothBorders,
  );
  // Definitions must not collide when several maps share a page.
  const prefix = `${config.theme}-${mode}`;
  const defs: string[] = [],
    out: string[] = [];
  const passive = 'pointer-events="none"';

  const ink = (background: string) => labelInk(theme, background, measured);

  // ---- Sea ----------------------------------------------------------------
  function sea() {
    out.push(
      `<rect width="${f(sheet)}" height="${f(height)}" fill="${config.oceanColor}"/>`,
    );
    if (theme.paper) compass();
    const after: string[] = [];
    if (physical) terrain(tiles.filter((t) => !isLand(t)));
    const coast = land.length ? paths.area(land) : "";
    // Shows through land that the globe fades around a highlighted empire.
    if (surface && !physical)
      after.push(`<path d="${coast}" fill="${fadedLand(config)}"/>`);
    if (theme.shallows && !physical) {
      const { steps, width } = theme.shallows;
      steps.forEach((step, i) =>
        out.push(
          `<path ${passive} d="${coast}" fill="none" stroke="${mixColor(config.oceanColor, config.ownedWaterColor, step)}" stroke-width="${(steps.length - i) * width * 2}" stroke-linejoin="round"/>`,
        ),
      );
    }
    if (theme.shoreLines)
      // Each engraved line is a wide ink stroke with sea laid over its middle.
      for (const [reach, strength] of [
        [26, 0.13],
        [19, 0.23],
        [12.8, 0.36],
        [7.6, 0.52],
        [3.4, 0.75],
      ])
        for (const [color, width] of [
          [
            mixColor(config.oceanColor, theme.shoreLines, strength),
            reach * 2 + 0.9,
          ],
          [config.oceanColor, reach * 2 - 0.7],
        ])
          out.push(
            `<path ${passive} d="${coast}" fill="none" stroke="${color}" stroke-width="${f(width as number)}" stroke-linejoin="round"/>`,
          );
    const ice = tiles.filter(isIce);
    if (!ice.length) {
      out.push(...after);
      return;
    }
    const floes = config.smoothBorders
      ? paths.blob(ice)
      : ice
          .map((t) => {
            const [cx, cy] = center(t);
            const corners = tileCorners(t).map((corner, i) => {
              const [x, y] = project(corner),
                k = 0.8 + vary(t.x, t.y, i) * 0.1;
              return `${f(cx + (x - cx) * k)},${f(cy + (y - cy) * k)}`;
            });
            return `M${corners.join("L")}Z`;
          })
          .join("");
    out.push(
      `<path class="ice" ${passive} d="${floes}" fill="${theme.ice.fill}" stroke="${theme.ice.edge}" stroke-width="1.6" stroke-linejoin="round"><title>Ice</title></path>`,
      ...after,
    );
  }
  /** A rose and its rhumb lines, in the widest stretch of open sea. */
  function compass() {
    // Copies beyond the seam and the poles are not places to put it.
    const margin = surface?.pad ?? 0;
    const steps = new Map<string, number>();
    const at = new Map(tiles.map((t) => [place(t), t]));
    let edge = tiles.filter((t) => isLand(t) || isIce(t) || t.owner !== null);
    for (const t of edge) steps.set(place(t), 0);
    let best: Tile | undefined,
      reach = 0;
    for (let step = 1; edge.length; step++) {
      const next: Tile[] = [];
      for (const { x, y } of edge) {
        const odd = y & 1;
        for (const [nx, ny] of [
          [x - 1, y],
          [x + 1, y],
          [x - 1 + odd, y - 1],
          [x + odd, y - 1],
          [x - 1 + odd, y + 1],
          [x + odd, y + 1],
        ]) {
          const t = at.get(`${nx},${ny}`);
          if (!t || steps.has(place(t))) continue;
          steps.set(place(t), step);
          next.push(t);
          const room = Math.min(
            step,
            nx + 1 - margin,
            columns - margin - nx,
            ny + 1 - margin,
            rows - margin - ny,
          );
          if (room > reach) [best, reach] = [t, room];
        }
      }
      edge = next;
    }
    const r = Math.min(58, reach * HEX * 0.6);
    if (!best || r < 28) return;
    const [x, y] = center(best),
      color = config.borderColor;
    const point = (angle: number, length: number) =>
      `${f(x + Math.cos(angle) * length)},${f(y + Math.sin(angle) * length)}`;
    const inset = 13;
    let rays = "",
      rose = "";
    for (let i = 0; i < 32; i++) {
      const angle = (i * Math.PI) / 16,
        [c, s] = [Math.cos(angle), Math.sin(angle)];
      const limit = (d: number, from: number, size: number) =>
        Math.abs(d) < 1e-9
          ? Infinity
          : ((d > 0 ? size - inset : inset) - from) / d;
      rays += `M${point(angle, r * 1.08)}L${point(angle, Math.min(limit(c, x, sheet), limit(s, y, height)))}`;
    }
    for (const [turn, length] of [
      [Math.PI / 4, 0.62],
      [0, 0.98],
    ])
      for (let i = 0; i < 4; i++) {
        const angle = turn + (i * Math.PI) / 2;
        for (const side of [-1, 1])
          rose += `<path d="M${point(angle, r * length)}L${point(angle + (side * Math.PI) / 4, r * 0.15)}L${f(x)},${f(y)}Z" fill="${side < 0 ? config.oceanColor : color}"/>`;
      }
    out.push(
      `<g class="compass" ${passive}>${surface ? "" : `<path d="${rays}" stroke="${color}" stroke-opacity="0.13" stroke-width="0.7"/>`}<g opacity="0.72" stroke="${color}" stroke-width="0.8"><circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.7)}" fill="none"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.64)}" fill="none" stroke-width="0.5"/>${rose}<text x="${f(x)}" y="${f(y - r * 1.08)}" text-anchor="middle" font-size="13" style="fill:${color};stroke:none">N</text></g></g>`,
    );
  }

  // ---- Surfaces -----------------------------------------------------------
  function terrain(list: Tile[]) {
    for (const [type, set] of [...group(list, (t) => t.terrain)].sort(
      ([a], [b]) => (a < b ? -1 : 1),
    )) {
      const known =
        type in options.terrainColors || type in config.terrainColors;
      out.push(
        `<path data-terrain="${escapeXml(type)}" d="${paths.area(set)}" fill="${terrainColor(type)}" fill-rule="evenodd"><title>${escapeXml(type)}${known ? "" : " (unmapped terrain color)"}</title></path>`,
      );
    }
  }
  function claimedWaters() {
    if (!config.showOwnedWater) return;
    const { claim } = theme;
    for (const [, set] of group(
      tiles.filter((t) => !isLand(t) && t.owner !== null),
      (t) => String(t.owner),
    )) {
      const id = set[0].owner as number;
      out.push(
        `<path data-owner="${id}" data-surface="water" d="${paths.area(set)}" fill="${claimedWater(config, colors, id)}" fill-opacity="${claim.opacity}" fill-rule="evenodd"><title>Water owned by ${escapeXml(nameOf(id))}</title></path>`,
      );
      if (!claim.band) continue;
      // The coast already separates an empire's water from its own land.
      const band = (width: number, opacity: number) =>
        `<path d="${paths.band(set, width, (t) => t.owner === id)}" fill-opacity="${opacity}"/>`;
      out.push(
        `<g data-owner="${id}" data-surface="water-edge" ${passive} fill="${colors.line.get(id)}" fill-rule="evenodd">${claim.wash ? band(claim.band * 4, 0.14) + band(claim.band * 2.5, 0.2) : ""}${band(claim.band, 0.9)}</g>`,
      );
    }
  }
  function territories() {
    const hatch = `${prefix}-unowned`;
    if (config.showUnownedPattern)
      defs.push(
        `<pattern id="${hatch}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${config.unownedColor}"/><path d="M0,0V6" stroke="${theme.hatch}" stroke-width="1.3" opacity="0.6"/></pattern>`,
      );
    if (mode === "religion") {
      out.push(religionTerritories(world, paths.area));
      return;
    }
    // The globe colors this view with cultureCss, which refers to it.
    if (mode === "culture" && surface) defs.push(CULTURE_PATTERN);
    for (const [, set] of [...group(land, (t) => String(t.owner))].sort(
      ([, [a]], [, [b]]) => (a.owner ?? -1) - (b.owner ?? -1),
    )) {
      const id = set[0].owner as number | null;
      const civ = id === null ? null : civs.get(id);
      const allied = config.shadeAlliedCityStates && isAlly(civ);
      const area = paths.area(set);
      const fill =
        id === null && config.showUnownedPattern
          ? `url(#${hatch})`
          : landColor(id);
      out.push(
        `<path data-owner="${id ?? "unowned"}" data-surface="land" d="${area}" fill="${fill}" fill-rule="evenodd"><title>${escapeXml(nameOf(id) + (allied ? ` — allied with ${nameOf(civ!.ally)}` : ""))}</title></path>`,
      );
      if (allied && theme.allied.stripes) {
        defs.push(
          `<pattern id="${prefix}-ally-${id}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M2.2,0V9" stroke="${landColor(civ!.ally)}" stroke-width="3" opacity="0.38"/></pattern>`,
        );
        out.push(
          `<path data-owner="${id}" data-surface="stripes" ${passive} d="${area}" fill="url(#${prefix}-ally-${id})" fill-rule="evenodd"/>`,
        );
      }
    }
  }
  /** Color along the inside of each border. */
  function ribbons() {
    if (physical || measured) return;
    for (const [, set] of group(
      land.filter((t) => t.owner !== null),
      (t) => String(t.owner),
    )) {
      const id = set[0].owner as number;
      const band = (width: number, opacity: number) =>
        `<path d="${paths.band(set, width, (t) => isLand(t) && t.owner === id)}" fill-opacity="${f(opacity)}"/>`;
      const ribbon = theme.ribbon;
      let bands = "";
      if (ribbon) {
        const { width: w, opacity: o, look } = ribbon;
        bands =
          look === "wash"
            ? band(w * 1.7, o * 0.22) + band(w, o * 0.42) + band(w * 0.48, o)
            : look === "glow"
              ? band(w * 2.5, 0.12) + band(w * 1.5, 0.2) + band(w * 0.62, o)
              : band(w * 2, o * 0.55) + band(w, o * 0.6);
      }
      if (bands)
        out.push(
          `<g data-owner="${id}" data-surface="ribbon" ${passive} fill="${colors.line.get(id)}" fill-rule="evenodd">${bands}</g>`,
        );
    }
  }
  function hexGrid() {
    if (!config.showHexGrid) return;
    const seen = new Set<string>();
    let d = "";
    for (const t of tiles) {
      const corners = tileCorners(t);
      corners.forEach((a, i) => {
        const b = corners[(i + 1) % 6];
        const key = [a.join(), b.join()].sort().join("|");
        if (seen.has(key)) return;
        seen.add(key);
        d += flowingLine([project(a), project(b)]);
      });
    }
    out.push(
      `<path class="hex-grid" ${passive} d="${d}" fill="none" stroke="${theme.grid.color}" stroke-opacity="${theme.grid.opacity}" stroke-width="0.6"/>`,
    );
  }
  function borders() {
    const edges: [string, Point, Point][] = compat.unwrap(
      boundary_edges(
        compat.wrapJson({
          game: { width: columns, wrapX },
          tiles: tiles.map(({ x, y, landWater, owner }) => ({
            x,
            y,
            landWater,
            owner,
          })),
        }),
      ),
    );
    const landEdges = new Set<string>();
    const key = (a: Point, b: Point) => [a.join(), b.join()].sort().join("|");
    for (const t of land)
      tileCorners(t).forEach((a, i, all) =>
        landEdges.add(key(a, all[(i + 1) % 6])),
      );
    const pick = (kind: string): Edge[] =>
      edges
        .filter(([k, a, b]) => k === kind && landEdges.has(key(a, b)))
        .map(([, a, b]) => [a, b]);
    const stroke = (name: string, d: string, color: string, width: number) =>
      d &&
      out.push(
        `<path class="${name}" ${passive} d="${d}" fill="none" stroke="${color}" stroke-width="${f(width)}" stroke-linejoin="round" stroke-linecap="round"${name === "border" && theme.borderDash ? ` stroke-dasharray="${theme.borderDash}"` : ""}/>`,
      );
    if (!physical)
      stroke(
        "border",
        paths.lines(pick("border")),
        config.borderColor,
        config.borderWidth,
      );
    stroke(
      "coast",
      paths.lines(pick("coast")),
      theme.coast?.color ?? config.borderColor,
      theme.coast?.width ?? config.borderWidth * 1.3,
    );
    if (theme.ribbon || physical || measured) return;
    // Without a ribbon, very pale land would fade into a pale sea.
    for (const [, set] of group(land, (t) => String(t.owner))) {
      const { owner } = set[0],
        fill = landColor(owner);
      if (owner === null || colorDistance(fill, config.oceanColor) > 0.04)
        continue;
      out.push(
        `<path data-owner="${owner}" data-surface="outline" ${passive} d="${paths.area(set)}" fill="none" stroke="${shade(fill, isDark(fill) ? 0.2 : -0.25)}"/>`,
      );
    }
  }

  // ---- Rivers and roads ---------------------------------------------------
  function rivers() {
    if (!config.showRivers) return;
    const edges: Edge[] = [];
    for (const t of tiles)
      for (const name of t.riverEdges ?? []) {
        const corners = tileCorners(t),
          i = { E: 1, SE: 2, SW: 3 }[name as "E" | "SE" | "SW"];
        const [a, b] = [corners[i], corners[i + 1]];
        edges.push([a, b]);
        const nx = t.x + { E: 1, SE: t.y & 1, SW: (t.y & 1) - 1 }[name as "E"];
        if (!wrapX || (nx >= 0 && nx < columns) || (name !== "E" && !t.y))
          continue;
        // A river along the seam shows on both sides of the cut.
        const shift = nx < 0 ? 2 * columns : -2 * columns;
        edges.push([
          [a[0] + shift, a[1]],
          [b[0] + shift, b[1]],
        ]);
      }
    if (!edges.length) return;
    const d = joinEdges(edges)
      .map((line) => flowingLine(line.map(project)))
      .join("");
    out.push(
      `<g class="river" ${passive} fill="none" stroke-linecap="round" stroke-linejoin="round">${theme.riverCase ? `<path d="${d}" stroke="${theme.riverCase}" stroke-opacity="0.4" stroke-width="${f(config.riverWidth + 1.8)}"/>` : ""}<path d="${d}" stroke="${config.riverColor}" stroke-width="${config.riverWidth}"${theme.riverOpacity ? ` stroke-opacity="${theme.riverOpacity}"` : ""}/></g>`,
    );
  }
  function roads() {
    if (!config.showRoads) return;
    for (const [, set] of group(
      surface?.routes ?? drawnRoutes(world),
      (s) => `${s.pillaged}:${s.kind}`,
    )) {
      const { kind, pillaged } = set[0];
      const rail = kind === "railroad",
        width = config.roadWidth * (rail ? 1.5 : 1);
      const d = joinEdges(set.map((s): Edge => [s.start, s.end]))
        .map((line) => flowingLine(line.map(project)))
        .join("");
      const dash = pillaged ? "3 3" : rail ? "1.5 2.6" : theme.roadDash;
      out.push(
        `<g class="route ${kind}" data-pillaged="${pillaged}" fill="none" stroke-linecap="${dash ? "butt" : "round"}" stroke-linejoin="round"><title>${pillaged ? `Pillaged ${kind}` : kind[0].toUpperCase() + kind.slice(1)}</title>${theme.roadCase ? `<path d="${d}" stroke="${theme.roadCase}" stroke-opacity="0.8" stroke-width="${f(width + 2.2)}"/>` : ""}<path d="${d}" stroke="${pillaged ? theme.pillaged : rail ? config.railroadColor : config.roadColor}" stroke-width="${f(width)}"${dash ? ` stroke-dasharray="${dash}"` : ""}/></g>`,
      );
    }
  }

  // ---- Relief -------------------------------------------------------------
  /** A tone of the ground itself: darker on light land, lighter on dark. */
  const tone = (t: Tile, step: number) =>
    shade(ground(t), isDark(ground(t)) ? step * 0.9 : -step, 1.05);
  const engraved = theme.relief === "engraved";
  /** The terrain view is about relief, so it shows all of it in any style. */
  const showMountains = physical || config.showMountains,
    showForests = physical || config.showForests;
  function lowRelief() {
    const marks: string[] = [];
    for (const t of land) {
      if (cityTiles.has(place(t)) || t.naturalWonder || measured) continue;
      if (t.elevation === "mountain") continue;
      const hills = t.elevation === "hills",
        wooded = /^FEATURE_(FOREST|JUNGLE)$/.test(t.feature ?? "");
      const [x, y] = center(t);
      if (hills && showMountains) marks.push(hill(t, x, y + (wooded ? 6 : 3)));
      if (wooded && showForests) marks.push(trees(t, x, y - (hills ? 2 : 0)));
      if (physical) marks.push(wetland(t, x, y));
    }
    if (marks.length)
      out.push(`<g class="relief" ${passive}>${marks.join("")}</g>`);
  }
  function hill(t: Tile, x: number, y: number) {
    x += (vary(t.x, t.y, 3) - 0.5) * 3;
    if (engraved)
      return `<path d="M${f(x - 7)},${f(y)}q3,-6 6.5,-0.5M${f(x + 0.5)},${f(y + 0.6)}q3,-5 6,-0.2M${f(x + 3.4)},${f(y - 2.6)}l1.6,2M${f(x - 3.4)},${f(y - 3)}l2,2.4" fill="none" stroke="${theme.dark}" stroke-opacity="${physical ? 0.42 : 0.3}" stroke-width="0.8" stroke-linecap="round"/>`;
    const rise = `M${f(x - 8)},${f(y)}q3.8,-7.2 7.8,0M${f(x - 0.5)},${f(y + 1)}q3.4,-6 7,0`;
    return `<path d="${rise}" fill="${tone(t, 0.13)}" fill-opacity="${physical ? 0.62 : 0.4}" stroke="${tone(t, 0.24)}" stroke-opacity="${physical ? 0.55 : 0.32}" stroke-width="0.7"/>`;
  }
  function trees(t: Tile, x: number, y: number) {
    const jungle = t.feature === "FEATURE_JUNGLE",
      below = ground(t);
    const spots = [
      [-6, -1],
      [0, -4],
      [6, -1.5],
      [-2.5, 2.5],
      [3.5, 3],
    ].slice(0, t.elevation === "hills" ? 3 : 5);
    let d = "";
    spots.forEach(([dx, dy], i) => {
      const s = 0.9 + vary(t.x, t.y, i + 9) * 0.25,
        cx = x + dx + (vary(t.x, t.y, i) - 0.5) * 2,
        cy = y + dy + (vary(t.y, t.x, i) - 0.5) * 1.6;
      const w = (jungle ? 2.6 : 2.2) * s;
      d += jungle
        ? `M${f(cx - w)},${f(cy)}a${f(w)},${f(w)} 0 1 1 ${f(2 * w)},0Z`
        : `M${f(cx - w)},${f(cy + 0.4)}L${f(cx)},${f(cy - 5.6 * s)}L${f(cx + w)},${f(cy + 0.4)}Z`;
      if (engraved) d += `M${f(cx)},${f(cy)}v1.8`;
    });
    const leaf = mixColor(
      below,
      theme.leaf,
      engraved ? 0.28 : physical ? 0.72 : 0.62,
    );
    return engraved
      ? `<path d="${d}" fill="${leaf}" stroke="${theme.dark}" stroke-opacity="0.55" stroke-width="0.7" stroke-linejoin="round"/>`
      : `<path d="${d}" fill="${leaf}" stroke="${shade(leaf, isDark(below) ? 0.08 : -0.12)}" stroke-width="0.45" stroke-linejoin="round"/>`;
  }
  function wetland(t: Tile, x: number, y: number) {
    const green = (amount: number) =>
      mixColor(ground(t), isDark(ground(t)) ? "#7cc0a4" : "#2a6c5c", amount);
    const mark = (d: string) =>
      `<path class="terrain-feature" d="${d}" fill="none" stroke="${green(0.6)}" stroke-linecap="round"/>`;
    if (t.feature === "FEATURE_MARSH")
      return mark(
        `M${f(x - 6)},${f(y + 2)}h5m2,0h5m-9,-4h6m-6.5,4v-3m7,3v-3m-3.5,-1v-3`,
      );
    if (t.feature === "FEATURE_FLOOD_PLAINS")
      return mark(
        `M${f(x - 6)},${f(y - 1)}q3,-2.4 6,0t6,0M${f(x - 4)},${f(y + 3)}q2.5,-2.2 5,0t5,0`,
      );
    if (t.feature === "FEATURE_OASIS")
      return `<ellipse class="terrain-feature" cx="${f(x)}" cy="${f(y + 1)}" rx="4.6" ry="2.8" fill="${mixColor(config.riverColor, "#4f9bb8", 0.6)}" stroke="${green(0.7)}" stroke-width="1.2"/>`;
    return "";
  }
  function mountains() {
    if (!showMountains) return;
    for (const t of land) {
      if (t.elevation !== "mountain" || cityTiles.has(place(t))) continue;
      const [x, y] = center(t),
        size = config.mountainSize / 14.3,
        side = vary(t.x, t.y, 1) > 0.5 ? size : -size;
      const line = (points: number[][]) =>
        "M" +
        points
          .map(([dx, dy]) => `${f(x + dx * side)},${f(y + 2 + dy * size)}`)
          .join("L");
      const below = ground(t);
      let peak: string;
      if (engraved) {
        const crest = [
          [0.6, -9.6],
          [3.8, -3.4],
          [5.4, -2.2],
          [10.6, 6],
        ];
        const shoulder = [
          [-11, 6],
          [-7.2, -1],
          [-5.6, -2.6],
          [-3.6, 1],
        ];
        const cleft = [
          [0.6, -9.6],
          [-0.6, -4],
          [1.6, -0.6],
        ];
        const pen = `fill="none" stroke="${theme.dark}" stroke-linecap="round" stroke-linejoin="round"`;
        peak =
          `<path d="${line([...shoulder, ...crest])}Z" fill="${mixColor(below, theme.snow, 0.45)}"/>` +
          `<path d="${line([...cleft, [0.4, 6], ...crest.slice(1).reverse()])}Z" fill="${theme.dark}" fill-opacity="0.13"/>` +
          `<path d="${line(shoulder)}${line([[-6, 6], ...crest])}${line([...cleft, [0.4, 4]])}" ${pen} stroke-width="0.95"/>` +
          `<path d="${[
            [
              [2.6, -4],
              [4, 0],
            ],
            [
              [3, -0.4],
              [4.6, 5],
            ],
            [
              [5, -0.6],
              [7.4, 5.2],
            ],
            [
              [-5.4, -0.6],
              [-4.6, 2],
            ],
          ]
            .map(line)
            .join("")}" ${pen} stroke-width="0.6"/>`;
      } else {
        const rock = mixColor(theme.rock, below, 0.4),
          lit = shade(rock, 0.1, 0.8),
          dim = shade(rock, -0.13);
        const face = (points: number[][], color: string) =>
          `<path d="${line(points)}Z" fill="${color}"/>`;
        peak =
          face(
            [
              [-11, 6],
              [-5.6, -3.4],
              [1, 6],
            ],
            rock,
          ) +
          face(
            [
              [-5.6, -3.4],
              [-4.4, 1.6],
              [-5.2, 6],
              [1, 6],
            ],
            dim,
          ) +
          face(
            [
              [-7, 6],
              [1, -10],
              [10.6, 6],
            ],
            lit,
          ) +
          face(
            [
              [1, -10],
              [2.4, -4],
              [1, -0.6],
              [3, 6],
              [10.6, 6],
            ],
            dim,
          ) +
          face(
            [
              [1, -10],
              [-2, -4],
              [-0.4, -5],
              [0.6, -3.2],
              [2.1, -5],
              [4.4, -4.2],
            ],
            theme.snow,
          ) +
          `<path d="${line([
            [-11, 6],
            [-5.6, -3.4],
            [-4.4, -1.4],
            [1, -10],
            [10.6, 6],
          ])}Z" fill="none" stroke="${shade(dim, -0.16)}" stroke-opacity="0.8" stroke-width="0.7" stroke-linejoin="round"/>`;
      }
      out.push(
        `<g class="mountain" data-x="${t.x}" data-y="${t.y}"><title>Mountain</title>${peak}</g>`,
      );
    }
  }

  // ---- Labels and markers -------------------------------------------------
  /** Space that later labels must leave free. */
  const occupied: Box[] = [[0, 0, sheet, top - 14]];
  const overlaps = (a: Box, b: Box) =>
    a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const cities = !config.showCities
    ? []
    : [...world.cities].sort(
        (a, b) =>
          Number(b.capital === true) - Number(a.capital === true) ||
          (b.population ?? 0) - (a.population ?? 0) ||
          a.y - b.y ||
          a.x - b.x ||
          (a.name < b.name ? -1 : 1),
      );
  const isCapital = (c: City) => c.capital === true && config.showCapitals;
  const tokens = [...group<ArmyStack>(armies, place).values()].flatMap(
    (stack) =>
      stack.map((army, i) => {
        const [x, y] = center(army),
          size = config.armyMarkerSize;
        return {
          ...army,
          cx: x + (i - (stack.length - 1) / 2) * size * 2,
          cy: y + (config.showCities && cityTiles.has(place(army)) ? 13 : 0),
        };
      }),
  );
  function reserveMarkers() {
    const reserve = (x: number, y: number, r: number) =>
      occupied.push([x - r, y - r, x + r, y + r]);
    for (const c of cities)
      reserve(...(center(c) as [number, number]), isCapital(c) ? 9 : 5);
    for (const { cx, cy } of tokens) reserve(cx, cy, config.armyMarkerSize + 1);
  }
  /** Each name takes the roomiest row of its largest landmass, and fills it. */
  function empireNames() {
    if (physical || !config.showCivilizationNames) return;
    const spacing = theme.spacing;
    const smallest = config.countryFontSize * 0.8,
      largest = config.countryFontSize * 1.7;
    const placed: Box[] = [];
    const empires = [
      ...group(
        land.filter(
          (t) => t.owner !== null && civs.get(t.owner)?.kind !== "city-state",
        ),
        (t) => String(t.owner),
      ).values(),
    ].sort((a, b) => b.length - a.length || a[0].owner - b[0].owner);
    for (const empire of empires) {
      const id = empire[0].owner as number,
        name = nameOf(id);
      const mainland: Point[] = compat
        .unwrap(
          largest_component(
            compat.wrapJson(empire.map(({ x, y }) => ({ x, y }))),
            columns,
            wrapX,
          ),
        )
        .map((t: { x: number; y: number }) => [t.x, t.y]);
      const middle =
        mainland.reduce((sum, [, y]) => sum + y, 0) / mainland.length;
      const unit = textWidth(name, 1, spacing);
      let best: { x: number; y: number; size: number; box: Box } | null = null,
        bestScore = -Infinity;
      for (const [, row] of group(mainland, ([, y]) => String(y))) {
        const y = row[0][1],
          xs = row.map(([x]) => x).sort((a, b) => a - b);
        for (let start = 0, i = 1; i <= xs.length; i++) {
          if (i < xs.length && xs[i] === xs[i - 1] + 1) continue;
          const run = (i - start) * HEX,
            [left, base] = center({ x: xs[start], y }),
            cx = left + run / 2 - HEX / 2;
          start = i;
          for (const fit of [0.92, 0.78, 0.64]) {
            const size = Math.max(
              smallest,
              Math.min(largest, (run * fit) / unit),
            );
            const w = unit * size;
            for (const dy of [0, -12, 12])
              for (const dx of [0, -28, 28, -56, 56]) {
                const box: Box = [
                  cx + dx - w / 2 - 5,
                  base + dy - size * 0.75,
                  cx + dx + w / 2 + 5,
                  base + dy + size * 0.25,
                ];
                if (box[0] < 0 || box[2] > sheet) continue;
                if (placed.some((other) => overlaps(box, other))) continue;
                const score =
                  size * 9 -
                  occupied.filter((other) => overlaps(box, other)).length * 70 -
                  (Math.max(0, w - run) + Math.abs(dx) * 0.6) * 0.9 -
                  Math.abs(y - middle) * 7 -
                  Math.abs(dy) * 0.4;
                if (score <= bestScore) continue;
                bestScore = score;
                best = { x: cx + dx, y: base + dy, size, box };
              }
          }
        }
      }
      if (!best) continue;
      placed.push(best.box);
      const { x, y, size } = best;
      const { color, halo } = empireInk(
        theme,
        landColor(id),
        colors.line.get(id)!,
        measured,
      );
      out.push(
        `<text class="country"${interactive ? ` data-owner="${id}"` : ""} x="${f(x + (spacing * size) / 2)}" y="${f(y)}" text-anchor="middle" font-size="${f(size)}" letter-spacing="${f(spacing * size)}" style="fill:${color};stroke:${halo};stroke-width:${f(size * 0.17)}px">${escapeXml(name)}</text>`,
      );
    }
    occupied.push(...placed);
  }
  const cityData = (c: City) =>
    interactive
      ? ` data-city-id="${escapeXml(c.id)}" data-owner="${c.owner}" data-x="${c.x}" data-y="${c.y}"`
      : "";
  function capitalMark(x: number, y: number, state: boolean, land: string) {
    const r = config.capitalSize * (state ? 0.57 : 0.75),
      own = ink(land).color,
      plain = theme.city === "ink";
    if (state)
      return `<path class="city-state-capital" d="${diamond(x, y, r)}" fill="${plain ? land : theme.city}" stroke="${plain ? own : theme.dark}" stroke-width="1.5" stroke-linejoin="round"/><path d="${diamond(x, y, r * 0.46)}" fill="${config.cityStateLabelColor}"/>`;
    return plain
      ? `<circle class="empire-capital" cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.85)}" fill="${own}"/><polygon points="${starPoints(x, y + 0.2, r * 0.58)}" fill="${land}"/>`
      : `<circle class="empire-capital" cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${theme.city}" stroke="${theme.dark}" stroke-width="1.5"/><polygon points="${starPoints(x, y + 0.3, r * 0.73)}" fill="${theme.star}" stroke="${theme.dark}" stroke-width="0.6" stroke-linejoin="round"/>`;
  }
  function cityMarks() {
    for (const c of cities) {
      const [x, y] = center(c),
        state = isState(c.owner),
        capital = isCapital(c),
        below = physical ? ground(tileAt(c)) : landColor(c.owner);
      if (theme.lights)
        out.push(
          `<circle ${passive} cx="${f(x)}" cy="${f(y)}" r="${capital && !state ? 15 : 9}" fill="url(#${prefix}-lights)"/>`,
        );
      if (mode === "religion")
        out.push(religionMarker(world, c, x, y, cityData(c)));
      else if (capital)
        out.push(
          `<g class="capital-marker"${cityData(c) || ` data-x="${c.x}" data-y="${c.y}"`} data-kind="${state ? "city-state" : "empire"}"><title>${escapeXml(c.name)} — current ${state ? "city-state " : ""}capital</title>${capitalMark(x, y, state, below)}</g>`,
        );
      else {
        const plain = theme.city === "ink";
        out.push(
          `<circle class="city-marker"${cityData(c)} cx="${f(x)}" cy="${f(y)}" r="${f(2.7 + Math.min(1.5, (c.population ?? 4) / 12))}" fill="${plain ? ink(below).color : theme.city}" stroke="${plain ? "none" : theme.dark}" stroke-width="1.5"><title>${escapeXml(c.name)}</title></circle>`,
        );
      }
    }
  }
  const byPlace = new Map(tiles.map((t) => [place(t), t]));
  const tileAt = (at: { x: number; y: number }) => byPlace.get(place(at))!;
  function cityLabels() {
    const size = config.cityFontSize;
    for (const c of cities) {
      const [x, y] = center(c),
        state = isState(c.owner),
        capital = isCapital(c);
      const text = ink(physical ? ground(tileAt(c)) : landColor(c.owner));
      const w = textWidth(c.name, size),
        gap = capital ? config.capitalSize * 0.75 + 3.5 : 7.5;
      const beside = size * 0.36;
      for (const [dx, dy, anchor] of [
        [gap, beside, "start"],
        [-gap, beside, "end"],
        [0, -gap - 1.5, "middle"],
        [0, gap + size - 1, "middle"],
        [gap - 2, -7, "start"],
        [gap - 2, 13, "start"],
        [2 - gap, -7, "end"],
        [2 - gap, 13, "end"],
      ] as [number, number, string][]) {
        const left =
          x + dx - (anchor === "end" ? w : anchor === "middle" ? w / 2 : 0);
        const box: Box = [
          left - 1,
          y + dy - size * 0.85,
          left + w + 1,
          y + dy + 2.4,
        ];
        if (box[0] < 0 || box[2] > sheet || box[3] > height) continue;
        if (occupied.some((other) => overlaps(box, other))) continue;
        occupied.push(box);
        out.push(
          `<text${cityData(c)} class="${state ? "city-state-label" : "city-label"}" x="${f(x + dx)}" y="${f(y + dy)}" text-anchor="${anchor}" font-size="${size}"${capital && !state ? ' font-weight="700"' : ""}${state ? ' font-style="italic"' : ""} style="fill:${text.color};stroke:${text.halo}">${escapeXml(c.name)}</text>`,
        );
        break;
      }
    }
  }
  function wonders() {
    if (!config.showNaturalWonders) return;
    const found = tiles.filter((t) => t.naturalWonder);
    const labeled = naturalWonderLabelTiles(found, columns, wrapX);
    for (const t of found) {
      const [x, y] = center(t),
        { type, name = type } = t.naturalWonder!,
        size = 8.5,
        w = textWidth(name, size);
      const text = ink(physical || !isLand(t) ? ground(t) : landColor(t.owner));
      let label = "";
      if (labeled.has(place(t))) {
        // Below, else above; with neither free it still needs its name.
        const box = (dy: number): Box => [
          x - w / 2,
          y + dy - size * 0.8,
          x + w / 2,
          y + dy + 2,
        ];
        const dy =
          [16.5, -10].find(
            (dy) => !occupied.some((other) => overlaps(box(dy), other)),
          ) ?? 16.5;
        occupied.push(box(dy));
        label = `<text class="natural-wonder-label" x="${f(x)}" y="${f(y + dy)}" text-anchor="middle" font-size="${size}" font-style="italic" style="fill:${text.color};stroke:${text.halo}">${escapeXml(name)}</text>`;
      }
      out.push(
        `<g class="natural-wonder-marker" data-natural-wonder="${escapeXml(type)}" data-x="${t.x}" data-y="${t.y}"${interactive ? ` role="button" tabindex="0" aria-label="${escapeXml(name)}, natural wonder"` : ""}><title>${escapeXml(name)} · Natural wonder</title><polygon points="${starPoints(x, y, 7, 4, 0.37)}" fill="${text.color}" stroke="${text.halo}" stroke-width="1.4" style="paint-order:stroke"/>${label}</g>`,
      );
    }
  }
  const detailed = config.armyIcons === "detailed";
  function symbolOf(units: Record<string, any>[]) {
    const domains = [...new Set(units.map((u) => u.domain))],
      domain = domains.length === 1 ? domains[0] : "mixed";
    let [icon, symbol] = army_symbol(domain);
    if (detailed) {
      const roles = [
        ...new Set(units.map((u) => military_role(compat.wrapJson(u)))),
      ];
      icon = roles.length === 1 ? roles[0] : "generic";
      symbol =
        detailed_symbol(icon) ??
        army_symbol(roles.length === 1 ? domain : null)[1];
    }
    return { domain, icon, symbol };
  }
  function token(
    x: number,
    y: number,
    r: number,
    fill: string,
    symbol: string,
  ) {
    const light =
      contrast("#ffffff", fill) * 1.15 >= contrast(theme.dark, fill);
    const [rim, ring] = light
      ? ["#ffffff", theme.dark]
      : [theme.dark, theme.pale];
    return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${ring}" fill-opacity="0.9"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.87)}" fill="${fill}" stroke="${rim}" stroke-width="1.1"/><g class="army-symbol" transform="translate(${f(x)} ${f(y)}) scale(${f(r / 13)})" fill="none" stroke="${rim}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${symbol}</g>`;
  }
  function armyTokens() {
    for (const { owner, x, y, units, cx, cy } of [...tokens].sort(
      (a, b) => a.cy - b.cy || a.cx - b.cx,
    )) {
      const { domain, icon, symbol } = symbolOf(units);
      const r = config.armyMarkerSize * 0.96,
        [bx, by] = [cx + r * 0.73, cy + r * 0.68];
      const names = units.map((u) => u.name ?? u.type).sort();
      const digits = Math.min(r * 0.7, (r * 1.1) / String(units.length).length);
      const count =
        units.length > 1
          ? `<g class="army-stack-count"><circle cx="${f(bx)}" cy="${f(by)}" r="${f(r / 2)}" fill="${theme.pale}" stroke="${theme.dark}" stroke-width="0.8"/><text x="${f(bx)}" y="${f(by + digits * 0.36)}" text-anchor="middle" font-size="${f(digits)}" font-weight="700" style="fill:${theme.dark};stroke:none">${units.length}</text></g>`
          : "";
      out.push(
        `<g class="army-marker" data-owner="${owner}" data-x="${x}" data-y="${y}" data-count="${units.length}" data-domain="${escapeXml(domain)}" data-icon="${icon}"><title>${escapeXml(`${nameOf(owner)}: ${units.length} military unit(s) at (${x},${y}) — ${names.join(", ")}`)}</title>${token(cx, cy, r, colors.line.get(owner)!, symbol)}${count}</g>`,
      );
    }
  }

  // ---- Paper, heading and key ---------------------------------------------
  function paper() {
    if (!theme.paper) return;
    const { fiber, edge, frame } = theme.paper;
    let fibers = "";
    for (let i = 0; i < 90; i++) {
      const angle = vary(i, 3, 7) * 2 * Math.PI,
        length = 1 + vary(i, 4, 7) * 7;
      fibers += `M${f(vary(i, 1, 7) * 240)},${f(vary(i, 2, 7) * 240)}l${f(Math.cos(angle) * length)},${f(Math.sin(angle) * length)}`;
    }
    defs.push(
      `<pattern id="${prefix}-paper" width="240" height="240" patternUnits="userSpaceOnUse"><path d="${fibers}" stroke="${fiber}" stroke-width="0.7" stroke-linecap="round" opacity="0.13"/></pattern>`,
      `<radialGradient id="${prefix}-age" cx="50%" cy="50%" r="72%"><stop offset="0.55" stop-color="${edge}" stop-opacity="0"/><stop offset="1" stop-color="${edge}" stop-opacity="0.42"/></radialGradient>`,
    );
    const size = `width="${f(sheet)}" height="${f(height)}"`;
    if (surface) {
      out.push(`<rect ${size} fill="url(#${prefix}-paper)"/>`);
      return;
    }
    // Alternating scale bars, cut to a whole number on each side.
    const bars = (length: number) => 2 * Math.round(length / 56);
    const across = bars(sheet),
      down = bars(height);
    let scale = "";
    for (let i = 1; i < across; i += 2)
      for (const y of [10, height - 10])
        scale += `M${f(12 + ((sheet - 24) * i) / across)},${f(y)}h${f((sheet - 24) / across)}`;
    for (let i = 1; i < down; i += 2)
      for (const x of [10, sheet - 10])
        scale += `M${f(x)},${f(12 + ((height - 24) * i) / down)}v${f((height - 24) / down)}`;
    out.push(
      `<g class="paper" ${passive}><rect ${size} fill="url(#${prefix}-paper)"/><rect ${size} fill="url(#${prefix}-age)"/><g fill="none" stroke="${frame}"><rect x="7" y="7" width="${f(sheet - 14)}" height="${f(height - 14)}" stroke-width="1.2"/><rect x="13" y="13" width="${f(sheet - 26)}" height="${f(height - 26)}" stroke-width="0.8"/><path d="${scale}" stroke-width="5"/></g></g>`,
    );
  }
  interface KeyItem {
    label: string;
    width: number;
    draw(x: number, y: number): string;
    /** Shown only while the map layer with this class is on. */
    layer?: string;
  }
  function keyItems(): KeyItem[] {
    const swatch = (
      label: string,
      fill: string,
      edge = mixColor(config.unownedColor, theme.dark, 0.4),
    ): KeyItem => ({
      label,
      width: 15,
      draw: (x, y) =>
        `<rect x="${f(x + 0.5)}" y="${f(y - 5)}" width="14" height="10" rx="1.5" fill="${fill}" stroke="${edge}"/>`,
    });
    const mark = (
      label: string,
      width: number,
      draw: KeyItem["draw"],
    ): KeyItem => ({ label, width, draw });
    const items: KeyItem[] = [];
    // First, so that hiding it with the roads leaves no gap in the key.
    if (config.showRoads && !faiths && tiles.some((t) => t.routePillaged))
      items.push({
        label: "Pillaged road",
        width: 18,
        layer: "route",
        draw: (x, y) =>
          `<path d="M${f(x)},${f(y)}h18" stroke="${theme.pillaged}" stroke-width="2" stroke-dasharray="3 3"/>`,
      });
    if (mode === "army") {
      const kinds = new Map<string, string>();
      for (const { units } of armies) {
        const { icon, symbol } = symbolOf(units);
        kinds.set(icon, symbol);
      }
      const labels: Record<string, string> = {
        ...compat.unwrap(ROLE_LABELS),
        ...(detailed ? {} : { land: "Land", naval: "Naval", air: "Air" }),
        generic: "Mixed",
      };
      for (const icon of Object.keys(labels))
        if (kinds.has(icon))
          items.push(
            mark(labels[icon], 17, (x, y) =>
              token(
                x + 8,
                y,
                8,
                mixColor(theme.dark, theme.pale, 0.25),
                kinds.get(icon)!,
              ),
            ),
          );
    }
    if (mode === "religion")
      return [
        mark(
          "City majority",
          13,
          (x, y) =>
            `<circle cx="${f(x + 6)}" cy="${f(y)}" r="5" fill="#b7b3a8" stroke="#292a28" stroke-width="1.5"/>`,
        ),
        mark(
          "Holy city",
          13,
          (x, y) =>
            `<path d="${diamond(x + 6, y, 5)}" fill="#b7b3a8" stroke="#fff8e8" stroke-width="1.6"/>`,
        ),
      ];
    const paperColor = config.unownedColor;
    if (cities.some((c) => isCapital(c) && !isState(c.owner)))
      items.push(
        mark("Capital", 17, (x, y) => capitalMark(x + 8, y, false, paperColor)),
      );
    if (cities.some((c) => isCapital(c) && isState(c.owner)))
      items.push(
        mark("City-state", 14, (x, y) =>
          capitalMark(x + 7, y, true, paperColor),
        ),
      );
    if (mode === "political") {
      const ally = world.civilizations.find(
        (c) =>
          config.shadeAlliedCityStates &&
          isAlly(c) &&
          land.some((t) => t.owner === c.id),
      );
      if (ally) {
        const own = landColor(ally.ally),
          lighter = landColor(ally.id);
        items.push(
          mark(
            "Allied city-state",
            22,
            (x, y) =>
              `<rect x="${f(x)}" y="${f(y - 5)}" width="11" height="10" fill="${own}"/><rect x="${f(x + 11)}" y="${f(y - 5)}" width="11" height="10" fill="${lighter}"/>`,
          ),
        );
      }
      const claimed = tiles.find((t) => !isLand(t) && t.owner !== null);
      if (claimed && config.showOwnedWater)
        items.push(
          swatch(
            "Claimed water",
            claimedWater(config, colors, claimed.owner),
            theme.claim.band ? colors.line.get(claimed.owner) : theme.pale,
          ),
        );
    }
    if (!physical && mode !== "culture" && land.some((t) => t.owner === null))
      items.push(
        swatch(
          "Unclaimed",
          config.showUnownedPattern
            ? `url(#${prefix}-unowned)`
            : config.unownedColor,
        ),
      );
    if (physical)
      for (const [type, label] of Object.entries({
        TERRAIN_GRASS: "Grassland",
        TERRAIN_PLAINS: "Plains",
        TERRAIN_DESERT: "Desert",
        TERRAIN_TUNDRA: "Tundra",
        TERRAIN_SNOW: "Snow",
      }))
        if (land.some((t) => t.terrain === type))
          items.push(swatch(label, terrainColor(type)));
    return items;
  }
  function heading() {
    const text = options.synthetic
      ? options.title
      : `Turn ${world.game.turn ?? "?"}`;
    const view = {
      political: "Political",
      physical: "Terrain",
      army: "Armies",
      religion: "Religion",
      culture: "Tourism influence",
    }[mode];
    const room = sheet - 2 * MARGIN,
      small = 10.5;
    const viewWidth = 10 + textWidth(view, 13);
    const size = Math.min(
      options.synthetic ? 16 : 21,
      (room - viewWidth) / (textWidth(text, 1) * 1.08),
    );
    const items = keyItems(),
      space = (item: KeyItem) => item.width + 5 + textWidth(item.label, small);
    const full = items.reduce((sum, item) => sum + space(item) + 16, -16);
    const inline =
      MARGIN * 2 + textWidth(text, size) * 1.08 + viewWidth + 24 + full <=
      sheet;
    const y = inline ? 41 : 28;
    let x = inline ? sheet - MARGIN - full : MARGIN,
      key = "";
    for (const item of items) {
      // A map too narrow for the whole key keeps the first entries.
      if (x + space(item) > sheet - MARGIN + 1) break;
      const base = inline ? 41 : 50;
      const entry =
        item.draw(x, base - 3.7) +
        `<text class="key-label" x="${f(x + item.width + 5)}" y="${base}" font-size="${small}">${item.label}</text>`;
      key += item.layer ? `<g class="${item.layer}">${entry}</g>` : entry;
      x += space(item) + 16;
    }
    out.push(
      `<g class="map-heading"><text x="${MARGIN}" y="${y}" font-size="${f(size)}" font-weight="700">${escapeXml(text)}<tspan class="key-label" dx="10" font-size="13" font-weight="400">${view}</tspan></text>${key}</g>`,
    );
    if (!faiths) return;
    for (const { id, name, text: label, color, x, y } of faiths.items)
      out.push(
        `<g class="religion-legend" data-religion-id="${id ?? "unknown"}"><title>${escapeXml(name)}</title><rect x="${MARGIN + x}" y="${57 + y}" width="9" height="9" fill="${color}" stroke="#292a28"/><text class="key-label" x="${MARGIN + x + 13}" y="${65 + y}" font-size="9">${escapeXml(label)}</text></g>`,
      );
    const under = 57 + faiths.height;
    out.push(
      `<g class="religion-heatmap-legend" data-x="${MARGIN}" data-y="${under}"><text class="key-label" x="${MARGIN}" y="${under + 9}" font-size="9">Overview: territory colors show assigned-city majority. Select a religion to see its follower share.</text></g>`,
    );
  }

  sea();
  if (physical) terrain(land);
  else {
    claimedWaters();
    territories();
  }
  hexGrid();
  if (!surface?.raised) lowRelief();
  ribbons();
  borders();
  rivers();
  roads();
  if (!surface?.raised) mountains();
  if (!surface) {
    reserveMarkers();
    empireNames();
    wonders();
    cityMarks();
    armyTokens();
    cityLabels();
  }
  paper();
  if (!surface) heading();
  if (theme.lights)
    defs.push(
      `<radialGradient id="${prefix}-lights"><stop offset="0" stop-color="${theme.lights}" stop-opacity="0.75"/><stop offset="0.4" stop-color="${theme.lights}" stop-opacity="0.22"/><stop offset="1" stop-color="${theme.lights}" stop-opacity="0"/></radialGradient>`,
    );
  const page = theme.halos && !theme.paper ? config.oceanColor : "none";
  return {
    width: sheet,
    height,
    colors,
    parts: [
      `<title>${escapeXml(options.title)}</title>`,
      `<style>text{font-family:${theme.title};fill:${theme.heading};stroke:${page};stroke-width:2.4px;stroke-linejoin:round;paint-order:stroke}.country{font-weight:700}.key-label{font-family:${theme.font}}.city-label,.city-state-label{font-family:${theme.font};font-weight:600}.natural-wonder-label{stroke-width:2px}</style>`,
      `<defs>${defs.join("")}</defs>`,
      ...out,
    ],
  };
}

/** Hexes drawn past every edge, so that lines and washes cross the seam. */
const PAD = 4;
export interface SurfaceDrawing {
  /** The SVG up to its closing tag. All that a stored drawing needs to keep. */
  art: string;
  /** The drawing with extra CSS, to hide layers or fade land. */
  svg(css: string): string;
  /** Size in SVG units; the aspect ratio is what matters. */
  width: number;
  height: number;
}
/** Completes a drawing, new or stored as JSON. */
export const surfaceDrawing = (
  stored: Pick<SurfaceDrawing, "art" | "width" | "height">,
): SurfaceDrawing => ({
  ...stored,
  svg: (css) => `${stored.art}<style>${css}</style></svg>`,
});
/**
 * The map without its labels, markers and margins, cropped to exactly one turn
 * of the globe. `columns` counts the hexes around the equator, which includes
 * open sea when the map does not wrap.
 */
export function drawSurface(
  world: World,
  config: Record<string, any>,
  options: {
    mode: MapMode;
    columns: number;
    raised: boolean;
    terrainColors: Record<string, string>;
  },
): SurfaceDrawing {
  const { columns, mode, raised } = options;
  const { width, height: rows } = world.game;
  const known = new Map(world.tiles.map((t) => [`${t.x},${t.y}`, t]));
  const sea = {
    landWater: "water",
    owner: null,
    terrain: "TERRAIN_OCEAN",
    elevation: "flat",
    feature: null,
  };
  const tiles: Tile[] = [];
  for (let y = -PAD; y < rows + PAD; y++)
    for (let x = -PAD; x < columns + PAD; x++) {
      const from = (x + columns) % columns;
      // Ice runs on under the polar caps.
      const tile =
        y < 0 || y >= rows
          ? { ...sea, feature: "FEATURE_ICE" }
          : from < width
            ? known.get(`${from},${y}`)!
            : sea;
      tiles.push({ ...tile, x: x + PAD, y: y + PAD });
    }
  const [dx, dy] = [2 * PAD, 3 * PAD];
  const map = drawMap(
    {
      ...world,
      game: {
        ...world.game,
        width: columns + 2 * PAD,
        height: rows + 2 * PAD,
        wrapX: false,
      },
      tiles,
      cities: world.cities.map((c) => ({ ...c, x: c.x + PAD, y: c.y + PAD })),
    },
    { ...config, showHexGrid: true, showRoads: true, showRivers: true },
    {
      mode,
      interactive: false,
      title: "",
      synthetic: false,
      armies: [],
      terrainColors: options.terrainColors,
      label: () => "",
      surface: {
        raised,
        pad: PAD,
        // Thinned on the real map, where clusters may span the seam.
        routes: drawnRoutes(world).map((route) => ({
          ...route,
          start: [route.start[0] + dx, route.start[1] + dy],
          end: [route.end[0] + dx, route.end[1] + dy],
        })),
      },
    },
  );
  const crop = {
    x: ((dx + 1) * HEX) / 2 + MARGIN,
    y: MARGIN + HEADER + (dy * RADIUS) / 2,
    width: columns * HEX,
    height: ((3 * rows + 1) * RADIUS) / 2,
  };
  const legend =
    mode === "religion"
      ? layoutReligionLegend(world, map.width - 2 * MARGIN).height + 20
      : 0;
  const box = [crop.x, crop.y + legend, crop.width, crop.height].map(f);
  return surfaceDrawing({
    width: crop.width,
    height: crop.height,
    art: `<svg xmlns="http://www.w3.org/2000/svg" width="${box[2]}" height="${box[3]}" viewBox="${box.join(" ")}">${map.parts.join("")}`,
  });
}
