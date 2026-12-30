import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DEFAULT_STYLE, renderSvg } from "../dist/core/src/index.js";
import { renderHtml } from "../dist/core/src/html.js";
import { colorDistance, contrast } from "../dist/core/src/color.js";
import { hexPaths, joinEdges } from "../dist/core/src/hexpath.js";
import {
  THEMES,
  claimedWater,
  empireColors,
  interfaceCss,
} from "../dist/core/src/presentation.js";
import { drawnRoutes } from "../dist/core/src/routes.js";
import { PRESETS, STYLES } from "../dist/core/src/styles.js";
const world = () =>
  JSON.parse(fs.readFileSync("examples/synthetic-world.json"));
const configured = (style) => ({ ...DEFAULT_STYLE, ...style });
test("grid uses unique actual tile edges, is optional, and leaves source data unchanged", () => {
  const w = world(),
    before = JSON.stringify(w);
  const svg = renderSvg(w);
  const grid = svg.match(/class="hex-grid"[^>]*d="([^"]+)"/)[1];
  const segments = grid
    .split("M")
    .filter(Boolean)
    .map((s) => s.split("L").sort().join("|"));
  assert.equal(new Set(segments).size, segments.length);
  assert.ok(segments.length > w.tiles.length * 2);
  assert.match(svg, /class="hex-grid" pointer-events="none"/);
  assert.doesNotMatch(renderSvg(w, { showHexGrid: false }), /class="hex-grid"/);
  assert.equal(JSON.stringify(w), before);
  assert.throws(() => renderSvg(w, { showHexGrid: "true" }), /must be boolean/);
});
test("known ice appears once in political and physical views, unknown features never become ice", () => {
  const w = world();
  w.tiles.forEach((t) => {
    t.feature = null;
    t.terrain = t.landWater === "water" ? "TERRAIN_OCEAN" : "TERRAIN_GRASS";
  });
  w.tiles.find((t) => t.landWater === "water").feature = "FEATURE_ICE";
  for (const mode of ["political", "physical"]) {
    const svg = renderSvg(w, {}, { mode });
    assert.equal((svg.match(/class="ice"/g) ?? []).length, 1);
  }
});
test("claimed water has its own fill and an outline in the empire color", () => {
  const w = world();
  w.tiles.find((t) => t.landWater === "water").owner = 0;
  for (const [name, style] of Object.entries(STYLES)) {
    const svg = renderSvg(w, style);
    const config = configured(style),
      colors = empireColors(w, config);
    const fill = claimedWater(config, colors, 0);
    assert.match(
      svg,
      new RegExp(
        `<path data-owner="0" data-surface="water"[^>]+fill="${fill}"`,
      ),
    );
    assert.notEqual(fill, style.oceanColor);
    if (THEMES[name].claim.band)
      assert.match(
        svg,
        new RegExp(
          `data-owner="0" data-surface="water-edge"[^>]+fill="${colors.line.get(0)}"`,
        ),
      );
    assert.doesNotMatch(
      renderSvg(w, { ...style, showOwnedWater: false }),
      /data-surface="water/,
    );
  }
});
test("browser templates respect presets and layer defaults", () => {
  for (const [name, style] of Object.entries(STYLES)) {
    const html = renderHtml(world(), { css: "", js: "" }, style);
    assert.ok(html.includes(`"oceanColor":"${style.oceanColor}"`));
    assert.ok(html.includes(interfaceCss(name)));
    const template = html.match(
      /<template id="map-political">([\s\S]*?)<\/template>/,
    )[1];
    assert.ok(template.includes('class="hex-grid"'));
    assert.ok(html.includes('"hexGrid":' + (name !== "minimalist")));
    assert.ok(html.includes('"roads":' + (name !== "minimalist")));
    // Every view shares one page, so their definitions may not collide.
    const live = html.replace(/<noscript>[\s\S]*?<\/noscript>/, "");
    const ids = [...live.matchAll(/<(?:pattern|\w+Gradient) id="([^"]+)"/g)];
    assert.equal(new Set(ids.map((m) => m[1])).size, ids.length);
  }
});

