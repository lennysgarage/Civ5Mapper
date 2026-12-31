# Globe view

The app opens on the globe. **Map | Globe** in the header switches views of the
same loaded world, and the address follows, so `#map` and `#globe` can be
bookmarked. three.js is bundled with the app as a separate file, not loaded from
a CDN; opening the app at `#map` skips it until the globe is chosen. Browsers
without WebGL show the map instead and say why.

## Controls

| Action | Pointer | Keyboard (globe focused) |
| --- | --- | --- |
| Turn | Drag | Arrow keys |
| Zoom | Scroll or pinch | `+` / `-` |
| Fly to a hex | Double-click | |
| Hex details | Click | |
| Reset view | **Reset view** | `0` |
| Clear selection | Close the card | `Escape` |

The globe holds still until you move it. **Spin** turns it slowly, also while you
drag, zoom or fly to places; press it again to stop.

Zooming in leans the camera toward the horizon. The side panel switches between
Empires, Terrain, Armies, Religion and [Tourism](#tourism), finds cities, and
spotlights an empire with its allied city-states, or a majority religion. **Layers** hides names,
cities, wonders, borders, roads, rivers and the sea grid. **Export PNG** saves the
current view, centered and without the panels, at up to twice the screen size.

**Game databases and replay tools** is on the welcome screen. Once a world is open
it moves out of the way: switch to the map to use it again. Replays play on
either view with the same controls. JSON and GIF downloads, SVG export, player
group filters and follower-share heatmaps are only on the map.

## Tourism

**Tourism** has the colors and numbers of the map's
[Tourism influence view](cultural-view.md). It opens on the overview, where each
empire's land is shaded by all the tourism it has exported. Pick an empire in the
panel to see its influence over the others instead, as a share of each one's
lifetime culture; press it again to go back. A picked empire is the source of what
is shown, so the others keep their colors rather than fade. Clicking a hex shows
the numbers for its owner.

![Tourism on the globe: the overview, and the influence of one empire over the others](images/globe-tourism.png)

Only living major empires with recorded influence can be picked. A city-state or
religion picked in another view is let go when Tourism opens, and a picked empire
stays picked in both directions. The button is grayed out when a world has no
tourism data, which includes every replay frame.

Land with unknown totals is hatched where the ground carries the map's drawing.
Wall map and Midnight color whole tiles, so there it is striped from tile to tile.
They also outline the source with a solid line instead of dashes.

## Ground

Atlas, Parchment and Minimalist wrap the flat map's own drawing around the globe,
so borders, coasts, rivers, roads and colors match it. Atlas lays the drawing over
raised land with 3D mountains, trees and cities. Parchment and Minimalist stay flat,
like their maps. Wall map and Midnight build their ground from colored tiles. A
theme chooses with `globeDrawing` in `packages/core/src/presentation.ts`.

![Atlas, Parchment and Minimalist on the flat map and on the globe](images/globe-styles.png)

One 4096-pixel image covers the whole globe. When the camera rests, the part in
view is drawn again at the screen's resolution, which keeps lines sharp up close.

## Projection

Hexagons alone cannot tile a sphere, so a wrapped map covers a band around the
globe and one large ice hexagon closes each pole. The caps are not map data and
cannot be selected.

Longitude follows the columns. Latitude is halfway between two spacings:

- **Mercator** keeps every hex regular, but shrinks northern and southern rows
  sharply. A 58 × 52 map ends at latitude 80°.
- **Even rows** gives each row the same height, which flattens hexes near the
  equator and stretches them near the poles.

`EVENNESS` in `packages/web/src/globe/view.ts` sets the balance (0 is Mercator, 1
is even rows). Hexes near the poles are therefore drawn smaller than equal-sized
hexes near the equator; compare territory sizes on the map, not on the globe.

Maps that do not wrap get extra columns of open sea between their east and west
edges, so those edges never appear adjacent.

## Code

- `packages/core/src/globe.ts`: projection, picking, tile colors and name
  placement. No three.js; covered by `tests-ts/globe.test.mjs`, which also checks
  territory colors against the flat renderer.
- `drawSurface` in `packages/core/src/cartography.ts`: the map without labels,
  cropped to one turn of the globe. `tests-ts/globe-drawing.test.mjs` checks that
  every tile lands in place and that the ends meet.
- `cultureCss` in `packages/core/src/culture_present.ts`: the tourism colors for
  that drawing. Picking another empire only swaps this CSS.
- `packages/web/src/globe/drape.ts`: that drawing as a texture, with the sharp
  patch for the current view.
- `packages/web/src/globe/mesh.ts`: tiles, relief, cities, borders and routes as
  geometry.
- `packages/web/src/globe/view.ts`: scene, camera, gestures and PNG export.
- `packages/web/src/globe/markers.ts`: labels and badges on a 2D canvas above the
  scene.
- `packages/web/src/globe/index.ts`: panel, details card and toolbar.

Trees, hills, mountains and buildings are decoration placed by tile terrain,
features and city population. Their arrangement carries no saved information.
