import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gunzipSync, deflateSync } from "node:zlib";
import initSqlJs from "sql.js";
import { PROFILES, inspectSave, extractSave } from "../dist/core/src/index.js";
import { read_plots, read_city_candidate } from "../dist/core/src/extract.js";
import { read_unit, UNIT_PROFILES } from "../dist/core/src/units.js";
import { read_capital, PLAYER_PROFILES } from "../dist/core/src/capitals.js";
import { initRuleset, enrichWorld } from "../dist/core/src/ruleset.js";
import { enrichBrowserWorld } from "../dist/core/src/browser_metadata.js";
import * as p from "../dist/core/src/compat.js";

const fixtures = JSON.parse(
  gunzipSync(fs.readFileSync("tests-ts/fixtures/python-parity.json.gz")),
);
const fixture = (name) => fixtures.find((f) => f.function === name && !f.error);
function decode(value) {
  if (value?.$bytes) return Buffer.from(value.$bytes, "base64");
  if (value?.$dict)
    return p.dict(value.$dict.map(([key, value]) => [key, decode(value)]));
  if (Array.isArray(value)) return value.map(decode);
  return value;
}
const integer = (value) => {
  const result = Buffer.alloc(4);
  result.writeInt32LE(value);
  return result;
};
const lekmod = "bnw-six-yield";
const vanilla = "bnw-vanilla";
// City version, 66 scalars, 10 flags, then four owner fields. Only Lekmod
// stores another int here, before the yield vectors.
const EXTRA_CITY_INT = 4 + 66 * 4 + 10 + 16;
const toVanillaCity = (city) =>
  Buffer.concat([
    city.subarray(0, EXTRA_CITY_INT),
    city.subarray(EXTRA_CITY_INT + 4),
  ]);

/** One 2x1 save with a single city, assembled from the format fixtures. */
function save({ cities = true, layout, extraHeaderInt, tail = [] }) {
  const original = decode(fixture("inspect_bytes").args[0]);
  const { world, state } = inspectSave(original, false);
  const map = world.inspection.mapHeader;
  const head = Buffer.from(state.subarray(0, map.endOffset));
  const [plotState, plotHeader, profile] = decode(fixture("read_plots").args);
  const [tiles, evidence] = read_plots(plotState, plotHeader, profile);
  const plots = Buffer.from(plotState.subarray(0, evidence.get("endOffset")));
  const record = evidence.get("records")[1].get("offset");
  const reference = Buffer.concat([integer(2), integer(8192)]);
  assert.deepEqual(p.unwrap(tiles[1]).cityReference, {
    owner: 2,
    localId: 8192,
  });
  const referenceOffset = plots.indexOf(reference, record);
  // The synthetic roster has only player 0.
  plots[record + 55] = 0;
  plots.writeInt32LE(0, referenceOffset);
  if (!cities) integer(-1).copy(plots, referenceOffset);
  if (!cities) integer(-1).copy(plots, referenceOffset + 4);
  const city = Buffer.from(decode(fixture("read_city_candidate").args[0]));
  city.writeInt32LE(0, 4 + 66 * 4 + 10);
  for (const [i, value] of [2, 1, 1, 1].entries())
    head.writeInt32LE(value, map.offset + 4 + i * 4);
  head.writeInt32LE(cities ? 1 : 0, 40);
  const next = Buffer.concat([
    head.subarray(0, 4),
    ...(extraHeaderInt === undefined
      ? [head.subarray(4)]
      : [head.subarray(4, 8), integer(extraHeaderInt), head.subarray(8)]),
    plots,
    ...(cities ? [layout === vanilla ? toVanillaCity(city) : city] : []),
    ...tail,
  ]);
  const compressed = deflateSync(next);
  return Buffer.concat([
    original.subarray(0, world.inspection.compression.offset - 4),
    integer(compressed.length),
    compressed,
  ]);
}

test("vanilla and older Lekmod saves are told apart automatically by their cities", () => {
  for (const [layout, other] of [
    [vanilla, lekmod],
    [lekmod, vanilla],
  ]) {
    const bytes = save({ layout });
    const world = extractSave(bytes);
    assert.equal(world.inspection.profile, layout);
    assert.deepEqual(
      world.cities.map(({ id, name, population }) => [id, name, population]),
      [["0:8192", "Renamed & Current", 5]],
    );
    assert.equal(extractSave(bytes, { profile: layout }).cities.length, 1);
    // The error that vanilla saves used to report.
    assert.throws(
      () => extractSave(bytes, { profile: other }),
      /city 0:8192 has 0 valid current-state candidates/,
    );
  }
});

