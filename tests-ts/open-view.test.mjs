/** Pages that hold one view and draw the rest on request, as the site uses. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { globeDrawing, globeGrid } from "../dist/core/src/globe.js";
import { surfaceDrawing } from "../dist/core/src/cartography.js";
import {
  pageWorld,
  renderHtml,
  renderView,
  viewerStyle,
} from "../dist/core/src/html.js";
import { modeProblem } from "../dist/core/src/index.js";
import { STYLES } from "../dist/core/src/styles.js";

const VIEWS = ["political", "physical", "army", "culture", "religion"];
const read = (name) => JSON.parse(fs.readFileSync(`examples/${name}.json`));
const assets = { css: "", js: "" };
const template = (html, view) =>
  html.match(
    new RegExp(`<template id="map-${view}">([\\s\\S]*?)</template>`),
  )?.[1];
const payload = (html) =>
  JSON.parse(
    html.match(
      /<script id="world-data" type="application\/json">(.*?)<\/script>/s,
    )[1],
  );
const onDemand = (world, style, mode) =>
  renderHtml(world, assets, style, mode, undefined, (view) =>
    renderView(world, style, view),
  );

/** Worlds that can and cannot show each view. */
const worlds = () => {
  const plain = read("synthetic-world");
  const noTerrain = structuredClone(plain);
  noTerrain.tiles[3].terrain = null;
  const noUnits = structuredClone(plain);
  delete noUnits.units;
  const strangeUnits = structuredClone(plain);
  strangeUnits.units = [{ id: "1", owner: 99, x: 0, y: 0 }];
  strangeUnits.extraction.fields.unitPositions = "extracted";
  return {
    plain,
    noTerrain,
    noUnits,
    strangeUnits,
    religion: read("synthetic-religion"),
    // Written by the build. The only one here with every view.
    example: JSON.parse(fs.readFileSync("assets/examples/turn-132.json")).world,
  };
};

test("a page with only its opening view matches the full page", () => {
  for (const [name, world] of Object.entries(worlds())) {
    const style = viewerStyle("atlas");
    const full = renderHtml(world, assets, style);
    const page = onDemand(world, style, "political");
    assert.deepEqual(
      VIEWS.filter((view) => template(page, view)),
      ["political"],
      name,
    );
    const { unavailable } = payload(full);
    assert.deepEqual(payload(page).unavailable, unavailable, name);
    if (name === "example") assert.deepEqual(unavailable, {});
    for (const key of ["summary", "layers", "colors", "labels", "mode"])
      assert.deepEqual(
        payload(page)[key],
        payload(full)[key],
        `${name} ${key}`,
      );
    for (const view of VIEWS) {
      const disabled = `value="${view}" disabled`;
      assert.equal(page.includes(disabled), full.includes(disabled));
      assert.equal(modeProblem(world, view), unavailable[view] ?? null);
      if (view in unavailable) continue;
      assert.equal(renderView(world, style, view), template(full, view));
    }
  }
});

test("a page can open on any view, and reports one it cannot draw", () => {
  const { religion, noTerrain } = worlds();
  const page = onDemand(religion, viewerStyle("wall"), "religion");
  assert.equal(payload(page).mode, "religion");
  assert.ok(template(page, "religion"));
  assert.throws(
    () => onDemand(noTerrain, viewerStyle("wall"), "physical"),
    /requires resolved terrain/,
  );
});

test("the world in a page draws the same maps as the original", () => {
  const world = read("synthetic-religion");
  world.tiles[0].visibility = { 0: true };
  world.civilizations[0].playerName = "</script><b>&";
  const kept = pageWorld(onDemand(world, viewerStyle("atlas"), "political"));
  assert.equal(
    kept.tiles.some((t) => "visibility" in t),
    false,
  );
  assert.equal(kept.civilizations[0].playerName, "</script><b>&");
  for (const name of Object.keys(STYLES))
    for (const view of VIEWS.filter((v) => !modeProblem(world, v)))
      assert.equal(
        renderView(kept, viewerStyle(name), view),
        renderView(world, viewerStyle(name), view),
      );
});

test("a globe surface survives being stored as JSON", () => {
  const world = read("synthetic-world");
  const grid = globeGrid(world.game);
  const drawing = globeDrawing(world, grid, STYLES.atlas, "political");
  const stored = surfaceDrawing(JSON.parse(JSON.stringify(drawing)));
  assert.equal(
    stored.svg(".river{display:none}"),
    drawing.svg(".river{display:none}"),
  );
  assert.deepEqual(
    [stored.width, stored.height],
    [drawing.width, drawing.height],
  );
});
