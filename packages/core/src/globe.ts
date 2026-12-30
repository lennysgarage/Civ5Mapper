/**
 * Globe projection and tile presentation, independent of any 3D library.
 *
 * Hexes use the renderer's integer lattice (see VERTICES in render.ts): tile
 * (x, y) is centered at (2x + (y & 1), 3y), y runs north, and one lattice unit
 * is half a hex width across or a quarter hex height up.
 */
import * as compat from "./compat.js";
import {
  DEFAULT_STYLE,
  PALETTE,
  type Style,
  type Tile,
  type World,
} from "./index.js";
import { presentationColor } from "./presentation.js";
import { religionColor, territoryReligion } from "./religion.js";
import { TERRAIN_COLORS } from "./render.js";

export type Point = [number, number];
/** Clockwise from north; edge i joins corner i to corner i + 1. */
export const HEX_CORNERS: Point[] = [
  [0, 2],
  [1, 1],
  [1, -1],
  [0, -2],
  [-1, -1],
  [-1, 1],
];
/** Edge numbers by the direction they face. */
export const HEX_EDGES = { NE: 0, E: 1, SE: 2, SW: 3, W: 4, NW: 5 };
export const ICE_COLOR = "#eaf2f5";

export interface GlobeGrid {
  width: number;
  height: number;
  /** Hexes around the equator, including filler when the map does not wrap. */
  columns: number;
  wrapX: boolean;
  /** Latitude of the outermost corners; an ice cap covers the rest. */
  latitudeLimit: number;
  center(x: number, y: number): Point;
  /** Lattice point to [longitude, latitude] in radians. */
  project(lx: number, ly: number): Point;
  unproject(longitude: number, latitude: number): Point;
  /** Approximate hex circumradius, on a unit sphere, at a lattice row. */
  rowRadius(ly: number): number;
  /** The same at a latitude; slower, since it has to find the row. */
  hexRadius(latitude: number): number;
  /** Null over the polar caps. Filler columns return x >= width. */
  tileAt(longitude: number, latitude: number): Point | null;
  neighbor(x: number, y: number, edge: number): Point | null;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;
const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n));

/**
 * Wrap a world around a sphere. With evenness 0 the projection is Mercator, so
 * every hex stays regular and only its size changes with latitude. Evenness 1
 * gives every row the same height, which enlarges high latitudes at the cost of
 * flattened hexes near the equator.
 */
export function globeGrid(game: World["game"], evenness = 0): GlobeGrid {
  const { width, height } = game;
  const wrapX = Boolean(game.wrapX);
  // An unwrapped map must not touch itself, so open sea separates its edges.
  const columns = wrapX ? width : width + Math.max(2, Math.round(width / 12));
  const middle = (3 * (height - 1)) / 2;
  const halfHeight = middle + 2;
  const unit = Math.PI / (columns * Math.sqrt(3));
  const mercator = (m: number) => 2 * Math.atan(Math.exp(m)) - Math.PI / 2;
  const latitudeLimit = mercator(halfHeight * unit);
  const latitude = (ly: number) =>
    (1 - evenness) * mercator((ly - middle) * unit) +
    (evenness * latitudeLimit * (ly - middle)) / halfHeight;
  const center = (x: number, y: number): Point => [2 * x + (y & 1), 3 * y];
  function unproject(longitude: number, lat: number): Point {
    let low = middle - halfHeight,
      high = middle + halfHeight;
    // latitude() is monotonic, and bisection also covers blended projections.
    for (let i = 0; i < 40; i++) {
      const test = (low + high) / 2;
      if (latitude(test) < lat) low = test;
      else high = test;
    }
    return [
      mod(((longitude + Math.PI) * columns) / Math.PI, 2 * columns),
      (low + high) / 2,
    ];
  }
  function rowRadius(ly: number) {
    const across = 2 * unit * Math.cos(latitude(ly));
    return evenness
      ? Math.sqrt(across * (latitude(ly + 1) - latitude(ly - 1)))
      : across;
  }
  return {
    width,
    height,
    columns,
    wrapX,
    latitudeLimit,
    center,
    unproject,
    project: (lx, ly) => [(lx * Math.PI) / columns - Math.PI, latitude(ly)],
    rowRadius,
    hexRadius: (lat) =>
      rowRadius(
        evenness
          ? unproject(0, clamp(lat, -latitudeLimit, latitudeLimit))[1]
          : middle + Math.asinh(Math.tan(lat)) / unit,
      ),
    tileAt(longitude, lat) {
      if (Math.abs(lat) > latitudeLimit) return null;
      const [lx, ly] = unproject(longitude, lat);
      let best: Point | null = null,
        distance = Infinity;
      const row = Math.round(ly / 3);
      for (let y = row - 1; y <= row + 1; y++) {
        if (y < 0 || y >= height) continue;
        const x = Math.round((lx - (y & 1)) / 2);
        const [cx, cy] = center(x, y);
        // Lattice units are anisotropic: a unit across is sqrt(3) units up.
        const d = 3 * (lx - cx) ** 2 + (ly - cy) ** 2;
        if (d < distance) {
          distance = d;
          best = [mod(x, columns), y];
        }
      }
      // The zigzag between the outermost corners belongs to the ice cap.
      return distance <= 4.01 ? best : null;
    },
    neighbor(x, y, edge) {
      const odd = y & 1;
      const [dx, dy] = [
        [odd, 1],
        [1, 0],
        [odd, -1],
        [odd - 1, -1],
        [-1, 0],
        [odd - 1, 1],
      ][edge];
      const ny = y + dy;
      if (ny < 0 || ny >= height) return null;
      return [mod(x + dx, columns), ny];
    },
  };
}