test("vanilla saves with the shifted state header use the shifted city count", () => {
  const { turn } = extractSave(save({ layout: vanilla })).game;
  // The extra int can also equal the turn by chance.
  for (const extraHeaderInt of [turn + 1, turn]) {
    const world = extractSave(save({ layout: vanilla, extraHeaderInt }));
    assert.equal(world.inspection.profile, vanilla);
    assert.equal(world.inspection.gameHeaderPadding, 4);
    assert.equal(world.cities.length, 1);
  }
  assert.equal(
    extractSave(save({ layout: vanilla })).inspection.gameHeaderPadding,
    undefined,
  );
});

test("saves without cities are told apart by their player records", () => {
  for (const layout of [vanilla, lekmod]) {
    const prefix = PLAYER_PROFILES.get(layout).get("prefixBytes");
    const tail = Array.from({ length: 64 }, (_, id) => {
      const player = Buffer.alloc(prefix + 32 + 10 * 28);
      player.writeUInt32LE(16);
      player.writeInt32LE(-1, prefix + 18);
      player.writeInt32LE(id, prefix + 24);
      for (let i = 0; i < 10; i++)
        player.writeUInt32LE(6, prefix + 32 + i * 28);
      return player;
    });
    const bytes = save({ cities: false, layout, tail });
    assert.equal(extractSave(bytes).inspection.profile, layout);
  }
});

test("saves without cities or readable player records assume older Lekmod", () => {
  const { inspection, extraction } = extractSave(save({ cities: false }));
  assert.equal(inspection.profile, lekmod);
  assert.ok(extraction.warnings.some((w) => /Lekmod is assumed/.test(w)));
});

test("saves that match no layout report every attempt", () => {
  const bytes = save({ layout: vanilla });
  const { world, state } = inspectSave(bytes, false);
  const broken = Buffer.from(state);
  broken.writeUInt32LE(99, world.inspection.mapHeader.endOffset);
  const compressed = deflateSync(broken);
  assert.throws(
    () =>
      extractSave(
        Buffer.concat([
          bytes.subarray(0, world.inspection.compression.offset - 4),
          integer(compressed.length),
          compressed,
        ]),
      ),
    (error) =>
      /unsupported save layout/.test(error.message) &&
      Object.keys(PROFILES).every((name) => error.message.includes(name)),
  );
});

test("vanilla city records reject the Lekmod layout and the reverse", () => {
  const args = decode(fixture("read_city_candidate").args);
  const [old, , , tile] = args;
  const expected = p.unwrap(read_city_candidate(...args));
  const stock = toVanillaCity(old);
  const read = (state, name) =>
    p.unwrap(read_city_candidate(state, 0, p.wrapJson(PROFILES[name]), tile));
  const actual = read(stock, vanilla);
  assert.equal(
    actual.evidence.nameEndOffset,
    expected.evidence.nameEndOffset - 4,
  );
  delete actual.evidence;
  delete expected.evidence;
  assert.deepEqual(actual, expected);
  assert.throws(() => read(stock, lekmod));
  assert.throws(() => read(old, vanilla));
});

test("vanilla capital references use the shorter stock player prefix", () => {
  const [old, anchor, oldProfile, world] = decode(fixture("read_capital").args);
  const profile = PLAYER_PROFILES.get(vanilla);
  const identity = anchor.get("offset");
  const start = identity - oldProfile.get("prefixBytes");
  const tail = old.subarray(identity - oldProfile.get("capitalBack"), identity);
  const state = Buffer.concat([
    old.subarray(start, start + 24),
    Buffer.alloc(840 - 24 - 240),
    // Lekmod adds four ints between the conquest and original-capital fields.
    tail.subarray(0, 35 * 4),
    tail.subarray(39 * 4, 41 * 4),
    Buffer.alloc((60 - 37) * 4),
    old.subarray(identity),
  ]);
  const at = p.wrapJson({ id: anchor.get("id"), offset: 840 });
  world.get("inspection").get("plots").set("endOffset", 0);
  const expected = read_capital(old, anchor, oldProfile, world);
  assert.equal(
    read_capital(state, at, profile, world).get("capitalCityId"),
    expected.get("capitalCityId"),
  );
  assert.throws(() => read_capital(state, at, oldProfile, world));
  state.writeInt32LE(9999, 840 - 240);
  assert.throws(
    () => read_capital(state, at, profile, world),
    /capital reference does not uniquely match/,
  );
});

