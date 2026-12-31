/** Globe page: wires the panel, card and toolbar to the three.js view. */
import { civilizationColors, type GlobeMode } from "../../../core/src/globe.js";
import { playerControl } from "../../../core/src/html.js";
import {
  armyGroups,
  empireLabel,
  militarySummary,
  modeProblem,
  religionAvailability,
  religionName,
  territoryReligion,
  type Tile,
  type World,
} from "../../../core/src/index.js";
import {
  CULTURE_HATCH,
  CULTURE_NEUTRAL,
  CULTURE_UNKNOWN,
  cultureColor,
  cultureExportMaximum,
  cultureExports,
  culturePair,
  cultureRanking,
  cultureSources,
  cultureTerritory,
} from "../../../core/src/culture_present.js";
import {
  cityReligionName,
  religionSummary,
} from "../../../core/src/religion.js";
import type { SurfaceDrawing } from "../../../core/src/cartography.js";
import { STYLES } from "../../../core/src/styles.js";
import { GlobeView, type Focus, type Layer, type StyleName } from "./view.js";

const el = (id: string) => document.getElementById(id) as any;
function element(tag: string, text?: any, className?: string): any {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}
const count = (n: number, one: string, many = one + "s") =>
  `${n} ${n === 1 ? one : many}`;

const TERRAIN: Record<string, string> = {
  TERRAIN_GRASS: "Grassland",
  TERRAIN_COAST: "Coast",
  TERRAIN_OCEAN: "Ocean",
};
/** FEATURE_FLOOD_PLAINS to "Flood plains", for keys without a saved name. */
function readable(key: string) {
  const words = key
    .replace(/^(TERRAIN|FEATURE|ROUTE)_/, "")
    .replaceAll("_", " ");
  return words[0] + words.slice(1).toLowerCase();
}
function terrainText(tile: Tile) {
  const parts = [
    tile.elevation === "mountain"
      ? "Mountain"
      : tile.terrain
        ? (TERRAIN[tile.terrain] ?? readable(tile.terrain))
        : tile.landWater === "land"
          ? "Land"
          : "Water",
  ];
  if (tile.elevation === "hills") parts.push("hills");
  if (tile.feature && !tile.naturalWonder)
    parts.push(readable(tile.feature).toLowerCase());
  return parts.join(", ");
}

/** A fill of the tourism view as a CSS background. */
const swatchFill = (fill: string) =>
  fill === CULTURE_UNKNOWN
    ? `repeating-linear-gradient(135deg, ${CULTURE_HATCH.ground} 0 3px, ${CULTURE_HATCH.line} 3px 5px)`
    : fill;

export class Globe {
  private view: GlobeView;
  private world: World | null = null;
  private style: StyleName = "atlas";
  private mode: GlobeMode = "political";
  private selected: Tile | null = null;
  private stacks = new Map<string, { owner: number; units: any[] }[]>();
  private unavailable: Partial<Record<GlobeMode, string>> = {};

  constructor() {
    this.view = new GlobeView(el("globe-stage"), {
      hover: (tile, x, y) => this.tip(tile, x, y),
      select: (tile) => this.card(tile),
      spin: (on) => el("globe-spin").setAttribute("aria-pressed", String(on)),
    });
    for (const button of el("globe-modes").querySelectorAll("button"))
      button.onclick = () => this.setMode(button.dataset.mode);
    el("globe-in").onclick = () => this.view.zoomBy(0.65);
    el("globe-out").onclick = () => this.view.zoomBy(1.5);
    el("globe-home").onclick = () => this.view.home();
    el("globe-spin").onclick = () =>
      this.view.setSpin(
        el("globe-spin").getAttribute("aria-pressed") !== "true",
      );
    for (const box of el("globe-layers").querySelectorAll("input"))
      box.onchange = () => this.view.setLayer(box.value as Layer, box.checked);
    el("globe-export").onclick = () => this.export();
    el("globe-find").oninput = () => this.find(false);
    el("globe-find").onkeydown = (e: KeyboardEvent) => {
      if (e.key === "Enter") this.find(true);
    };
    document.addEventListener("pointerdown", (e) => {
      const layers = el("globe-layers");
      if (!layers.contains(e.target)) layers.open = false;
    });
    new ResizeObserver(() => this.inset()).observe(el("globe-panel"));
    new ResizeObserver(() => this.inset()).observe(el("globe"));
  }

