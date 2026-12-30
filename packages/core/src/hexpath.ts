/**
 * SVG path data for groups of hexes and the lines between them. Corners are in
 * the integer lattice of geometry.ts and only become pixels on the way out.
 */
import * as compat from "./compat.js";
import { VERTICES, polygon_rings } from "./geometry.js";
import type { Tile, World } from "./index.js";

export type Point = [number, number];
export type Edge = [Point, Point];

export const round = (n: number) => String(Math.round(n * 100) / 100);
const pair = ([x, y]: Point) => `${round(x)},${round(y)}`;
const id = ([x, y]: Point) => `${x},${y}`;
const middle = (a: Point, b: Point): Point => [
  (a[0] + b[0]) / 2,
  (a[1] + b[1]) / 2,
];

/** Clockwise from the top; corner i starts edge i. */
export const tileCorners = (tile: { x: number; y: number }): Point[] =>
  VERTICES.map(([dx, dy]) => [2 * tile.x + (tile.y & 1) + dx, 3 * tile.y + dy]);

/** Join loose edges into polylines, ending at branches and `stop` corners. */
export function joinEdges(
  edges: Edge[],
  stop: (p: Point) => boolean = () => false,
): Point[][] {
  const ends = new Map<string, number[]>(),
    used = new Set<number>();
  edges.forEach((edge, i) => {
    for (const p of edge) {
      if (!ends.has(id(p))) ends.set(id(p), []);
      ends.get(id(p))!.push(i);
    }
  });
  const isEnd = (p: Point) => ends.get(id(p))!.length !== 2 || stop(p);
  const walk = (start: number, from: Point) => {
    const line = [from];
    let p = from;
    for (let next: number | undefined = start; next !== undefined;) {
      used.add(next);
      const [a, b] = edges[next];
      p = id(a) === id(p) ? b : a;
      line.push(p);
      next = isEnd(p)
        ? undefined
        : ends.get(id(p))!.find((other) => !used.has(other));
    }
    return line;
  };
  const lines: Point[][] = [];
  edges.forEach(([a, b], i) => {
    if (used.has(i)) return;
    if (isEnd(a)) lines.push(walk(i, a));
    else if (isEnd(b)) lines.push(walk(i, b));
  });
  // Whatever is left closes on itself.
  edges.forEach(([a], i) => {
    if (!used.has(i)) lines.push(walk(i, a));
  });
  return lines;
}

/** Straight at both ends, and curved through the middle of every other edge. */
export function flowingLine(points: Point[]): string {
  if (points.length === 2) return `M${pair(points[0])}L${pair(points[1])}`;
  let d = `M${pair(points[0])}`;
  for (let i = 1; i < points.length - 1; i++)
    d += `Q${pair(points[i])} ${pair(
      i === points.length - 2
        ? points[i + 1]
        : middle(points[i], points[i + 1]),
    )}`;
  return d;
}

function midpoints(points: Point[], closed: boolean): Point[] {
  const inner = points
    .slice(0, closed ? undefined : -1)
    .map((p, i) => middle(p, points[(i + 1) % points.length]));
  return closed ? inner : [points[0], ...inner, points[points.length - 1]];
}
/**
 * A border without its zigzag. Averaging twice flattens the hex corners, and
 * the result is the same in both directions, so neighbors still share it.
 */
function smoothCurve(points: Point[], closed: boolean): string {
  let q = midpoints(midpoints(points, closed), closed);
  if (closed || points.length > 6) q = midpoints(q, closed);
  if (closed) {
    let d = `M${pair(middle(q[q.length - 1], q[0]))}`;
    q.forEach((p, i) => {
      d += `Q${pair(p)} ${pair(middle(p, q[(i + 1) % q.length]))}`;
    });
    return d + "Z";
  }
  return flowingLine(q);
}

export interface HexPaths {
  /** Closed outline of a set of tiles, holes included; fill with evenodd. */
  area(tiles: Tile[]): string;
  /** Borders or coasts, following the same outline as `area`. */
  lines(edges: Edge[]): string;
  /** A band just inside a set's outline; fill with evenodd. */
  band(tiles: Tile[], width: number, skip: (across: Tile) => boolean): string;
  /** A free-standing smooth outline, for ice. */
  blob(tiles: Tile[]): string;
}

