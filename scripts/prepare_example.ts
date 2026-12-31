import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extractSave, validateWorld } from "../packages/core/src/index.js";
import { initRuleset, enrichWorld } from "../packages/core/src/ruleset.js";
import { globeDrawing, globeGrid } from "../packages/core/src/globe.js";
import {
  pageWorld,
  renderHtml,
  renderView,
  viewerStyle,
} from "../packages/core/src/html.js";
import { STYLES } from "../packages/core/src/styles.js";

const bytes = new Uint8Array(await readFile("examples/turn-132.Civ5Save"));
let rawWorld;
try {
  rawWorld = extractSave(bytes, { units: true });
} catch (error) {
  rawWorld = extractSave(bytes);
  rawWorld.extraction.warnings.push(
    "Army view unavailable: " + (error as Error).message,
  );
}
await initRuleset(new Uint8Array(await readFile("assets/wasm/sql-wasm.wasm")));
const world = enrichWorld(rawWorld, {
  ruleset: new Uint8Array(await readFile("assets/databases/ruleset.db")),
  localization: new Uint8Array(
    await readFile("assets/databases/localization.db"),
  ),
  religionMetadataTrusted: false,
});
validateWorld(rawWorld);
validateWorld(world);
await mkdir("assets/examples", { recursive: true });
await writeFile(
  "assets/examples/turn-132.json",
  JSON.stringify({ rawWorld, world }) + "\n",
);

// The example as the site first shows it, already drawn: a finished map page
// per style, and for the globe the world with the styles' surface drawings.
// Pages end in .txt because Cloudflare redirects requests for .html files.
const drawn = "assets/examples/turn-132";
await rm(drawn, { recursive: true, force: true });
await mkdir(drawn);
const assets = {
  css: await readFile("assets/viewer.css", "utf8"),
  js: await readFile("dist/viewer/viewer.js", "utf8"),
};
for (const name of Object.keys(STYLES) as (keyof typeof STYLES)[]) {
  const style = viewerStyle(name);
  const page = renderHtml(world, assets, style, "political", undefined, (v) =>
    renderView(world, style, v),
  );
  await writeFile(`${drawn}/map-${name}.txt`, page);
  // The same for every style.
  await writeFile(`${drawn}/world.json`, JSON.stringify(pageWorld(page)));
  const surface = globeDrawing(
    world,
    globeGrid(world.game),
    STYLES[name],
    "political",
  );
  if (surface)
    await writeFile(`${drawn}/globe-${name}.json`, JSON.stringify(surface));
}