  show(
    world: World,
    style: StyleName,
    reset: boolean,
    captions: string[] | null,
    surface?: SurfaceDrawing | null,
  ) {
    this.style = style;
    this.world = world;
    el("globe").hidden = false;
    this.inset();
    this.stacks.clear();
    this.unavailable = {};
    try {
      for (const { owner, x, y, units } of armyGroups(world)) {
        const key = `${x},${y}`;
        if (!this.stacks.has(key)) this.stacks.set(key, []);
        this.stacks.get(key)!.push({ owner, units });
      }
    } catch (error) {
      this.unavailable.army = (error as Error).message;
    }
    if (!world.tiles.every((t) => typeof t.terrain === "string" && t.terrain))
      this.unavailable.physical = "Terrain needs matching game metadata.";
    const faith = religionAvailability(world);
    if (faith) this.unavailable.religion = faith;
    if (modeProblem(world, "culture"))
      this.unavailable.culture =
        "Tourism needs a save with readable tourism data. Replays do not record it.";
    if (this.unavailable[this.mode]) this.mode = "political";
    this.view.start();
    this.view.show(world, style, this.mode, reset, surface);
    if (this.selected)
      this.card(
        world.tiles.find(
          (t) => t.x === this.selected!.x && t.y === this.selected!.y,
        ) ?? null,
      );
    el("globe-turn").textContent =
      world.source.kind === "synthetic"
        ? "Synthetic demo"
        : `Turn ${world.game.turn ?? "?"}`;
    el("globe-summary").textContent =
      `${world.game.width} × ${world.game.height} hexes, ${count(world.cities.length, "city", "cities")}`;
    el("globe-caption").hidden = !captions;
    el("globe-caption").textContent = captions?.length
      ? captions.slice(0, 3).join(" · ")
      : "No major events recorded this turn.";
    el("globe-cities").replaceChildren(
      ...world.cities.map((city) => {
        const option = element("option");
        option.value = city.name;
        option.label = this.name(city.owner);
        return option;
      }),
    );
    const layers = this.view.getLayers();
    for (const box of el("globe-layers").querySelectorAll("input"))
      box.checked = layers[box.value as Layer];
    this.modes();
    this.roster();
  }
  hide() {
    el("globe").hidden = true;
    this.view.stop();
  }

  private name(owner: number | null) {
    const civ = this.world!.civilizations.find((c) => c.id === owner);
    return civ ? empireLabel(civ) : "Unclaimed";
  }
  private inset() {
    const wide = matchMedia("(min-width: 761px)").matches;
    const panel = el("globe-panel");
    this.view.setInsets(
      wide ? panel.offsetLeft + panel.offsetWidth : 0,
      wide ? 0 : el("globe").clientHeight - panel.offsetTop,
    );
  }
  private setMode(mode: GlobeMode) {
    if (this.unavailable[mode]) return;
    this.mode = mode;
    this.view.setMode(mode);
    this.modes();
    this.roster();
    if (this.selected) this.card(this.selected);
  }
  private modes() {
    for (const button of el("globe-modes").querySelectorAll("button")) {
      const mode = button.dataset.mode as GlobeMode;
      button.setAttribute("aria-pressed", String(mode === this.mode));
      button.disabled = Boolean(this.unavailable[mode]);
      button.title = this.unavailable[mode] ?? "";
    }
  }

