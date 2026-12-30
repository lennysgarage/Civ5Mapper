# Normalized world contract (experimental 0.1)

The [draft 2020-12 schema](../schemas/world.schema.json) separates binary parsing
from rendering. Additional fields are permitted for diagnostics and extensions.
`extraction.status: complete` means the core world is renderable: dimensions,
all coordinates, land/water, ownership, civilization references and current
cities are known. It does **not** mean every optional game field is understood.
`extraction.fields` explicitly records extracted/partial/unavailable status.
A partial inspection has `tiles: null, cities: null` and is rejected by rendering.

`source.kind` is save/map/game-export/synthetic. Save output records input SHA-256;
optional metadata enrichment records database hashes. Synthetic provenance is
preserved in the SVG title and visible banner. No missing save records are
filled from synthetic examples.

Coordinates are pointy hexes, `odd-r-bottom-up`: x increases east, y north,
row zero is south, odd rows shift half a hex east. Rendering flips y. East/west
neighbors are x±1. For both adjacent rows y±1, even-row neighbors are x-1 and x;
odd-row neighbors are x and x+1. X wraps modulo width only if wrapX is true.
The save reader verifies every serialized x/y against row-major ordering.
JSON tile array order is immaterial. Exactly width × height unique coordinates
must exist. The SVG displays a rectangular cut of a cylinder; seam boundaries
are paired, and local polygons are cut at the seam. Vertical wrapping is
represented but rejected by the current renderer.

Civilization `id` is the player slot, not the ruleset civilization ID or replay
index. `rulesetId` and raw `key`/`leaderKey` remain separate. Every owner must
reference a roster entry. City-states use the same owner ID space and retain
`minorKey` when decoded. Unused/observer slots may occur in the roster;
`eliminated: null` means unknown, never alive. Multiplayer custom civilization
name overrides are not decoded. Mod type keys are preserved unchanged.

Optional `civilizations[].turnOneSlotStatus` records the raw slot status from a
supplied matching turn-1 save; null/absence means unknown. This optional historical
evidence does not override HTML grouping, which defaults to current human status
or a retained player name (including lobby-only names). `game.turnOnePlayerEvidence` records turn,
reference save hash, geography hash and matching checks. `--turn-one-save` on
extract/render/render-save validates exact geography and major civilization
slots before adding these fields, and never overwrites current slot status.
`extraction.fields.turnOnePlayerGroups` is extracted/partial according to the
major roster's known 1/3 statuses. Additive metadata keeps schema version 0.1.

A known unowned tile is `owner: null, ownershipKnown: true`. Unknown ownership
has `ownershipKnown: false`, and cannot be rendered as a complete world.
`landWater` is land/water; `elevation` is flat/hills/mountain or null. Numeric
`terrainId` is ruleset-specific; `terrain` remains null until a matching database
resolves it. Known feature hashes may resolve without a database; unresolved
features omit `feature` and retain `featureHash`. Explicit `feature: null` means
known absent. `resourceHash` is raw evidence, not a guessed resource name.

When a saved feature hash matches a ruleset feature marked `NaturalWonder` or
`PseudoNaturalWonder`, the tile gains `naturalWonder: {type, nameKey, name}`.
Localization resolves its name; absent metadata never implies a wonder from
terrain or geography. The renderer marks each recorded wonder tile and labels
each connected group once. `showNaturalWonders` controls static output; the
interactive viewer also offers a Natural wonders layer and click details.

`riverEdges: null` is unknown; `[]` is known absent. Future known edges use E/SE/SW
with north increasing y. `riverFlowDirections` retains serialized signed enums
without establishing river presence. `isLake: null` is unknown; water fills
distinguish ownership, not lakes. `visibility` maps team IDs (not player IDs) to
visible/revealed/unrevealed/unknown. Save extraction exposes all world plots,
not only the local player's explored area; the renderer does not apply fog.
Visibility decoding follows the profile layout and has no independent in-game
cross-check yet. Missing visibility never implies revealed.

