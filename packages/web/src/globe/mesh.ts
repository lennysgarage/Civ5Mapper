/** World to triangles: every feature is modeled in lattice space, then wrapped. */
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  SRGBColorSpace,
} from "three";
import {
  HEX_CORNERS,
  HEX_EDGES,
  drawingPoint,
  type GlobeGrid,
  type Point,
} from "../../../core/src/globe.js";
import { mixColor } from "../../../core/src/color.js";
import type { Tile, World } from "../../../core/src/index.js";
import { drawnRoutes, routeLinkKey } from "../../../core/src/routes.js";

type Vec = [number, number, number];
/** Heights are in hex radii, so relief shrinks with the hexes near the poles. */
export const LAND = 0.17;
const BEVEL = 0.055,
  ICE = 0.1,
  SEABED = -0.06;
const SQRT3 = Math.sqrt(3);

export interface GlobeColors {
  tile(tile: Tile): string;
  /** Roofs and borders. */
  owner(id: number): string;
  /** Pulls a color toward the backdrop when its owner is out of focus. */
  mute(color: string, owner: number | null): string;
  water: string;
  border: string;
  road: string;
  railroad: string;
  river: string;
  grid: string;
  ice: string;
  rock: string;
  leaf: string;
  /** Land borders keep the empire color instead of darkening it. */
  bright?: boolean;
  /** Land borders without empire colors, where the land shows a measurement. */
  landBorder?(id: number): string;
}

export function surface(
  grid: GlobeGrid,
  lx: number,
  ly: number,
  height = 0,
): Vec {
  const [longitude, latitude] = grid.project(lx, ly);
  const r = height ? 1 + height * grid.rowRadius(ly) : 1;
  const c = Math.cos(latitude) * r;
  return [
    c * Math.sin(longitude),
    Math.sin(latitude) * r,
    c * Math.cos(longitude),
  ];
}

class Builder {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private uv: number[] = [];
  private cache = new Map<string, Color>();
  private rgb(hex: string) {
    let color = this.cache.get(hex);
    if (!color) this.cache.set(hex, (color = new Color(hex)));
    return color;
  }
  /** Counterclockwise from outside. Smooth faces take the sphere's normals. */
  triangle(
    a: Vec,
    b: Vec,
    c: Vec,
    hex: string,
    smooth = false,
    /** Texture coordinates; all or none of a geometry's triangles have them. */
    uv: Point[] = [],
  ) {
    const color = this.rgb(hex);
    let normal: Vec = [0, 0, 0];
    if (!smooth) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      normal = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      const length = Math.hypot(...normal);
      if (length < 1e-14) return;
      normal = normal.map((n) => n / length) as Vec;
    }
    for (const point of uv) this.uv.push(...point);
    for (const p of [a, b, c]) {
      this.position.push(...p);
      if (smooth) {
        const length = Math.hypot(...p);
        this.normal.push(p[0] / length, p[1] / length, p[2] / length);
      } else this.normal.push(...normal);
      this.color.push(color.r, color.g, color.b);
    }
  }
  quad(a: Vec, b: Vec, c: Vec, d: Vec, hex: string, smooth = false) {
    this.triangle(a, b, c, hex, smooth);
    this.triangle(a, c, d, hex, smooth);
  }
  geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(this.position, 3),
    );
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.color, 3));
    if (this.uv.length)
      geometry.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Repeatable per-tile variety, so a save always looks the same. */
function random(x: number, y: number) {
  let seed = (x * 73856093) ^ (y * 19349663) ^ 0x5bd1e995;
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), seed | 1);
    seed ^= seed + Math.imul(seed ^ (seed >>> 7), seed | 61);
    return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GlobeGeometry {
  ocean: BufferGeometry;
  land: BufferGeometry;
  /** Raised land that carries the map's drawing. */
  sheet: BufferGeometry;
  borders: BufferGeometry;
  roads: BufferGeometry;
  rivers: BufferGeometry;
  hexGrid: BufferGeometry;
}

