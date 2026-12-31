import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  CULTURE_HATCH,
  CULTURE_NEUTRAL,
  CULTURE_UNKNOWN,
  cultureColor,
} from "../dist/core/src/culture_present.js";
import { renderSvg } from "../dist/core/src/index.js";
import { STYLES } from "../dist/core/src/styles.js";
import {
  HEX_CORNERS,
  HEX_EDGES,
  civilizationColors,
  empireLabelPlaces,
  globeGrid,
  tilePainter,
} from "../dist/core/src/globe.js";
const world = () =>
  JSON.parse(fs.readFileSync("examples/synthetic-world.json"));
/** Empires 0 and 1 have influence over each other; 2 is a city-state. */
function tourismWorld() {
  const w = world();
  w.culture = {
    turn: 0,
    players: [
      { playerId: 0, lifetimeCulture: 100, accumulatedInfluence: { 1: 23 } },
      { playerId: 1, lifetimeCulture: 200, accumulatedInfluence: { 0: 90 } },
    ].map((player) => ({ ...player, alive: true })),
  };
  return w;
}
const game = { width: 58, height: 52, wrapX: true, wrapY: false };
const near = (a, b, within = 1e-9) =>
  assert.ok(Math.abs(a - b) <= within, `${a} is not within ${within} of ${b}`);
/** Position on a unit sphere. */
const sphere = ([longitude, latitude]) => [
  Math.cos(latitude) * Math.sin(longitude),
  Math.sin(latitude),
  Math.cos(latitude) * Math.cos(longitude),
];
const distance = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));

