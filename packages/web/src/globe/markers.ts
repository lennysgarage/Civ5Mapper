/** Screen-space labels and badges, drawn on a canvas over the globe. */
import type { PerspectiveCamera, Vector3 } from "three";
import { contrast } from "../../../core/src/color.js";
import type { GlobeGrid } from "../../../core/src/globe.js";
import type { World } from "../../../core/src/index.js";
import {
  army_symbol,
  detailed_symbol,
  military_role,
} from "../../../core/src/military.js";
import { naturalWonderLabelTiles } from "../../../core/src/natural_wonders.js";
import type { Ink, Theme } from "../../../core/src/presentation.js";

export interface Marker {
  id: string;
  kind: "city" | "wonder" | "army";
  position: Vector3;
  owner: number | null;
  text: string;
  priority: number;
  /** Smallest on-screen hex radius that earns this marker a label. */
  need: number;
  color: string;
  capital?: "empire" | "city-state";
  cityState?: boolean;
  count?: number;
  icon?: Path2D;
  faded?: boolean;
  tile: [number, number];
  /** Text and land color, where the ground carries the map's drawing. */
  ink?: Ink;
  land?: string;
}
/** Height of a city marker above the ground, in hex radii. */
export const LIFT = 0.13;
type Place = (x: number, y: number, height: number) => Vector3;

export function cityMarkers(
  world: World,
  colors: Map<number, string>,
  at: Place,
): Marker[] {
  const kinds = new Map(world.civilizations.map((c) => [c.id, c.kind]));
  return world.cities.map((city) => {
    const cityState = kinds.get(city.owner) === "city-state";
    const capital = city.capital === true;
    const size = city.population ?? 1;
    return {
      id: `city:${city.id}`,
      kind: "city",
      position: at(city.x, city.y, LIFT),
      tile: [city.x, city.y],
      owner: city.owner,
      text: city.name,
      priority: (capital ? (cityState ? 200 : 400) : 100) + size,
      need: capital ? (cityState ? 9 : 0) : size >= 12 ? 8 : 10.5,
      color: colors.get(city.owner) ?? "#ffffff",
      capital: capital ? (cityState ? "city-state" : "empire") : undefined,
      cityState,
    };
  });
}
export function wonderMarkers(
  world: World,
  at: Place,
  relief: boolean,
): Marker[] {
  const { width, wrapX } = world.game;
  const labeled = naturalWonderLabelTiles(world.tiles, width, wrapX);
  return world.tiles
    .filter((t) => t.naturalWonder)
    .map((t) => ({
      id: `wonder:${t.x},${t.y}`,
      kind: "wonder",
      position: at(
        t.x,
        t.y,
        relief && t.elevation === "mountain" ? 1.13 : LIFT,
      ),
      tile: [t.x, t.y],
      owner: null,
      text: labeled.has(`${t.x},${t.y}`) ? t.naturalWonder!.name : "",
      priority: 60,
      need: 13,
      color: "#185b68",
    }));
}
const shapes = new Map<string, Path2D>();
function icon(units: Record<string, any>[]) {
  const roles = new Set(units.map((u) => military_role(u)));
  const domains = new Set(units.map((u) => u.domain));
  const markup: string =
    (roles.size === 1 && detailed_symbol([...roles][0])) ||
    army_symbol(
      domains.size === 1 && roles.size === 1 ? [...domains][0] : null,
    )[1];
  const d = markup.match(/ d="([^"]+)"/)![1];
  if (!shapes.has(d)) shapes.set(d, new Path2D(d));
  return shapes.get(d)!;
}
export function armyMarkers(
  groups: { owner: number; x: number; y: number; units: any[] }[],
  colors: Map<number, string>,
  at: Place,
): Marker[] {
  const stacks = new Map<string, number>();
  return groups.map((group) => {
    const tile = `${group.x},${group.y}`;
    const level = stacks.get(tile) ?? 0;
    stacks.set(tile, level + 1);
    return {
      id: `army:${group.owner}:${tile}`,
      kind: "army",
      position: at(group.x, group.y, LIFT + 0.05 + level * 0.9),
      tile: [group.x, group.y],
      owner: group.owner,
      text: "",
      priority: 300,
      need: 0,
      color: colors.get(group.owner) ?? "#ffffff",
      count: group.units.length,
      icon: icon(group.units),
    };
  });
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n));

function star(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  tips = 5,
  waist = 0.45,
) {
  c.beginPath();
  for (let i = 0; i < tips * 2; i++) {
    const angle = (i * Math.PI) / tips - Math.PI / 2,
      reach = i % 2 ? r * waist : r;
    c.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
  }
  c.closePath();
}
function diamond(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  c.moveTo(x, y - r);
  c.lineTo(x + r, y);
  c.lineTo(x, y + r);
  c.lineTo(x - r, y);
  c.closePath();
}