Cities use `id: "owner:localId"`, coordinates, current owner, current name or
literal localization key, population and `capital`. `nameKey` preserves the
stored localization identifier; a matching localization database may populate
readable `name` and `nameSource`. Literal custom city names are preserved.
`capital: null` is unknown and renders as an ordinary marker. A star requires
explicit true. Founding order and historical capital flags are not evidence
of current capital status.

`civilizations[].capitalKnown: true` means the current player reference was
validated. `capitalCityId` joins an owned city ID, or is null when no current
capital exists. False means unknown, not absent. `capitalEvidence` retains
binary boundaries and the raw local ID. Dead players can retain stale IDs;
these never mark a conqueror's city. Known references and city flags must agree.
Gold vector stars mark explicit current capitals, including city-state capitals.

Tiles have `routeKnown`, nullable numeric `routeId`, nullable resolved `route`
and boolean `routePillaged`. Known with null ID means no physical route;
unknown must not be interpreted as absent. IDs are ruleset-specific: only a
matching database supplies names such as ROUTE_ROAD or ROUTE_RAILROAD. A present
unresolved ID remains usable for generic infrastructure geometry. Connections
join adjacent known route tiles using the same odd-row coordinates, split at
the horizontal seam. A connection incident to a pillaged tile is dashed red.
Routes can cross ownership boundaries. They do not assert functional trade
connections, movement permissions, harbor connections or unbuilt roads.

Civilization names/colors can be null. `colorKey` is the saved player-color key;
optional matching database enrichment resolves its primary RGB color to hex.
Fallback palettes and `colorOverrides` belong exclusively to styling and never
change JSON facts. Fields marked partial can contain valid data for some entries.

`inspection` holds parser-specific offsets, map aggregates, profile and record
boundaries. Compression offsets refer to source-file bytes; map/city offsets
refer to deframed decompressed bytes. City `evidence` identifies its anchored
record and name boundary. Unknown collections use null; known empty collections
use []. Consumers should retain unknown optional fields on round trips.

The renderer performs cross-record checks that JSON Schema cannot express:
full coordinate coverage, unique civilization IDs, valid owners and city/tile
consistency. It validates colors and escapes labels. Deterministic output uses
sorted coordinates and stable label priorities. Exact polygon edge unions
preserve holes and islands; no smoothing, simplification or polylabel is used.
Collision boxes estimate text width; fonts and PNG text rasterization can vary
between systems. Crowded labels may be omitted, but city markers remain.

## Player labels and city-state alliances

`civilizations[].playerName` is an optional saved display nickname, separate
from the civilization's `name`. Account suffixes are stripped with the game
rule; raw network nicknames/account IDs are not retained. It can reflect a
previous human occupant after AI takeover; it is not a current-human flag.
The extractor includes it for multiplayer/hotseat saves unless
`--no-player-names` is supplied. Plain inspection remains name-free.

City-states may contain `ally` (major player-slot ID or null), `allianceKnown`
and `allianceSinceTurn`. `ally: null, allianceKnown: true` means a decoded
unallied state; false means unknown. An ally is the stored **current** MinorCivAI
reference, not the largest influence value, historical ally or nearby empire.
`allianceEvidence` records validated binary boundaries. Unsupported/ambiguous
optional records leave relationships unknown without fabricating data or
preventing otherwise valid geography extraction.

Default rendering uses a major's playerName when available, and shades known
allied city-states by mixing the major's rendered color toward the style's paper
color by `allyShade`; Atlas and Midnight add faint stripes. Thus
major color overrides also propagate to allies; explicit city-state overrides
win. This changes presentation only. Country names, city-state names, owners,
borders and positions remain separate facts. `empireLabels` (player/civilization),
`shadeAlliedCityStates` (boolean) and `allyShade` (0.05–0.85) control this behavior.
SVG territory titles identify relationships; the map key shows the shading.

City-states omit territory-name labels and keep one city label at the decoded
city position. City labels are dark or light, whichever reads better on the land
below, and city-state names are italic. `cityStateLabelColor` fills the center of
the city-state marker. Empire capitals are starred circles and city-state
capitals are diamonds (`capitalSize`, default 12); unknown capital status stays
an ordinary city marker, sized by population. Empire names take the roomiest row
of their largest landmass and grow with it, from 0.8 to 1.7 times
`countryFontSize`. River strokes join explicit E/SE/SW presence edges and round
the corners between them, with paired seam strokes. `showRivers`, `riverColor`
and `riverWidth` control presentation. Unknown edges are never inferred from
flow directions. The supported save profiles now decode presence flags at
record bytes 45–47 (SW, E, SE). Replay and map readers normalize their distinct
river bit assignments into the same edge names.

