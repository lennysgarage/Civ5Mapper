/** The flat map's drawing, wrapped around the globe. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { colorDistance } from "../dist/core/src/color.js";
import { CULTURE_HATCH, cultureCss } from "../dist/core/src/culture_present.js";
import {
  drawingPoint,
  globeDrawing,
  globeGrid,
  tilePainter,
} from "../dist/core/src/globe.js";
import { initRaster, rasterize } from "../dist/core/src/raster.js";
import { STYLES } from "../dist/core/src/styles.js";

await initRaster(fs.readFileSync("assets/wasm/resvg.wasm"), [
  fs.readFileSync("assets/fonts/DejaVuSans.ttf"),
]);
const world = () =>
  JSON.parse(fs.readFileSync("examples/synthetic-world.json"));
/** Bare fills, so that a tile's middle shows only its own color. */
const PLAIN =
  ".route,.river,.hex-grid,.relief,.mountain,.compass,.paper,.ice{display:none}";
const draw = (w, style, mode = "political", css = PLAIN) => {
  const grid = globeGrid(w.game, 0.5);
  const drawing = globeDrawing(w, grid, style, mode);
  const image = rasterize(drawing.svg(css), 2);
  const at = (lx, ly) => {
    const [u, v] = drawingPoint(grid, lx, ly);
    const x = Math.min(image.width - 1, Math.floor(u * image.width)),
      y = Math.min(image.height - 1, Math.floor((1 - v) * image.height));
    const i = 4 * (y * image.width + x);
    return (
      "#" +
      [...image.pixels.subarray(i, i + 3)]
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("")
    );
  };
  return { grid, image, at };
};
const drawn = Object.entries(STYLES).filter(([, style]) =>
  globeDrawing(world(), globeGrid(world().game), style, "political"),
);

test("every tile of the drawing lands where the globe has that tile", () => {
  assert.deepEqual(
    drawn.map(([name]) => name),
    ["atlas", "parchment", "minimalist"],
  );
  const w = world();
  for (const [name, style] of drawn)
    for (const mode of ["political", "physical"]) {
      // The hatch and smooth borders would both blur single tiles.
      const bare = {
        ...style,
        showUnownedPattern: false,
        smoothBorders: false,
      };
      const { grid, at } = draw(w, bare, mode);
      const paint = tilePainter(w, bare, mode);
      for (const tile of w.tiles) {
        if (tile.landWater !== "land") continue;
        const seen = at(...grid.center(tile.x, tile.y));
        assert.ok(
          colorDistance(seen, paint(tile)) < 0.03,
          `${name} ${mode} ${tile.x},${tile.y}: ${seen}, not ${paint(tile)}`,
        );
      }
    }
});
test("the drawing takes tourism colors, and hatches what is unknown", () => {
  const w = world();
  w.culture = {
    turn: 0,
    players: [
      { playerId: 0, lifetimeCulture: 100, accumulatedInfluence: { 1: 23 } },
      { playerId: 1, lifetimeCulture: 200, accumulatedInfluence: { 0: 90 } },
    ].map((player) => ({ ...player, alive: true })),
  };
  const land = w.tiles.filter((t) => t.landWater === "land");
  const check = (name, style, source, unknown) => {
    const bare = { ...style, smoothBorders: false };
    const css = PLAIN + cultureCss(w, source);
    const { grid, at } = draw(w, bare, "culture", css);
    const paint = tilePainter(w, bare, "culture", source);
    const tones = new Set();
    for (const tile of land) {
      const [x, y] = grid.center(tile.x, tile.y);
      if (tile.owner === unknown) {
        for (const [dx, dy] of [-0.5, -0.25, 0, 0.25, 0.5].flatMap((dx) =>
          [-0.5, 0, 0.5].map((dy) => [dx, dy]),
        ))
          for (const tone of Object.values(CULTURE_HATCH))
            if (colorDistance(at(x + dx, y + dy), tone) < 0.05) tones.add(tone);
        continue;
      }
      const seen = at(x, y);
      assert.ok(
        colorDistance(seen, paint(tile)) < 0.03,
        `${name} from ${source} ${tile.x},${tile.y}: ${seen}, not ${paint(tile)}`,
      );
    }
    assert.equal(tones.size, unknown === undefined ? 0 : 2);
  };
  for (const [name, style] of drawn)
    for (const source of [null, 0, 1]) check(name, style, source);
  w.culture.players[1].accumulatedInfluence = {};
  for (const [name, style] of drawn) check(name, style, null, 1);
});
test("the drawing meets itself at the seam, even through land and borders", () => {
  const w = world();
  assert.equal(w.game.wrapX, true);
  const land = w.tiles.find((t) => t.landWater === "land" && t.owner === 0);
  // Land on both sides of the cut, with a border along part of it.
  for (const t of w.tiles)
    if (t.y > 2 && t.y < 7 && (t.x < 3 || t.x > w.game.width - 4))
      Object.assign(t, { ...land, x: t.x, y: t.y, owner: t.y > 4 ? 0 : 1 });
  for (const [name, style] of drawn) {
    const { image } = draw(w, style, "political", ".paper{display:none}");
    let apart = 0;
    for (let y = 0; y < image.height; y++) {
      const [left, right] = [0, image.width - 1].map((x) =>
        image.pixels.subarray(
          4 * (y * image.width + x),
          4 * (y * image.width + x) + 3,
        ),
      );
      if (left.some((n, i) => Math.abs(n - right[i]) > 60)) apart++;
    }
    assert.ok(apart < image.height * 0.02, `${name}: ${apart} rows differ`);
  }
});
test("maps that do not wrap get open sea between their edges", () => {
  const w = world();
  w.game.wrapX = false;
  const style = { ...STYLES.parchment };
  const { grid, at } = draw(w, style);
  assert.ok(grid.columns > w.game.width);
  const gap = at(w.game.width + grid.columns, 3 * 5);
  assert.ok(colorDistance(gap, style.oceanColor) < 0.02, gap);
});
test("the drawing leaves text and markers to the globe", () => {
  const w = world();
  for (const [, style] of drawn) {
    const svg = globeDrawing(w, globeGrid(w.game), style, "political").svg("");
    assert.doesNotMatch(
      svg.replace(/<g class="compass"[\s\S]*?<\/g><\/g>/, ""),
      /<text|class="(country|city-|capital-marker|map-heading|natural-wonder)/,
    );
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
  const before = JSON.stringify(w);
  globeDrawing(w, globeGrid(w.game), STYLES.atlas, "political");
  assert.equal(JSON.stringify(w), before);
});
test("faded land shows through as muted ground, not as sea", () => {
  const w = world();
  const style = { ...STYLES.minimalist, showUnownedPattern: false };
  const css = `${PLAIN}[data-owner]{opacity:.16}[data-owner="0"]{opacity:1}`;
  const { grid, at } = draw(w, style, "political", css);
  const paint = tilePainter(w, style, "political");
  const middle = (owner) => {
    const own = w.tiles.filter(
      (t) => t.landWater === "land" && t.owner === owner,
    );
    return own[Math.floor(own.length / 2)];
  };
  const [kept, faded] = [middle(0), middle(1)];
  const look = (t) => at(...grid.center(t.x, t.y));
  assert.ok(colorDistance(look(kept), paint(kept)) < 0.03);
  assert.ok(colorDistance(look(faded), paint(faded)) > 0.05);
  assert.ok(colorDistance(look(faded), style.oceanColor) > 0.015);
});