export function buildGlobe(
  world: World,
  grid: GlobeGrid,
  colors: GlobeColors,
  options: {
    borders: boolean;
    /**
     * The ground carries the map's drawing, which already has the borders,
     * roads, rivers, grid and ice; "flat" also has the relief.
     */
    drawing?: "raised" | "flat";
  },
): GlobeGeometry {
  const ocean = new Builder(),
    land = new Builder(),
    sheet = new Builder(),
    borders = new Builder(),
    roads = new Builder(),
    rivers = new Builder();
  const lines: number[] = [];
  const tiles = new Map<string, Tile>(
    world.tiles.map((t) => [`${t.x},${t.y}`, t]),
  );
  const cities = new Map(world.cities.map((c) => [`${c.x},${c.y}`, c]));
  const isIce = (t?: Tile | null) => t?.feature === "FEATURE_ICE";
  const isLand = (t?: Tile | null) => t?.landWater === "land";
  const { drawing } = options;
  const height = (t?: Tile | null) =>
    drawing === "flat" ? 0 : isLand(t) ? LAND : isIce(t) && !drawing ? ICE : 0;
  const adjacent = (t: Tile, edge: number) => {
    const next = grid.neighbor(t.x, t.y, edge);
    return next ? (tiles.get(`${next[0]},${next[1]}`) ?? null) : null;
  };
  const at = (lx: number, ly: number, h: number) => surface(grid, lx, ly, h);

  /** Everything below is placed relative to one tile, in hex radii. */
  function local([cx, cy]: Point) {
    const corner = (i: number, k: number, h: number) =>
      at(
        cx + HEX_CORNERS[((i % 6) + 6) % 6][0] * k,
        cy + HEX_CORNERS[((i % 6) + 6) % 6][1] * k,
        h,
      );
    const offset = (east: number, north: number, h: number) =>
      at(cx + (east * 2) / SQRT3, cy + north * 2, h);
    /** A strip along an edge, mitered to meet its neighbors' strips. */
    function strip(
      into: Builder,
      edges: boolean[],
      width: number,
      h: number,
      hex: string,
    ) {
      const reach = width / Math.sin(Math.PI / 3);
      const point = (i: number, toward: number, along: number) => {
        const a = HEX_CORNERS[((i % 6) + 6) % 6],
          b = toward < 0 ? [0, 0] : HEX_CORNERS[((toward % 6) + 6) % 6];
        return at(
          cx + a[0] + (b[0] - a[0]) * along,
          cy + a[1] + (b[1] - a[1]) * along,
          h,
        );
      };
      for (let edge = 0; edge < 6; edge++) {
        if (!edges[edge]) continue;
        const before = edges[(edge + 5) % 6],
          after = edges[(edge + 1) % 6];
        into.quad(
          point(edge, -1, 0),
          before ? point(edge, -1, reach) : point(edge, edge + 5, reach),
          after ? point(edge + 1, -1, reach) : point(edge + 1, edge + 2, reach),
          point(edge + 1, -1, 0),
          hex,
          true,
        );
      }
    }
    /** An irregular low-poly cone, in stacked rings from the ground up. */
    function peak(
      east: number,
      north: number,
      rings: [radius: number, height: number, hex: string][],
      top: [height: number, hex: string],
      sides: number,
      jitter: number,
      next: () => number,
    ) {
      const turn = next() * Math.PI;
      const wobble = Array.from(
        { length: sides },
        () => 1 + (next() - 0.5) * jitter,
      );
      const ring = (r: number, h: number, i: number) => {
        const angle = turn - (i * 2 * Math.PI) / sides;
        const reach = r * wobble[i % sides];
        return offset(
          east + Math.cos(angle) * reach,
          north + Math.sin(angle) * reach,
          h * (r ? 1 + (wobble[(i + 2) % sides] - 1) * 0.6 : 1),
        );
      };
      for (let i = 0; i < sides; i++) {
        for (let j = 0; j < rings.length - 1; j++) {
          const [r0, h0, hex] = rings[j],
            [r1, h1] = rings[j + 1];
          land.quad(
            ring(r0, h0, i + 1),
            ring(r0, h0, i),
            ring(r1, h1, i),
            ring(r1, h1, i + 1),
            hex,
          );
        }
        const [r, h] = rings[rings.length - 1];
        land.triangle(
          ring(r, h, i + 1),
          ring(r, h, i),
          offset(east, north, top[0]),
          top[1],
        );
      }
    }
    function house(
      east: number,
      north: number,
      size: number,
      wall: number,
      roof: number,
      turn: number,
      wallHex: string,
      roofHex: string,
    ) {
      const foot = (i: number, h: number) => {
        const angle = turn - (i * Math.PI) / 2;
        return offset(
          east + Math.cos(angle) * size,
          north + Math.sin(angle) * size,
          h,
        );
      };
      const base = LAND - 0.02,
        eaves = LAND + wall;
      for (let i = 0; i < 4; i++) {
        land.quad(
          foot(i + 1, base),
          foot(i, base),
          foot(i, eaves),
          foot(i + 1, eaves),
          wallHex,
        );
        land.triangle(
          foot(i + 1, eaves),
          foot(i, eaves),
          offset(east, north, eaves + roof),
          roofHex,
        );
      }
    }
    return { corner, offset, strip, peak, house };
  }

  /**
   * A hex of the map's drawing, beveled like any other tile when raised. Its
   * own color only shows if the drawing could not be loaded.
   */
  function drawn(x: number, y: number, top: number, hex: string) {
    const [cx, cy] = grid.center(x, y);
    const into = top ? sheet : ocean;
    const face = (points: [i: number, reach: number, h: number][]) => {
      const spots = points.map(([i, reach]): Point => {
        const [dx, dy] = HEX_CORNERS[i % 6];
        return [cx + dx * reach, cy + dy * reach];
      });
      const [a, b, c] = spots.map(([lx, ly], i) => at(lx, ly, points[i][2]));
      const uv = spots.map(([lx, ly]) => drawingPoint(grid, lx, ly));
      // The bevel catches the light; the rest follows the sphere.
      const flat = points.some(([, , h]) => h !== top);
      into.triangle(a, b, c, hex, !flat, uv);
    };
    const inner = top ? 0.93 : 1;
    for (let i = 0; i < 6; i++) {
      face([
        [0, 0, top],
        [i + 1, inner, top],
        [i, inner, top],
      ]);
      if (!top) continue;
      const low = top - BEVEL;
      face([
        [i, inner, top],
        [i + 1, inner, top],
        [i + 1, 1, low],
      ]);
      face([
        [i, inner, top],
        [i + 1, 1, low],
        [i, 1, low],
      ]);
    }
  }
  function cliffs(tile: Tile, hex: string) {
    const { corner } = local(grid.center(tile.x, tile.y));
    const cliff = mixColor(hex, "#4d4233", 0.42);
    for (let i = 0; i < 6; i++)
      if (height(adjacent(tile, i)) < LAND)
        land.quad(
          corner(i, 1, LAND - BEVEL),
          corner(i + 1, 1, LAND - BEVEL),
          corner(i + 1, 1, SEABED),
          corner(i, 1, SEABED),
          cliff,
        );
  }

  function slab(tile: Tile, hex: string, top: number) {
    const { corner, offset } = local(grid.center(tile.x, tile.y));
    const middle = offset(0, 0, top);
    const cliff = isIce(tile)
      ? mixColor(hex, "#7fb0c4", 0.45)
      : mixColor(hex, "#4d4233", 0.42);
    for (let i = 0; i < 6; i++) {
      const inner = 0.93;
      land.triangle(
        middle,
        corner(i + 1, inner, top),
        corner(i, inner, top),
        hex,
        true,
      );
      land.quad(
        corner(i, inner, top),
        corner(i + 1, inner, top),
        corner(i + 1, 1, top - BEVEL),
        corner(i, 1, top - BEVEL),
        hex,
      );
      if (height(adjacent(tile, i)) < top)
        land.quad(
          corner(i, 1, top - BEVEL),
          corner(i + 1, 1, top - BEVEL),
          corner(i + 1, 1, SEABED),
          corner(i, 1, SEABED),
          cliff,
        );
    }
  }

  const links = new Set(
    (options.drawing ? [] : drawnRoutes(world)).map(({ tiles: [a, b] }) =>
      routeLinkKey(a, b),
    ),
  );
  const hasRoute = (t?: Tile | null) =>
    t?.routeKnown === true && (t.routeId != null || t.route != null);
  const riverEnds = new Set<string>();

  function decorate(tile: Tile, hex: string) {
    const next = random(tile.x + 1, tile.y + 1);
    const { peak, house, offset } = local(grid.center(tile.x, tile.y));
    const city = cities.get(`${tile.x},${tile.y}`);
    const shade = (color: string, amount = 0.25) =>
      colors.mute(mixColor(color, hex, amount), tile.owner);
    // Corners stay clear of roads, which leave through the edges.
    const corners = [0, 1, 2, 3, 4, 5].map(
      (i) => Math.PI / 2 - (i * Math.PI) / 3,
    );
    if (city) {
      const wall = shade("#f3ead7", 0.06),
        capital = city.capital === true;
      const plaza = shade("#d9cdb4", 0.15);
      for (let i = 0; i < 12; i++) {
        const a = (-i * Math.PI) / 6,
          b = (-(i + 1) * Math.PI) / 6;
        land.triangle(
          offset(0, 0, LAND + 0.012),
          offset(Math.cos(b) * 0.68, Math.sin(b) * 0.68, LAND + 0.012),
          offset(Math.cos(a) * 0.68, Math.sin(a) * 0.68, LAND + 0.012),
          plaza,
          true,
        );
      }
      const roof = colors.mute(
        mixColor(colors.owner(city.owner), "#3b2a22", 0.3),
        tile.owner,
      );
      const count = Math.max(
        4,
        Math.min(13, 3 + Math.round((city.population ?? 4) / 2)),
      );
      if (capital) {
        house(0, 0, 0.2, 0.34, 0.34, Math.PI / 4, wall, shade("#e2ad35", 0));
      } else house(0, 0, 0.17, 0.2, 0.2, next() * 3, wall, roof);
      for (let i = 0; i < count; i++) {
        const angle = i * 2.399963 + next() * 0.3;
        const reach = 0.32 + 0.26 * Math.sqrt(i / count);
        const size = 0.085 + next() * 0.045;
        house(
          Math.cos(angle) * reach,
          Math.sin(angle) * reach,
          size,
          0.08 + next() * 0.09,
          0.09,
          next() * 3,
          wall,
          roof,
        );
      }
      return;
    }
    if (tile.elevation === "mountain") {
      const rock = shade(colors.rock, 0.22),
        snow = shade("#fbfaf5", 0.04);
      peak(
        0,
        0.05,
        [
          [0.78, LAND - 0.03, mixColor(rock, hex, 0.25)],
          [0.46, 0.62, rock],
          [0.2, 1.05, snow],
        ],
        [1.36, snow],
        7,
        0.42,
        next,
      );
      const angle = corners[Math.floor(next() * 6)];
      peak(
        Math.cos(angle) * 0.52,
        Math.sin(angle) * 0.52,
        [
          [0.32, LAND - 0.03, mixColor(rock, hex, 0.2)],
          [0.15, 0.52, rock],
        ],
        [0.72, snow],
        5,
        0.35,
        next,
      );
      return;
    }
    const start = Math.floor(next() * 6);
    if (tile.elevation === "hills")
      for (const i of [0, 2, 4]) {
        const angle = corners[(start + i) % 6];
        const size = 0.24 + next() * 0.05;
        const mound = mixColor(hex, "#6f5f45", 0.16);
        peak(
          Math.cos(angle) * 0.52,
          Math.sin(angle) * 0.52,
          [
            [size, LAND - 0.02, mound],
            [size * 0.6, LAND + 0.15, mixColor(hex, "#fff6df", 0.12)],
          ],
          [LAND + 0.21, mixColor(hex, "#fff6df", 0.18)],
          6,
          0.2,
          next,
        );
      }
    const feature = String(tile.feature ?? "");
    if (/FOREST|JUNGLE/.test(feature)) {
      const jungle = feature.includes("JUNGLE");
      const leaf = mixColor(colors.leaf, "#4b9440", jungle ? 0.35 : 0.08);
      const hills = tile.elevation === "hills";
      for (let i = 0; i < 9; i++) {
        const angle = corners[(start + i) % 6] + (next() - 0.5) * 0.5;
        const reach = i < 6 ? 0.5 + next() * 0.2 : 0.3;
        const lift = hills ? 0.09 : 0;
        const size = 0.115 + next() * 0.05;
        const tint = shade(mixColor(leaf, "#0f2a1c", next() * 0.3), 0.14);
        if (jungle)
          peak(
            Math.cos(angle) * reach,
            Math.sin(angle) * reach,
            [
              [size * 0.8, LAND - 0.02, tint],
              [size * 1.25, LAND + lift + 0.12, tint],
            ],
            [LAND + lift + 0.25, tint],
            5,
            0.2,
            next,
          );
        else
          peak(
            Math.cos(angle) * reach,
            Math.sin(angle) * reach,
            [[size, LAND - 0.02 + lift, tint]],
            [LAND + lift + 0.3 + next() * 0.12, tint],
            5,
            0.1,
            next,
          );
      }
    }
  }

  function water(x: number, y: number, hex: string, tile: Tile | null) {
    const { corner, offset, strip } = local(grid.center(x, y));
    const middle = offset(0, 0, 0);
    for (let i = 0; i < 6; i++)
      ocean.triangle(middle, corner(i + 1, 1, 0), corner(i, 1, 0), hex, true);
    if (!tile) return;
    const shore = [0, 1, 2, 3, 4, 5].map((i) => isLand(adjacent(tile, i)));
    if (shore.some(Boolean))
      strip(ocean, shore, 0.12, 0.01, mixColor(hex, "#ffffff", 0.3));
  }

  for (const tile of world.tiles) {
    const hex = colors.mute(colors.tile(tile), tile.owner);
    const [cx, cy] = grid.center(tile.x, tile.y);
    if (drawing) {
      drawn(tile.x, tile.y, height(tile), hex);
      if (drawing === "raised" && isLand(tile)) {
        cliffs(tile, hex);
        decorate(tile, hex);
      }
      continue;
    }
    if (isLand(tile)) {
      slab(tile, hex, LAND);
      decorate(tile, hex);
    } else if (isIce(tile)) slab(tile, hex, ICE);
    else water(tile.x, tile.y, hex, tile);

    // Each shared grid edge is drawn once, by the tile to its west or south.
    if (!isLand(tile))
      for (let i = 0; i < 6; i++) {
        const next = adjacent(tile, i);
        if (i > 2 && next && !isLand(next)) continue;
        const a = HEX_CORNERS[i],
          b = HEX_CORNERS[(i + 1) % 6];
        const h = Math.max(height(tile), height(next))
          ? ICE - BEVEL + 0.02
          : 0.012;
        lines.push(
          ...at(cx + a[0], cy + a[1], h),
          ...at(cx + b[0], cy + b[1], h),
        );
      }

    if (options.borders && tile.owner !== null) {
      const edges = [0, 1, 2, 3, 4, 5].map((i) => {
        const next = adjacent(tile, i);
        // Coasts already separate land from the same empire's waters.
        return next !== null && next.owner !== tile.owner;
      });
      if (edges.some(Boolean)) {
        const owner = colors.owner(tile.owner);
        const line =
          isLand(tile) && colors.landBorder
            ? colors.landBorder(tile.owner)
            : isLand(tile) && !colors.bright
              ? mixColor(owner, colors.border, 0.35)
              : owner;
        local([cx, cy]).strip(
          borders,
          edges,
          isLand(tile) ? 0.15 : 0.19,
          height(tile) + 0.02,
          colors.mute(line, tile.owner),
        );
      }
    }

    if (hasRoute(tile) && isLand(tile)) {
      // A round joint hides the seams where strips meet at the center.
      const { offset } = local([cx, cy]);
      const joint = colors.mute(
        /RAIL/.test(String(tile.route)) ? colors.railroad : colors.road,
        tile.owner,
      );
      for (let i = 0; i < 8; i++) {
        const rim = (n: number) =>
          offset(
            Math.cos((-n * Math.PI) / 4) * 0.066,
            Math.sin((-n * Math.PI) / 4) * 0.066,
            LAND + 0.031,
          );
        roads.triangle(
          offset(0, 0, LAND + 0.031),
          rim(i + 1),
          rim(i),
          joint,
          true,
        );
      }
      for (let i = 0; i < 6; i++) {
        const next = adjacent(tile, i);
        if (
          !next ||
          !links.has(routeLinkKey([tile.x, tile.y], [next.x, next.y]))
        )
          continue;
        const rail =
          /RAIL/.test(String(tile.route)) && /RAIL/.test(String(next!.route));
        const pillaged = tile.routePillaged || next!.routePillaged;
        const a = HEX_CORNERS[i],
          b = HEX_CORNERS[(i + 1) % 6];
        const mx = (a[0] + b[0]) / 2,
          my = (a[1] + b[1]) / 2;
        const half = rail ? 0.085 : 0.065;
        const sx = ((b[0] - a[0]) / 2) * half * 2,
          sy = ((b[1] - a[1]) / 2) * half * 2;
        const hex = colors.mute(
          pillaged ? "#b4432f" : rail ? colors.railroad : colors.road,
          tile.owner,
        );
        for (let step = 0; step < 3; step++) {
          const t = step / 3,
            u = (step + 1) / 3,
            h = LAND + 0.03;
          roads.quad(
            at(cx + mx * t - sx, cy + my * t - sy, h),
            at(cx + mx * t + sx, cy + my * t + sy, h),
            at(cx + mx * u + sx, cy + my * u + sy, h),
            at(cx + mx * u - sx, cy + my * u - sy, h),
            hex,
            true,
          );
        }
      }
    }

    for (const name of tile.riverEdges ?? []) {
      const edge = HEX_EDGES[name as keyof typeof HEX_EDGES];
      if (edge === undefined) continue;
      const a = HEX_CORNERS[edge],
        b = HEX_CORNERS[(edge + 1) % 6];
      const h = LAND + 0.035;
      // Inward normal of the edge: half its midpoint, in either direction.
      const w = 0.085;
      const nx = ((a[0] + b[0]) / 2) * w,
        ny = ((a[1] + b[1]) / 2) * w;
      rivers.quad(
        at(cx + a[0] + nx, cy + a[1] + ny, h),
        at(cx + a[0] - nx, cy + a[1] - ny, h),
        at(cx + b[0] - nx, cy + b[1] - ny, h),
        at(cx + b[0] + nx, cy + b[1] + ny, h),
        colors.river,
        true,
      );
      for (const [px, py] of [a, b]) {
        const ex = cx + px,
          ey = cy + py;
        const id = `${((ex % (2 * grid.columns)) + 2 * grid.columns) % (2 * grid.columns)},${ey}`;
        if (riverEnds.has(id)) continue;
        riverEnds.add(id);
        const r = w * 0.87;
        const rim = (i: number) =>
          at(
            ex + (Math.cos((-i * Math.PI) / 4) * r * 2) / SQRT3,
            ey + Math.sin((-i * Math.PI) / 4) * r * 2,
            h,
          );
        for (let i = 0; i < 8; i++)
          rivers.triangle(
            at(ex, ey, h),
            rim(i + 1),
            rim(i),
            colors.river,
            true,
          );
      }
    }
  }

  // Open sea between the edges of a map that does not wrap.
  for (let y = 0; y < grid.height; y++)
    for (let x = grid.width; x < grid.columns; x++)
      if (drawing) drawn(x, y, 0, colors.water);
      else water(x, y, colors.water, null);

  for (const north of [true, false])
    polarCap(land, grid, north, colors.ice, drawing === "flat");

  const hexGrid = new BufferGeometry();
  hexGrid.setAttribute("position", new Float32BufferAttribute(lines, 3));
  return {
    ocean: ocean.geometry(),
    land: land.geometry(),
    sheet: sheet.geometry(),
    borders: borders.geometry(),
    roads: roads.geometry(),
    rivers: rivers.geometry(),
    hexGrid,
  };
}