Claimed water rendering uses actual `landWater: water` and non-null `owner`:
`ownedWaterColor` is one shared presentation color, distinct from `oceanColor`
for unowned water; Parchment, Minimalist and Midnight tint it with the empire's color. `showOwnedWater` controls this layer; it does not change
ownership or distinguish still-unknown lakes. Owned water polygons are grouped
by owner, with an empire-colored band inside the edge (a tint alone in Minimalist).
Lighter steps of sea around the coast are decoration, not depth data. Known `FEATURE_ICE`
tiles appear in all modes. `showHexGrid` adds a subtle, non-interactive grid with
each shared edge drawn once (default on; off for minimalist). The browser’s
Hex grid layer toggle also applies to the exported view.
`mountainSize` (6–30, default 16) controls mountain icons, placed
only where `elevation: mountain` is known. Light icon peaks are decorative
cartography, not an additional snow/terrain assertion. `showMountains` and
`showForests` control relief and trees; the terrain view always draws both.
Adjacent road tiles all connect, so road clusters leave out one side of each
triangle. The remaining links still join every tile.

`smoothBorders` (boolean, on in Minimalist) rounds borders and coasts instead of
following hex edges. Neighbors share the same curve, and corners where three
territories meet stay in place. Tile ownership is unchanged.

Unclaimed land (known null owner) defaults to pale cream with a diagonal hatch;
Wall map and Parchment leave it plain.
`showUnownedPattern` toggles it; `unownedColor` controls its background. The hatch
is never applied to owned land or water. Capital badge shapes follow decoded
owner kind, while capital status still requires explicit true.

## Optional current units and rendering modes

Schema version remains 0.1: `units` is an additive optional array. Missing or
null means not extracted; `[]` means no current plot-referenced units. Extract
it with `extract --units`, or use `render-save --mode army`.

Each unit has `id` (`owner:localId`), `localId`, `owner`, `x`, `y`, raw
`unitTypeId`, and serialized `unitTypeHash`. Coordinates use the same grid as
tiles, but a unit's owner need not own its tile, and land units can occupy water
when embarked. IDs are unique across the array. Units are sorted by owner and
local ID. `evidence` records the validated unit prefix, archive hash and
promotion boundaries; it does not claim the entire unit object was decoded.

Before ruleset enrichment, `type`, `name`, `domain` and `isMilitary` are null,
and `classificationKnown` is false. Enrichment joins the serialized type hash
to the matching Units table, not the changeable runtime type index. It resolves
the type key, domain and localized description. `isMilitary` is true for a
positive Combat/RangedCombat value or a nonnegative NukeDamageLevel; other
units, including noncombat support civilians, are excluded from the army view.
This is a ruleset classification, not decoded health, strength or readiness.

Field statuses are `unitPositions: extracted`, `unitTypes: partial` and
`militaryClassification: unavailable` before enrichment. The latter two become
`extracted` after every referenced type hash resolves. Coverage is the current
plot-reference lists; off-map/trade-manager objects are not traversed.

Renderer `mode` is separate from style: political (default), physical, army, or culture.
Physical mode requires resolved terrain names and uses `terrainColors`
(type-to-hex overrides) plus `unknownTerrainColor` for explicitly unmapped mod
terrain. Army mode requires extracted positions and known military
classification for every major-empire unit. It groups military units by owner
and position; domain symbols show swords, ships or planes, with generic shields
for other/mixed domains. Only stacks of two or more have numeric badges.
SVG tooltips list unit types.
`armyMarkerSize` controls badge size (6–16, default 10). City-state and barbarian
forces are omitted without changing the underlying normalized data. Units are
not inferred from tile ownership, cities, replay events or score datasets.