test("vanilla units validate at their own archive offset", () => {
  const [old, offset, limit, ref, tile, oldProfile] = decode(
    fixture("read_unit").args,
  );
  const removed = UNIT_PROFILES.get(lekmod) - UNIT_PROFILES.get(vanilla);
  const boundary = offset + UNIT_PROFILES.get(oldProfile);
  const shift = UNIT_PROFILES.get(oldProfile) - UNIT_PROFILES.get(vanilla);
  assert.equal(removed, 20);
  const state = Buffer.concat([
    old.subarray(0, boundary - shift),
    old.subarray(boundary),
  ]);
  const unit = read_unit(state, offset, limit - shift, ref, tile, vanilla);
  assert.equal(
    unit.get("unitTypeHash"),
    read_unit(old, offset, limit, ref, tile, oldProfile).get("unitTypeHash"),
  );
  assert.throws(() =>
    read_unit(state, offset, limit - shift, ref, tile, lekmod),
  );
});

async function vanillaWorld() {
  const SQL = await initSqlJs({
    wasmBinary: fs.readFileSync("assets/wasm/sql-wasm.wasm"),
  });
  const db = new SQL.Database(
    fs.readFileSync("assets/databases/vanilla/ruleset.db"),
  );
  const ids = Object.fromEntries(
    db.exec("SELECT Type,ID FROM Terrains")[0].values,
  );
  db.close();
  const world = JSON.parse(fs.readFileSync("examples/synthetic-world.json"));
  world.source.kind = "save";
  world.inspection = { profile: vanilla };
  // Without the earlier civilization packs, Poland is 35 rather than 40.
  const roster = [
    ["CIVILIZATION_AMERICA", 0],
    ["CIVILIZATION_POLAND", 35],
    ["CIVILIZATION_BYZANTIUM", 22],
  ];
  for (const [i, civ] of world.civilizations.entries()) {
    [civ.key, civ.rulesetId] = roster[i];
    civ.kind = "major";
  }
  for (const tile of world.tiles) {
    tile.terrain = null;
    tile.terrainId =
      ids[tile.landWater === "water" ? "TERRAIN_COAST" : "TERRAIN_GRASS"];
  }
  world.cities[0].name = world.cities[0].nameKey = "TXT_KEY_CITY_NAME_WARSAW";
  return world;
}

test("vanilla saves load vanilla metadata whichever civilization packs are installed", async () => {
  const world = await vanillaWorld(),
    fetched = [],
    originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      const name = new URL(url).pathname.slice(1);
      fetched.push(name);
      return new Response(fs.readFileSync("assets/" + name));
    };
    const result = await enrichBrowserWorld(world, {
      assetBase: "https://vanilla-metadata.invalid/",
    });
    assert.deepEqual(fetched.sort(), [
      "databases/vanilla/localization.db",
      "databases/vanilla/ruleset.db",
      "wasm/sql-wasm.wasm",
    ]);
    assert.ok(result.tiles.every((t) => t.terrain));
    assert.equal(result.cities[0].name, "Warsaw");
    assert.deepEqual(
      result.civilizations.map((c) => c.name),
      ["American Empire", "Polish Empire", "Byzantine Empire"],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("varying civilization IDs are accepted only for consistent vanilla rosters", async () => {
  await initRuleset(
    new Uint8Array(fs.readFileSync("assets/wasm/sql-wasm.wasm")),
  );
  const files = {
    ruleset: new Uint8Array(
      fs.readFileSync("assets/databases/vanilla/ruleset.db"),
    ),
  };
  const world = await vanillaWorld();
  enrichWorld(world, files);
  const rejected = (change) => {
    const invalid = structuredClone(world);
    change(invalid);
    assert.throws(
      () => enrichWorld(invalid, files),
      /ruleset civilization ID mismatch/,
    );
  };
  rejected((w) => (w.civilizations[0].rulesetId = 5));
  rejected((w) => (w.civilizations[2].rulesetId = 35));
  rejected((w) => (w.civilizations[2].key = "CIVILIZATION_KILWA"));
  rejected((w) => {
    w.civilizations[2].key = "CIVILIZATION_POLAND";
  });
  rejected((w) => (w.inspection.profile = lekmod));
});

test("bundled vanilla metadata names every feature", async () => {
  const SQL = await initSqlJs({
    wasmBinary: fs.readFileSync("assets/wasm/sql-wasm.wasm"),
  });
  const read = (name, sql) => {
    const db = new SQL.Database(
      fs.readFileSync(`assets/databases/vanilla/${name}.db`),
    );
    const values = db.exec(sql)[0].values.flat();
    db.close();
    return values;
  };
  const tags = new Set(read("localization", "SELECT Tag FROM Language_en_US"));
  assert.deepEqual(
    read("ruleset", "SELECT Description FROM Features").filter(
      (key) => !tags.has(key),
    ),
    [],
  );
});
