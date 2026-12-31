/** The three.js scene, camera and gestures. Knows nothing about the page's UI. */
import {
  AmbientLight,
  BackSide,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  empireLabelPlaces,
  globeDrawing,
  drawingPoint,
  globeGrid,
  tilePainter,
  viewConfig,
  type GlobeGrid,
  type GlobeMode,
} from "../../../core/src/globe.js";
import {
  DEFAULT_STYLE,
  armyGroups,
  cultureSources,
  empireLabel,
  territoryReligion,
  type Tile,
  type World,
} from "../../../core/src/index.js";
import { isDark, mixColor } from "../../../core/src/color.js";
import {
  SOURCE_OUTLINE,
  cultureCss,
} from "../../../core/src/culture_present.js";
import {
  THEMES,
  empireInk,
  fadedLand,
  labelInk,
  viewColors,
} from "../../../core/src/presentation.js";
import type { SurfaceDrawing } from "../../../core/src/cartography.js";
import { STYLES } from "../../../core/src/styles.js";
import { Drape, type Region } from "./drape.js";
import { LAND, buildGlobe, nameplate, ringGeometry, surface } from "./mesh.js";
import {
  LIFT,
  cityMarkers,
  armyMarkers,
  drawMarkers,
  wonderMarkers,
  type Marker,
} from "./markers.js";

export type StyleName = keyof typeof STYLES;
export type Focus =
  { kind: "civ"; id: number } | { kind: "faith"; id: number | null } | null;
export type Layer =
  "names" | "cities" | "wonders" | "borders" | "roads" | "rivers" | "hexGrid";

/** Room around the globe. The map styles themselves stay in core. */
export const STAGES: Record<
  string,
  { inner: string; outer: string; glow: string; haze: number; stars: number }
> = {
  atlas: {
    inner: "#1b3a4b",
    outer: "#08131a",
    glow: "#8ccbe2",
    haze: 0.6,
    stars: 0.75,
  },
  parchment: {
    inner: "#f4e9ce",
    outer: "#b99c69",
    glow: "#fff4d2",
    haze: 0.7,
    stars: 0,
  },
  minimalist: {
    inner: "#ffffff",
    outer: "#d5dee2",
    glow: "#ffffff",
    haze: 0.6,
    stars: 0,
  },
  wall: {
    inner: "#fdfcf8",
    outer: "#c5d3da",
    glow: "#ffffff",
    haze: 0.8,
    stars: 0,
  },
  midnight: {
    inner: "#13222f",
    outer: "#04080c",
    glow: "#4f9ec4",
    haze: 0.55,
    stars: 0.9,
  },
};

/**
 * Light for each kind of ground. Where the ground carries the map's drawing,
 * key and fill together add up to its true colors; a flat sheet barely shades.
 */
const LIGHT = {
  modeled: { key: 2.75, warm: "#fff4e0", fill: 1.15, cool: "#dfeaf8" },
  raised: { key: 1.5, warm: "#fffaf0", fill: 1.95, cool: "#f3f7ff" },
  flat: { key: 0.55, warm: "#ffffff", fill: 2.6, cool: "#ffffff" },
};
/** How long the camera must rest before the view is redrawn sharply. */
const REST = 140;
const FOV = 32;
/** How far zooming out goes, as a multiple of the whole-globe distance. */
const FARTHEST = 3;
/** Halfway keeps hexes near-regular without shrinking northern empires much. */
const EVENNESS = 0.5;
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const direction = (longitude: number, latitude: number) =>
  new Vector3(
    Math.cos(latitude) * Math.sin(longitude),
    Math.sin(latitude),
    Math.cos(latitude) * Math.cos(longitude),
  );
const reducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Everything a frame shows, so that it changes all at once. */
interface Shown {
  world: World;
  grid: GlobeGrid;
  style: StyleName;
  mode: GlobeMode;
  /** What is spotlighted. The tourism view shows a source instead. */
  focus: Focus;
  source: number | null;
}
const alliesOf = (world: World, id: number | null) =>
  world.civilizations
    .filter((c) => c.allianceKnown === true && c.ally === id)
    .map((c) => c.id);
/** Colors the map's drawing, hides its layers and fades what is out of focus. */
function drawingCss(
  { world, mode, focus, source }: Shown,
  layers: Record<Layer, boolean>,
) {
  const parts: Partial<Record<Layer, string>> = {
    borders:
      ".border,[data-surface=ribbon],[data-surface=water-edge],[data-surface=outline]",
    roads: ".route",
    rivers: ".river",
    hexGrid: ".hex-grid",
  };
  let css = mode === "culture" ? cultureCss(world, source) : "";
  for (const [layer, selector] of Object.entries(parts))
    if (!layers[layer as Layer]) css += `${selector}{display:none}`;
  if (focus?.kind === "civ") {
    const kept = [focus.id, ...alliesOf(world, focus.id)];
    css += `[data-owner]{opacity:.16}${kept.map((id) => `[data-owner="${id}"]`)}{opacity:1}`;
  } else if (focus)
    css += `.religion-territory{opacity:.16}.religion-territory[data-religion-id="${focus.id ?? "unknown"}"]{opacity:1}`;
  return css;
}