Optional nullable unit fields `combatClass` and `unitClass` are exact `Units`
ruleset keys (`CombatClass` and `Class`), resolved through the saved unit type
hash. Their absence/null does not imply any particular military role. Version
0.1 remains valid; this is additive metadata. `armyIcons: detailed` maps known
combat classes to presentation categories, with exact class overrides for
airships and guided missiles. Unknown categories fall back to domain icons;
mixed-role stacks use a shield. No inference from localized names is used.

`showMilitarySummary: true` appends counts by empire and role below the map.
It counts the same validated major-empire military units as map markers,
including zero-count empires and excluding city-state/barbarian/civilian units.
Known inactive/eliminated major empires with no units are omitted, using explicit
`capitalEvidence.playerAlive: false` or `eliminated: true`; unknown activity is
retained. These filters never remove an empire with counted military units.
Totals are unit counts, not strength. Summary size grows with the number of
empires/categories and leaves map coordinates unchanged. Both settings require
army mode. CLI equivalents are `--army-icons detailed` and `--military-summary`.

## Optional current tourism influence

Schema `0.1` adds optional `culture: { turn, players, thresholds? }`. The snapshot
turn must match `game.turn`; absent culture means unavailable, never zero. Each
player has a major-civilization `playerId`, explicit boolean `alive`, nullable
whole-unit `lifetimeCulture`, optional nullable `storedCulture`, and
`accumulatedInfluence` mapping target major player IDs to whole-unit accumulated
tourism totals. Nonnegative totals are limited to the SDK signed 32-bit range
(0–2147483647), keeping derived integer percentages exact. Missing/null totals
remain unknown. A record for an inactive player never makes it an eligible source.

Optional `contact` maps target player IDs to verified team-contact booleans;
missing/null means unknown. Optional `evidence` records culture, player-prefix,
and following-record boundaries, serialized version and the raw storage scale.
The Lekmod player layouts store player culture in hundredths, and vanilla stores
it in whole units; accumulated influence is always in whole units. Normalization
follows the verified getter’s integer division by 100 for Lekmod; profile names
do not imply arbitrary mod compatibility.

`thresholds` contains five strictly increasing integer `values` in exotic,
familiar, popular, influential, dominant order, `source: "ruleset-database"`,
and `databaseSha256`. The matching database supplies `CULTURE_LEVEL_*` defines.
Exact game levels additionally require verified contact. The binary extractor
currently leaves contact unavailable, so real-save renders show recorded numeric
ratios with unknown contact and no exact tier claim.

Independent extraction statuses are `tourismInfluence`, `cultureLifetime`,
`cultureContact` and `cultureThresholds`. Partial records remain usable per pair;
missing targets are hatched distinctly from verified zero. The culture mode
selects a source and shades target major land territories on a fixed 0–200%
ratio scale (capped colors, uncapped numbers). The source keeps its empire color and dashed outline. City-states, unowned
land and verified inactive targets are neutral; owned water keeps its water
palette. A zero lifetime denominator follows the game's zero percentage.
CLI `--mode culture` defaults to an overview shading each major empire’s own
territory by its summed accumulated tourism exported to other major empires,
including eliminated targets. The shared scale runs from zero to the largest
known total in the current snapshot. Self and city-states are excluded. Optional `--perspective <player-id>` shows
that empire’s outgoing influence. Interactive selection chooses the source;
clearing selection returns to the overview. Missing pairs leave a sum unknown and hatched. Known zero totals use the light
end of the scale; lifetime culture is not needed for overview totals.

Current culture is removed when preparing replay worlds from a base save. Replay
events do not supply directed culture snapshots, and current totals are never
reused historically. See [tourism influence decoding and validation](cultural-view.md)
for supported saves, boundary checks, availability and examples.

Religion data is optional in schema `0.1`. Older JSON remains valid. A city can
supply `religionKnown: true`, an ordered `religions` array, and optional
`majorityReligionId`. Each record has `religionId`, `followers`, `pressure`, and
`holyCity`; `tradeRoutesApplyingPressure` is optional. IDs `-1` and `0` mean
unaffiliated citizens and pantheon respectively. Unknown cities use
`religionKnown: false` (or omit it), with records and majority absent or null.
Known empty records mean no religious majority. The majority follows the game:
the most followers, pressure to break ties, and at least half of all followers.
Exact ties preserve saved record order. Holy status is independent of majority.