/** City marks as the flat map draws them. */
function cityMark(
  c: CanvasRenderingContext2D,
  { capital, ink, land }: Marker,
  x: number,
  y: number,
  hex: number,
  theme: Theme,
  stateColor: string,
) {
  // Styles without their own marker color use the label's ink on bare land.
  const plain = theme.city === "ink",
    line = plain ? ink!.color : theme.dark,
    face = plain ? land! : theme.city;
  const fill = (color: string) => {
    c.fillStyle = color;
    c.fill();
  };
  c.strokeStyle = line;
  if (capital === "city-state") {
    const r = clamp(hex * 0.44, 3.4, 8);
    c.lineWidth = Math.max(1, r * 0.22);
    diamond(c, x, y, r);
    fill(face);
    c.stroke();
    diamond(c, x, y, r * 0.46);
    fill(stateColor);
    return;
  }
  const r = capital
    ? clamp(hex * 0.58, 5.5, 10.5)
    : clamp(hex * 0.22, 1.7, 4.2);
  c.lineWidth = Math.max(1, r * (capital ? 0.17 : 0.4));
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  fill(capital && plain ? line : plain ? line : face);
  if (!plain) c.stroke();
  if (!capital) return;
  star(c, x, y, r * 0.73);
  fill(plain ? land! : theme.star);
}