/**
 * No hex tiling closes over a sphere, so the last row's zigzag edge steps up to
 * one large hexagon at the pole.
 */
function polarCap(
  into: Builder,
  grid: GlobeGrid,
  north: boolean,
  ice: string,
  flat: boolean,
) {
  const sign = north ? 1 : -1;
  const row = north ? grid.height - 1 : 0;
  const rim: Point[] = [];
  for (let x = 0; x < grid.columns; x++) {
    const [cx, cy] = grid.center(x, row);
    rim.push(grid.project(cx - 1, cy + sign), grid.project(cx, cy + 2 * sign));
  }
  const reach = Math.PI / 2 - grid.latitudeLimit;
  const unit = grid.hexRadius(grid.latitudeLimit);
  const point = (longitude: number, distance: number, h: number): Vec => {
    const latitude = Math.PI / 2 - distance,
      r = 1 + h * unit;
    return [
      Math.cos(latitude) * r * Math.sin(longitude),
      sign * Math.sin(latitude) * r,
      Math.cos(latitude) * r * Math.cos(longitude),
    ];
  };
  /** Distance from the pole to a hexagon's side at a longitude. */
  const hexagon = (longitude: number, circumradius: number) => {
    const third = Math.PI / 3;
    const within = (((longitude % third) + third) % third) - third / 2;
    return (circumradius * Math.cos(third / 2)) / Math.cos(within);
  };
  const shelf = flat ? ice : mixColor(ice, "#a9cbd8", 0.28),
    side = flat ? ice : mixColor(ice, "#7fb0c4", 0.45);
  const size = reach * 0.78;
  const face = (
    a: Vec,
    b: Vec,
    c: Vec,
    d: Vec,
    hex: string,
    smooth: boolean,
  ) =>
    north
      ? into.quad(a, b, c, d, hex, smooth)
      : into.quad(d, c, b, a, hex, smooth);
  // Hexagon corners must fall on ring points, or its sides would be clipped.
  const angles = new Set<number>(rim.map(([longitude]) => longitude));
  for (let i = -3; i < 3; i++) angles.add((i * Math.PI) / 3);
  const ring = [...angles].sort((a, b) => a - b);
  const edge = (longitude: number) => {
    const step = Math.PI / grid.columns;
    const start = rim[0][0];
    const index = (longitude - start) / step;
    const i = Math.floor(index + 1e-9),
      f = index - i;
    const a = rim[((i % rim.length) + rim.length) % rim.length][1],
      b = rim[(((i + 1) % rim.length) + rim.length) % rim.length][1];
    return Math.PI / 2 - Math.abs(a + (b - a) * f);
  };
  const LOW = flat ? 0 : ICE - 0.02,
    HIGH = flat ? 0 : 0.75;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = i + 1 < ring.length ? ring[i + 1] : ring[0] + 2 * Math.PI;
    const a1 = hexagon(a + 1e-9, size),
      b1 = hexagon(b - 1e-9, size);
    face(
      point(a, edge(a), SEABED),
      point(b, edge(b), SEABED),
      point(b, edge(b), LOW),
      point(a, edge(a), LOW),
      side,
      false,
    );
    face(
      point(a, edge(a), LOW),
      point(b, edge(b), LOW),
      point(b, b1, LOW),
      point(a, a1, LOW),
      shelf,
      true,
    );
    face(
      point(a, a1, LOW),
      point(b, b1, LOW),
      point(b, b1 * 0.965, HIGH),
      point(a, a1 * 0.965, HIGH),
      side,
      false,
    );
    for (let step = 0; step < 4; step++) {
      const outer = 0.965 * (1 - step / 4),
        inner = 0.965 * (1 - (step + 1) / 4);
      face(
        point(a, a1 * outer, HIGH),
        point(b, b1 * outer, HIGH),
        point(b, b1 * inner, HIGH),
        point(a, a1 * inner, HIGH),
        ice,
        true,
      );
    }
  }
}