A tile's `territoryCityKnown: true` and `territoryCityReference: {owner, localId}`
identify the city that acquired its territory. A known null reference means no
saved assignment; a false or omitted known flag means unknown. Religion land
shading uses only this exact reference joined to a currently decoded city with
the same owner. Missing, dangling, or inconsistent references remain neutral.
Water retains its existing treatment. Shading represents assigned-city religion,
not independently saved religious geography on every plot.

The optional top-level `religions` array provides `id`, `key`, `nameKey`, `name`,
`customName`, and `customNameKnown`. A verified nonempty saved custom name takes
priority over database labels. Matching supplied databases can resolve mod
religion names. Bundled labels record `metadataIdentity: "bundled-ruleset-id"`
and `nameSource: "bundled-religion-localization"`; their numeric ID mapping is a
presentation default and should be replaced with matching metadata for mods.
Unresolved IDs display `Religion <ID>`. Missing optional religion tables do not
prevent terrain or unit enrichment.

Supported save profiles read the existing plot purchase-city owner/ID pair and
validate it against current ownership and city identities. City religion records
require a unique bounded structural chain anchored by the second serialized
city name: strategy and paired hashes, production AI, citizens and paired hashes,
religion, emphases, and nine matching espionage vectors. The uncounted project
AI dimension must agree across decoded cities. Unsupported, ambiguous, or
truncated structures leave religion unknown and produce diagnostics; they do
not block other views. The separate global religion catalog is optional and
requires an independently validated container and holy-city coordinates. Saved
custom names remain unknown when that gate fails. Religion is unavailable on
replays and maps without supplied city religion records.

[`examples/synthetic-religion.json`](../examples/synthetic-religion.json) is an
explicit synthetic demonstration, including a holy city with another current
majority, pantheon, no majority, and unknown territory. It is not extracted save
data.

Serialization evidence comes from the [SDK city implementation](https://github.com/Gedemon/Civ5-DLL/blob/master/CvGameCoreDLL_Expansion2/CvCity.cpp),
[SDK plot implementation](https://github.com/Gedemon/Civ5-DLL/blob/master/CvGameCoreDLL_Expansion2/CvPlot.cpp),
and [Lekmod religion implementation](https://github.com/EnormousApplePie/Lekmod/blob/main/LEKMOD_DLL/CvGameCoreDLL_Expansion2/CvReligionClasses.cpp).
The decoder is independently implemented and restricts support to validated layouts.

The interactive religion view provides a faith selector, clickable territory and
legend selection, and follower/city summaries across empires. Known followers
and presence counts include only decoded city records, including city-states;
unknown-city counts are shown separately. Unaffiliated followers are distinct
from cities without a religious majority. Selecting a faith keeps its majority
cities and holy cities visible even when a holy city has a different current
majority. Circles show majority colors; offset diamonds use the holy religion’s
color. Selection is preserved in viewer state and current-view SVG/PNG exports.

Selecting a faith switches territory fills and city circles to a 0–100% follower
share heatmap, including minority followers. Territory paths are grouped by
exact purchase-city reference so cities with the same majority but different
follower shares remain distinct. Zero followers is pale, unknown records or
missing population are gray, and holy diamonds retain their own faith colors.
The dynamic map legend, tooltips and exported SVG/PNG preserve these semantics.
Clearing selection restores the majority overview.

Presentation presets use a validated `theme`: `atlas`, `wall`, `parchment`,
`minimalist` or `midnight`. The theme sets type, relief, ribbons along borders and
the colors of the page around the map; the other style keys set the rest, so a
custom JSON style can start from any theme. `assets/styles/*.json` holds a copy of
each preset.

Save colors are fitted to each theme: very light, dark or vivid colors are eased
in, and look-alike empires are nudged apart in lightness and hue. This depends on
the players in the game rather than on who holds land, so a replay keeps the same
colors throughout. `colorOverrides` are used as given, and other empires make room
for them. These are display colors only: source civilization colors and all map
data are preserved. Religion and tourism views use the same data colors in every
theme. Changing presets in the browser restores that preset’s layer defaults
while retaining the view and selection.
