# Globe view

**Map | Globe** in the header switches views of the same loaded world. The
address keeps `#globe`, so the view can be bookmarked. three.js is downloaded
only when the globe is first opened; it is bundled with the app, not loaded from
a CDN. Browsers without WebGL stay on the map and say why.

## Controls

| Action | Pointer | Keyboard (globe focused) |
| --- | --- | --- |
| Turn | Drag | Arrow keys |
| Zoom | Scroll or pinch | `+` / `-` |
| Fly to a hex | Double-click | |
| Hex details | Click | |
| Whole globe | **Whole globe** | `0` |
| Clear selection | Close the card | `Escape` |

Zooming in leans the camera toward the horizon. The side panel switches between
Empires, Terrain, Armies and Religion, finds cities, and spotlights an empire
with its allied city-states, or a majority religion. **Layers** hides names,
cities, wonders, borders, roads, rivers and the sea grid. **Export PNG** saves the
current view, centered and without the panels, at up to twice the screen size.

Database selection, replay loading, JSON and GIF downloads, SVG export, player
group filters, tourism and follower-share heatmaps remain on the map. A replay
loaded there plays on the globe with the same controls.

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
- `packages/web/src/globe/mesh.ts`: tiles, relief, cities, borders and routes as
  geometry.
- `packages/web/src/globe/view.ts`: scene, camera, gestures and PNG export.
- `packages/web/src/globe/markers.ts`: labels and badges on a 2D canvas above the
  scene.
- `packages/web/src/globe/index.ts`: panel, details card and toolbar.

Trees, hills, mountains and buildings are decoration placed by tile terrain,
features and city population. Their arrangement carries no saved information.
