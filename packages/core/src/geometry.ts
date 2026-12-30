// Direct TypeScript port of validated algorithms. MIT; see NOTICE.
import * as compat from "./compat.js";
/** Exact hex outlines in the renderer's integer lattice; no drawing. */
export const VERTICES = [
  [0, 2],
  [1, 1],
  [1, -1],
  [0, -2],
  [-1, -1],
  [-1, 1],
];
export function lattice(tile: any): any {
  let x: any, y: any;
  {
    const __v24 = compat.iter([
      compat.add(
        compat.mul(2, compat.get(tile, "x")),
        compat.bitAnd(compat.get(tile, "y"), 1),
      ),
      compat.mul(3, compat.get(tile, "y")),
    ]);
    x = __v24[0];
    y = __v24[1];
  }
  return (() => {
    const __v25: any[] = [];
    for (const __v26 of compat.iter(VERTICES)) {
      let [dx, dy] = compat.iter(__v26);
      __v25.push([compat.add(x, dx), compat.add(y, dy)]);
    }
    return __v25;
  })();
}
export function boundary_edges(world: any): any {
  let _: any,
    a: any,
    b: any,
    edges: any,
    entries: any,
    first: any,
    geometry: any,
    key_points: any,
    kind: any,
    other: any,
    points: any,
    result: any,
    seen: any,
    tile: any,
    width: any,
    wrap: any;
  /** Exact shared-edge cancellation, including paired horizontal seam edges. */
  edges = compat.defaultdict(compat.list);
  width = compat.get(compat.get(world, "game"), "width");
  wrap = compat.get(compat.get(world, "game"), "wrapX");
  for (const __v27 of compat.iter(
    compat.sorted(
      compat.get(world, "tiles"),
      compat.dict([
        ["key", (t: any) => [compat.get(t, "y"), compat.get(t, "x")]],
      ]),
    ),
  )) {
    tile = __v27;
    points = lattice(tile);
    for (const __v28 of compat.iter(
      compat.zip(
        points,
        compat.add(
          compat.slice(points, 1, null, null),
          compat.slice(points, null, 1, null),
        ),
      ),
    )) {
      {
        const __v29 = compat.iter(__v28);
        a = __v29[0];
        b = __v29[1];
      }
      key_points = compat.truth(wrap)
        ? [
            [
              compat.mod(compat.get(a, 0), compat.mul(2, width)),
              compat.get(a, 1),
            ],
            [
              compat.mod(compat.get(b, 0), compat.mul(2, width)),
              compat.get(b, 1),
            ],
          ]
        : [a, b];
      compat.append(
        compat.get(edges, compat.tuple(compat.sorted(key_points))),
        [tile, a, b],
      );
    }
  }
  result = [];
  for (const __v30 of compat.iter(compat.values(edges))) {
    entries = __v30;
    first = compat.get(compat.get(entries, 0), 0);
    if (compat.truth(compat.eq(compat.len(entries), 1))) {
      kind = compat.truth(compat.eq(compat.get(first, "landWater"), "land"))
        ? "coast"
        : null;
    } else {
      other = compat.get(compat.get(entries, 1), 0);
      kind = compat.truth(
        !compat.eq(
          compat.get(first, "landWater"),
          compat.get(other, "landWater"),
        ),
      )
        ? "coast"
        : compat.truth(
              !compat.eq(
                compat.get(first, "owner"),
                compat.get(other, "owner"),
              ),
            )
          ? "border"
          : null;
    }
    if (compat.truth(kind)) {
      seen = compat.set();
      for (const __v31 of compat.iter(entries)) {
        {
          const __v32 = compat.iter(__v31);
          _ = __v32[0];
          a = __v32[1];
          b = __v32[2];
        }
        geometry = compat.tuple(compat.sorted([a, b]));
        if (compat.truth(!compat.has(seen, geometry))) {
          compat.append(result, [kind, a, b]);
          compat.add(seen, geometry);
        }
      }
    }
  }
  return result;
}
export function polygon_rings(tiles: any): any {
  let a: any,
    b: any,
    current: any,
    edges: any,
    following: any,
    key: any,
    points: any,
    ring: any,
    rings: any,
    start: any,
    tile: any;
  /** Trace exact local edge unions; preserve islands and holes at the SVG cut. */
  edges = compat.dict([]);
  for (const __v33 of compat.iter(
    compat.sorted(
      tiles,
      compat.dict([
        ["key", (t: any) => [compat.get(t, "y"), compat.get(t, "x")]],
      ]),
    ),
  )) {
    tile = __v33;
    points = lattice(tile);
    for (const __v34 of compat.iter(
      compat.zip(
        points,
        compat.add(
          compat.slice(points, 1, null, null),
          compat.slice(points, null, 1, null),
        ),
      ),
    )) {
      {
        const __v35 = compat.iter(__v34);
        a = __v35[0];
        b = __v35[1];
      }
      key = compat.tuple(compat.sorted([a, b]));
      if (compat.truth(compat.has(edges, key))) {
        compat.del(edges, key);
      } else {
        compat.put(edges, key, [a, b]);
      }
    }
  }
  following = compat.dict([]);
  for (const __v36 of compat.iter(compat.values(edges))) {
    {
      const __v37 = compat.iter(__v36);
      a = __v37[0];
      b = __v37[1];
    }
    if (compat.truth(compat.has(following, a))) {
      throw new compat.ParseError("ambiguous polygon vertex");
    }
    compat.put(following, a, b);
  }
  rings = [];
  while (compat.truth(following)) {
    start = compat.min(following);
    {
      const __v38 = compat.iter([start, [start]]);
      current = __v38[0];
      ring = __v38[1];
    }
    while (compat.truth(true)) {
      if (compat.truth(!compat.has(following, current))) {
        throw new compat.ParseError("open polygon boundary");
      }
      current = compat.pop(following, current);
      if (compat.truth(compat.eq(current, start))) {
        break;
      }
      compat.append(ring, current);
    }
    compat.append(rings, ring);
  }
  return rings;
}
export function largest_component(tiles: any, width: any, wrap: any): any {
  let component: any,
    components: any,
    nx: any,
    ny: any,
    p: any,
    pending: any,
    remaining: any,
    shift: any,
    start: any,
    tile: any,
    x: any,
    y: any;
  remaining = (() => {
    const __v39: any[] = [];
    for (const __v40 of compat.iter(tiles)) {
      let t: any = __v40;
      __v39.push([[compat.get(t, "x"), compat.get(t, "y")], t]);
    }
    return compat.dict(__v39);
  })();
  components = [];
  while (compat.truth(remaining)) {
    start = compat.min(remaining);
    {
      const __v41 = compat.iter([[start], []]);
      pending = __v41[0];
      component = __v41[1];
    }
    while (compat.truth(pending)) {
      p = compat.pop(pending);
      if (compat.truth(!compat.has(remaining, p))) {
        continue;
      }
      tile = compat.pop(remaining, p);
      compat.append(component, tile);
      {
        const __v42 = compat.iter(p);
        x = __v42[0];
        y = __v42[1];
      }
      shift = compat.bitAnd(y, 1);
      for (const __v43 of compat.iter([
        [compat.sub(x, 1), y],
        [compat.add(x, 1), y],
        [compat.add(compat.sub(x, 1), shift), compat.sub(y, 1)],
        [compat.add(x, shift), compat.sub(y, 1)],
        [compat.add(compat.sub(x, 1), shift), compat.add(y, 1)],
        [compat.add(x, shift), compat.add(y, 1)],
      ])) {
        {
          const __v44 = compat.iter(__v43);
          nx = __v44[0];
          ny = __v44[1];
        }
        if (compat.truth(wrap)) {
          nx = compat.mod(nx, width);
        }
        if (compat.truth(compat.has(remaining, [nx, ny]))) {
          compat.append(pending, [nx, ny]);
        }
      }
    }
    compat.append(components, component);
  }
  return compat.max(components, compat.dict([["key", compat.len]]));
}