/** Fades by how closely each sight line passes the globe's limb. */
const glowShader = {
  vertexShader: `varying vec3 vWorld;
    void main() {
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: `uniform vec3 glow; uniform float strength; varying vec3 vWorld;
    void main() {
      vec3 ray = normalize(vWorld - cameraPosition);
      float pass = length(cross(cameraPosition, ray));
      float a = pass > 1.0
        ? exp((1.0 - pass) / 0.035) * smoothstep(1.3, 1.05, pass)
        : 0.7 * pow(pass, 34.0);
      gl_FragColor = vec4(glow, a * strength);
      #include <colorspace_fragment>
    }`,
};

export class GlobeView {
  readonly canvas = document.createElement("canvas");
  private overlay = document.createElement("canvas");
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.05, 60);
  private key = new DirectionalLight("#fff4e0", 2.75);
  private fill = new AmbientLight("#dfeaf8", 1.15);
  private raycaster = new Raycaster();
  private ocean: Mesh<BufferGeometry, Material>;
  private land: Mesh<BufferGeometry, MeshLambertMaterial>;
  /** Raised land with the map's drawing on it. */
  private sheet: Mesh<BufferGeometry, MeshLambertMaterial>;
  private drape: Drape;
  private drawing: { of: Shown; surface: SurfaceDrawing | null } | null = null;
  private grounds: Record<"plain" | "sea" | "paper", Material>;
  /** The sheet's stand-in for when the drawing could not be loaded. */
  private bare = new MeshLambertMaterial({ vertexColors: true });
  private borders: Mesh<BufferGeometry, MeshLambertMaterial>;
  private roads: Mesh<BufferGeometry, MeshLambertMaterial>;
  private rivers: Mesh<BufferGeometry, MeshLambertMaterial>;
  private hexGrid: LineSegments<BufferGeometry, LineBasicMaterial>;
  private stars: Points<BufferGeometry, PointsMaterial>;
  private glow: Mesh<BufferGeometry, ShaderMaterial>;
  private hoverRing: Mesh<BufferGeometry, MeshBasicMaterial>;
  private selectRing: Mesh<BufferGeometry, MeshBasicMaterial>;
  private plates: {
    mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
    owner: number;
    latitude: number;
    tall: number;
  }[] = [];
  private markers: Marker[] = [];
  private alphas = new Map<string, number>();

  private world: World | null = null;
  private grid: GlobeGrid | null = null;
  private tiles = new Map<string, Tile>();
  private style: StyleName = "atlas";
  private mode: GlobeMode = "political";
  private focus: Focus = null;
  private layers: Record<Layer, boolean> = {
    names: true,
    cities: true,
    wonders: true,
    borders: true,
    roads: true,
    rivers: true,
    hexGrid: true,
  };

  private longitude = 0;
  private latitude = 0.2;
  private altitude = 3;
  private targetAltitude = 3;
  private velocity = [0, 0];
  private flight: {
    from: number[];
    to: number[];
    start: number;
    length: number;
    arc: number;
  } | null = null;
  private insets = { left: 0, bottom: 0 };
  private size = [1, 1];
  private running = false;
  private frame = 0;
  private last = 0;
  private dirty = true;
  private spinning = false;
  private hovered = "";

  constructor(
    private stage: HTMLElement,
    private events: {
      hover(tile: Tile | null, x: number, y: number): void;
      select(tile: Tile | null): void;
      spin(on: boolean): void;
    },
  ) {
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
    });
    this.renderer.setClearAlpha(0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "application");
    this.canvas.setAttribute(
      "aria-label",
      "Globe. Arrow keys rotate, plus and minus zoom, 0 resets, Escape clears the selection.",
    );
    this.overlay.setAttribute("aria-hidden", "true");
    this.overlay.className = "globe-overlay";
    stage.prepend(this.canvas, this.overlay);

    const empty = () => new BufferGeometry();
    // Layers sit fractions of a hex apart, so bias depth toward the later ones.
    const decal = (order: number) =>
      new MeshLambertMaterial({
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -order,
        polygonOffsetUnits: -order,
      });
    this.drape = new Drape(this.renderer.capabilities);
    const gloss = { specular: "#3d5058", shininess: 26 };
    const map = this.drape.world;
    this.grounds = {
      plain: new MeshPhongMaterial({ vertexColors: true, ...gloss }),
      sea: this.drape.dress(new MeshPhongMaterial({ map, ...gloss })),
      paper: this.drape.dress(new MeshLambertMaterial({ map })),
    };
    this.ocean = new Mesh(empty(), this.grounds.plain);
    this.sheet = new Mesh(empty(), this.grounds.paper as MeshLambertMaterial);
    this.sheet.castShadow = true;
    this.land = new Mesh(
      empty(),
      new MeshLambertMaterial({ vertexColors: true }),
    );
    this.land.castShadow = true;
    this.borders = new Mesh(empty(), decal(1));
    this.roads = new Mesh(empty(), decal(2));
    this.rivers = new Mesh(empty(), decal(3));
    for (const mesh of [
      this.ocean,
      this.land,
      this.sheet,
      this.borders,
      this.roads,
      this.rivers,
    ])
      mesh.receiveShadow = true;
    this.hexGrid = new LineSegments(
      empty(),
      new LineBasicMaterial({ transparent: true, opacity: 0.22 }),
    );
    const ring = (opacity: number) => {
      const mesh = new Mesh(
        empty(),
        new MeshBasicMaterial({
          transparent: true,
          opacity,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        }),
      );
      mesh.visible = false;
      mesh.renderOrder = 2;
      return mesh;
    };
    this.hoverRing = ring(0.6);
    this.selectRing = ring(1);
    this.glow = new Mesh(
      new SphereGeometry(1.32, 64, 32),
      new ShaderMaterial({
        ...glowShader,
        uniforms: { glow: { value: new Color() }, strength: { value: 1 } },
        side: BackSide,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.glow.renderOrder = 4;
    this.stars = new Points(
      empty(),
      new PointsMaterial({
        size: 1.6,
        sizeAttenuation: false,
        color: "#dcecf4",
        transparent: true,
        depthWrite: false,
      }),
    );
    const points: number[] = [];
    for (let i = 0; i < 900; i++) {
      // A golden-angle walk with uneven steps reads as scattered, and repeats.
      const z = 1 - (2 * (i + 0.5)) / 900,
        angle = i * i * 0.7548776662,
        r = Math.sqrt(1 - z * z);
      points.push(40 * r * Math.cos(angle), 40 * z, 40 * r * Math.sin(angle));
    }
    this.stars.geometry.setAttribute(
      "position",
      new Float32BufferAttribute(points, 3),
    );
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.normalBias = 0.002;
    this.key.shadow.radius = 3;
    this.scene.add(
      this.fill,
      this.key,
      this.key.target,
      this.stars,
      this.ocean,
      this.land,
      this.sheet,
      this.borders,
      this.roads,
      this.rivers,
      this.hexGrid,
      this.hoverRing,
      this.selectRing,
      this.glow,
    );
    this.listen();
    new ResizeObserver(() => this.resize()).observe(stage);
  }

  // --- Content -------------------------------------------------------------

  /** `surface` is the political drawing, if the caller already has it. */
  show(
    world: World,
    style: StyleName,
    mode: GlobeMode,
    reset: boolean,
    surface?: SurfaceDrawing | null,
  ) {
    const old = this.grid;
    const grid = globeGrid(world.game, EVENNESS);
    if (style !== this.style || !old) {
      const config: any = { ...DEFAULT_STYLE, ...STYLES[style] };
      this.style = style;
      this.layers.roads = config.showRoads;
      this.layers.rivers = config.showRivers;
      this.layers.hexGrid = config.showHexGrid;
    }
    this.world = world;
    this.grid = grid;
    this.mode = mode;
    this.tiles = new Map(world.tiles.map((t) => [`${t.x},${t.y}`, t]));
    const home =
      reset ||
      !old ||
      old.columns !== grid.columns ||
      old.height !== grid.height;
    if (home) {
      this.focus = null;
      this.select(null);
      this.home(true);
    }
    this.checkSource();
    if (surface && mode === "political")
      this.drawing = { of: this.current(), surface };
    this.rebuild();
  }
  setMode(mode: GlobeMode) {
    this.mode = mode;
    if (this.focus?.kind === "faith") this.focus = null;
    this.checkSource();
    this.rebuild();
  }
  /** Only empires with recorded influence can be picked in the tourism view. */
  private checkSource() {
    if (
      this.mode === "culture" &&
      this.focus &&
      !cultureSources(this.world!).includes(this.focus.id!)
    )
      this.focus = null;
  }
  setFocus(focus: Focus) {
    this.focus = focus;
    this.rebuild();
  }
  getFocus() {
    return this.focus;
  }
  /** The empire whose tourism influence is shown, if any. */
  getSource() {
    return this.mode === "culture" ? (this.focus?.id ?? null) : null;
  }
  getLayers() {
    return { ...this.layers };
  }
  setLayer(layer: Layer, on: boolean) {
    this.layers[layer] = on;
    this.applyLayers();
    // The map's drawing has these lines in it.
    if (this.shown && THEMES[this.shown.style].globeDrawing)
      if (["borders", "roads", "rivers", "hexGrid"].includes(layer))
        this.rebuild();
  }

  private current(): Shown {
    return {
      world: this.world!,
      grid: this.grid!,
      style: this.style,
      mode: this.mode,
      focus: this.mode === "culture" ? null : this.focus,
      source: this.getSource(),
    };
  }
  private shown: Shown | null = null;
  private building = false;
  private stale = false;
  /**
   * Prepares the current state and then shows it in one step. Changes that
   * arrive meanwhile wait for the next round, so a fast replay still moves.
   */
  private async rebuild() {
    this.stale = true;
    if (this.building) return;
    this.building = true;
    try {
      while (this.stale && this.world && this.grid) {
        this.stale = false;
        const next = this.current();
        const surface = this.drawingFor(next);
        if (!surface) this.compose(next, null);
        else {
          let hang: (() => void) | null = null;
          try {
            hang = await this.drape.load(
              surface,
              drawingCss(next, this.layers),
            );
          } catch {
            // Without the drawing, tiles still have their plain colors.
          }
          this.compose(next, hang);
        }
      }
    } finally {
      this.building = false;
    }
  }
  /** Drawing the map takes a moment; layers and focus only restyle it. */
  private drawingFor(next: Shown) {
    const of = this.drawing?.of;
    if (
      !of ||
      of.world !== next.world ||
      of.style !== next.style ||
      of.mode !== next.mode
    )
      this.drawing = {
        of: next,
        surface: globeDrawing(
          next.world,
          next.grid,
          STYLES[next.style],
          next.mode,
        ),
      };
    return this.drawing!.surface;
  }

  private compose(next: Shown, hang: (() => void) | null) {
    this.shown = next;
    const { world, grid, style, mode, focus, source } = next;
    const config = viewConfig(STYLES[style], mode);
    const theme = THEMES[style];
    const stage = STAGES[style];
    const drawing = theme.globeDrawing;
    const flat = drawing === "flat";
    const civs = viewColors(world, config, mode);
    const paint = tilePainter(world, config, mode, source);
    /** Land shows a measurement, so labels have to suit any color. */
    const measured = mode === "religion" || mode === "culture";
    const kept = focus?.kind === "civ" ? alliesOf(world, focus.id) : [];
    const inFocus = (owner: number | null) =>
      focus?.kind !== "civ" || owner === focus.id || kept.includes(owner!);
    hang?.();
    const faded = fadedLand(config);
    const mute = (color: string) => mixColor(color, faded, 0.86);
    const geometry = buildGlobe(
      world,
      grid,
      {
        tile: (tile) => {
          const color = paint(tile);
          if (!focus || tile.landWater !== "land") return color;
          if (focus.kind === "faith")
            return territoryReligion(world, tile) === focus.id &&
              tile.owner !== null
              ? color
              : mute(color);
          return tile.owner === null ? mute(color) : color;
        },
        owner: (id) => civs.line.get(id) ?? config.unownedColor,
        mute: (color, owner) =>
          owner !== null && !inFocus(owner) ? mute(color) : color,
        water: config.oceanColor,
        border: config.borderColor,
        road: config.roadColor,
        railroad: config.railroadColor,
        river: config.riverColor,
        grid: theme.grid.color,
        ice: flat ? theme.ice.fill : theme.globeIce,
        rock: theme.rock,
        leaf: theme.leaf,
        bright: theme.globeBright,
        landBorder:
          mode === "culture"
            ? (id) =>
                id !== source
                  ? config.borderColor
                  : isDark(config.borderColor)
                    ? theme.pale
                    : SOURCE_OUTLINE.stroke
            : undefined,
      },
      // Terrain view leaves out territory, as the flat map does.
      { borders: mode !== "physical", drawing },
    );
    for (const name of [
      "ocean",
      "land",
      "sheet",
      "borders",
      "roads",
      "rivers",
      "hexGrid",
    ] as const) {
      this[name].geometry.dispose();
      this[name].geometry = geometry[name];
    }
    this.hexGrid.material.color.set(theme.grid.color);
    this.ocean.material =
      this.grounds[hang ? (flat ? "paper" : "sea") : "plain"];
    this.sheet.material = hang
      ? (this.grounds.paper as MeshLambertMaterial)
      : this.bare;
    // Tourism has a color scale to match, so nothing may brighten its land.
    const light = LIGHT[drawing ?? (mode === "culture" ? "raised" : "modeled")];
    this.key.color.set(light.warm);
    this.key.intensity = light.key;
    this.fill.color.set(light.cool);
    this.fill.intensity = light.fill;

    for (const { mesh } of this.plates) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    this.plates = [];
    /** Ground color below a label; its x may run past the seam. */
    const under = (x: number, y: number) => {
      const { columns } = grid;
      const tile = this.tiles.get(
        `${((x % columns) + columns) % columns},${y}`,
      );
      return tile ? paint(tile) : config.oceanColor;
    };
    const byId = new Map(world.civilizations.map((c) => [c.id, c]));
    for (const place of empireLabelPlaces(world, grid)) {
      const civ = byId.get(place.owner);
      if (civ?.kind !== "major") continue;
      const ink = drawing
        ? empireInk(
            theme,
            under(Math.floor(place.x / 2), place.y / 3),
            civs.line.get(place.owner)!,
            measured,
          )
        : { color: theme.globe.name, halo: theme.globe.nameHalo };
      const { geometry, texture, tiles } = nameplate(
        grid,
        empireLabel(civ, config.empireLabels),
        place,
        {
          font: theme.title,
          fill: ink.color,
          halo: ink.halo,
          lift: flat ? 0.02 : LAND + 0.1,
        },
      );
      const mesh = new Mesh(
        geometry,
        new MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.plates.push({
        mesh,
        owner: place.owner,
        latitude: grid.project(place.x, place.y)[1],
        tall: tiles,
      });
    }

    /** Heights are above the ground; a flat sheet has nothing to clear. */
    const at = (x: number, y: number, h: number) =>
      new Vector3(
        ...surface(grid, ...grid.center(x, y), flat ? h - LIFT : LAND + h),
      );
    this.markers = [
      ...(mode === "army" ? armyMarkers(armyGroups(world), civs.line, at) : []),
      ...cityMarkers(world, civs.line, at),
      ...wonderMarkers(world, at, !flat),
    ];
    if (drawing)
      for (const marker of this.markers) {
        marker.land = under(...marker.tile);
        marker.ink = labelInk(theme, marker.land, measured);
      }
    for (const marker of this.markers)
      marker.faded =
        focus?.kind === "civ" &&
        marker.owner !== null &&
        !inFocus(marker.owner);

    this.glow.material.uniforms.glow.value.set(stage.glow);
    this.glow.material.uniforms.strength.value = stage.haze;
    this.stars.visible = stage.stars > 0;
    this.stars.material.opacity = stage.stars;
    const ring = isDark(config.oceanColor) ? "#fff7dc" : "#2b2a27";
    this.hoverRing.material.color.set(ring);
    this.selectRing.material.color.set(ring);
    this.unsharp = true;
    this.stage.style.background = `radial-gradient(circle at 55% 45%, ${stage.inner}, ${stage.outer})`;
    this.applyLayers();
  }

  private applyLayers() {
    this.borders.visible = this.layers.borders;
    this.roads.visible = this.layers.roads;
    this.rivers.visible = this.layers.rivers;
    this.hexGrid.visible = this.layers.hexGrid;
    this.dirty = true;
  }

  // --- Camera --------------------------------------------------------------

  setInsets(left: number, bottom: number) {
    this.insets = { left, bottom };
    this.dirty = true;
  }
  private get fit() {
    const [w, h] = this.size;
    const room =
      Math.min(w - this.insets.left, h - this.insets.bottom) / Math.max(1, h);
    const half = Math.tan((FOV * Math.PI) / 360) * 0.86 * Math.max(0.2, room);
    return 1 / Math.sin(Math.atan(half)) - 1;
  }
  private get closest() {
    return (this.grid?.hexRadius(this.latitude) ?? 0.06) * 8;
  }
  /** Face the settled part of the world with the whole globe in view. */
  home(jump = false) {
    if (!this.world || !this.grid) return;
    const sum = new Vector3();
    const owned = this.world.tiles.filter(
      (t) => t.landWater === "land" && t.owner !== null,
    );
    for (const t of owned)
      sum.add(direction(...this.grid.project(...this.grid.center(t.x, t.y))));
    let longitude = 0,
      latitude = 0;
    if (sum.length() > 1e-6) {
      sum.normalize();
      longitude = Math.atan2(sum.x, sum.z);
      latitude = Math.asin(sum.y);
    }
    latitude = Math.max(-0.35, Math.min(0.35, latitude));
    if (jump || reducedMotion()) {
      this.flight = null;
      this.longitude = longitude;
      this.latitude = latitude;
      this.altitude = this.targetAltitude = this.fit;
      this.velocity = [0, 0];
      this.dirty = true;
    } else this.fly(longitude, latitude, this.fit);
  }
  flyToTile(x: number, y: number, close = true) {
    if (!this.grid) return;
    const [longitude, latitude] = this.grid.project(...this.grid.center(x, y));
    const altitude = close
      ? this.grid.hexRadius(latitude) * 17
      : Math.min(this.altitude, this.fit * 0.62);
    this.fly(longitude, latitude, altitude);
  }
  private fly(longitude: number, latitude: number, altitude: number) {
    this.velocity = [0, 0];
    const turn = Math.PI * 2;
    const delta =
      ((((longitude - this.longitude + Math.PI) % turn) + turn) % turn) -
      Math.PI;
    const distance = Math.hypot(delta, latitude - this.latitude);
    this.flight = {
      from: [this.longitude, this.latitude, this.altitude],
      to: [this.longitude + delta, latitude, altitude],
      start: performance.now(),
      length: reducedMotion() ? 0 : 650 + 420 * Math.min(2, distance),
      arc: Math.max(
        0,
        Math.min(1, distance) * 0.9 - 0.3 * Math.max(this.altitude, altitude),
      ),
    };
    this.dirty = true;
  }
  zoomBy(factor: number) {
    this.flight = null;
    this.targetAltitude = Math.max(
      this.closest,
      Math.min(this.fit * FARTHEST, this.targetAltitude * factor),
    );
    this.dirty = true;
  }
  /** Off until asked for, and then on until turned off. */
  setSpin(on: boolean) {
    if (this.spinning === on) return;
    this.spinning = on;
    this.dirty = true;
    this.events.spin(on);
  }
  private aim() {
    const [w, h] = this.size;
    const camera = this.camera;
    const altitude = this.altitude;
    const normal = direction(this.longitude, this.latitude);
    const north = direction(this.longitude, this.latitude + Math.PI / 2);
    // Lean toward the horizon on approach, so relief stands up.
    const lean =
      0.92 * (1 - smoothstep(this.closest * 1.1, this.fit * 0.55, altitude));
    camera.position
      .copy(normal)
      .addScaledVector(normal, altitude * Math.cos(lean))
      .addScaledVector(north, -altitude * Math.sin(lean));
    camera.up.copy(north).addScaledVector(normal, Math.sin(lean));
    camera.lookAt(normal);
    camera.aspect = w / h;
    camera.near = altitude * 0.2;
    camera.setViewOffset(
      w,
      h,
      -this.insets.left / 2,
      this.insets.bottom / 2,
      w,
      h,
    );
    camera.updateMatrixWorld();
    // The light hangs over the viewer's shoulder, so the near side stays lit.
    const beam = new Vector3(-0.72, 0.4, 0.72)
      .normalize()
      .applyQuaternion(camera.quaternion)
      .lerp(normal, 0.2)
      .normalize();
    this.key.target.position.copy(normal);
    this.key.position.copy(normal).addScaledVector(beam, 2);
    this.key.target.updateMatrixWorld();
    const cast = altitude < this.fit * 0.7 && !this.flat;
    this.key.castShadow = cast;
    if (cast) {
      const reach = Math.max(0.12, Math.min(1, altitude * 0.95));
      const shadow = this.key.shadow.camera;
      shadow.left = shadow.bottom = -reach;
      shadow.right = shadow.top = reach;
      shadow.near = 0.8;
      shadow.far = 3.2;
      shadow.updateProjectionMatrix();
    }
  }

  // --- Frames --------------------------------------------------------------

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.resize();
    const loop = (now: number) => {
      if (!this.running) return;
      this.frame = requestAnimationFrame(loop);
      this.step(now);
    };
    this.frame = requestAnimationFrame(loop);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }
  private resize() {
    const w = this.stage.clientWidth,
      h = this.stage.clientHeight;
    if (!w || !h) return;
    const atFit = Math.abs(this.altitude - this.fit) < 0.02;
    this.size = [w, h];
    if (atFit) this.altitude = this.targetAltitude = this.fit;
    this.scale(Math.min(devicePixelRatio || 1, 2));
    this.dirty = true;
  }
  private scale(ratio: number) {
    const [w, h] = this.size;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.overlay.width = Math.round(w * ratio);
    this.overlay.height = Math.round(h * ratio);
  }
  private step(now: number) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.shown) return;
    if (this.flight) {
      const { from, to, start, length, arc } = this.flight;
      const t = length ? Math.min(1, (now - start) / length) : 1;
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      this.longitude = from[0] + (to[0] - from[0]) * e;
      this.latitude = from[1] + (to[1] - from[1]) * e;
      this.altitude =
        from[2] * (to[2] / from[2]) ** e + Math.sin(Math.PI * e) * arc;
      this.targetAltitude = this.altitude;
      if (t >= 1) this.flight = null;
      this.dirty = true;
    }
    // Holding the globe or flying to a place pauses the turn.
    if (this.spinning && !this.flight && !this.pointers.size) {
      this.longitude -= dt * 0.07;
      this.dirty = true;
    }
    if (!this.pointers.size && Math.hypot(...this.velocity) > 0.002) {
      this.longitude += this.velocity[0] * dt;
      this.latitude += this.velocity[1] * dt;
      const decay = Math.exp(-dt * 4.5);
      this.velocity = [this.velocity[0] * decay, this.velocity[1] * decay];
      this.dirty = true;
    }
    this.latitude = Math.max(-1.5, Math.min(1.5, this.latitude));
    if (!this.flight)
      this.targetAltitude = Math.max(this.closest, this.targetAltitude);
    if (Math.abs(this.targetAltitude / this.altitude - 1) > 0.001) {
      this.altitude +=
        (this.targetAltitude - this.altitude) * (1 - Math.exp(-dt * 12));
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = this.draw(dt);
      this.rested = now;
      this.unsharp = true;
    }
    const drawing = THEMES[this.shown.style].globeDrawing;
    if (!drawing) return;
    if (this.drape.step(dt)) this.dirty = true;
    // Turning never rests, so it gets a patch with room ahead now and then.
    const turning = this.spinning && !this.flight && !this.pointers.size;
    if (!this.unsharp || this.pointers.size) return;
    if (now - this.rested < REST && !(turning && now > this.sharpened)) return;
    this.sharpened = now + 700;
    this.sharpen(turning);
  }
  private rested = 0;
  private sharpened = 0;
  private unsharp = true;
  /** Redraws the part of the map in view at the screen's own resolution. */
  private async sharpen(turning: boolean, now = false) {
    this.unsharp = false;
    const view = this.region();
    if (!view) return;
    const [region, density] = view;
    if (this.drape.covers(region, density)) return;
    // Room to nudge the view, and to turn into, before it needs another.
    const [u, v, du, dv] = region;
    const ahead = du * (turning ? 0.5 : 0.08),
      behind = du * 0.08,
      above = dv * 0.08;
    const low = Math.max(0, v - above);
    const width = Math.min(1, du + ahead + behind);
    await this.drape.sharpen(
      [u - ahead, low, width, Math.min(1, v + dv + above) - low],
      density,
      now,
    );
    this.dirty = true;
  }
  /** What the camera sees of the drawing, and the pixels a turn of it needs. */
  private region(): [Region, number] | null {
    const { grid } = this.shown!;
    const [w, h] = this.size;
    let west = Infinity,
      east = -Infinity,
      south = Infinity,
      north = -Infinity;
    for (let i = 0; i <= 12; i++)
      for (let j = 0; j <= 10; j++) {
        const hit = this.pick((w * i) / 12, (h * j) / 10);
        if (!hit) continue;
        const turn = 2 * Math.PI;
        const across =
          ((((hit[0] - this.longitude + Math.PI) % turn) + turn) % turn) -
          Math.PI;
        const [, v] = drawingPoint(grid, ...grid.unproject(...hit));
        west = Math.min(west, across);
        east = Math.max(east, across);
        south = Math.min(south, v);
        north = Math.max(north, v);
      }
    if (east <= west || north <= south) return null;
    const turn = 2 * Math.PI;
    south = Math.max(0, south);
    north = Math.min(1, north);
    const pixels = h / (2 * Math.tan((FOV * Math.PI) / 360));
    const away = this.camera.position.distanceTo(
      direction(this.longitude, this.latitude),
    );
    // Hexes in the foreground of a leaning view are larger than the middle's.
    const hex = (Math.sqrt(3) * grid.hexRadius(this.latitude) * pixels) / away;
    return [
      [
        (this.longitude + west + Math.PI) / turn,
        south,
        (east - west) / turn,
        north - south,
      ],
      hex * 1.2 * grid.columns * (this.overlay.width / w),
    ];
  }
  /** Returns whether label fades still need another frame. */
  private draw(dt: number) {
    this.aim();
    const [w, h] = this.size;
    const pixels = h / (2 * Math.tan((FOV * Math.PI) / 360));
    const { grid, style, mode, focus } = this.shown!;
    const theme = THEMES[style];
    const middle = direction(this.longitude, this.latitude);
    const away = this.camera.position.distanceTo(middle);
    for (const { mesh, owner, latitude, tall } of this.plates) {
      const height = (tall * grid.hexRadius(latitude) * pixels) / away;
      const focused = focus?.kind !== "civ" || focus.id === owner;
      mesh.material.opacity =
        (focused ? 1 : 0.2) *
        smoothstep(6, 11, height) *
        (1 - smoothstep(70, 125, height));
      mesh.visible = this.layers.names && mesh.material.opacity > 0.01;
    }
    this.renderer.render(this.scene, this.camera);
    const context = this.overlay.getContext("2d")!;
    const ratio = this.overlay.width / w;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, w, h);
    return drawMarkers(context, this.markers, {
      camera: this.camera,
      width: w,
      height: h,
      pixels,
      grid,
      theme,
      stateColor: STYLES[style].cityStateLabelColor,
      flat: theme.globeDrawing === "flat",
      layers: this.layers,
      mode,
      alphas: this.alphas,
      fade: reducedMotion() ? 1 : dt * 7,
    });
  }

  /** The current view with its backdrop, at twice the screen's resolution. */
  async exportPng(): Promise<Blob> {
    const [w, h] = this.size;
    const ratio = Math.min(4, 4096 / Math.max(w, h), 2);
    const output = document.createElement("canvas");
    const insets = this.insets;
    // The panel is not in the picture, so the globe can take the middle.
    this.insets = { left: 0, bottom: 0 };
    this.hoverRing.visible = false;
    this.scale(ratio);
    try {
      this.aim();
      if (THEMES[this.shown!.style].globeDrawing)
        await this.sharpen(false, true);
      for (let i = 0; i < 12 && this.draw(1); i++);
      output.width = this.overlay.width;
      output.height = this.overlay.height;
      const context = output.getContext("2d")!;
      const { inner, outer } = STAGES[this.shown!.style];
      const [cx, cy] = [output.width * 0.55, output.height * 0.45];
      const backdrop = context.createRadialGradient(
        cx,
        cy,
        0,
        cx,
        cy,
        Math.hypot(cx, output.height - cy),
      );
      backdrop.addColorStop(0, inner);
      backdrop.addColorStop(1, outer);
      context.fillStyle = backdrop;
      context.fillRect(0, 0, output.width, output.height);
      context.drawImage(this.canvas, 0, 0, output.width, output.height);
      context.drawImage(this.overlay, 0, 0);
    } finally {
      this.insets = insets;
      this.resize();
    }
    return new Promise((resolve, reject) =>
      output.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("Could not create the PNG")),
        "image/png",
      ),
    );
  }

  // --- Pointer and keys ----------------------------------------------------

  private pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private pinch = 0;
  private lastMove = 0;

  private get flat() {
    return THEMES[this.shown?.style ?? this.style].globeDrawing === "flat";
  }
  /** The tile under a screen point; null over the caps and off the globe. */
  tileAt(x: number, y: number): Tile | null {
    const hit = this.pick(x, y);
    const place = hit && this.grid!.tileAt(...hit);
    return place ? (this.tiles.get(`${place[0]},${place[1]}`) ?? null) : null;
  }
  private pick(x: number, y: number): [number, number] | null {
    if (!this.grid) return null;
    const [w, h] = this.size;
    this.raycaster.setFromCamera(
      new Vector2((x / w) * 2 - 1, 1 - (y / h) * 2),
      this.camera,
    );
    const { origin, direction: ray } = this.raycaster.ray;
    const radius = this.flat
      ? 1
      : 1 + 0.12 * this.grid.hexRadius(this.latitude);
    const b = origin.dot(ray);
    const d = b * b - origin.lengthSq() + radius * radius;
    if (d < 0) return null;
    const hit = origin.clone().addScaledVector(ray, -b - Math.sqrt(d));
    return [Math.atan2(hit.x, hit.z), Math.asin(hit.y / radius)];
  }
  private ring(mesh: Mesh, tile: Tile | null) {
    mesh.visible = Boolean(tile);
    if (tile && this.grid) {
      mesh.geometry.dispose();
      mesh.geometry = ringGeometry(
        this.grid,
        tile.x,
        tile.y,
        this.flat ? 0.01 : LAND + 0.06,
      );
    }
    this.dirty = true;
  }
  select(tile: Tile | null) {
    this.ring(this.selectRing, tile);
    this.events.select(tile);
  }
  private hover(tile: Tile | null, x: number, y: number) {
    const key = tile ? `${tile.x},${tile.y}` : "";
    if (key !== this.hovered) {
      this.hovered = key;
      this.ring(this.hoverRing, tile);
    }
    this.events.hover(tile, x, y);
  }
  private pan(dx: number, dy: number) {
    const [, h] = this.size;
    const world =
      (2 * Math.tan((FOV * Math.PI) / 360) * this.altitude) / Math.max(1, h);
    const longitude = (-dx * world) / Math.max(0.3, Math.cos(this.latitude)),
      latitude = dy * world;
    this.longitude += longitude;
    this.latitude += latitude;
    this.dirty = true;
    return [longitude, latitude];
  }
  private listen() {
    const canvas = this.canvas;
    const point = (e: MouseEvent) => {
      const box = canvas.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const spread = () => {
      const [a, b] = [...this.pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, point(e));
      this.flight = null;
      this.velocity = [0, 0];
      this.targetAltitude = this.altitude;
      if (this.pointers.size === 1) this.moved = 0;
      if (this.pointers.size === 2) this.pinch = spread();
    });
    canvas.addEventListener("pointermove", (e) => {
      const p = point(e),
        previous = this.pointers.get(e.pointerId);
      if (!previous) {
        if (e.pointerType !== "touch")
          this.hover(this.tileAt(p.x, p.y), p.x, p.y);
        return;
      }
      const dx = p.x - previous.x,
        dy = p.y - previous.y;
      this.pointers.set(e.pointerId, p);
      this.moved += Math.hypot(dx, dy);
      if (this.moved < 4) return;
      canvas.classList.add("dragging");
      this.hover(null, 0, 0);
      const [longitude, latitude] = this.pan(
        dx / this.pointers.size,
        dy / this.pointers.size,
      );
      const now = performance.now(),
        dt = Math.max(8, now - this.lastMove) / 1000;
      this.lastMove = now;
      this.velocity = [
        this.velocity[0] * 0.6 + (longitude / dt) * 0.4,
        this.velocity[1] * 0.6 + (latitude / dt) * 0.4,
      ];
      if (this.pointers.size === 2) {
        const now = spread();
        if (this.pinch && now) this.zoomBy(this.pinch / now);
        this.pinch = now;
        this.velocity = [0, 0];
      }
    });
    const release = (e: PointerEvent, click: boolean) => {
      if (!this.pointers.delete(e.pointerId)) return;
      canvas.classList.remove("dragging");
      // A pause before letting go means "leave it here".
      if (performance.now() - this.lastMove > 70 || reducedMotion())
        this.velocity = [0, 0];
      this.dirty = true;
      if (click && this.moved < 4 && !this.pointers.size) {
        const p = point(e);
        this.select(this.tileAt(p.x, p.y));
      }
    };
    canvas.addEventListener("pointerup", (e) => release(e, true));
    canvas.addEventListener("pointercancel", (e) => release(e, false));
    canvas.addEventListener("pointerleave", () => this.hover(null, 0, 0));
    canvas.addEventListener("dblclick", (e) => {
      const p = point(e),
        tile = this.tileAt(p.x, p.y);
      if (tile) this.flyToTile(tile.x, tile.y);
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const p = point(e),
          before = this.targetAltitude;
        const lines = e.deltaMode === 1 ? 32 : 1;
        this.zoomBy(
          Math.exp(Math.max(-120, Math.min(120, e.deltaY * lines)) * 0.0018),
        );
        // Drift toward the pointer when zooming in, as on a flat map.
        const hit = this.targetAltitude < before && this.pick(p.x, p.y);
        if (!hit) return;
        const share = 1 - this.targetAltitude / before;
        const turn = Math.PI * 2;
        const delta =
          ((((hit[0] - this.longitude + Math.PI) % turn) + turn) % turn) -
          Math.PI;
        this.longitude += delta * share;
        this.latitude += (hit[1] - this.latitude) * share;
      },
      { passive: false },
    );
    canvas.addEventListener("keydown", (e) => {
      const step = this.size[1] * 0.12;
      const moves: Record<string, () => void> = {
        ArrowLeft: () => this.pan(step, 0),
        ArrowRight: () => this.pan(-step, 0),
        ArrowUp: () => this.pan(0, step),
        ArrowDown: () => this.pan(0, -step),
        "+": () => this.zoomBy(0.75),
        "=": () => this.zoomBy(0.75),
        "-": () => this.zoomBy(1.33),
        "0": () => this.home(),
        Escape: () => this.select(null),
      };
      if (!moves[e.key] || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      moves[e.key]();
    });
  }
}