export function hexPaths(
  world: World,
  project: (p: Point) => Point,
  /** What a tile belongs to. Borders are only smoothed between two regions. */
  region: (tile: Tile) => string,
  smooth: boolean,
): HexPaths {
  const { width, wrapX } = world.game;
  const owners = new Map<string, Tile>(),
    meeting = new Map<string, { tiles: number; regions: Set<string> }>();
  for (const tile of world.tiles) {
    const corners = tileCorners(tile);
    corners.forEach((a, i) => {
      owners.set(id(a) + ">" + id(corners[(i + 1) % 6]), tile);
      if (!smooth) return;
      if (!meeting.has(id(a)))
        meeting.set(id(a), { tiles: 0, regions: new Set() });
      const at = meeting.get(id(a))!;
      at.tiles++;
      at.regions.add(region(tile));
    });
  }
  // Where three regions meet, or at the edge of the map, corners stay put.
  const pinned = (p: Point) => {
    const at = meeting.get(id(p));
    return !at || at.tiles < 3 || at.regions.size > 2;
  };
  /** The tile sharing edge a–b with the one that runs it a to b. */
  const across = (a: Point, b: Point) => {
    for (const shift of wrapX ? [0, 2 * width, -2 * width] : [0]) {
      const move = ([x, y]: Point): Point => [x + shift, y];
      const tile = owners.get(id(move(b)) + ">" + id(move(a)));
      if (tile) return tile;
    }
    return undefined;
  };
  const rings = (tiles: Tile[]): Point[][] =>
    tiles.length
      ? compat.unwrap(
          polygon_rings(compat.wrapJson(tiles.map(({ x, y }) => ({ x, y })))),
        )
      : [];
  const straight = (points: Point[]) =>
    "M" + points.map((p) => pair(project(p))).join("L");
  function outline(ring: Point[]) {
    if (!smooth) return straight(ring) + "Z";
    const start = ring.findIndex(pinned);
    if (start < 0) return smoothCurve(ring.map(project), true);
    const loop = [...ring.slice(start), ...ring.slice(0, start + 1)];
    let d = "",
      stretch = [loop[0]];
    for (const p of loop.slice(1)) {
      stretch.push(p);
      if (!pinned(p)) continue;
      const piece = smoothCurve(stretch.map(project), false);
      // Later pieces carry on from the last point instead of moving to it.
      d += d ? piece.replace(/^M[^A-Z]+/, "") : piece;
      stretch = [p];
    }
    return d + "Z";
  }
  return {
    area: (tiles) => rings(tiles).map(outline).join(""),
    blob: (tiles) =>
      rings(tiles)
        .map((ring) => smoothCurve(ring.map(project), true))
        .join(""),
    lines: (edges) =>
      joinEdges(edges, smooth ? pinned : undefined)
        .map((line) => {
          if (!smooth) return straight(line);
          const closed = id(line[0]) === id(line[line.length - 1]);
          return closed && !pinned(line[0])
            ? smoothCurve(line.slice(1).map(project), true)
            : smoothCurve(line.map(project), false);
        })
        .join(""),
    band(tiles, size, skip) {
      return rings(tiles)
        .map((ring) => {
          const n = ring.length,
            corners = ring.map(project);
          const sides = ring.map((a, i) => {
            const b = ring[(i + 1) % n],
              [x0, y0] = corners[i],
              [x1, y1] = corners[(i + 1) % n];
            const length = Math.hypot(x1 - x0, y1 - y0),
              other = across(a, b);
            // Rings run clockwise on screen, so the inside is to the right.
            return {
              normal: [(y0 - y1) / length, (x1 - x0) / length],
              width: other && skip(other) ? 0 : size,
            };
          });
          if (sides.every((side) => !side.width)) return "";
          const inner = corners.map(([x, y], i): Point => {
            const { normal: u, width: p } = sides[(i + n - 1) % n],
              { normal: v, width: q } = sides[i];
            const cross = u[0] * v[1] - u[1] * v[0];
            return [
              x + (p * v[1] - q * u[1]) / cross,
              y + (q * u[0] - p * v[0]) / cross,
            ];
          });
          return (
            "M" +
            corners.map(pair).join("L") +
            "ZM" +
            inner.map(pair).join("L") +
            "Z"
          );
        })
        .join("");
    },
  };
}
