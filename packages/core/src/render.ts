// Direct TypeScript port of validated algorithms. MIT; see NOTICE.
import * as compat from "./compat.js";
import { drawMap } from "./cartography.js";
import { contrast } from "./color.js";
import {
  ROLE_LABELS,
  army_symbol,
  detailed_symbol,
  military_summary,
} from "./military.js";
import { FALLBACK_COLORS, THEMES } from "./presentation.js";
import { religionAvailability, validateReligion } from "./religion.js";
import { STYLES } from "./styles.js";
// Exact outlines live apart from the drawing; callers still find them here.
export {
  boundary_edges,
  largest_component,
  lattice,
  polygon_rings,
} from "./geometry.js";
export { army_symbol };
export let DEFAULT_STYLE: any, PALETTE: any, TERRAIN_COLORS: any;
/** Deterministic SVG renderer for complete normalized JSON; no binary imports. */

/** The Atlas preset, plus everything it leaves at a neutral default. */
DEFAULT_STYLE = compat.wrapJson({
  showCities: true,
  showCapitals: true,
  showMountains: true,
  showForests: true,
  showRivers: true,
  showRoads: true,
  showHexGrid: true,
  showOwnedWater: true,
  showNaturalWonders: true,
  showCivilizationNames: true,
  showMilitarySummary: false,
  smoothBorders: false,
  empireLabels: "player",
  shadeAlliedCityStates: true,
  colorOverrides: {},
  countryFontSize: 18,
  cityFontSize: 10,
  capitalSize: 12,
  mountainSize: 16,
  armyMarkerSize: 10,
  armyIcons: "domain",
  unknownTerrainColor: "#b5b1a3",
  ...STYLES.atlas,
});
TERRAIN_COLORS = compat.dict([
  ["TERRAIN_GRASS", "#92b979"],
  ["TERRAIN_PLAINS", "#c7be80"],
  ["TERRAIN_DESERT", "#e4c58c"],
  ["TERRAIN_TUNDRA", "#a9ac99"],
  ["TERRAIN_SNOW", "#f2f0e8"],
  ["TERRAIN_COAST", "#699d9f"],
  ["TERRAIN_OCEAN", "#315465"],
  ["TERRAIN_MOUNTAIN", "#959992"],
  ["TERRAIN_HILL", "#b8ac87"],
]);
PALETTE = FALLBACK_COLORS;
const MODES = {
  political: "Political",
  physical: "Physical terrain",
  army: "Army",
  culture: "Tourism influence",
  religion: "Religion",
};
export function validate_world(world: any): any {
  let ally: any,
    by_id: any,
    by_pos: any,
    capitals: any,
    city: any,
    civ: any,
    civs: any,
    expected: any,
    game: any,
    height: any,
    ids: any,
    matches: any,
    owner: any,
    tile: any,
    width: any,
    x: any,
    y: any;
  if (
    compat.truth(!compat.eq(compat.get(world, "schemaVersion", null), "0.1"))
  ) {
    throw new compat.ParseError("unsupported schemaVersion");
  }
  if (
    compat.truth(
      !compat.eq(
        compat.get(
          compat.get(world, "extraction", compat.dict([])),
          "status",
          null,
        ),
        "complete",
      ),
    )
  ) {
    throw new compat.ParseError(
      "render requires complete map data; partial inspection JSON cannot be rendered",
    );
  }
  game = compat.get(world, "game");
  {
    const __v1 = compat.iter([
      compat.get(game, "width"),
      compat.get(game, "height"),
    ]);
    width = __v1[0];
    height = __v1[1];
  }
  if (
    compat.truth(
      compat.or(
        () =>
          compat.any(
            (() => {
              const __v2: any[] = [];
              for (const __v3 of compat.iter([width, height])) {
                let n: any = __v3;
                __v2.push(
                  compat.or(
                    () => compat.type(n) !== compat.int,
                    () =>
                      !compat.truth(
                        compat.compare(1, n) <= 0 &&
                          compat.compare(n, 1024) <= 0,
                      ),
                  ),
                );
              }
              return __v2;
            })(),
          ),
        () => compat.compare(compat.mul(width, height), 500000) > 0,
      ),
    )
  ) {
    throw new compat.ParseError("invalid grid dimensions");
  }
  if (
    compat.truth(
      compat.or(
        () => !compat.eq(compat.get(game, "coordinates"), "odd-r-bottom-up"),
        () =>
          compat.or(
            () => compat.type(compat.get(game, "wrapX")) !== compat.bool,
            () => compat.type(compat.get(game, "wrapY")) !== compat.bool,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("invalid coordinate or wrapping declaration");
  }
  if (compat.truth(compat.get(game, "wrapY"))) {
    throw new compat.ParseError(
      "vertical wrapping is not supported by the prototype renderer",
    );
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.truth(
            compat.isinstance(compat.get(world, "tiles"), compat.list),
          ),
        () =>
          !compat.eq(
            compat.len(compat.get(world, "tiles")),
            compat.mul(width, height),
          ),
      ),
    )
  ) {
    throw new compat.ParseError(
      "complete maps require one tile at every coordinate",
    );
  }
  civs = compat.get(world, "civilizations");
  ids = (() => {
    const __v4: any[] = [];
    for (const __v5 of compat.iter(civs)) {
      let c: any = __v5;
      __v4.push(compat.get(c, "id"));
    }
    return __v4;
  })();
  if (
    compat.truth(
      compat.or(
        () =>
          compat.any(
            (() => {
              const __v6: any[] = [];
              for (const __v7 of compat.iter(ids)) {
                let n: any = __v7;
                __v6.push(
                  compat.or(
                    () => compat.type(n) !== compat.int,
                    () => compat.compare(n, 0) < 0,
                  ),
                );
              }
              return __v6;
            })(),
          ),
        () => !compat.eq(compat.len(ids), compat.len(compat.set(ids))),
      ),
    )
  ) {
    throw new compat.ParseError("invalid or duplicate civilization ID");
  }
  by_id = (() => {
    const __v8: any[] = [];
    for (const __v9 of compat.iter(civs)) {
      let c: any = __v9;
      __v8.push([compat.get(c, "id"), c]);
    }
    return compat.dict(__v8);
  })();
  for (const __v10 of compat.iter(civs)) {
    civ = __v10;
    if (
      compat.truth(
        compat.and(
          () => compat.get(civ, "playerName", null) !== null,
          () =>
            !compat.truth(
              compat.isinstance(compat.get(civ, "playerName"), compat.str),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("invalid player display name");
    }
    if (
      compat.truth(
        compat.and(
          () => compat.has(civ, "allianceKnown"),
          () => compat.type(compat.get(civ, "allianceKnown")) !== compat.bool,
        ),
      )
    ) {
      throw new compat.ParseError("allianceKnown must be boolean");
    }
    ally = compat.get(civ, "ally", null);
    if (
      compat.truth(
        compat.and(
          () => ally !== null,
          () =>
            compat.or(
              () => compat.type(ally) !== compat.int,
              () =>
                compat.or(
                  () => !compat.has(by_id, ally),
                  () =>
                    compat.or(
                      () =>
                        !compat.eq(
                          compat.get(compat.get(by_id, ally), "kind"),
                          "major",
                        ),
                      () => !compat.eq(compat.get(civ, "kind"), "city-state"),
                    ),
                ),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("invalid city-state ally reference");
    }
  }
  by_pos = compat.dict([]);
  for (const __v11 of compat.iter(compat.get(world, "tiles"))) {
    tile = __v11;
    {
      const __v12 = compat.iter([compat.get(tile, "x"), compat.get(tile, "y")]);
      x = __v12[0];
      y = __v12[1];
    }
    if (
      compat.truth(
        compat.or(
          () => compat.type(x) !== compat.int,
          () =>
            compat.or(
              () => compat.type(y) !== compat.int,
              () =>
                !compat.truth(
                  compat.and(
                    () =>
                      compat.compare(0, x) <= 0 && compat.compare(x, width) < 0,
                    () =>
                      compat.compare(0, y) <= 0 &&
                      compat.compare(y, height) < 0,
                  ),
                ),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("tile outside grid");
    }
    if (compat.truth(compat.has(by_pos, [x, y]))) {
      throw new compat.ParseError("duplicate tile coordinate");
    }
    if (
      compat.truth(
        !compat.has(["land", "water"], compat.get(tile, "landWater")),
      )
    ) {
      throw new compat.ParseError(
        "renderer requires known land/water classification",
      );
    }
    if (compat.truth(compat.get(tile, "ownershipKnown", null) !== true)) {
      throw new compat.ParseError(
        "renderer requires known ownership, including explicit unowned tiles",
      );
    }
    if (
      compat.truth(
        compat.and(
          () => compat.get(tile, "riverEdges", null) !== null,
          () =>
            compat.or(
              () =>
                !compat.truth(
                  compat.isinstance(
                    compat.get(tile, "riverEdges"),
                    compat.list,
                  ),
                ),
              () =>
                compat.or(
                  () =>
                    compat.any(
                      (() => {
                        const __v13: any[] = [];
                        for (const __v14 of compat.iter(
                          compat.get(tile, "riverEdges"),
                        )) {
                          let e: any = __v14;
                          __v13.push(!compat.has(["E", "SE", "SW"], e));
                        }
                        return __v13;
                      })(),
                    ),
                  () =>
                    !compat.eq(
                      compat.len(compat.set(compat.get(tile, "riverEdges"))),
                      compat.len(compat.get(tile, "riverEdges")),
                    ),
                ),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("invalid river edges");
    }
    owner = compat.get(tile, "owner", null);
    if (
      compat.truth(
        compat.and(
          () => owner !== null,
          () =>
            compat.or(
              () => compat.type(owner) !== compat.int,
              () => !compat.has(ids, owner),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("tile references unknown owner");
    }
    if (
      compat.truth(
        compat.and(
          () => compat.has(tile, "routeKnown"),
          () => compat.type(compat.get(tile, "routeKnown")) !== compat.bool,
        ),
      )
    ) {
      throw new compat.ParseError("routeKnown must be boolean");
    }
    if (
      compat.truth(
        compat.and(
          () => compat.get(tile, "routeId", null) !== null,
          () =>
            compat.or(
              () => compat.type(compat.get(tile, "routeId")) !== compat.int,
              () => compat.compare(compat.get(tile, "routeId"), 0) < 0,
            ),
        ),
      )
    ) {
      throw new compat.ParseError("invalid route ID");
    }
    if (
      compat.truth(
        compat.and(
          () => compat.get(tile, "route", null) !== null,
          () =>
            !compat.truth(
              compat.isinstance(compat.get(tile, "route"), compat.str),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("invalid route type");
    }
    if (
      compat.truth(
        compat.and(
          () => compat.has(tile, "routePillaged"),
          () => compat.type(compat.get(tile, "routePillaged")) !== compat.bool,
        ),
      )
    ) {
      throw new compat.ParseError("routePillaged must be boolean");
    }
    if (
      compat.truth(
        compat.and(
          () => compat.get(tile, "routeKnown", null),
          () =>
            compat.and(
              () =>
                compat.or(
                  () => compat.get(tile, "routeId", null) !== null,
                  () => compat.get(tile, "route", null) !== null,
                ),
              () => !compat.eq(compat.get(tile, "landWater"), "land"),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("physical routes must be on land");
    }
    compat.put(by_pos, [x, y], tile);
  }
  if (
    compat.truth(
      !compat.truth(
        compat.isinstance(compat.get(world, "cities"), compat.list),
      ),
    )
  ) {
    throw new compat.ParseError(
      "cities must be an array; null means unavailable",
    );
  }
  for (const __v15 of compat.iter(compat.get(world, "cities"))) {
    city = __v15;
    {
      const __v16 = compat.iter([compat.get(city, "x"), compat.get(city, "y")]);
      x = __v16[0];
      y = __v16[1];
    }
    if (
      compat.truth(
        compat.or(
          () => compat.type(x) !== compat.int,
          () =>
            compat.or(
              () => compat.type(y) !== compat.int,
              () => !compat.has(by_pos, [x, y]),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("city outside grid");
    }
    if (
      compat.truth(
        compat.or(
          () => !compat.has(ids, compat.get(city, "owner")),
          () => compat.type(compat.get(city, "owner")) !== compat.int,
        ),
      )
    ) {
      throw new compat.ParseError("city references unknown owner");
    }
    if (
      compat.truth(
        compat.or(
          () =>
            !compat.eq(
              compat.get(compat.get(by_pos, [x, y]), "landWater"),
              "land",
            ),
          () =>
            !compat.eq(
              compat.get(compat.get(by_pos, [x, y]), "owner"),
              compat.get(city, "owner"),
            ),
        ),
      )
    ) {
      throw new compat.ParseError(
        "city conflicts with tile geography or owner",
      );
    }
    if (
      compat.truth(
        compat.or(
          () =>
            !compat.truth(
              compat.isinstance(compat.get(city, "name"), compat.str),
            ),
          () =>
            compat.and(
              () => compat.get(city, "capital", null) !== null,
              () => compat.type(compat.get(city, "capital")) !== compat.bool,
            ),
        ),
      )
    ) {
      throw new compat.ParseError("invalid city name or capital");
    }
  }
  capitals = (() => {
    const __v17: any[] = [];
    for (const __v18 of compat.iter(compat.get(world, "cities"))) {
      let c: any = __v18;
      if (!compat.truth(compat.get(c, "capital", null) === true)) continue;
      __v17.push(c);
    }
    return __v17;
  })();
  if (
    compat.truth(
      !compat.eq(
        compat.len(
          (() => {
            const __v19: any[] = [];
            for (const __v20 of compat.iter(capitals)) {
              let c: any = __v20;
              __v19.push(compat.get(c, "owner"));
            }
            return compat.set(__v19);
          })(),
        ),
        compat.len(capitals),
      ),
    )
  ) {
    throw new compat.ParseError("multiple current capitals for one owner");
  }
  for (const __v21 of compat.iter(civs)) {
    civ = __v21;
    if (compat.truth(compat.get(civ, "capitalKnown", null) === true)) {
      matches = (() => {
        const __v22: any[] = [];
        for (const __v23 of compat.iter(capitals)) {
          let c: any = __v23;
          if (
            !compat.truth(
              compat.eq(compat.get(c, "owner"), compat.get(civ, "id")),
            )
          )
            continue;
          __v22.push(c);
        }
        return __v22;
      })();
      expected = compat.get(civ, "capitalCityId", null);
      if (
        compat.truth(
          compat.or(
            () =>
              compat.and(
                () => expected === null,
                () => matches,
              ),
            () =>
              compat.and(
                () => expected !== null,
                () =>
                  compat.or(
                    () => !compat.eq(compat.len(matches), 1),
                    () =>
                      !compat.eq(
                        compat.get(compat.get(matches, 0), "id", null),
                        expected,
                      ),
                  ),
              ),
          ),
        )
      ) {
        throw new compat.ParseError(
          "capital city reference conflicts with city flags",
        );
      }
    }
  }
  return by_pos;
}
export function empire_label(civ: any, mode: any = "player"): any {
  /** One label policy for map text and factual replay captions. */
  if (
    compat.truth(
      compat.and(
        () => compat.eq(mode, "player"),
        () =>
          compat.and(
            () => compat.eq(compat.get(civ, "kind", null), "major"),
            () => compat.get(civ, "playerName", null),
          ),
      ),
    )
  ) {
    return compat.get(civ, "playerName");
  }
  return compat.or(
    () => compat.get(civ, "name", null),
    () =>
      compat.or(
        () => compat.get(civ, "key", null),
        () => compat.str(compat.get(civ, "id")),
      ),
  );
}
export function caption_footer(
  lines: any,
  width: any,
  top: any,
  config: any,
  turn: any,
): any {
  let available: any, capacity: any, index: any, left: any, out: any, text: any;
  /** Fixed-height SVG footer; full messages remain in accessible tooltips. */
  const paper = compat.get(config, "unownedColor"),
    { dark, pale } = THEMES[compat.get(config, "theme")];
  const ink = contrast(dark, paper) > contrast(pale, paper) ? dark : pale;
  left = compat.min(40, compat.div(width, 10));
  available = compat.sub(width, compat.mul(2, left));
  capacity = compat.max(
    1,
    compat.int(compat.div(available, compat.mul(16, 0.65))),
  );
  out = [
    '<g class="replay-captions" transform="translate(0,' +
      compat.format(top, ".2f") +
      ')">',
    "<title>" +
      compat.format(compat.escape(compat.join(compat.chr(10), lines)), "") +
      "</title>",
    '<rect width="' +
      compat.format(width, ".2f") +
      '" height="120" fill="' +
      compat.format(compat.get(config, "unownedColor"), "") +
      '"/>',
    '<path d="M0,0 H' +
      compat.format(width, ".2f") +
      '" stroke="' +
      ink +
      '" stroke-width="' +
      compat.format(compat.get(config, "borderWidth"), "") +
      '"/>',
    '<defs><clipPath id="caption-clip"><rect x="' +
      compat.format(left, ".2f") +
      '" y="4" width="' +
      compat.format(available, ".2f") +
      '" height="112"/></clipPath></defs>',
    '<g clip-path="url(#caption-clip)" style="fill:' + ink + ';stroke:none">',
  ];
  function row(text: any, y: any, css: any, bold: any = false): any {
    let display: any, weight: any;
    display = compat.join(" ", compat.split(text));
    if (compat.truth(compat.compare(compat.len(display), capacity) > 0)) {
      display = compat.add(
        compat.slice(
          display,
          null,
          compat.max(0, compat.sub(capacity, 1)),
          null,
        ),
        "\u2026",
      );
    }
    weight = compat.truth(bold) ? ' font-weight="bold"' : "";
    return (
      '<text class="' +
      compat.format(css, "") +
      '" x="' +
      compat.format(left, ".2f") +
      '" y="' +
      compat.format(y, "") +
      '" font-size="16" style="fill:' +
      ink +
      ';stroke:none"' +
      compat.format(weight, "") +
      "><title>" +
      compat.format(compat.escape(text), "") +
      "</title>" +
      compat.format(compat.escape(display), "") +
      "</text>"
    );
  }
  compat.append(
    out,
    row(
      "Turn " + compat.format(turn, "") + " \u2014 Major events",
      24,
      "caption-heading",
      true,
    ),
  );
  for (const __v45 of compat.iter(
    compat.enumerate(
      compat.or(
        () => compat.slice(lines, null, 3, null),
        () => ["No major events recorded this turn."],
      ),
    ),
  )) {
    {
      const __v46 = compat.iter(__v45);
      index = __v46[0];
      text = __v46[1];
    }
    compat.append(
      out,
      row(
        text,
        compat.add(46, compat.mul(index, 20)),
        compat.truth(lines) ? "caption-event" : "caption-empty",
      ),
    );
  }
  if (compat.truth(compat.compare(compat.len(lines), 3) > 0)) {
    compat.append(
      out,
      row(
        "+" +
          compat.format(compat.sub(compat.len(lines), 3), "") +
          " more major events",
        106,
        "caption-overflow",
      ),
    );
  }
  compat.extend(out, ["</g>", "</g>"]);
  return out;
}
export function army_groups(world: any): any {
  let civs: any,
    groups: any,
    owner: any,
    seen: any,
    unit: any,
    units: any,
    x: any,
    y: any;
  /** Known combat units only; ownership is independent of territorial owner. */
  units = compat.get(world, "units", null);
  if (
    compat.truth(
      compat.or(
        () => !compat.truth(compat.isinstance(units, compat.list)),
        () =>
          !compat.eq(
            compat.get(
              compat.get(
                compat.get(world, "extraction", compat.dict([])),
                "fields",
                compat.dict([]),
              ),
              "unitPositions",
              null,
            ),
            "extracted",
          ),
      ),
    )
  ) {
    throw new compat.ParseError(
      "army mode requires extracted unit positions; extract with --units or use render-save --mode army",
    );
  }
  civs = (() => {
    const __v47: any[] = [];
    for (const __v48 of compat.iter(compat.get(world, "civilizations"))) {
      let c: any = __v48;
      __v47.push([compat.get(c, "id"), c]);
    }
    return compat.dict(__v47);
  })();
  {
    const __v49 = compat.iter([compat.set(), compat.defaultdict(compat.list)]);
    seen = __v49[0];
    groups = __v49[1];
  }
  for (const __v50 of compat.iter(units)) {
    unit = __v50;
    {
      const __v51 = compat.iter([
        compat.get(unit, "owner"),
        compat.get(unit, "x"),
        compat.get(unit, "y"),
      ]);
      owner = __v51[0];
      x = __v51[1];
      y = __v51[2];
    }
    if (
      compat.truth(
        compat.or(
          () => compat.type(owner) !== compat.int,
          () =>
            compat.or(
              () => !compat.has(civs, owner),
              () =>
                compat.or(
                  () =>
                    compat.any(
                      (() => {
                        const __v52: any[] = [];
                        for (const __v53 of compat.iter([x, y])) {
                          let v: any = __v53;
                          __v52.push(compat.type(v) !== compat.int);
                        }
                        return __v52;
                      })(),
                    ),
                  () =>
                    compat.or(
                      () =>
                        !compat.truth(
                          compat.compare(0, x) <= 0 &&
                            compat.compare(
                              x,
                              compat.get(compat.get(world, "game"), "width"),
                            ) < 0,
                        ),
                      () =>
                        !compat.truth(
                          compat.compare(0, y) <= 0 &&
                            compat.compare(
                              y,
                              compat.get(compat.get(world, "game"), "height"),
                            ) < 0,
                        ),
                    ),
                ),
            ),
        ),
      )
    ) {
      throw new compat.ParseError("invalid unit owner or coordinate");
    }
    if (
      compat.truth(
        compat.or(
          () =>
            !compat.truth(
              compat.isinstance(compat.get(unit, "id"), compat.str),
            ),
          () => compat.has(seen, compat.get(unit, "id")),
        ),
      )
    ) {
      throw new compat.ParseError("invalid or duplicate unit identity");
    }
    compat.add(seen, compat.get(unit, "id"));
    if (
      compat.truth(
        !compat.eq(compat.get(compat.get(civs, owner), "kind"), "major"),
      )
    ) {
      continue;
    }
    if (
      compat.truth(
        compat.or(
          () => compat.get(unit, "classificationKnown", null) !== true,
          () =>
            compat.type(compat.get(unit, "isMilitary", null)) !== compat.bool,
        ),
      )
    ) {
      throw new compat.ParseError(
        "army mode requires known military classification; supply the matching --ruleset when extracting the save",
      );
    }
    if (compat.truth(!compat.truth(compat.get(unit, "isMilitary")))) {
      continue;
    }
    if (
      compat.truth(
        compat.or(
          () =>
            !compat.truth(
              compat.isinstance(compat.get(unit, "type", null), compat.str),
            ),
          () =>
            !compat.truth(
              compat.isinstance(compat.get(unit, "domain", null), compat.str),
            ),
        ),
      )
    ) {
      throw new compat.ParseError(
        "military units require resolved type and domain",
      );
    }
    compat.append(compat.get(groups, [owner, x, y]), unit);
  }
  return compat.dict(compat.sorted(compat.items(groups)));
}
export function military_summary_panel(
  entries: any,
  civs: any,
  colors: any,
  label: any,
  width: any,
  start_y: any,
  look: { page: string; panel: string; ink: string },
): any {
  let card_width: any,
    cards: any,
    column: any,
    columns: any,
    count: any,
    entry: any,
    height: any,
    line: any,
    name_lines: any,
    names: any,
    owner: any,
    role: any,
    row: any,
    row_height: any,
    row_start: any,
    symbol: any,
    ty: any,
    x: any,
    y: any;
  /** Append cards below the unchanged map; size them to their actual content. */
  columns = compat.max(
    1,
    compat.int(compat.floorDiv(compat.sub(width, 80), 340)),
  );
  card_width = compat.div(
    compat.sub(compat.sub(width, 80), compat.mul(compat.sub(columns, 1), 16)),
    columns,
  );
  y = compat.add(start_y, 80);
  cards = [];
  for (const __v54 of compat.iter(
    compat.range(0, compat.len(entries), columns),
  )) {
    row_start = __v54;
    row = compat.slice(
      entries,
      row_start,
      compat.add(row_start, columns),
      null,
    );
    names = (() => {
      const __v55: any[] = [];
      for (const __v56 of compat.iter(row)) {
        let e: any = __v56;
        __v55.push(
          compat.or(
            () =>
              compat.wrap(
                label(compat.get(civs, compat.get(e, "owner"))),
                compat.max(
                  8,
                  compat.int(compat.div(compat.sub(card_width, 40), 8)),
                ),
              ),
            () => ["Unnamed empire"],
          ),
        );
      }
      return __v55;
    })();
    row_height = compat.max(
      (() => {
        const __v57: any[] = [];
        for (const __v58 of compat.iter(compat.zip(names, row))) {
          let [name, e] = compat.iter(__v58);
          __v57.push(
            compat.add(
              compat.add(64, compat.mul(compat.len(name), 18)),
              compat.mul(
                compat.max(1, compat.len(compat.get(e, "categories"))),
                20,
              ),
            ),
          );
        }
        return __v57;
      })(),
    );
    for (const __v59 of compat.iter(compat.enumerate(compat.zip(row, names)))) {
      {
        const __v60 = compat.iter(__v59);
        column = __v60[0];
        {
          const __v61 = compat.iter(__v60[1]);
          entry = __v61[0];
          name_lines = __v61[1];
        }
      }
      owner = compat.get(entry, "owner");
      x = compat.add(40, compat.mul(column, compat.add(card_width, 16)));
      compat.append(
        cards,
        '<g class="military-summary-empire" data-owner="' +
          compat.format(owner, "") +
          '" data-total="' +
          compat.format(compat.get(entry, "total"), "") +
          '"><rect x="' +
          compat.format(x, ".2f") +
          '" y="' +
          compat.format(y, ".2f") +
          '" width="' +
          compat.format(card_width, ".2f") +
          '" height="' +
          compat.format(row_height, ".2f") +
          '" rx="6" fill="' +
          look.panel +
          '" stroke="' +
          compat.format(compat.get(colors, owner), "") +
          '" stroke-width="2"/>',
      );
      ty = compat.add(y, 25);
      for (const __v62 of compat.iter(name_lines)) {
        line = __v62;
        compat.append(
          cards,
          '<text x="' +
            compat.format(compat.add(x, 16), ".2f") +
            '" y="' +
            compat.format(ty, ".2f") +
            '" font-size="14" font-weight="bold">' +
            compat.format(compat.escape(line), "") +
            "</text>",
        );
        ty = compat.add(ty, 18);
      }
      compat.append(
        cards,
        '<text class="military-total" x="' +
          compat.format(compat.add(x, 16), ".2f") +
          '" y="' +
          compat.format(compat.add(ty, 4), ".2f") +
          '" font-size="12">Military units: ' +
          compat.format(compat.get(entry, "total"), "") +
          "</text>",
      );
      ty = compat.add(ty, 30);
      if (compat.truth(!compat.truth(compat.get(entry, "categories")))) {
        compat.append(
          cards,
          '<text x="' +
            compat.format(compat.add(x, 16), ".2f") +
            '" y="' +
            compat.format(ty, ".2f") +
            '" font-size="11">No military units on plots</text>',
        );
      }
      for (const __v63 of compat.iter(
        compat.items(compat.get(entry, "categories")),
      )) {
        {
          const __v64 = compat.iter(__v63);
          role = __v64[0];
          count = __v64[1];
        }
        symbol = compat.or(
          () => detailed_symbol(role),
          () =>
            compat.get(
              army_symbol(
                compat.get(
                  compat.dict([
                    ["land", "DOMAIN_LAND"],
                    ["naval", "DOMAIN_SEA"],
                    ["air", "DOMAIN_AIR"],
                  ]),
                  role,
                  null,
                ),
              ),
              1,
            ),
        );
        compat.append(
          cards,
          '<g class="military-summary-category" data-category="' +
            compat.format(role, "") +
            '" data-count="' +
            compat.format(count, "") +
            '"><g transform="translate(' +
            compat.format(compat.add(x, 24), ".2f") +
            " " +
            compat.format(compat.sub(ty, 4), ".2f") +
            ') scale(0.8)" fill="none" stroke="' +
            look.ink +
            '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
            compat.format(symbol, "") +
            '</g><text x="' +
            compat.format(compat.add(x, 42), ".2f") +
            '" y="' +
            compat.format(ty, ".2f") +
            '" font-size="11">' +
            compat.format(compat.escape(compat.get(ROLE_LABELS, role)), "") +
            '</text><text x="' +
            compat.format(compat.sub(compat.add(x, card_width), 16), ".2f") +
            '" y="' +
            compat.format(ty, ".2f") +
            '" text-anchor="end" font-size="12" font-weight="bold">' +
            compat.format(count, "") +
            "</text></g>",
        );
        ty = compat.add(ty, 20);
      }
      compat.append(cards, "</g>");
    }
    y = compat.add(y, compat.add(row_height, 16));
  }
  height = compat.add(compat.sub(y, start_y), 8);
  return [
    height,
    [
      '<g class="military-summary"><style>.military-summary text{stroke:none;fill:' +
        look.ink +
        '}</style><rect x="0" y="' +
        compat.format(start_y, ".2f") +
        '" width="' +
        compat.format(width, ".2f") +
        '" height="' +
        compat.format(height, ".2f") +
        '" fill="' +
        look.page +
        '"/><text x="40" y="' +
        compat.format(compat.add(start_y, 30), ".2f") +
        '" font-size="18" font-weight="bold">Military summary</text><text x="40" y="' +
        compat.format(compat.add(start_y, 50), ".2f") +
        '" font-size="11">Major empires; current plot-referenced military units.</text><text x="40" y="' +
        compat.format(compat.add(start_y, 66), ".2f") +
        '" font-size="11">Civilians, city-states and barbarians excluded. Counts are not combat strength.</text>',
      ...compat.iter(cards),
      "</g>",
    ],
  ];
}
export function render_svg(
  world: any,
  style: any = null,
  caption_lines: any = null,
  mode: any = "political",
  interactive: any = false,
): any {
  let armies: any, config: any, key: any, unknown: any, value: any;
  validate_world(world);
  const religionWorld = compat.unwrap(world);
  validateReligion(religionWorld);
  if (mode === "religion") {
    const unavailable = religionAvailability(religionWorld);
    if (unavailable) throw new compat.ParseError(unavailable);
  }
  if (compat.truth(!Object.hasOwn(MODES, mode))) {
    throw new compat.ParseError(
      "mode must be political, physical, army, culture or religion",
    );
  }
  armies = compat.truth(compat.eq(mode, "army"))
    ? army_groups(world)
    : compat.dict([]);
  if (
    compat.truth(
      compat.and(
        () => compat.eq(mode, "physical"),
        () =>
          compat.any(
            (() => {
              const __v65: any[] = [];
              for (const __v66 of compat.iter(compat.get(world, "tiles"))) {
                let t: any = __v66;
                __v65.push(
                  compat.or(
                    () =>
                      !compat.truth(
                        compat.isinstance(
                          compat.get(t, "terrain", null),
                          compat.str,
                        ),
                      ),
                    () => !compat.truth(compat.get(t, "terrain")),
                  ),
                );
              }
              return __v65;
            })(),
          ),
      ),
    )
  ) {
    throw new compat.ParseError(
      "physical mode requires resolved terrain names; supply a matching --ruleset for save extraction or a matching --map for replay rendering",
    );
  }
  config = compat.dict(DEFAULT_STYLE);
  if (compat.truth(style)) {
    unknown = compat.sub(compat.set(style), compat.set(config));
    if (compat.truth(unknown)) {
      throw new compat.ParseError(
        "unsupported style keys: " + compat.format(compat.sorted(unknown), ""),
      );
    }
    compat.update(config, style);
  }
  if (!Object.hasOwn(THEMES, compat.get(config, "theme"))) {
    throw new compat.ParseError(
      "theme must be one of " + Object.keys(THEMES).join(", "),
    );
  }
  for (const __v67 of compat.iter([
    "oceanColor",
    "ownedWaterColor",
    "unownedColor",
    "borderColor",
    "roadColor",
    "railroadColor",
    "cityStateLabelColor",
    "riverColor",
    "unknownTerrainColor",
  ])) {
    key = __v67;
    if (
      compat.truth(
        !compat.truth(
          compat.fullmatch("#[0-9a-fA-F]{6}", compat.get(config, key)),
        ),
      )
    ) {
      throw new compat.ParseError("invalid color: " + compat.format(key, ""));
    }
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.has(
            [compat.int, compat.float],
            compat.type(compat.get(config, "borderWidth")),
          ),
        () =>
          !compat.truth(
            compat.compare(0, compat.get(config, "borderWidth")) < 0 &&
              compat.compare(compat.get(config, "borderWidth"), 10) <= 0,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("borderWidth must be between 0 and 10");
  }
  for (const __v68 of compat.iter([
    "showCities",
    "showMountains",
    "showCivilizationNames",
    "showForests",
    "showNaturalWonders",
    "shadeAlliedCityStates",
    "showOwnedWater",
    "showHexGrid",
    "showRoads",
    "showCapitals",
    "showRivers",
    "showUnownedPattern",
    "showMilitarySummary",
    "smoothBorders",
  ])) {
    key = __v68;
    if (compat.truth(compat.type(compat.get(config, key)) !== compat.bool)) {
      throw new compat.ParseError(compat.format(key, "") + " must be boolean");
    }
  }
  for (const __v69 of compat.iter(["countryFontSize", "cityFontSize"])) {
    key = __v69;
    if (
      compat.truth(
        compat.or(
          () =>
            !compat.has(
              [compat.int, compat.float],
              compat.type(compat.get(config, key)),
            ),
          () =>
            !compat.truth(
              compat.compare(6, compat.get(config, key)) <= 0 &&
                compat.compare(compat.get(config, key), 48) <= 0,
            ),
        ),
      )
    ) {
      throw new compat.ParseError(
        compat.format(key, "") + " must be between 6 and 48",
      );
    }
  }
  if (
    compat.truth(
      !compat.has(
        ["player", "civilization"],
        compat.get(config, "empireLabels"),
      ),
    )
  ) {
    throw new compat.ParseError("empireLabels must be player or civilization");
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.has(
            [compat.int, compat.float],
            compat.type(compat.get(config, "allyShade")),
          ),
        () =>
          !compat.truth(
            compat.compare(0.05, compat.get(config, "allyShade")) <= 0 &&
              compat.compare(compat.get(config, "allyShade"), 0.85) <= 0,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("allyShade must be between 0.05 and 0.85");
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.has(
            [compat.int, compat.float],
            compat.type(compat.get(config, "mountainSize")),
          ),
        () =>
          !compat.truth(
            compat.compare(6, compat.get(config, "mountainSize")) <= 0 &&
              compat.compare(compat.get(config, "mountainSize"), 30) <= 0,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("mountainSize must be between 6 and 30");
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.has(
            [compat.int, compat.float],
            compat.type(compat.get(config, "capitalSize")),
          ),
        () =>
          !compat.truth(
            compat.compare(6, compat.get(config, "capitalSize")) <= 0 &&
              compat.compare(compat.get(config, "capitalSize"), 16) <= 0,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("capitalSize must be between 6 and 16");
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.has(
            [compat.int, compat.float],
            compat.type(compat.get(config, "roadWidth")),
          ),
        () =>
          !compat.truth(
            compat.compare(0.5, compat.get(config, "roadWidth")) <= 0 &&
              compat.compare(compat.get(config, "roadWidth"), 5) <= 0,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("roadWidth must be between 0.5 and 5");
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.has(
            [compat.int, compat.float],
            compat.type(compat.get(config, "riverWidth")),
          ),
        () =>
          !compat.truth(
            compat.compare(0.5, compat.get(config, "riverWidth")) <= 0 &&
              compat.compare(compat.get(config, "riverWidth"), 5) <= 0,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("riverWidth must be between 0.5 and 5");
  }
  if (
    compat.truth(
      !compat.truth(
        compat.isinstance(compat.get(config, "colorOverrides"), compat.dict),
      ),
    )
  ) {
    throw new compat.ParseError(
      "colorOverrides must map civilization IDs to colors",
    );
  }
  for (const __v70 of compat.iter(
    compat.items(compat.get(config, "colorOverrides")),
  )) {
    {
      const __v71 = compat.iter(__v70);
      key = __v71[0];
      value = __v71[1];
    }
    if (
      compat.truth(
        compat.or(
          () => !compat.truth(compat.isdigit(compat.str(key))),
          () => !compat.truth(compat.fullmatch("#[0-9a-fA-F]{6}", value)),
        ),
      )
    ) {
      throw new compat.ParseError("invalid color override");
    }
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.truth(
            compat.isinstance(compat.get(config, "terrainColors"), compat.dict),
          ),
        () =>
          compat.any(
            (() => {
              const __v72: any[] = [];
              for (const __v73 of compat.iter(
                compat.items(compat.get(config, "terrainColors")),
              )) {
                let [k, v] = compat.iter(__v73);
                __v72.push(
                  compat.or(
                    () => !compat.truth(compat.isinstance(k, compat.str)),
                    () =>
                      compat.or(
                        () => !compat.truth(compat.startswith(k, "TERRAIN_")),
                        () =>
                          compat.or(
                            () =>
                              !compat.truth(compat.isinstance(v, compat.str)),
                            () =>
                              !compat.truth(
                                compat.fullmatch("#[0-9a-fA-F]{6}", v),
                              ),
                          ),
                      ),
                  ),
                );
              }
              return __v72;
            })(),
          ),
      ),
    )
  ) {
    throw new compat.ParseError(
      "terrainColors must map terrain type keys to hex colors",
    );
  }
  if (
    compat.truth(
      compat.or(
        () =>
          !compat.has(
            [compat.int, compat.float],
            compat.type(compat.get(config, "armyMarkerSize")),
          ),
        () =>
          !compat.truth(
            compat.compare(6, compat.get(config, "armyMarkerSize")) <= 0 &&
              compat.compare(compat.get(config, "armyMarkerSize"), 16) <= 0,
          ),
      ),
    )
  ) {
    throw new compat.ParseError("armyMarkerSize must be between 6 and 16");
  }
  if (
    compat.truth(
      !compat.has(["domain", "detailed"], compat.get(config, "armyIcons")),
    )
  ) {
    throw new compat.ParseError("armyIcons must be domain or detailed");
  }
  if (
    compat.truth(
      compat.and(
        () => !compat.eq(mode, "army"),
        () =>
          compat.or(
            () => compat.get(config, "showMilitarySummary"),
            () => !compat.eq(compat.get(config, "armyIcons"), "domain"),
          ),
      ),
    )
  ) {
    throw new compat.ParseError(
      "detailed army icons and military summary require --mode army",
    );
  }
  if (
    compat.truth(
      compat.and(
        () => caption_lines !== null,
        () =>
          compat.or(
            () => !compat.truth(compat.isinstance(caption_lines, compat.list)),
            () =>
              compat.any(
                (() => {
                  const __v77: any[] = [];
                  for (const __v78 of compat.iter(caption_lines)) {
                    let line: any = __v78;
                    __v77.push(
                      !compat.truth(compat.isinstance(line, compat.str)),
                    );
                  }
                  return __v77;
                })(),
              ),
          ),
      ),
    )
  ) {
    throw new compat.ParseError(
      "caption_lines must be a list of strings or None",
    );
  }
  const synthetic = religionWorld.source.kind === "synthetic";
  const title = synthetic
    ? "SYNTHETIC DEMO \u2014 NOT PARSED GAME DATA"
    : `${MODES[mode]} map \u00b7 turn ${religionWorld.game.turn ?? "?"}`;
  const label = (civ: any) =>
    empire_label(civ, compat.get(config, "empireLabels"));
  const map = drawMap(religionWorld, compat.unwrap(config), {
    mode,
    interactive,
    title,
    synthetic,
    terrainColors: compat.unwrap(TERRAIN_COLORS),
    label: (civ) => label(compat.wrapJson(civ)),
    armies: [...armies].map(([[owner, x, y], units]) => ({
      owner,
      x,
      y,
      units: compat.unwrap(units),
    })),
  });
  let { width, height } = map;
  const out = [...map.parts];
  if (caption_lines !== null) {
    out.push(
      ...caption_footer(
        caption_lines,
        width,
        height,
        config,
        compat.get(compat.get(world, "game"), "turn", "?"),
      ),
    );
    height += 120;
  }
  if (compat.truth(compat.get(config, "showMilitarySummary"))) {
    width = Math.max(width, 480);
    const civs = compat.get(world, "civilizations");
    const [panel_height, panel] = military_summary_panel(
      military_summary(civs, armies),
      compat.dict([...compat.iter(civs)].map((c) => [compat.get(c, "id"), c])),
      compat.dict([...map.colors.line]),
      label,
      width,
      height,
      THEMES[compat.get(config, "theme")].interface,
    );
    out.push(...panel);
    height += panel_height;
  }
  const box = `0 0 ${width.toFixed(2)} ${height.toFixed(2)}`;
  return (
    [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">`,
      ...out,
      "</svg>",
    ].join("\n") + "\n"
  );
}