  /** What the tourism colors mean, between the view buttons and the list. */
  private scale() {
    const scale = el("globe-scale");
    scale.hidden = this.mode !== "culture";
    if (scale.hidden) return;
    const world = this.world!,
      source = this.view.getSource();
    const ramp = element("div", undefined, "ramp");
    ramp.style.background = `linear-gradient(to right, ${cultureColor(0)}, ${cultureColor(200)})`;
    const ticks = element("div", undefined, "ticks");
    ticks.append(
      ...(source === null
        ? [0, cultureExportMaximum(world)]
        : ["0%", "100%", "200% or more"]
      ).map((text) => element("span", text)),
    );
    const key = (fill: string, text: string) => {
      const item = element("span", undefined, "key");
      const swatch = element("span", undefined, "swatch");
      swatch.style.background = swatchFill(fill);
      item.append(swatch, text);
      return item;
    };
    const notes = element("div", undefined, "keys");
    notes.append(key(CULTURE_NEUTRAL, "City-states and unclaimed land"));
    const owners = [...new Set(world.tiles.map((tile) => tile.owner))];
    if (
      owners.some(
        (id) => cultureTerritory(world, source, id).fill === CULTURE_UNKNOWN,
      )
    )
      notes.append(key(CULTURE_UNKNOWN, "Unknown"));
    scale.replaceChildren(
      element(
        "p",
        source === null
          ? "Total tourism each empire has exported"
          : "Tourism received, as a share of each empire’s lifetime culture",
      ),
      ramp,
      ticks,
      notes,
    );
  }

  private roster() {
    this.scale();
    const world = this.world!;
    const list = el("globe-roster");
    const focus = this.view.getFocus();
    const colors = civilizationColors(world, STYLES[this.style]).line;
    const scroll = list.scrollTop;
    list.replaceChildren();
    const row = (
      target: NonNullable<Focus>,
      color: string,
      name: string,
      detail: string,
      go: () => void,
    ) => {
      const on = focus?.kind === target.kind && focus.id === target.id;
      const button = element("button", undefined, "roster-row");
      const swatch = element("span", undefined, "swatch");
      swatch.style.background = color;
      button.append(swatch, element("span", name, "roster-name"));
      button.append(element("span", detail, "roster-detail"));
      button.setAttribute("aria-pressed", String(on));
      button.onclick = () => {
        this.view.setFocus(on ? null : target);
        if (!on) go();
        this.roster();
        // The numbers in it depend on the picked empire.
        if (this.mode === "culture" && this.selected) this.card(this.selected);
        // Rebuilding the list drops keyboard focus from the pressed row.
        const rows = [...list.querySelectorAll(".roster-row")];
        (
          rows.find((r) => r.dataset.key === button.dataset.key) as any
        )?.focus();
      };
      button.dataset.key = `${target.kind}:${target.id}`;
      return button;
    };
    const group = (title: string, rows: any[]) => {
      if (rows.length) list.append(element("h3", title), ...rows);
    };

    if (this.mode === "religion") {
      group(
        "Majority religion",
        religionSummary(world)
          .filter((faith) => faith.id !== null || faith.majorityCities)
          .map((faith) =>
            row(
              { kind: "faith", id: faith.id },
              faith.color,
              faith.name,
              count(faith.majorityCities, "city", "cities"),
              () => {
                const holy = faith.holyCities[0];
                if (holy) this.view.flyToTile(holy.x, holy.y, false);
              },
            ),
          ),
      );
      list.scrollTop = scroll;
      return;
    }
    const seatOf = (id: number) => {
      const own = world.cities.filter((c) => c.owner === id);
      return own.find((c) => c.capital === true) ?? own[0];
    };
    if (this.mode === "culture") {
      const source = this.view.getSource(),
        sources = cultureSources(world);
      group(
        source === null
          ? "Tourism exported"
          : `Influence from ${this.name(source)}`,
        cultureRanking(world).map(({ id, total }) => {
          const button = row(
            { kind: "civ", id },
            swatchFill(cultureTerritory(world, source, id).fill),
            this.name(id),
            source === null
              ? String(total ?? "Unknown")
              : id === source
                ? "Source"
                : this.influence(source, id),
            () => {
              const seat = seatOf(id);
              if (seat) this.view.flyToTile(seat.x, seat.y, false);
            },
          );
          button.disabled = !sources.includes(id);
          return button;
        }),
      );
      list.scrollTop = scroll;
      return;
    }
    const cities = new Map<number, any[]>();
    for (const city of world.cities) {
      if (!cities.has(city.owner)) cities.set(city.owner, []);
      cities.get(city.owner)!.push(city);
    }
    const forces = new Map<number, number>(
      this.mode === "army"
        ? militarySummary(world).map((s: any) => [s.owner, s.total])
        : [],
    );
    const civs = world.civilizations
      .filter((c) => cities.has(c.id) && c.kind !== "barbarian")
      .sort(
        (a, b) =>
          (forces.get(b.id) ?? 0) - (forces.get(a.id) ?? 0) ||
          cities.get(b.id)!.length - cities.get(a.id)!.length ||
          a.id - b.id,
      );
    const rows = (test: (civ: any) => boolean) =>
      civs.filter(test).map((civ) => {
        const own = cities.get(civ.id)!;
        const seat = seatOf(civ.id);
        const ally =
          civ.kind === "city-state" && civ.allianceKnown && civ.ally != null;
        return row(
          { kind: "civ", id: civ.id },
          colors.get(civ.id)!,
          empireLabel(civ),
          civ.kind === "city-state"
            ? ally
              ? `with ${this.name(civ.ally)}`
              : ""
            : this.mode === "army"
              ? count(forces.get(civ.id) ?? 0, "unit")
              : count(own.length, "city", "cities"),
          () => this.view.flyToTile(seat.x, seat.y, false),
        );
      });
    const human = (c: any) => playerControl(c) === "human";
    group("Players", rows(human));
    group(
      "Computer empires",
      rows((c) => c.kind === "major" && !human(c)),
    );
    if (this.mode !== "army")
      group(
        "City-states",
        rows((c) => c.kind === "city-state"),
      );
    list.scrollTop = scroll;
  }