test("every hex center picks its own tile, whatever the projection", () => {
  for (const wrapX of [true, false])
    for (const evenness of [0, 0.5, 1]) {
      const grid = globeGrid({ ...game, wrapX }, evenness);
      for (let y = 0; y < grid.height; y++)
        for (let x = 0; x < grid.width; x++)
          assert.deepEqual(grid.tileAt(...grid.project(...grid.center(x, y))), [
            x,
            y,
          ]);
    }
});
test("points just inside each corner still pick the same tile", () => {
  const grid = globeGrid(game, 0.5);
  for (const [x, y] of [
    [0, 0],
    [57, 1],
    [0, 51],
    [30, 26],
  ]) {
    const [cx, cy] = grid.center(x, y);
    for (const [dx, dy] of HEX_CORNERS)
      assert.deepEqual(
        grid.tileAt(...grid.project(cx + dx * 0.95, cy + dy * 0.95)),
        [x, y],
      );
  }
});
test("the poles belong to the ice caps rather than to a tile", () => {
  const grid = globeGrid(game, 0.5);
  assert.equal(grid.tileAt(1, Math.PI / 2), null);
  assert.equal(grid.tileAt(1, -Math.PI / 2), null);
  assert.ok(grid.latitudeLimit < Math.PI / 2);
  const [, top] = grid.project(0, 3 * 51 + 2),
    [, bottom] = grid.project(0, -2);
  near(top, grid.latitudeLimit);
  near(bottom, -grid.latitudeLimit);
});
test("neighbors share an edge on the sphere, across the seam too", () => {
  const grid = globeGrid(game, 0.5);
  for (const [x, y] of [
    [0, 10],
    [57, 11],
    [20, 25],
  ])
    for (let edge = 0; edge < 6; edge++) {
      const [nx, ny] = grid.neighbor(x, y, edge);
      const corner = ([cx, cy], i) =>
        sphere(
          grid.project(cx + HEX_CORNERS[i % 6][0], cy + HEX_CORNERS[i % 6][1]),
        );
      const here = grid.center(x, y),
        there = grid.center(nx, ny);
      near(distance(corner(here, edge), corner(there, edge + 4)), 0, 1e-9);
      near(distance(corner(here, edge + 1), corner(there, edge + 3)), 0, 1e-9);
      assert.deepEqual(grid.neighbor(nx, ny, (edge + 3) % 6), [x, y]);
    }
  assert.equal(grid.neighbor(3, 51, HEX_EDGES.NE), null);
  assert.equal(grid.neighbor(3, 0, HEX_EDGES.SW), null);
});
test("Mercator spacing keeps hexes regular at any latitude", () => {
  const grid = globeGrid(game, 0);
  for (const y of [2, 14, 26, 40, 49]) {
    const [cx, cy] = grid.center(12, y);
    const middle = sphere(grid.project(cx, cy));
    const reach = HEX_CORNERS.map(([dx, dy]) =>
      distance(middle, sphere(grid.project(cx + dx, cy + dy))),
    );
    // Hexes span a few degrees, so their two ends differ slightly in scale.
    assert.ok(Math.max(...reach) / Math.min(...reach) < 1.12);
    near(
      reach.reduce((a, b) => a + b) /
        6 /
        grid.hexRadius(grid.project(cx, cy)[1]),
      1,
      0.01,
    );
  }
});
test("maps that do not wrap keep open sea between their edges", () => {
  const grid = globeGrid({ ...game, wrapX: false });
  assert.ok(grid.columns > grid.width);
  assert.ok(grid.neighbor(57, 10, HEX_EDGES.E)[0] >= grid.width);
  assert.ok(grid.neighbor(0, 10, HEX_EDGES.W)[0] >= grid.width);
  assert.equal(globeGrid(game).columns, game.width);
});
test("territory colors match the flat map in every style", () => {
  const w = world();
  const state = w.civilizations.find((c) => c.kind === "city-state");
  Object.assign(state, { ally: 0, allianceKnown: true });
  const before = JSON.stringify(w);
  for (const style of Object.values(STYLES)) {
    const svg = renderSvg(w, style);
    const colors = civilizationColors(w, style);
    const paint = tilePainter(w, style, "political");
    for (const owner of new Set(
      w.tiles
        .filter((t) => t.landWater === "land" && t.owner !== null)
        .map((t) => t.owner),
    )) {
      const path = svg.match(
        new RegExp(`<path data-owner="${owner}" data-surface="land"[^>]+>`),
      );
      const fill = path[0].match(/fill="(#[0-9a-fA-F]{6})"/)[1].toLowerCase();
      assert.equal(colors.land.get(owner).toLowerCase(), fill);
      const tile = w.tiles.find(
        (t) => t.owner === owner && t.landWater === "land",
      );
      assert.equal(paint(tile).toLowerCase(), fill);
    }
  }
  assert.equal(JSON.stringify(w), before);
});
test("tourism colors match the flat map in every style, from any source", () => {
  const w = tourismWorld();
  // The map leaves alliances out of this view, and so must the globe.
  const state = w.civilizations.find((c) => c.kind === "city-state");
  Object.assign(state, { ally: 0, allianceKnown: true });
  const land = w.tiles.filter((t) => t.landWater === "land");
  land.find((t) => t.owner === 0).owner = null;
  for (const style of Object.values(STYLES))
    for (const source of [null, 0, 1]) {
      const svg = renderSvg(w, style, { mode: "culture", perspective: source });
      const paint = tilePainter(w, style, "culture", source);
      const fills = new Map(
        [
          ...svg.matchAll(
            /<path [^>]*data-owner="(\w+)" data-surface="land"[^>]* fill="([^"]+)"/g,
          ),
        ].map(([, owner, fill]) => [owner, fill]),
      );
      assert.deepEqual([...fills.keys()].sort(), ["0", "1", "2", "unowned"]);
      for (const tile of land)
        assert.equal(paint(tile), fills.get(String(tile.owner ?? "unowned")));
      assert.equal(fills.get("2"), CULTURE_NEUTRAL);
      // 0 and 1 swap roles: a share of lifetime culture, or the source itself.
      if (source === 0) assert.equal(fills.get("1"), cultureColor(11));
      if (source === 1) assert.equal(fills.get("0"), cultureColor(90));
      if (source === null) assert.equal(fills.get("1"), cultureColor(200));
    }
});
test("land with unknown tourism is striped across tiles, never shown as zero", () => {
  const w = tourismWorld();
  w.culture.players[1].accumulatedInfluence = {};
  const svg = renderSvg(w, {}, { mode: "culture" });
  assert.ok(svg.includes(`fill="${CULTURE_UNKNOWN}"`));
  const paint = tilePainter(w, STYLES.wall, "culture");
  const seen = new Set(
    w.tiles
      .filter((t) => t.landWater === "land" && t.owner === 1)
      .map((t) => paint(t)),
  );
  assert.deepEqual(
    [...seen].sort(),
    [CULTURE_HATCH.line, CULTURE_HATCH.ground].sort(),
  );
});
test("water is painted by claim, and ice overrides every mode", () => {
  const w = world(),
    style = STYLES.atlas;
  const water = w.tiles.find((t) => t.landWater === "water");
  Object.assign(water, {
    owner: null,
    terrain: "TERRAIN_OCEAN",
    feature: null,
  });
  const paint = tilePainter(w, style, "political");
  assert.equal(paint(water), style.oceanColor);
  assert.equal(paint({ ...water, owner: 0 }), style.ownedWaterColor);
  const ice = { ...water, feature: "FEATURE_ICE" };
  assert.equal(paint(ice), tilePainter(w, style, "physical")(ice));
  assert.notEqual(paint(ice), style.oceanColor);
});
test("empire names sit on their own land, including across the seam", () => {
  const w = world();
  const grid = globeGrid(w.game);
  const last = w.game.width - 1;
  for (const t of w.tiles) {
    t.landWater = "water";
    t.owner = null;
  }
  w.cities = [];
  for (const x of [last - 1, last, 0, 1, 2]) {
    const t = w.tiles.find((t) => t.x === x && t.y === 4);
    t.landWater = "land";
    t.owner = 0;
  }
  const [place] = empireLabelPlaces(w, grid);
  assert.equal(place.run, 5);
  assert.equal(place.tiles, 5);
  assert.deepEqual(grid.tileAt(...grid.project(place.x, place.y)), [0, 4]);
});