/** Six empires as saves can really have them, plus black city-states. */
const AWKWARD = {
  "two reds": [
    "#FF0000",
    "#B80000",
    "#EBEB8B",
    "#C3DF9C",
    "#510089",
    "#999999",
  ],
  extremes: ["#FFFFFF", "#FFFED8", "#000000", "#B10803", "#FEFE00", "#B80000"],
};
const rivals = (colors) => ({
  tiles: colors.map((_, owner) => ({ owner })),
  civilizations: [
    ...colors.map((color, id) => ({ id, kind: "major", color })),
    { id: 90, kind: "city-state", color: "#000000", ally: null },
    {
      id: 91,
      kind: "city-state",
      color: "#000000",
      ally: 0,
      allianceKnown: true,
    },
  ],
});
test("look-alike empires stay apart, and labels stay readable on all of them", () => {
  for (const [name, style] of Object.entries(STYLES))
    for (const [set, colors] of Object.entries(AWKWARD)) {
      const { dark, pale, text } = THEMES[name];
      const { land, line } = empireColors(rivals(colors), configured(style));
      for (let i = 0; i < colors.length; i++) {
        for (let j = i + 1; j < colors.length; j++)
          assert.ok(
            Math.max(
              colorDistance(land.get(i), land.get(j)),
              colorDistance(line.get(i), line.get(j)),
            ) > 0.09,
            `${name}, ${set}: ${colors[i]} and ${colors[j]}`,
          );
      }
      for (const fill of land.values()) {
        const best = text
          ? contrast(THEMES[name][text], fill)
          : Math.max(contrast(dark, fill), contrast(pale, fill));
        assert.ok(best >= 4, `${name}, ${set}: ${fill} at ${best.toFixed(1)}`);
      }
      assert.notEqual(land.get(91), land.get(0));
      for (let i = 0; i < colors.length; i++)
        assert.ok(
          colorDistance(
            claimedWater(configured(style), { land, line }, i),
            style.oceanColor,
          ) > 0.02,
          `${name}, ${set}: water claimed by ${colors[i]}`,
        );
    }
});
test("empire colors ignore who holds land, so replays do not flicker", () => {
  const w = rivals(AWKWARD["two reds"]);
  const config = configured(STYLES.atlas);
  assert.deepEqual(
    empireColors({ ...w, tiles: [{ owner: 0 }] }, config),
    empireColors(w, config),
  );
  // Slots that never joined the game do not push the players' colors around.
  const closed = {
    id: 50,
    kind: "major",
    color: "#FE0000",
    setupSlotStatus: 4,
  };
  const { land } = empireColors(
    { ...w, civilizations: [...w.civilizations, closed] },
    config,
  );
  assert.equal(land.get(0), empireColors(w, config).land.get(0));
});
test("a color override is used exactly, and other empires make room for it", () => {
  const w = rivals(["#FF0000", "#B80000"]);
  const config = configured({
    ...STYLES.atlas,
    colorOverrides: { 0: "#b80000" },
  });
  const { land } = empireColors(w, config);
  assert.equal(land.get(0), "#b80000");
  assert.ok(colorDistance(land.get(0), land.get(1)) > 0.09);
});
test("page colors keep text readable in every style", () => {
  for (const [name, { interface: ui }] of Object.entries(THEMES)) {
    for (const [ink, paper] of [
      ["ink", "panel"],
      ["ink", "control"],
      ["ink", "hover"],
      ["ink", "notice"],
      ["ink", "page"],
      ["soft", "panel"],
      ["accentInk", "accent"],
    ])
      assert.ok(
        contrast(ui[ink], ui[paper]) >= 4.5,
        `${name}: ${ink} on ${paper}`,
      );
  }
  const flat = (css) => css.replace(/["'\s]/g, "").replaceAll(";}", "}");
  const sheet = flat(fs.readFileSync("packages/web/src/app.css", "utf8"));
  for (const rule of flat(interfaceCss("atlas")).slice(6, -1).split(";"))
    assert.ok(sheet.includes(rule), `app.css starts with ${rule}`);
});
test("presets reach the menu, the command line and their JSON copies", () => {
  const names = Object.keys(STYLES);
  assert.deepEqual(Object.keys(PRESETS), names);
  assert.deepEqual(Object.keys(THEMES), names);
  const menu = fs
    .readFileSync("packages/web/index.html", "utf8")
    .match(/<select id="style">([\s\S]*?)<\/select>/)[1];
  assert.deepEqual(
    [...menu.matchAll(/value="(\w+)"/g)].map((m) => m[1]),
    names,
  );
  const json = (path) => JSON.parse(fs.readFileSync(path));
  for (const name of names) {
    assert.deepEqual(json(`assets/styles/${name}.json`), STYLES[name]);
    assert.deepEqual(
      json(
        name === "atlas"
          ? "examples/atlas-style.json"
          : `examples/styles/${name}.json`,
      ),
      STYLES[name],
    );
  }
  assert.throws(() => renderSvg(world(), { theme: "neon" }), /theme must be/);
  assert.throws(
    () => renderSvg(world(), { smoothBorders: 1 }),
    /smoothBorders must be boolean/,
  );
});
test("smooth borders are shared exactly by the land on either side", () => {
  const w = world();
  const paths = hexPaths(
    w,
    (p) => p,
    (t) => `${t.landWater}:${t.owner}`,
    true,
  );
  const land = (owner) =>
    w.tiles.filter((t) => t.landWater === "land" && t.owner === owner);
  // Control points of the quadratic curves, whichever way they run.
  const points = (d) => new Set(d.match(/-?[\d.]+,-?[\d.]+/g));
  const [a, b] = [points(paths.area(land(0))), points(paths.area(land(1)))];
  assert.ok([...a].filter((p) => b.has(p)).length > 6);
  assert.doesNotMatch(paths.area(land(0)), /L/);
  const exact = hexPaths(w, (p) => p, String, false).area(land(0));
  assert.doesNotMatch(exact, /Q/);
});
test("lines join end to end and stop at branches", () => {
  const edges = [
    [
      [0, 0],
      [1, 0],
    ],
    [
      [2, 0],
      [1, 0],
    ],
    [
      [2, 0],
      [3, 0],
    ],
    [
      [2, 0],
      [2, 1],
    ],
  ];
  assert.deepEqual(
    joinEdges(edges)
      .map((line) => line.length)
      .sort(),
    [2, 2, 3],
  );
});
test("road clusters lose their triangles but never a connection", () => {
  const w = world();
  for (const t of w.tiles)
    Object.assign(t, {
      routeKnown: true,
      routeId: t.landWater === "land" ? 0 : null,
      route: t.landWater === "land" ? "ROUTE_ROAD" : null,
      routePillaged: false,
    });
  const links = drawnRoutes(w).map(({ tiles }) => tiles.map(String));
  const near = new Map();
  for (const [a, b] of links)
    for (const [from, to] of [
      [a, b],
      [b, a],
    ])
      near.set(from, (near.get(from) ?? new Set()).add(to));
  for (const [a, b] of links)
    assert.ok(![...near.get(a)].some((c) => near.get(b).has(c)));
  const reach = (start) => {
    const seen = new Set([start]);
    for (const at of seen) for (const next of near.get(at)) seen.add(next);
    return seen.size;
  };
  const mainland = Math.max(...[...near.keys()].map(reach));
  const land = w.tiles.filter((t) => t.landWater === "land").length;
  assert.equal(near.size, land);
  assert.ok(mainland > land / 2);
});
test("every style keeps the hooks the viewer relies on", () => {
  const w = world();
  Object.assign(
    w.tiles.find((t) => t.landWater === "water"),
    { owner: 0 },
  );
  for (const style of Object.values(STYLES)) {
    const svg = renderSvg(w, configured({ ...style, showHexGrid: true }), {
      interactive: true,
    });
    for (const hook of [
      /class="capital-marker" data-city-id="/,
      /class="country" data-owner="/,
      /class="city-label"/,
      /class="hex-grid"/,
      /<path data-owner="0" data-surface="land"[^>]+><title>/,
      /<path data-owner="unowned" data-surface="land"|data-owner="1"/,
    ])
      assert.match(svg, hook);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
});