  private find(always: boolean) {
    const query = el("globe-find").value.trim().toLowerCase();
    if (!query) return;
    const cities = this.world!.cities;
    const city =
      cities.find((c) => c.name.toLowerCase() === query) ??
      (always
        ? cities.find((c) => c.name.toLowerCase().includes(query))
        : undefined);
    if (!city) return;
    this.view.flyToTile(city.x, city.y);
    this.view.select(
      this.world!.tiles.find((t) => t.x === city.x && t.y === city.y) ?? null,
    );
  }

  private influence(source: number, target: number) {
    const { percent } = culturePair(this.world!, source, target);
    return percent === null ? "Unknown" : `${percent}%`;
  }
  /** Only living major empires send and receive tourism. */
  private countsForTourism(owner: number | null): owner is number {
    return cultureTerritory(this.world!, null, owner).fill !== CULTURE_NEUTRAL;
  }
  private tourismTip(owner: number | null) {
    if (!this.countsForTourism(owner)) return [];
    const source = this.view.getSource();
    return [
      source === null || source === owner
        ? `Tourism exported: ${cultureExports(this.world!, owner).total ?? "Unknown"}`
        : `Influence from ${this.name(source)}: ${this.influence(source, owner)}`,
    ];
  }
  /** Card rows: the owner's total, or what it receives from the picked empire. */
  private tourismRows(owner: number): [string, string][] {
    const world = this.world!,
      source = this.view.getSource();
    if (source === null || source === owner) {
      const { total, knownTargets, targets } = cultureExports(world, owner);
      return [
        [
          "Tourism exported",
          total === null
            ? `Unknown (${knownTargets} of ${targets} totals known)`
            : String(total),
        ],
      ];
    }
    const pair = culturePair(world, source, owner);
    const rows: [string, string][] = [
      ["Influence", this.influence(source, owner)],
      ["Tourism received", String(pair.influence ?? "Unknown")],
      ["Lifetime culture", String(pair.lifetime ?? "Unknown")],
    ];
    // Needs contact between the two, which CivMapper cannot read from saves.
    if (pair.level) rows.push(["Level", pair.level]);
    return rows;
  }