/** Lettering laid onto the ground, like the names on a printed globe. */
export function nameplate(
  grid: GlobeGrid,
  text: string,
  place: { x: number; y: number; run: number },
  look: {
    font: string;
    fill: string;
    /** Or "none". */
    halo: string;
    /** Height above the sphere, in hex radii. */
    lift: number;
  },
) {
  const canvas = document.createElement("canvas"),
    context = canvas.getContext("2d")!;
  const size = 96,
    pad = 22;
  const font = `700 ${size}px ${look.font}`;
  context.font = font;
  context.letterSpacing = `${size * 0.08}px`;
  canvas.width = Math.ceil(context.measureText(text).width + pad * 2);
  canvas.height = Math.ceil(size * 1.25 + pad);
  context.font = font;
  context.letterSpacing = `${size * 0.08}px`;
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.lineWidth = 15;
  context.strokeStyle = look.halo;
  context.fillStyle = look.fill;
  if (look.halo !== "none") context.strokeText(text, pad, canvas.height / 2);
  context.fillText(text, pad, canvas.height / 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  // Fit the run of tiles, without letters taller than about two rows.
  const ratio = canvas.height / canvas.width;
  const width = Math.max(4.2, Math.min(place.run * SQRT3 * 0.94, 3.1 / ratio));
  const tall = width * ratio;
  const columns = Math.max(8, Math.ceil(width)),
    rows = 3;
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const u = i / columns,
        v = j / rows;
      position.push(
        ...surface(
          grid,
          place.x + ((u - 0.5) * width * 2) / SQRT3,
          place.y + (v - 0.5) * tall * 2,
          look.lift,
        ),
      );
      uv.push(u, v);
      if (i < columns && j < rows) {
        const a = j * (columns + 1) + i,
          b = a + columns + 1;
        index.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return { geometry, texture, tiles: tall };
}

/** A highlight ring around one tile. */
export function ringGeometry(
  grid: GlobeGrid,
  x: number,
  y: number,
  lift: number,
) {
  const [cx, cy] = grid.center(x, y);
  const position: number[] = [];
  const at = (i: number, k: number) =>
    surface(
      grid,
      cx + HEX_CORNERS[i % 6][0] * k,
      cy + HEX_CORNERS[i % 6][1] * k,
      lift,
    );
  for (let i = 0; i < 6; i++)
    position.push(
      ...at(i, 1.02),
      ...at(i, 0.86),
      ...at(i + 1, 0.86),
      ...at(i, 1.02),
      ...at(i + 1, 0.86),
      ...at(i + 1, 1.02),
    );
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  return geometry;
}