export function drawMarkers(
  c: CanvasRenderingContext2D,
  markers: Marker[],
  view: {
    camera: PerspectiveCamera;
    width: number;
    height: number;
    pixels: number;
    grid: GlobeGrid;
    theme: Theme;
    stateColor: string;
    /** No buildings to mark cities close up. */
    flat: boolean;
    layers: Record<string, boolean>;
    mode: string;
    alphas: Map<string, number>;
    fade: number;
  },
): boolean {
  const { camera, theme } = view;
  const visible: {
    marker: Marker;
    x: number;
    y: number;
    hex: number;
    alpha: number;
  }[] = [];
  for (const marker of markers) {
    if (marker.kind === "city" && !view.layers.cities) continue;
    if (marker.kind === "wonder" && !view.layers.wonders) continue;
    const { position } = marker;
    const length = position.length();
    const toCamera = camera.position.clone().sub(position);
    const distance = toCamera.length();
    // Markers fade as their ground turns edge-on, before the horizon hides it.
    const facing = toCamera.dot(position) / (distance * length);
    const limb = smoothstep(0.06, 0.24, facing);
    if (!limb) continue;
    const p = position.clone().project(camera);
    const x = ((p.x + 1) / 2) * view.width,
      y = ((1 - p.y) / 2) * view.height;
    if (x < -80 || y < -40 || x > view.width + 80 || y > view.height + 40)
      continue;
    const latitude = Math.asin(position.y / length);
    visible.push({
      marker,
      x,
      y,
      hex: (view.grid.hexRadius(latitude) * view.pixels) / distance,
      alpha: limb * (marker.faded ? 0.25 : 1),
    });
  }
  visible.sort(
    (a, b) =>
      b.marker.priority - a.marker.priority ||
      a.marker.id.localeCompare(b.marker.id),
  );
  const taken: [number, number, number, number][] = [];
  const free = (box: [number, number, number, number]) =>
    !taken.some(
      (t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1],
    );
  c.lineJoin = "round";
  c.lineCap = "round";

  // Badges first, back to front; labels then avoid them.
  for (const { marker, x, y, hex, alpha } of [...visible].sort(
    (a, b) => a.y - b.y,
  )) {
    c.globalAlpha = alpha;
    if (marker.kind === "army") {
      const r = clamp(hex * 0.62, 2.6, hex > 40 ? 18 : 14);
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = marker.color;
      c.strokeStyle = r < 6 ? "#1d2529" : "#fffaf0";
      c.lineWidth = r < 6 ? 1 : 1.6;
      c.fill();
      c.stroke();
      if (r < 6) continue;
      const ink =
        contrast("#fffaf0", marker.color) * 1.15 >=
        contrast("#1d2529", marker.color)
          ? "#fffaf0"
          : "#1d2529";
      c.save();
      c.translate(x, y);
      c.scale(r / 12.5, r / 12.5);
      c.strokeStyle = ink;
      c.lineWidth = 1.7;
      c.stroke(marker.icon!);
      c.restore();
      if (marker.count! > 1 && r > 7.5) {
        const size = r * 0.95;
        c.font = `700 ${size}px Arial, sans-serif`;
        const w = Math.max(size, c.measureText(String(marker.count)).width) + 3;
        c.beginPath();
        c.roundRect(x + r * 0.45, y + r * 0.2, w, size + 2, 3);
        c.fillStyle = "#1d2529";
        c.fill();
        c.fillStyle = "#fffaf0";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(
          String(marker.count),
          x + r * 0.45 + w / 2,
          y + r * 0.2 + size / 2 + 1.5,
        );
      }
      taken.push([x - r, y - r, x + r, y + r]);
    } else if (marker.kind === "wonder") {
      if (marker.ink) {
        star(c, x, y, clamp(hex * 0.45, 3.5, 9), 4, 0.37);
        c.strokeStyle = marker.ink.halo;
        c.lineWidth = 2;
        if (marker.ink.halo !== "none") c.stroke();
        c.fillStyle = marker.ink.color;
        c.fill();
        continue;
      }
      const r = clamp(hex * 0.34, 2.5, 7);
      diamond(c, x, y, r);
      c.fillStyle = marker.color;
      c.strokeStyle = "#f2d67b";
      c.lineWidth = r < 4 ? 1 : 1.6;
      c.fill();
      c.stroke();
    } else {
      // Close up, the buildings themselves mark the city.
      if (!view.flat) c.globalAlpha = alpha * (1 - smoothstep(24, 34, hex));
      if (view.mode === "army") c.globalAlpha *= 0.55;
      if (c.globalAlpha < 0.01) continue;
      if (marker.ink) cityMark(c, marker, x, y, hex, theme, view.stateColor);
      else if (marker.capital === "empire") {
        const r = clamp(hex * 0.62, 5.5, 10);
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fillStyle = "#fffaf0";
        c.strokeStyle = "#5f4a22";
        c.lineWidth = 1;
        c.fill();
        c.stroke();
        star(c, x, y, r * 0.78);
        c.fillStyle = theme.star === "ink" ? theme.dark : theme.star;
        c.fill();
      } else if (marker.capital === "city-state") {
        const r = clamp(hex * 0.42, 3, 7);
        diamond(c, x, y, r);
        c.fillStyle = view.stateColor;
        c.strokeStyle = "#fffaf0";
        c.lineWidth = 1.2;
        c.fill();
        c.stroke();
      } else {
        const r = clamp(hex * 0.2, 1.4, 3.6);
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.fillStyle = "#fffaf0";
        c.strokeStyle = "#1d2529";
        c.lineWidth = 1.1;
        c.fill();
        c.stroke();
      }
    }
  }

  let moving = false;
  const seen = new Set<string>();
  for (const { marker, x, y, hex, alpha } of visible) {
    if (!marker.text) continue;
    const need =
      view.mode === "army" && marker.need ? marker.need * 2 : marker.need;
    const size =
      (marker.capital === "empire" ? 12.5 : 11) + clamp((hex - 14) / 9, 0, 3.5);
    c.font = `${marker.kind === "wonder" || marker.cityState ? "italic 600" : "600"} ${size}px ${theme.font}`;
    const w = c.measureText(marker.text).width;
    const badge =
      marker.capital === "empire"
        ? clamp(hex * 0.62, 5.5, 10)
        : clamp(hex * 0.4, 3, 7);
    // Clear the rooftops around a city; a wonder's name hugs its marker.
    const lift = Math.max(
      badge + size * 0.75,
      marker.kind === "city" && !view.flat ? hex * 0.62 : 0,
    );
    const ly = y - lift;
    const box: [number, number, number, number] = [
      x - w / 2 - 3,
      ly - size * 0.6,
      x + w / 2 + 3,
      ly + size * 0.6,
    ];
    const show = hex >= need && free(box);
    if (show) taken.push(box);
    seen.add(marker.id);
    const old = view.alphas.get(marker.id) ?? 0;
    const goal = show ? 1 : 0;
    const now =
      goal > old
        ? Math.min(goal, old + view.fade)
        : Math.max(goal, old - view.fade);
    view.alphas.set(marker.id, now);
    if (now !== goal) moving = true;
    if (!now) continue;
    c.globalAlpha = now * alpha;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineWidth = 3.2;
    const ink = marker.ink ?? {
      color: theme.globe.city,
      halo: theme.globe.cityHalo,
    };
    c.strokeStyle = ink.halo;
    c.fillStyle = ink.color;
    if (ink.halo !== "none") c.strokeText(marker.text, x, ly);
    c.fillText(marker.text, x, ly);
  }
  for (const id of view.alphas.keys())
    if (!seen.has(id)) view.alphas.delete(id);
  c.globalAlpha = 1;
  return moving;
}
