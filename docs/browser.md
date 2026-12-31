# Static browser application

Build with Node 22.12+:

```sh
npm ci
npm run build
npm run preview
```

The deployable directory is **`dist/web`**, not the entire repository or `dist`.
Keep its `assets/`, `wasm/` and `fonts/` folders together. Relative URLs support
hosting under `/` or `/CivMapper/`; the app has no client-side routes requiring
rewrites. Serve JavaScript and WASM with their normal MIME types. No COOP/COEP
headers are required: WASM is single-threaded and uses provided byte buffers.
Vite preview is for local verification rather than production hosting, as
explained in the [Vite static deployment guide](https://vite.dev/guide/static-deploy.html).

## Cloudflare Pages

Connect the repository with build command **`npm run build`**, output directory
**`dist/web`**, and Node 22.12+ (for example `NODE_VERSION=22`). The root directory
is the repository root. No Pages Functions or upload endpoint is needed.
See Cloudflare's [build configuration reference](https://developers.cloudflare.com/pages/configuration/build-configuration/).
A direct upload of an already built `dist/web` works too.

## Cloudflare Workers static hosting

If the dashboard asks for a **deploy command**, you are using Workers Builds.
Use the repository root, build command **`npm run build`**, and deploy command
**`npx wrangler deploy`**. The root `wrangler.jsonc` explicitly points Wrangler
at `dist/web`, avoiding application detection at the npm workspace root. Set
its `name` to the Worker name selected in the dashboard (currently: `civ5mapper`).
This deploys static files only; save decoding still runs in the browser.
Other branches build with **`npx wrangler preview`** and get their own URL. That
command needs the `previews` block in `wrangler.jsonc`, even though it is empty.
No Worker script or backend is required. Pages hosting above remains supported.

To validate this configuration locally without publishing:

```sh
npm run build
npx wrangler deploy --dry-run
```

See Cloudflare's [static assets guide](https://developers.cloudflare.com/workers/static-assets/).

## Local inputs and exports

The welcome screen offers **Load example**, a multiplayer world prepared during
`npm run build` and `npm run dev`. The source save at
`examples/turn-132.Civ5Save` stays in the repository and is excluded from the
deployed site. Only files generated from it are fetched, from the same static
host when clicked. Opening or reloading the app does not fetch or load the example.

With default settings the example opens already drawn, from `examples/turn-132/`:
`map-<style>.txt` is the finished map page, and the globe takes `world.json` and,
in styles that wrap the map's drawing, `globe-<style>.json`. Those files leave out
data that no view shows. Whatever needs it loads `examples/turn-132.json` instead,
which has the decoded world and a copy enriched with default metadata: hidden player
names, custom databases, metadata changes and the World JSON download. The dev
server always uses that file and draws live, since the drawn files would not follow
edits to the drawing code. Use `npm run build` and `npm run preview` to see them.

The map page holds only the view that is open. The others are drawn when first
opened. Maps exported by the CLI are single files with every view in them.

Saves, normalized JSON, optional ruleset/localization databases, base maps and
owner mappings are read through browser file inputs. Saves and databases each
have a 64 MiB input cap, with a 128 MiB decompression cap and bounded binary
counts. The upload area shows the selected filename, an indeterminate progress
bar and the current stage while reading, decoding, resolving metadata and drawing
the map. A header spinner also remains visible. Cancel remains available;
the indicator clears on completion, cancellation or errors. Reduced-motion
preferences disable loading animations. Browser cancellation terminates the worker. The last successful map
remains usable after cancellation or invalid replacement files. No storage,
IndexedDB, service worker or persistence is used.

Default metadata loads automatically for unresolved save data: a vanilla Brave
New World set, or one of two Lekmod sets, chosen by the detected save layout. Each
metadata set contains two SQLite files, about **348 KiB** for vanilla, **552 KiB**
for the original Lekmod set and **564 KiB** for the newer eight-yield set: ruleset identities, terrain/features,
routes, colors, unit classifications and English city/civilization/unit/feature names.
No saved world state, graphics or unrelated game text is included. Lekmod values match
the caches previously used by the Python workflow; the exact Lekmod release is
unknown. Source and bundle hashes are recorded in
`assets/databases/manifest.json`. These defaults are verified with the local save
corpus, not a claim of compatibility with every mod or version.

Users can select matching cache databases per session, overriding either bundled
file, or disable bundled metadata. Changes update the current map without
reloading the save and retain its viewport, layers and highlighted empire.
Classification and color data are hash/identity checked; a mismatched default
leaves the independently valid political map usable and shows a notice requesting
matching databases. An invalid explicit override reports an error and keeps the
last valid map. Default army extraction failures are also reported.

Vanilla saves (`bnw-vanilla`) and older Lekmod saves (`bnw-six-yield`) store
identical plots, so they are told apart by their city records, or by their player
records when no city exists yet. Vanilla numbers its DLC civilizations by which
packs are installed, so for those saves civilizations are matched by type key and
their IDs only have to be consistent within the save.

The newer `observed-eight-yield` save layout is detected automatically alongside
the existing six- and seven-yield layouts. It validates the shifted game header,
all plot coordinates and land/ownership totals, city identities and city count.
A separate compact metadata set resolves terrain and English names for the newer
roster. It was checked against the turn-157 singleplayer save using Lekmap v6.3;
the map script itself is not needed to load a save. Its v17 player identities,
capital references, city-state alliances, culture records and plot-referenced
v10 units are checked against bounded records and current city/plot identities.
Political, physical, army, religion and tourism views are supported for that
save. Populated v17 conversion-history vectors are not yet supported; their
optional player data remains unknown. Embedded replay compatibility is still
limited to the previously validated layouts.

All metadata sets include natural-wonder flags and localized feature names.
Recorded wonder tiles appear in every view, with a Natural wonders layer toggle
and click details. Multi-tile wonders share a label. Terrain alone never implies
a natural wonder.

To regenerate the compact databases from matching, read-only source caches:

```sh
node scripts/prepare_browser_databases.mjs \
  /path/to/Civ5DebugDatabase.db /path/to/Localization-Merged.db
```

The viewer supports political/physical/army modes according to available data,
layer/group toggles, highlights, city searches and regional exports. PNG/SVG
exports reflect the current viewer. Click empty or unclaimed map areas, use
Clear highlight, or press Escape to restore all empires; dragging preserves the
selection. The browser no longer offers an Offline HTML download.
Selecting an empire also highlights its known city-state allies and lists their
names in Map details. Clicking a city-state territory or city shows its allied
empire and the alliance start turn when recorded. Unknown alliances are labeled
Unknown; they are never inferred from colors or proximity.
World JSON exports the current normalized world. Replay JSON retains the source event log;
GIF uses the chosen replay mode, style, captions and frame settings.

Replay tools accept save/replay/JSON inputs. Standalone replay wrapping must come
from a matching base or an explicit selection. Playback uses recorded eventful
turns; missing turns are not interpolated. Historical armies remain unavailable.
Changing frame/style retains the viewer's viewport, layers and player filters.
The scene's geography and political updates use the same core as the CLI.

The static application requires HTTP(S) because browsers load its module worker
and assets. CLI-generated self-contained map HTML is separately usable from
`file://`; it contains rendered views and does not parse new saves.

## Browser acceptance check

With `npm run preview` running:

```sh
node scripts/validate_html.mjs http://127.0.0.1:4173/ /path/to/chrome \
  artifacts/browser-report.json /path/to/game.Civ5Save
```

The primary check uses only a save, asserting that bundled databases resolve
city names and enable both physical and army views. Optional ruleset/localization
paths can follow the save path to test overrides. Set `CIVMAPPER_EXPECTED_WORLD`
to a prior enriched JSON export for a complete world comparison (excluding
database byte hashes). The script verifies real local loading, viewer
interaction, live PNG exports, player groups, playback, browser GIF generation,
cancellation and invalid input handling. It rejects external network requests
and JavaScript errors. The same script accepts an offline HTML path with all
HTTP(S) access blocked. Chromium is a development check, not an application
dependency.