export function mixColor(from: string, to: string, amount: number): string {
  return (
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(
          parseInt(from.slice(i, i + 2), 16) * (1 - amount) +
            parseInt(to.slice(i, i + 2), 16) * amount,
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

/** The flat renderer's civilization colors, including allied city-state shades. */
export function civilizationColors(world: World, style: Style) {
  const config = { ...DEFAULT_STYLE, ...style };
  const colors = new Map<number, string>();
  const civs = [...world.civilizations].sort((a, b) => a.id - b.id);
  civs.forEach((civ, i) =>
    colors.set(
      civ.id,
      presentationColor(
        config.colorOverrides[civ.id] ||
          civ.color ||
          PALETTE[i % PALETTE.length],
        config.theme,
      ),
    ),
  );
  if (config.shadeAlliedCityStates)
    for (const civ of civs) {
      if (
        civ.kind !== "city-state" ||
        civ.allianceKnown !== true ||
        !colors.has(civ.ally) ||
        config.colorOverrides[civ.id]
      )
        continue;
      colors.set(
        civ.id,
        mixColor(colors.get(civ.ally)!, "#ffffff", config.allyShade),
      );
    }
  return colors;
}

export type GlobeMode = "political" | "physical" | "army" | "religion";

/** Surface color of each tile, following the flat map's rules for the mode. */
export function tilePainter(world: World, style: Style, mode: GlobeMode) {
  const config = { ...DEFAULT_STYLE, ...style };
  const colors = civilizationColors(world, style);
  const terrain: Record<string, string> = {
    ...compat.unwrap(TERRAIN_COLORS),
    TERRAIN_OCEAN: config.oceanColor,
    TERRAIN_COAST: config.ownedWaterColor,
    ...config.terrainColors,
  };
  // A hint of shallow water keeps coastlines readable; claims stay brighter.
  const shelf = mixColor(config.oceanColor, config.ownedWaterColor, 0.2);
  return (tile: Tile): string => {
    if (tile.feature === "FEATURE_ICE") return ICE_COLOR;
    if (mode === "physical")
      return terrain[tile.terrain] ?? config.unknownTerrainColor;
    if (tile.landWater === "water") {
      if (tile.owner !== null && config.showOwnedWater)
        return config.ownedWaterColor;
      return tile.terrain === "TERRAIN_COAST" ? shelf : config.oceanColor;
    }
    if (tile.owner === null) return config.unownedColor;
    if (mode === "religion")
      return religionColor(territoryReligion(world, tile));
    return colors.get(tile.owner) ?? config.unownedColor;
  };
}

export interface EmpireLabelPlace {
  owner: number;
  /** Lattice center; x can run past the seam. */
  x: number;
  y: number;
  /** Land tiles in the unbroken run the name should span. */
  run: number;
  tiles: number;
}

/** The roomiest stretch of each empire's largest landmass, for its name. */
export function empireLabelPlaces(
  world: World,
  grid: GlobeGrid,
): EmpireLabelPlace[] {
  const land = new Map<string, Tile>();
  for (const tile of world.tiles)
    if (tile.landWater === "land" && tile.owner !== null)
      land.set(`${tile.x},${tile.y}`, tile);
  const seen = new Set<string>();
  const largest = new Map<number, [number, number][]>();
  for (const [key, first] of land) {
    if (seen.has(key)) continue;
    seen.add(key);
    // Unwrapped columns keep landmasses across the seam in one piece.
    const component: [number, number][] = [];
    const queue: [number, number][] = [[first.x, first.y]];
    while (queue.length) {
      const [x, y] = queue.pop()!;
      component.push([x, y]);
      for (let edge = 0; edge < 6; edge++) {
        const next = grid.neighbor(mod(x, grid.columns), y, edge);
        if (!next) continue;
        const id = `${next[0]},${next[1]}`;
        if (seen.has(id) || land.get(id)?.owner !== first.owner) continue;
        seen.add(id);
        const step = next[0] - mod(x, grid.columns);
        queue.push([
          x + (Math.abs(step) > 1 ? -Math.sign(step) : step),
          next[1],
        ]);
      }
    }
    if (component.length > (largest.get(first.owner)?.length ?? 0))
      largest.set(first.owner, component);
  }
  const cities = new Set(world.cities.map((c) => `${c.x},${c.y}`));
  const places: EmpireLabelPlace[] = [];
  for (const [owner, component] of largest) {
    const rows = new Map<number, number[]>();
    for (const [x, y] of component) {
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push(x);
    }
    const centerY =
      component.reduce((sum, [, y]) => sum + y, 0) / component.length;
    let best: EmpireLabelPlace | null = null,
      bestScore = -Infinity;
    for (const [y, columns] of rows) {
      columns.sort((a, b) => a - b);
      let start = 0;
      for (let i = 1; i <= columns.length; i++) {
        if (i < columns.length && columns[i] === columns[i - 1] + 1) continue;
        const run = i - start;
        // Cities, and their labels one row up, would cover the lettering.
        const crowded = columns.slice(start, i).filter((x) => {
          const column = mod(x, grid.columns);
          return (
            cities.has(`${column},${y}`) || cities.has(`${column},${y - 1}`)
          );
        }).length;
        const score = run - Math.abs(y - centerY) * 0.75 - crowded * 3;
        if (score > bestScore) {
          bestScore = score;
          best = {
            owner,
            x: columns[start] + columns[i - 1] + (y & 1),
            y: 3 * y,
            run,
            tiles: component.length,
          };
        }
        start = i;
      }
    }
    places.push(best!);
  }
  return places.sort((a, b) => a.owner - b.owner);
}