  private title(tile: Tile) {
    const city = this.world!.cities.find(
      (c) => c.x === tile.x && c.y === tile.y,
    );
    return city?.name ?? tile.naturalWonder?.name ?? terrainText(tile);
  }
  private tip(tile: Tile | null, x: number, y: number) {
    const tip = el("globe-tip");
    tip.hidden = !tile;
    if (!tile) return;
    const units =
      this.mode === "army" ? this.stacks.get(`${tile.x},${tile.y}`) : undefined;
    tip.replaceChildren(
      element("strong", this.title(tile)),
      ...(tile.owner !== null ? [element("span", this.name(tile.owner))] : []),
      ...(this.mode === "culture" ? this.tourismTip(tile.owner) : []).map(
        (line) => element("span", line),
      ),
      ...(units ?? []).map((s) =>
        element(
          "span",
          `${this.name(s.owner)}: ${count(s.units.length, "unit")}`,
        ),
      ),
    );
    const stage = el("globe-stage");
    const left = Math.min(x + 16, stage.clientWidth - tip.offsetWidth - 8);
    const top =
      y + 18 + tip.offsetHeight > stage.clientHeight
        ? y - tip.offsetHeight - 10
        : y + 18;
    tip.style.transform = `translate(${left}px, ${top}px)`;
  }
  private card(tile: Tile | null) {
    this.selected = tile;
    const card = el("globe-card");
    card.hidden = !tile;
    if (!tile || !this.world) return;
    const world = this.world;
    const city = world.cities.find((c) => c.x === tile.x && c.y === tile.y);
    const rows: [string, string][] = [];
    if (tile.owner !== null) rows.push(["Territory", this.name(tile.owner)]);
    else rows.push(["Territory", "Unclaimed"]);
    /** Another empire's influence gets a list of its own, under its name. */
    let received: [string, string][] = [];
    const source = this.view.getSource();
    if (this.mode === "culture" && tile.owner !== null) {
      if (!this.countsForTourism(tile.owner))
        rows.push(["Tourism", "Not a tourism target"]);
      else if (source === null || source === tile.owner)
        rows.push(...this.tourismRows(tile.owner));
      else received = this.tourismRows(tile.owner);
    }
    if (city) {
      if (city.capital === true) rows.push(["Status", "Capital"]);
      if (city.population != null)
        rows.push(["Population", String(city.population)]);
      if (city.religionKnown === true)
        rows.push(["Religion", cityReligionName(world, city)]);
    } else if (this.mode === "religion" && tile.landWater === "land") {
      const faith = territoryReligion(world, tile);
      rows.push([
        "Religion",
        faith === null ? "Unknown" : religionName(world, faith),
      ]);
    }
    if (city || tile.naturalWonder) rows.push(["Terrain", terrainText(tile)]);
    if (tile.route)
      rows.push([
        "Route",
        readable(tile.route) + (tile.routePillaged ? ", pillaged" : ""),
      ]);
    if (tile.riverEdges?.length) rows.push(["River", "On this hex"]);
    rows.push(["Position", `${tile.x}, ${tile.y}`]);
    const table = (rows: [string, string][]) => {
      const list = element("dl");
      for (const [term, value] of rows)
        list.append(element("dt", term), element("dd", value));
      return list;
    };
    const close = element("button", "×", "card-close");
    close.setAttribute("aria-label", "Close details");
    close.onclick = () => this.view.select(null);
    card.replaceChildren(close, element("h2", this.title(tile)), table(rows));
    if (received.length)
      card.append(
        element("h3", `Influence from ${this.name(source)}`),
        table(received),
      );
    if (this.mode === "army")
      for (const { owner, units } of this.stacks.get(`${tile.x},${tile.y}`) ??
        []) {
        const names = new Map<string, number>();
        for (const unit of units) {
          const name = unit.name || unit.type;
          names.set(name, (names.get(name) ?? 0) + 1);
        }
        const items = element("ul");
        for (const [name, n] of [...names].sort(([a], [b]) =>
          a.localeCompare(b),
        ))
          items.append(element("li", n > 1 ? `${name} × ${n}` : name));
        card.append(element("h3", `${this.name(owner)} forces`), items);
      }
  }

  private async export() {
    const button = el("globe-export");
    button.disabled = true;
    try {
      const url = URL.createObjectURL(await this.view.exportPng());
      const link = element("a");
      link.href = url;
      link.download = `civmapper-globe-turn-${this.world!.game.turn ?? "unknown"}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      el("message").textContent = (error as Error).message;
    } finally {
      button.disabled = false;
    }
  }
}
