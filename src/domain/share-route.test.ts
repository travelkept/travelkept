import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  defaultLayout,
  defaultPlace,
  defaultShareOptions,
  layoutFits,
  MAP_PIXEL_RATIO,
  mapPoint,
  noSelection,
  routeCap,
  routeCities,
  routePoints,
  selectAllToShare,
  shareGroupCover,
  shareImageModel,
  toggleShareGroup,
  toggleShareLog,
  toggleSharePhoto,
  type GroupId,
  type KnownCities,
  type Log,
  type LogId,
  type PhotoId,
  type Place,
  type PlaceId,
  type ShareBackground,
  type ShareImageModel,
  type ShareOptions,
  type SharePhoto,
  type ShareSelection,
  type ShareTrip,
  type TripId,
} from "./index";

// The trip route, variant a (spec/features/sharing.md, "Step 2", "Reading it on a phone", "Options",
// as the PR 7 plan, "What the user sees" item 3, and its revisions 1 to 3 change it):
// - it fits any 2 or more ticked logs with a place's point, in one city or many; else "Needs 2 logs
//   with a place";
// - one point per ticked log, numbered in time order; a log with no point has a tile (number and
//   label) and no dot or leader line;
// - each point's tile: its log's cover if ticked, else its first ticked photo, else a plain tile,
//   with its number and its label by the place mode (city, exact name, none); tiles in columns, each
//   joined to its dot by a leader line that crosses no tile; dots pushed apart so none overlap;
// - at most 16 numbered tiles, 12 at 1:1: first whole-ticked groups become one point each, largest
//   first, until within the cap (at the middle of its stops' places, with the group's cover, from
//   the one group-cover function, and its name); then the time-adjacent pair nearest in distance
//   merges, again and again, keeping the first's tile and position, labelled "<first label> +N"
//   (N the logs merged in beyond the first, a group point counting as its stops), "+N" alone with no
//   first label; renumbered 1..n;
// - clusters more than 150 km apart (single linkage) get their own part of the drawing, in time
//   order of their first point, stacked on portrait shapes and side by side at 1:1, each with its
//   own tiles; a dashed connector joins every two points following each other in time that sit in
//   different parts, and a part's line breaks there;
// - a header: the trip's title (when on), then "<dates> · <cities> · N stops", N the logs ticked,
//   the cities the two most common known ones among the points, "A · B", with "+N" for more, ties
//   to the earlier first point, left out when none is known or the place is hidden;
// - a pale abstract decoration behind it (revision 3): drawn by the paint layer only, never
//   labelled, the same for the same image; the model carries only a flag for it;
// - the place option starts at "Exact name" for the route and "City only" for the others.
// The screens are in tests/e2e/both-share-route.spec.ts and one-share-route.spec.ts.
//
// A real map behind the route (sharing.md, "Trip route", as the route-map plan and its revisions 1
// and 2 change it): the tests above are of the drawn background, the one used offline, when the map
// cannot be drawn and with the place hidden; the map's own are at the end of this file, and its
// screens in tests/e2e/both-share-route-map.spec.ts. New surface, exported from src/domain/index.ts:
//
//   type ShareBackground = { kind: "map"; credit: string } | { kind: "drawn" }
//   function shareImageModel(trip, selection, layout, options, known, background: ShareBackground): ShareImageModel
//   const MAP_PIXEL_RATIO: number                       // 2.5: the map is drawn at 2.5 times its CSS pixels
//   // Where a lat/lng falls, in image pixels, on a part's map: a Web Mercator map of the part's
//   // whole box at MAP_PIXEL_RATIO, `view.center` at the box's centre.
//   function mapPoint(view: { center: LatLng; zoom: number }, box: ShareBox, at: LatLng): { x: number; y: number }
//   route.parts[i].map?: { center: LatLng; zoom: number }   // set for every part on the map
//   ShareText role "credit": the map's credit, small, at the image's bottom left
//
// New surface, exported from src/domain/index.ts (ShareTrip with `groups` and `covers`, and
// shareGroupCover, as in share-groups.test.ts):
//
//   type LayoutFit = { fits: true }
//     | { fits: false; why: "photos"; need: number; have: number }   // postcard needs 1, collage 3
//     | { fits: false; why: "places"; need: 2; have: number }        // trip route: logs with a point
//   function layoutFits(trip, selection): Record<ShareLayoutKind, LayoutFit>      // no cities any more
//   function defaultLayout(trip, selection): ShareLayoutKind | undefined
//   function defaultPlace(layout: ShareLayoutKind): PlaceMode     // "exact" for the route, else "city"
//   function routeCap(aspect: ShareOptions["aspect"]): number     // 16, 12 at 1:1
//   interface RoutePoint {
//     number: number;                       // 1..n, in time order, after merging
//     logIds: LogId[];                      // the logs it stands for, in time order
//     groupId?: GroupId;                    // a whole-ticked group made one point
//     point?: { lat: number; lng: number }; // none for a log with no point: a tile with no dot
//     label?: string;
//     photo?: PhotoId;                      // its tile's photo; none: a plain tile
//   }
//   function routePoints(trip, selection, mode: PlaceMode, known: KnownCities, max: number): RoutePoint[]
//   // The header's cities, "Kyoto · Osaka +1", or undefined.
//   function routeCities(trip, selection, mode: PlaceMode, known: KnownCities): string | undefined
//   interface ShareOptions { aspect; place; time; title; mark; theme; caption; postcardPhoto? }
//                                         // no `map` and no `collageCount` any more
//   interface ShareImageModel {
//     ...width, height, theme, texts, photos (every tile's photo among them);
//     // Texts on a trip route: "title", "summary" (the header's second line), "tile-label" (each
//     // tile's label) and "mark".
//     route?: {
//       decoration: boolean;                                  // the pale pattern behind, painted only
//       parts: { box: ShareBox }[];                           // in time order of their first point
//       dots: { number: number; x: number; y: number; radius: number; part: number }[];
//       tiles: { number: number; box: ShareBox; photo?: PhotoId; label?: string; part: number }[];
//       leaders: { number: number; from: XY; to: XY }[];      // from its dot to its tile's edge
//       lines: { part: number; points: XY[] }[];              // one per unbroken run within a part
//       connectors: { points: XY[] }[];                       // where time passes from one part to another,
//                                                             // from dot to dot round the tiles
//     };
//   }

const tripId = "trip-1" as TripId;
const plus8 = { kind: "offset", minutes: 480 } as const;
const base = Date.UTC(2026, 11, 5, 1, 0); // Sat 5 Dec 09:00 at +08:00
const min = 60_000;

interface LogSpec {
  lat?: number;
  lng?: number;
  /** The place's name. */
  name?: string;
  title?: string;
  toFind?: string;
  /** How many photos it has here (1 if not said); its cover is the last of them unless `cover` says which. */
  photos?: number;
  cover?: number;
  /** Minutes after the first log; else 10 minutes after the one before. */
  at?: number;
}

/** A trip of logs in the order given, each at its own place, and the groups named over their logs (1-based). */
function build(specs: LogSpec[], groups: { name: string; from: number; to: number }[] = []): ShareTrip {
  const places: Place[] = [];
  const logs: Log[] = [];
  const photos: SharePhoto[] = [];
  const covers = new Map<LogId, PhotoId>();
  specs.forEach((s, i) => {
    const n = String(i + 1);
    const id = `l${n}` as LogId;
    const minutes = s.at ?? i * 10;
    const time = { instant: base + minutes * min, zone: plus8, zoneSource: "metadata" as const };
    let placeId: PlaceId | undefined;
    if (s.lat !== undefined && s.lng !== undefined) {
      placeId = `p${n}` as PlaceId;
      places.push({ id: placeId, tripId, lat: s.lat, lng: s.lng, source: "search", ...(s.name ? { name: s.name } : {}) });
    }
    logs.push({ id, tripId, time, createdAt: i, ...(placeId ? { placeId } : s.toFind ? { toFind: { name: s.toFind } } : {}), ...(s.title ? { title: s.title } : {}) });
    const count = s.photos ?? 1;
    for (let j = 0; j < count; j++) photos.push({ id: `ph${n}-${String(j + 1)}` as PhotoId, logId: id, time: { ...time, instant: time.instant + j * 1000 }, onDevice: true });
    if (count > 0) covers.set(id, `ph${n}-${String(s.cover ?? count)}` as PhotoId);
  });
  return {
    name: "China",
    places,
    logs,
    photos,
    covers,
    groups: groups.map((g, k) => ({ id: `g${String(k + 1)}` as GroupId, name: g.name, logIds: logs.slice(g.from - 1, g.to).map((l) => l.id) })),
  };
}

const all = (t: ShareTrip) => selectAllToShare(t);
const pickIn = (t: ShareTrip, ...n: number[]): ShareSelection => n.reduce((s, i) => toggleShareLog(t, s, `l${String(i)}` as LogId), noSelection);
const options = (extra: Partial<ShareOptions> = {}): ShareOptions => ({ ...defaultShareOptions, ...extra });
const ofRole = (m: ShareImageModel, role: string) => m.texts.filter((t) => t.role === role).map((t) => t.text);
const none: KnownCities = new Map();

/**
 * `n` logs on a line northward from Beijing, each at "Temple i", about 1.1 km apart (each gap a
 * little longer than the one before, so no two are equal), but for the tiny gaps given: after log
 * k (1-based), a gap of `size` × 11 m.
 */
function lineTrip(n: number, tiny: Record<number, number> = {}): ShareTrip {
  let lat = 39.9;
  return build(
    Array.from({ length: n }, (_, i) => {
      const small = tiny[i];
      if (i > 0) lat += small !== undefined ? small * 0.0001 : 0.01 * (1 + i / 100);
      return { lat, lng: 116.4, name: `Temple ${String(i + 1)}` };
    }),
  );
}

describe("whether a trip route fits", () => {
  it("fits two logs in one city, a few hundred metres apart", () => {
    const t = build([{ lat: 39.913, lng: 116.397 }, { lat: 39.916, lng: 116.397 }]);
    expect(layoutFits(t, all(t)).route).toEqual({ fits: true });
  });

  it("fits two logs at one place", () => {
    const t = build([{ lat: 39.913, lng: 116.397 }, { lat: 39.913, lng: 116.397 }]);
    expect(layoutFits(t, all(t)).route).toEqual({ fits: true });
  });

  it("says it needs 2 logs with a place when only one ticked log has a point", () => {
    const t = build([{ lat: 39.913, lng: 116.397 }, { toFind: "Ramen stall" }, { title: "Note", photos: 0 }]);
    expect(layoutFits(t, all(t)).route).toEqual({ fits: false, why: "places", need: 2, have: 1 });
  });

  it("says so with nothing ticked", () => {
    const t = lineTrip(3);
    expect(layoutFits(t, noSelection).route).toEqual({ fits: false, why: "places", need: 2, have: 0 });
  });

  it("is chosen at first for two logs in one city", () => {
    const t = build([{ lat: 39.913, lng: 116.397 }, { lat: 39.916, lng: 116.397 }]);
    expect(defaultLayout(t, all(t))).toBe("route");
  });

  it("leaves the postcard chosen at first for one log", () => {
    const t = lineTrip(2);
    expect(defaultLayout(t, pickIn(t, 1))).toBe("postcard");
  });
});

describe("the place option at first", () => {
  it("is the exact name for a trip route, and the city for a postcard or a collage", () => {
    expect(defaultPlace("route")).toBe("exact");
    expect(defaultPlace("postcard")).toBe("city");
    expect(defaultPlace("collage")).toBe("city");
  });

  it("starts the options with the city, and with no map or collage count any more", () => {
    expect(defaultShareOptions.place).toBe("city");
    expect(defaultShareOptions).not.toHaveProperty("map");
    expect(defaultShareOptions).not.toHaveProperty("collageCount");
  });
});

describe("the points of a trip route", () => {
  it("are one per ticked log, numbered in time order, two at one place too", () => {
    const t = build([{ lat: 39.91, lng: 116.39 }, { lat: 39.91, lng: 116.39 }, { lat: 39.92, lng: 116.4 }]);
    const points = routePoints(t, all(t), "exact", none, 16);
    expect(points.map((p) => p.number)).toEqual([1, 2, 3]);
    expect(points.map((p) => p.logIds)).toEqual([["l1"], ["l2"], ["l3"]]);
  });

  it("leave out logs that are not ticked", () => {
    const t = lineTrip(5);
    expect(routePoints(t, pickIn(t, 2, 4), "exact", none, 16).map((p) => p.logIds)).toEqual([["l2"], ["l4"]]);
  });

  it("give a log with no point a numbered tile with its label, and no point", () => {
    const t = build([{ lat: 39.91, lng: 116.39, name: "Gate" }, { toFind: "Ramen stall" }, { lat: 39.92, lng: 116.4, name: "Hall" }]);
    const [, ramen] = routePoints(t, all(t), "exact", none, 16);
    expect(ramen).toMatchObject({ number: 2, label: "Ramen stall" });
    expect(ramen?.point).toBeUndefined();
  });

  it("label each tile by its log's own title, its place's name or its place to find in exact mode, and an unnamed place not at all", () => {
    const t = build([{ lat: 39.91, lng: 116.39, name: "Gate", title: "Morning at the gate" }, { lat: 39.92, lng: 116.39, name: "Hall" }, { toFind: "Ramen stall" }, { lat: 39.93, lng: 116.39 }]);
    expect(routePoints(t, all(t), "exact", none, 16).map((p) => p.label)).toEqual(["Morning at the gate", "Hall", "Ramen stall", undefined]);
  });

  it("label each tile by its place's city in city mode, and none whose city is not known", () => {
    const t = build([{ lat: 39.91, lng: 116.39, name: "Gate" }, { lat: 31.24, lng: 121.49, name: "Bund" }, { lat: 31.25, lng: 121.5, name: "Tower" }]);
    const known = new Map([["p1" as PlaceId, "Beijing"], ["p2" as PlaceId, "Shanghai"]]);
    expect(routePoints(t, all(t), "city", known, 16).map((p) => p.label)).toEqual(["Beijing", "Shanghai", undefined]);
  });

  it("label no tile in hidden mode", () => {
    const t = lineTrip(4);
    expect(routePoints(t, all(t), "hidden", none, 16).every((p) => p.label === undefined)).toBe(true);
  });

  it("never label a tile with coordinates", () => {
    const t = build([{ lat: 39.9134, lng: 116.3972 }, { lat: 39.9201, lng: 116.3977 }]);
    for (const mode of ["city", "exact", "hidden"] as const) {
      for (const p of routePoints(t, all(t), mode, none, 16)) expect(p.label ?? "").not.toMatch(/\d[.,]\d/);
    }
  });

  it("put the log's cover on its tile when ticked, else its first ticked photo, else nothing", () => {
    const t = build([
      { lat: 39.91, lng: 116.39, photos: 3, cover: 2 },
      { lat: 39.92, lng: 116.39, photos: 2, cover: 2 },
      { lat: 39.93, lng: 116.39, photos: 0 },
    ]);
    const s = toggleSharePhoto(t, all(t), "ph2-2" as PhotoId);
    expect(routePoints(t, s, "exact", none, 16).map((p) => p.photo)).toEqual(["ph1-2", "ph2-1", undefined]);
  });
});

describe("a trip route over the cap", () => {
  it("allows 16 numbered tiles, and 12 at 1:1", () => {
    expect(routeCap("4:5")).toBe(16);
    expect(routeCap("9:16")).toBe(16);
    expect(routeCap("1:1")).toBe(12);
  });

  it("merges nothing at the cap", () => {
    const t = lineTrip(16, { 5: 1 });
    expect(routePoints(t, all(t), "exact", none, 16).every((p) => p.logIds.length === 1)).toBe(true);
  });

  it("merges the nearest time-adjacent pair at 17 logs, labelled '<first label> +1'", () => {
    const t = lineTrip(17, { 5: 1 });
    const points = routePoints(t, all(t), "exact", none, 16);
    expect(points).toHaveLength(16);
    expect(points[4]).toMatchObject({ number: 5, logIds: ["l5", "l6"], label: "Temple 5 +1" });
    expect(points.map((p) => p.number)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });

  it("merges the four nearest pairs at 20 logs", () => {
    const t = lineTrip(20, { 3: 1, 7: 2, 11: 3, 15: 4 });
    const points = routePoints(t, all(t), "exact", none, 16);
    expect(points).toHaveLength(16);
    expect(points.filter((p) => p.logIds.length > 1).map((p) => p.label)).toEqual(["Temple 3 +1", "Temple 7 +1", "Temple 11 +1", "Temple 15 +1"]);
    expect(points.flatMap((p) => p.logIds)).toEqual(t.logs.map((l) => l.id));
  });

  it("merges down to 12 at 1:1, from 13", () => {
    const t = lineTrip(13, { 8: 1 });
    const points = routePoints(t, all(t), "exact", none, routeCap("1:1"));
    expect(points).toHaveLength(12);
    expect(points[7]?.label).toBe("Temple 8 +1");
  });

  it("keeps the first's tile and position for a merged point", () => {
    const t = lineTrip(17, { 5: 1 });
    const merged = routePoints(t, all(t), "exact", none, 16)[4];
    const fifth = t.places[4];
    expect(merged?.point).toEqual({ lat: fifth?.lat, lng: fifth?.lng });
    expect(merged?.photo).toBe("ph5-1");
  });

  it("counts every log merged in beyond the first, '+2' for three", () => {
    // Logs 3, 4 and 5 lie within metres: 3 and 4 merge first, then 5 into them.
    const t = lineTrip(18, { 3: 1, 4: 2 });
    const points = routePoints(t, all(t), "exact", none, 16);
    expect(points[2]).toMatchObject({ logIds: ["l3", "l4", "l5"], label: "Temple 3 +2" });
  });

  it("labels a merged point '+N' alone when its first has no label", () => {
    const t = lineTrip(17, { 5: 1 });
    expect(routePoints(t, all(t), "hidden", none, 16)[4]?.label).toBe("+1");
    const unnamed = build([...Array.from({ length: 4 }, (_, i) => ({ lat: 39.9 + i * 0.01, lng: 116.4 })), { lat: 39.9301, lng: 116.4, name: "Hall" }]);
    expect(routePoints(unnamed, all(unnamed), "exact", none, 4)[3]?.label).toBe("+1");
  });
});

describe("a whole-ticked group in a trip route over the cap", () => {
  // Seven single logs on a line, then the group's five stops close together, then seven more: 19.
  const stopsAt = [0, 0.001, 0.004, 0.0005, 0.0015];
  const groupTrip = (): ShareTrip => {
    const before = Array.from({ length: 7 }, (_, i) => ({ lat: 39.8 + i * 0.01, lng: 116.4, name: `Before ${String(i + 1)}` }));
    const stops = stopsAt.map((d, i) => ({ lat: 39.9 + d, lng: 116.397, name: `Hall ${String(i + 1)}`, photos: 2, cover: 2 }));
    const after = Array.from({ length: 7 }, (_, i) => ({ lat: 40.0 + i * 0.01, lng: 116.4, name: `After ${String(i + 1)}` }));
    return build([...before, ...stops, ...after], [{ name: "故宫博物院", from: 8, to: 12 }]);
  };

  it("becomes one point named by the group, with its stops, in its place in time", () => {
    const t = groupTrip();
    const points = routePoints(t, all(t), "exact", none, 16);
    expect(points).toHaveLength(15);
    expect(points[7]).toMatchObject({ number: 8, groupId: "g1", label: "故宫博物院", logIds: ["l8", "l9", "l10", "l11", "l12"] });
  });

  // map.md, "Groups on the map": the middle of the box around its stops' places, not their mean.
  it("stands at the middle of its stops' places", () => {
    const t = groupTrip();
    const point = routePoints(t, all(t), "exact", none, 16)[7]?.point;
    expect(point?.lat).toBeCloseTo(39.902, 6);
    expect(point?.lng).toBeCloseTo(116.397, 6);
  });

  // Revision 3: through the one group-cover function; with none chosen, its first stop's cover.
  it("shows the group's cover on its tile", () => {
    const t = groupTrip();
    const point = routePoints(t, all(t), "exact", none, 16)[7];
    expect(point?.photo).toBe(shareGroupCover(t, "g1" as GroupId));
    expect(point?.photo).toBe("ph8-2");
  });

  it("stays separate logs while the trip is within the cap", () => {
    const t = groupTrip();
    expect(routePoints(t, all(t), "exact", none, 19).some((p) => p.groupId !== undefined)).toBe(false);
  });

  it("stays separate logs when partly ticked, and the nearest pairs merge instead", () => {
    const t = groupTrip();
    const s = toggleShareLog(t, all(t), "l12" as LogId);
    const points = routePoints(t, s, "exact", none, 16);
    expect(points).toHaveLength(16);
    expect(points.some((p) => p.groupId !== undefined)).toBe(false);
    expect(points.some((p) => p.label === "故宫博物院")).toBe(false);
    expect(points.some((p) => /^Hall \d \+\d$/.test(p.label ?? ""))).toBe(true);
  });

  it("collapses the largest group first, and only as many as needed", () => {
    // Eleven single logs, a group of 3 and a group of 6: 20, and collapsing the 6 is enough.
    const singles = Array.from({ length: 11 }, (_, i) => ({ lat: 39.8 + i * 0.01, lng: 116.4, name: `Temple ${String(i + 1)}` }));
    const small = [0, 0.0002, 0.0004].map((d, i) => ({ lat: 39.95 + d, lng: 116.39, name: `Small ${String(i + 1)}` }));
    const large = [0, 0.0002, 0.0004, 0.0006, 0.0008, 0.001].map((d, i) => ({ lat: 40.05 + d, lng: 116.39, name: `Large ${String(i + 1)}` }));
    const t = build([...singles, ...small, ...large], [
      { name: "Small group", from: 12, to: 14 },
      { name: "Large group", from: 15, to: 20 },
    ]);
    const points = routePoints(t, all(t), "exact", none, 16);
    expect(points).toHaveLength(15);
    expect(points.filter((p) => p.groupId !== undefined).map((p) => p.label)).toEqual(["Large group"]);
  });

  it("is collapsed first, then merged with its neighbour, counting its stops in '+N'", () => {
    // Gate, the group's four stops right by it, then Bell Tower, Drum Tower and Lake further off.
    const t = build(
      [
        { lat: 39.9, lng: 116.4, name: "Gate" },
        ...[0.00001, 0.00002, 0.00003, 0.00004].map((d, i) => ({ lat: 39.9 + d, lng: 116.4, name: `Hall ${String(i + 1)}` })),
        { lat: 40.0, lng: 116.4, name: "Bell Tower" },
        { lat: 40.15, lng: 116.4, name: "Drum Tower" },
        { lat: 40.2, lng: 116.4, name: "Lake" },
      ],
      [{ name: "故宫博物院", from: 2, to: 5 }],
    );
    const points = routePoints(t, all(t), "exact", none, 3);
    expect(points.map((p) => p.label)).toEqual(["Gate +4", "Bell Tower", "Drum Tower +1"]);
    expect(points.map((p) => p.number)).toEqual([1, 2, 3]);
  });

  it("is collapsed for a group ticked whole with its checkbox, as with Select all", () => {
    const t = groupTrip();
    const s = toggleShareGroup(t, pickIn(t, 1, 2, 3, 4, 5, 6, 7, 13, 14, 15, 16, 17, 18, 19), "g1" as GroupId);
    expect(routePoints(t, s, "exact", none, 16).filter((p) => p.groupId === "g1")).toHaveLength(1);
  });
});

describe("the cities in a trip route's header", () => {
  const t = build([
    { lat: 35.0, lng: 135.76, name: "Station" }, // Kyoto
    { lat: 34.69, lng: 135.5, name: "Castle" }, // Osaka
    { lat: 34.7, lng: 135.51, name: "Market" }, // Osaka
    { lat: 34.68, lng: 135.83, name: "Park" }, // Nara
    { lat: 34.69, lng: 135.19, name: "Harbour" }, // Kobe
    { lat: 35.01, lng: 135.77, name: "Temple" }, // Kyoto
    { toFind: "Ramen stall" },
  ]);
  const known: KnownCities = new Map([
    ["p1" as PlaceId, "Kyoto"],
    ["p2" as PlaceId, "Osaka"],
    ["p3" as PlaceId, "Osaka"],
    ["p4" as PlaceId, "Nara"],
    ["p5" as PlaceId, "Kobe"],
    ["p6" as PlaceId, "Kyoto"],
  ]);

  it("are the one city all the points are in", () => {
    expect(routeCities(t, pickIn(t, 1, 6), "exact", known)).toBe("Kyoto");
  });

  it("are the two cities, the one with more points first", () => {
    expect(routeCities(t, pickIn(t, 1, 2, 3), "exact", known)).toBe("Osaka · Kyoto");
  });

  it("break a tie by the earlier first point", () => {
    expect(routeCities(t, pickIn(t, 1, 2, 3, 6), "exact", known)).toBe("Kyoto · Osaka");
    expect(routeCities(t, pickIn(t, 4, 5), "exact", known)).toBe("Nara · Kobe");
  });

  it("count the cities past two as '+N'", () => {
    expect(routeCities(t, pickIn(t, 1, 2, 3, 4), "exact", known)).toBe("Osaka · Kyoto +1");
    expect(routeCities(t, all(t), "exact", known)).toBe("Kyoto · Osaka +2");
  });

  it("leave out points whose city is not known", () => {
    expect(routeCities(t, pickIn(t, 1, 2, 7), "exact", new Map([["p1" as PlaceId, "Kyoto"]]))).toBe("Kyoto");
  });

  it("are none when no city is known", () => {
    expect(routeCities(t, all(t), "exact", none)).toBeUndefined();
  });

  it("are none when the place is hidden", () => {
    expect(routeCities(t, all(t), "hidden", known)).toBeUndefined();
  });

  it("are the same in city and exact mode", () => {
    expect(routeCities(t, all(t), "city", known)).toBe(routeCities(t, all(t), "exact", known));
  });
});

describe("a trip route's header", () => {
  const t = build([
    { lat: 39.91, lng: 116.39, name: "Gate", at: 0 },
    { lat: 39.92, lng: 116.39, name: "Hall", at: 60 },
    { toFind: "Ramen stall", at: 24 * 60 },
    { lat: 31.24, lng: 121.49, name: "Bund", at: 4 * 24 * 60 },
  ]);
  const known: KnownCities = new Map([["p1" as PlaceId, "Beijing"], ["p2" as PlaceId, "Beijing"], ["p4" as PlaceId, "Shanghai"]]);
  const summary = (m: ShareImageModel) => ofRole(m, "summary")[0] ?? "";

  it("is the trip's title, then the dates, the cities and the logs ticked", () => {
    const m = shareImageModel(t, all(t), "route", options({ place: "exact" }), known, { kind: "drawn" });
    expect(ofRole(m, "title")).toEqual(["China"]);
    expect(summary(m)).toMatch(/^[^·]*5[^·]*9 Dec · Beijing · Shanghai · 4 stops$/);
  });

  it("counts a log with no point among the stops", () => {
    const m = shareImageModel(t, pickIn(t, 1, 2, 3), "route", options({ place: "exact" }), known, { kind: "drawn" });
    expect(summary(m)).toMatch(/ · Beijing · 3 stops$/);
  });

  it("counts the logs ticked, not the points left after merging", () => {
    const line = lineTrip(20, { 3: 1, 7: 2, 11: 3, 15: 4 });
    const m = shareImageModel(line, all(line), "route", options({ place: "exact" }), none, { kind: "drawn" });
    expect(m.route?.tiles).toHaveLength(16);
    expect(summary(m)).toMatch(/ · 20 stops$/);
  });

  it("leaves the cities out when none is known", () => {
    const m = shareImageModel(t, all(t), "route", options({ place: "exact" }), none, { kind: "drawn" });
    expect(summary(m)).toMatch(/^[^·]*Dec · 4 stops$/);
  });

  it("leaves the cities out when the place is hidden", () => {
    const m = shareImageModel(t, all(t), "route", options({ place: "hidden" }), known, { kind: "drawn" });
    expect(summary(m)).not.toMatch(/Beijing|Shanghai/);
    expect(summary(m)).toMatch(/ · 4 stops$/);
  });

  it("dates one day as that day", () => {
    const m = shareImageModel(t, pickIn(t, 1, 2), "route", options({ place: "exact" }), known, { kind: "drawn" });
    expect(summary(m)).toMatch(/^[^·]*5 Dec · Beijing · 2 stops$/);
  });

  it("has no title when the title is off", () => {
    const m = shareImageModel(t, all(t), "route", options({ title: false }), known, { kind: "drawn" });
    expect(ofRole(m, "title")).toEqual([]);
    expect(summary(m)).toMatch(/4 stops$/);
  });
});

describe("a trip route's tiles on the image", () => {
  it("are labelled by the points' labels, merged ones too", () => {
    const t = lineTrip(17, { 5: 1 });
    const m = shareImageModel(t, all(t), "route", options({ place: "exact" }), none, { kind: "drawn" });
    expect(m.route?.tiles.map((x) => x.label)).toEqual(routePoints(t, all(t), "exact", none, 16).map((p) => p.label));
    expect(ofRole(m, "tile-label")).toContain("Temple 5 +1");
  });

  it("are numbered 1..n, at most 12 at 1:1", () => {
    const t = lineTrip(20);
    const m = shareImageModel(t, all(t), "route", options({ aspect: "1:1" }), none, { kind: "drawn" });
    expect(m.route?.tiles.map((x) => x.number)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it("carry their photos among the image's photos", () => {
    const t = lineTrip(5);
    const m = shareImageModel(t, all(t), "route", options(), none, { kind: "drawn" });
    const photos = new Set(m.photos.map((p) => p.id));
    for (const tile of m.route?.tiles ?? []) if (tile.photo) expect(photos.has(tile.photo)).toBe(true);
    expect(m.route?.tiles.every((x) => x.photo !== undefined)).toBe(true);
  });

  it("give a log with no point a tile, and no dot or leader line", () => {
    const t = build([{ lat: 39.91, lng: 116.39 }, { toFind: "Ramen stall" }, { lat: 39.92, lng: 116.39 }]);
    const route = shareImageModel(t, all(t), "route", options({ place: "exact" }), none, { kind: "drawn" }).route;
    expect(route?.tiles.map((x) => x.number)).toEqual([1, 2, 3]);
    expect(route?.dots.map((d) => d.number)).toEqual([1, 3]);
    expect(route?.leaders.map((l) => l.number)).toEqual([1, 3]);
  });

  it("are drawn on no postcard or collage", () => {
    const t = lineTrip(5);
    expect(shareImageModel(t, all(t), "postcard", options(), none, { kind: "drawn" }).route).toBeUndefined();
    expect(shareImageModel(t, all(t), "collage", options(), none, { kind: "drawn" }).route).toBeUndefined();
  });
});

// Revision 3: a pale abstract pattern behind the route, drawn by the paint layer only.
describe("a trip route's decoration", () => {
  it("is on, and labelled by no text", () => {
    const t = lineTrip(6);
    const m = shareImageModel(t, all(t), "route", options({ place: "exact" }), none, { kind: "drawn" });
    expect(m.route?.decoration).toBe(true);
    expect(new Set(m.texts.map((x) => x.role))).toEqual(new Set(["title", "summary", "tile-label", "mark"]));
    expect(ofRole(m, "tile-label")).toEqual(m.route?.tiles.flatMap((x) => (x.label ? [x.label] : [])));
  });

  it("leaves the image the same for the same choices", () => {
    const t = lineTrip(6);
    for (const aspect of ["1:1", "4:5", "9:16"] as const) {
      expect(shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" })).toEqual(shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" }));
    }
  });
});

// ---- Geometry helpers.

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface XY {
  x: number;
  y: number;
}
const tol = 0.5;
const within = (inner: Box, outer: Box) =>
  inner.x >= outer.x - tol && inner.y >= outer.y - tol && inner.x + inner.width <= outer.x + outer.width + tol && inner.y + inner.height <= outer.y + outer.height + tol;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width - tol && b.x < a.x + a.width - tol && a.y < b.y + b.height - tol && b.y < a.y + a.height - tol;
/** Whether the segment passes through the box's inside, the box shrunk by a pixel (Liang–Barsky). */
function crosses(from: XY, to: XY, box: Box): boolean {
  const [x0, y0, x1, y1] = [box.x + 1, box.y + 1, box.x + box.width - 1, box.y + box.height - 1];
  if (x1 <= x0 || y1 <= y0) return false;
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  let [t0, t1] = [0, 1];
  const sides: [number, number][] = [[-dx, from.x - x0], [dx, x1 - from.x], [-dy, from.y - y0], [dy, y1 - from.y]];
  for (const [p, q] of sides) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return t1 - t0 > 1e-9;
}
const onEdge = (p: XY, b: Box) =>
  p.x >= b.x - tol && p.x <= b.x + b.width + tol && p.y >= b.y - tol && p.y <= b.y + b.height + tol &&
  (Math.abs(p.x - b.x) <= tol || Math.abs(p.x - b.x - b.width) <= tol || Math.abs(p.y - b.y) <= tol || Math.abs(p.y - b.y - b.height) <= tol);

// Revision 2: single linkage at 150 km; parts in time order of their first point; stacked on portrait
// shapes, side by side at 1:1; a dashed connector wherever the next point in time is in another part.
describe("a trip route over places far apart", () => {
  const beijing = (d: number) => ({ lat: 39.9 + d, lng: 116.4 + d, name: `Beijing ${String(d)}` });
  const shanghai = (d: number) => ({ lat: 31.23 + d, lng: 121.47 + d, name: `Shanghai ${String(d)}` });

  it("draws one part for places within 150 km of each other, through a chain of them", () => {
    // Each about 100 km from the next, 200 km from end to end.
    const t = build([{ lat: 39.9, lng: 116.4 }, { lat: 40.8, lng: 116.4 }, { lat: 41.7, lng: 116.4 }]);
    expect(shareImageModel(t, all(t), "route", options(), none, { kind: "drawn" }).route?.parts).toHaveLength(1);
  });

  it("draws a part for each cluster more than 150 km from the others", () => {
    const t = build([{ lat: 39.9, lng: 116.4 }, { lat: 41.3, lng: 116.4 }]);
    expect(shareImageModel(t, all(t), "route", options(), none, { kind: "drawn" }).route?.parts).toHaveLength(2);
  });

  it.each(["4:5", "9:16"] as const)("stacks the parts top to bottom at %s", (aspect) => {
    const t = build([beijing(0), beijing(0.01), shanghai(0), shanghai(0.01)]);
    const parts = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" }).route?.parts ?? [];
    expect(parts).toHaveLength(2);
    const [a, b] = parts.map((p) => p.box);
    expect((a?.y ?? 0) + (a?.height ?? 0)).toBeLessThanOrEqual((b?.y ?? 0) + tol);
  });

  it("sets the parts side by side at 1:1", () => {
    const t = build([beijing(0), beijing(0.01), shanghai(0), shanghai(0.01)]);
    const [a, b] = (shareImageModel(t, all(t), "route", options({ aspect: "1:1" }), none, { kind: "drawn" }).route?.parts ?? []).map((p) => p.box);
    expect((a?.x ?? 0) + (a?.width ?? 0)).toBeLessThanOrEqual((b?.x ?? 0) + tol);
  });

  it("orders the parts by their first point, puts each dot and tile in its own part, and joins them", () => {
    // Beijing, Beijing, Shanghai, Shanghai, then Beijing again.
    const t = build([beijing(0), beijing(0.01), shanghai(0), shanghai(0.01), beijing(0.02)]);
    for (const aspect of ["1:1", "4:5", "9:16"] as const) {
      const route = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" }).route;
      expect(route?.dots.map((d) => [d.number, d.part])).toEqual([[1, 0], [2, 0], [3, 1], [4, 1], [5, 0]]);
      for (const tile of route?.tiles ?? []) {
        expect(tile.part).toBe(route?.dots.find((d) => d.number === tile.number)?.part);
        const box = route?.parts[tile.part]?.box;
        expect(box && within(tile.box, box)).toBe(true);
      }
      for (const d of route?.dots ?? []) {
        const box = route?.parts[d.part]?.box;
        expect(box && within({ x: d.x, y: d.y, width: 0, height: 0 }, box)).toBe(true);
      }

    }
  });

  it("leaves a part and comes back by connectors, its line never spanning the time away", () => {
    // Beijing 1, 2, Shanghai 3, 4, Beijing 5.
    const t = build([beijing(0), beijing(0.01), shanghai(0), shanghai(0.01), beijing(0.02)]);
    for (const aspect of ["1:1", "4:5", "9:16"] as const) {
      const route = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" }).route;
      const at = (n: number) => {
        const d = route?.dots.find((x) => x.number === n);
        return { x: d?.x, y: d?.y };
      };
      expect(route?.connectors.map((c) => [c.points[0], c.points.at(-1)])).toEqual([[at(2), at(3)], [at(4), at(5)]]);
      expect(route?.lines).toEqual([
        { part: 0, points: [at(1), at(2)] },
        { part: 1, points: [at(3), at(4)] },
        { part: 0, points: [at(5)] },
      ]);
    }
  });

  it("puts a log with no point in the part of the pointed log before it, else the first part", () => {
    const t = build([{ toFind: "Early" }, beijing(0), shanghai(0), { toFind: "Late" }, beijing(0.01)]);
    const route = shareImageModel(t, all(t), "route", options(), none, { kind: "drawn" }).route;
    expect(route?.tiles.map((x) => x.part)).toEqual([0, 0, 1, 1, 0]);
  });

  it("gives every part at least one tile column of its own, a lone far point too", () => {
    const t = build([...Array.from({ length: 12 }, (_, i) => beijing(i * 0.01)), shanghai(0)]);
    for (const aspect of ["1:1", "4:5", "9:16"] as const) {
      const route = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" }).route;
      expect(route?.tiles.filter((x) => x.part === 1)).toHaveLength(1);
    }
  });

  it("draws no connector for one part", () => {
    const t = lineTrip(5);
    expect(shareImageModel(t, all(t), "route", options(), none, { kind: "drawn" }).route?.connectors).toEqual([]);
  });
});

// ---- Geometry, for every route: no two dots overlap, no leader line crosses a tile, no tile
// overlaps another, every tile is inside the image.

function checkGeometry(m: ShareImageModel, pointed: Set<number>): void {
  const route = m.route;
  expect(route).toBeDefined();
  if (!route) return;
  const image = { x: 0, y: 0, width: m.width, height: m.height };
  for (const tile of route.tiles) expect(within(tile.box, image), `tile ${String(tile.number)} inside the image`).toBe(true);
  for (let i = 0; i < route.tiles.length; i++) {
    for (let j = i + 1; j < route.tiles.length; j++) {
      const [a, b] = [route.tiles[i], route.tiles[j]];
      if (a && b) expect(overlaps(a.box, b.box), `tiles ${String(a.number)} and ${String(b.number)} overlap`).toBe(false);
    }
  }
  for (const d of route.dots) {
    expect(within({ x: d.x - d.radius, y: d.y - d.radius, width: 2 * d.radius, height: 2 * d.radius }, image), `dot ${String(d.number)} inside the image`).toBe(true);
  }
  for (let i = 0; i < route.dots.length; i++) {
    for (let j = i + 1; j < route.dots.length; j++) {
      const [a, b] = [route.dots[i], route.dots[j]];
      if (a && b) expect(Math.hypot(a.x - b.x, a.y - b.y), `dots ${String(a.number)} and ${String(b.number)} overlap`).toBeGreaterThanOrEqual(a.radius + b.radius - tol);
    }
  }
  const sorted = (ns: number[]) => [...ns].sort((a, b) => a - b);
  expect(sorted(route.dots.map((d) => d.number))).toEqual(sorted([...pointed]));
  expect(sorted(route.leaders.map((l) => l.number))).toEqual(sorted([...pointed]));
  for (const leader of route.leaders) {
    const dot = route.dots.find((d) => d.number === leader.number);
    const own = route.tiles.find((x) => x.number === leader.number);
    expect(dot !== undefined && Math.hypot(leader.from.x - dot.x, leader.from.y - dot.y) <= dot.radius + tol, `leader ${String(leader.number)} starts at its dot`).toBe(true);
    expect(own !== undefined && onEdge(leader.to, own.box), `leader ${String(leader.number)} ends on its tile's edge`).toBe(true);
    for (const tile of route.tiles) expect(crosses(leader.from, leader.to, tile.box), `leader ${String(leader.number)} crosses tile ${String(tile.number)}`).toBe(false);
  }
  // No line crosses a tile: the dashed ones between parts neither, and they stay on the image.
  for (const { points } of route.connectors) {
    points.slice(1).forEach((to, i) => {
      const from = points[i] ?? to;
      expect(within({ x: to.x, y: to.y, width: 0, height: 0 }, image), "connector inside the image").toBe(true);
      for (const tile of route.tiles) expect(crosses(from, to, tile.box), `a connector crosses tile ${String(tile.number)}`).toBe(false);
    });
  }
}

const centres = [
  { lat: 39.9, lng: 116.4 }, // Beijing
  { lat: 31.23, lng: 121.47 }, // Shanghai, about 1,070 km off
  { lat: 34.26, lng: 108.94 }, // Xi'an, about 900 km from Beijing
  { lat: 23.13, lng: 113.26 }, // Guangzhou
  { lat: 30.57, lng: 104.07 }, // Chengdu
  { lat: 45.8, lng: 126.53 }, // Harbin
  { lat: 43.83, lng: 87.62 }, // Urumqi
  { lat: 29.65, lng: 91.14 }, // Lhasa
];

/** Trips of 2 to 24 logs in up to `clusters` clusters, some at one point, some with no point, some grouped. */
const routeCase = (clusters: number) =>
  fc
    .record({
      logs: fc.array(
        fc.record({
          cluster: fc.integer({ min: 0, max: clusters - 1 }),
          // Within about 30 km of the cluster's centre, so a cluster stays one.
          dLat: fc.double({ min: -0.25, max: 0.25, noNaN: true }),
          dLng: fc.double({ min: -0.25, max: 0.25, noNaN: true }),
          same: fc.boolean(),
          noPoint: fc.integer({ min: 0, max: 9 }),
          photos: fc.integer({ min: 0, max: 2 }),
        }),
        { minLength: 2, maxLength: 24 },
      ),
      group: fc.option(fc.record({ from: fc.nat(), length: fc.integer({ min: 2, max: 8 }) }), { nil: undefined }),
      aspect: fc.constantFrom("1:1" as const, "4:5" as const, "9:16" as const),
      place: fc.constantFrom("city" as const, "exact" as const, "hidden" as const),
    })
    .map(({ logs, group, aspect, place }) => {
      let last = { lat: 0, lng: 0 };
      const specs: LogSpec[] = logs.map((l, i) => {
        const c = centres[l.cluster] ?? { lat: 39.9, lng: 116.4 };
        // Some logs at the very point of the one before, so dots must be pushed apart.
        const p = l.same && i > 0 ? last : { lat: c.lat + l.dLat, lng: c.lng + l.dLng };
        last = p;
        return l.noPoint === 0 ? { toFind: `Spot ${String(i)}`, photos: l.photos } : { ...p, name: `Place ${String(i)}`, photos: l.photos };
      });
      const from = group ? (group.from % (specs.length - 1)) + 1 : 0;
      const groups = group ? [{ name: "Big site", from, to: Math.min(specs.length, from + group.length - 1) }].filter((g) => g.to > g.from) : [];
      return { trip: build(specs, groups), aspect, place };
    })
    .filter(({ trip: t }) => layoutFits(t, selectAllToShare(t)).route.fits);

describe("a trip route's drawing, for every route", () => {
  for (const [label, clusters] of [["in one part", 1], ["in two parts", 2], ["in three parts", 3]] as const) {
    it(`keeps dots apart, tiles apart and inside the image, and leader lines off the tiles, ${label}`, () => {
      fc.assert(
        fc.property(routeCase(clusters), ({ trip: t, aspect, place }) => {
          const s = selectAllToShare(t);
          const m = shareImageModel(t, s, "route", options({ aspect, place }), none, { kind: "drawn" });
          const points = routePoints(t, s, place, none, routeCap(aspect));
          expect(m.route?.tiles.map((x) => x.number)).toEqual(points.map((p) => p.number));
          checkGeometry(m, new Set(points.filter((p) => p.point).map((p) => p.number)));
        }),
        { numRuns: 60 },
      );
    });
  }

  it("never draws more numbered tiles than the cap", () => {
    fc.assert(
      fc.property(routeCase(3), ({ trip: t, aspect, place }) => {
        expect(shareImageModel(t, selectAllToShare(t), "route", options({ aspect, place }), none, { kind: "drawn" }).route?.tiles.length).toBeLessThanOrEqual(routeCap(aspect));
      }),
      { numRuns: 60 },
    );
  });

  it("keeps every log ticked in exactly one point, in time order", () => {
    fc.assert(
      fc.property(routeCase(3), ({ trip: t, aspect, place }) => {
        const ids = routePoints(t, selectAllToShare(t), place, none, routeCap(aspect)).flatMap((p) => p.logIds);
        expect(ids).toEqual(t.logs.map((l) => l.id));
      }),
      { numRuns: 60 },
    );
  });

  it("holds for 2 to 20 logs at a single point, every dot pushed apart", () => {
    for (let n = 2; n <= 20; n++) {
      const t = build(Array.from({ length: n }, () => ({ lat: 39.9163, lng: 116.3972, name: "Hall" })));
      for (const aspect of ["1:1", "4:5", "9:16"] as const) {
        const s = selectAllToShare(t);
        const points = routePoints(t, s, "exact", none, routeCap(aspect));
        checkGeometry(shareImageModel(t, s, "route", options({ aspect, place: "exact" }), none, { kind: "drawn" }), new Set(points.map((p) => p.number)));
      }
    }
  });
});

// ---- The drawing reads as a route, not a tangle.

type Route = NonNullable<ShareImageModel["route"]>;

/** The space between a part's tile columns: the whole width but the columns. */
function between(route: Route, part: number): Box {
  const box = route.parts[part]?.box ?? { x: 0, y: 0, width: 0, height: 0 };
  const centre = box.x + box.width / 2;
  const tiles = route.tiles.filter((t) => t.part === part).map((t) => t.box);
  const left = Math.max(box.x, ...tiles.filter((t) => t.x + t.width / 2 < centre).map((t) => t.x + t.width));
  const right = Math.min(box.x + box.width, ...tiles.filter((t) => t.x + t.width / 2 >= centre).map((t) => t.x));
  return { x: left, y: box.y, width: right - left, height: box.height };
}

const extent = (values: number[]) => Math.max(...values) - Math.min(...values);
const filled = (route: Route, part: number) => {
  const dots = route.dots.filter((d) => d.part === part);
  const area = between(route, part);
  return Math.max(extent(dots.map((d) => d.x)) / area.width, extent(dots.map((d) => d.y)) / area.height);
};

/** Whether two segments cross, touching aside. */
function intersect(a: XY, b: XY, c: XY, d: XY): boolean {
  const turn = (p: XY, q: XY, r: XY) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

describe("a readable trip route, for every route", () => {
  const drawn = fc.integer({ min: 1, max: 3 }).chain(routeCase).map(({ trip: t, aspect, place }) => {
    const s = selectAllToShare(t);
    const route = shareImageModel(t, s, "route", options({ aspect, place }), none, { kind: "drawn" }).route;
    return { route, points: routePoints(t, s, place, none, routeCap(aspect)) };
  });

  it("spreads each part's dots over the space between its tile columns", () => {
    fc.assert(
      fc.property(drawn, ({ route, points }) => {
        for (const part of route?.parts.keys() ?? []) {
          const numbers = new Set(route?.dots.filter((d) => d.part === part).map((d) => d.number));
          const places = points.filter((p) => numbers.has(p.number)).flatMap((p) => p.point ?? []);
          // Three or more, not all at one place (within about 100 m).
          if (!route || places.length < 3 || Math.max(extent(places.map((p) => p.lat)), extent(places.map((p) => p.lng))) < 0.001) continue;
          expect(filled(route, part)).toBeGreaterThanOrEqual(0.6);
        }
      }),
      { numRuns: 80 },
    );
  });

  // Found by the property above: in a narrow part, the outermost dots gave up the edges.
  it("leaves a narrow part's outermost dots at its edges", () => {
    const bj = { lat: 39.9, lng: 116.4 };
    const none2 = { toFind: "Stall" };
    const t = build([bj, bj, { lat: 31.23, lng: 121.47 }, none2, none2, { lat: 39.9, lng: 116.41547098010685 }, { lat: 34.26, lng: 108.94 }, none2]);
    const route = shareImageModel(t, all(t), "route", options({ aspect: "1:1" }), new Map(), { kind: "drawn" }).route;
    expect(route ? filled(route, 0) : 0).toBeGreaterThanOrEqual(0.6);
  });

  // One far stop must not squeeze the near ones into a spot.
  it("keeps the near places apart when one is far off", () => {
    const near = Array.from({ length: 11 }, (_, i) => ({ lat: 39.9 + ((i * 7) % 11) * 0.001, lng: 116.39 + ((i * 3) % 11) * 0.001 }));
    const t = build([...near, { lat: 40.43, lng: 116.57 }]);
    for (const aspect of ["1:1", "4:5", "9:16"] as const) {
      const route = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" }).route;
      const dots = route?.dots.filter((d) => d.number <= 11) ?? [];
      const area = route ? between(route, 0) : { width: 1, height: 1 };
      expect(Math.max(extent(dots.map((d) => d.x)) / area.width, extent(dots.map((d) => d.y)) / area.height), aspect).toBeGreaterThanOrEqual(0.5);
    }
  });

  it("crosses no two leader lines of one column", () => {
    fc.assert(
      fc.property(drawn, ({ route }) => {
        for (const a of route?.leaders ?? []) {
          for (const b of route?.leaders ?? []) {
            const column = (n: number) => {
              const tile = route?.tiles.find((t) => t.number === n);
              return `${String(tile?.part)} ${String(tile?.box.x)}`;
            };
            if (a.number >= b.number || column(a.number) !== column(b.number)) continue;
            expect(intersect(a.from, a.to, b.from, b.to), `leaders ${String(a.number)} and ${String(b.number)} cross`).toBe(false);
          }
        }
      }),
      { numRuns: 80 },
    );
  });

  it("keeps each part's dots inside its own region, the regions apart", () => {
    fc.assert(
      fc.property(drawn, ({ route }) => {
        for (const d of route?.dots ?? []) {
          const box = route?.parts[d.part]?.box;
          expect(box && within({ x: d.x - d.radius, y: d.y - d.radius, width: 2 * d.radius, height: 2 * d.radius }, box)).toBe(true);
        }
        const boxes = route?.parts.map((p) => p.box) ?? [];
        boxes.forEach((a, i) => {
          for (const b of boxes.slice(i + 1)) {
            const gap = Math.max(b.x - a.x - a.width, a.x - b.x - b.width, b.y - a.y - a.height, a.y - b.y - b.height);
            expect(gap).toBeGreaterThanOrEqual(16);
          }
        });
      }),
      { numRuns: 80 },
    );
  });
});

// Parts wrap into a grid once there are too many to stack or to set side by side.
describe("a trip route with many places far apart", () => {
  const floor = (m: ShareImageModel) => {
    for (const t of m.route?.tiles ?? []) expect(Math.min(t.box.width, t.box.height) / m.width, `tile ${String(t.number)}`).toBeGreaterThanOrEqual(0.08);
  };

  it("keeps the geometry and the tile size with 4 to 8 clusters", () => {
    fc.assert(
      fc.property(fc.integer({ min: 4, max: 8 }).chain(routeCase), ({ trip: t, aspect, place }) => {
        const s = selectAllToShare(t);
        const m = shareImageModel(t, s, "route", options({ aspect, place }), none, { kind: "drawn" });
        checkGeometry(m, new Set(routePoints(t, s, place, none, routeCap(aspect)).filter((p) => p.point).map((p) => p.number)));
        floor(m);
      }),
      { numRuns: 80 },
    );
  });

  it("does so with every point a part of its own, up to the cap", () => {
    for (let n = 4; n <= 16; n++) {
      const t = build(Array.from({ length: n }, (_, i) => ({ lat: -40 + i * 5, lng: 10, name: `City ${String(i + 1)}` })));
      for (const aspect of ["1:1", "4:5", "9:16"] as const) {
        const m = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" });
        const drawn = Math.min(n, routeCap(aspect));
        // Merging moves no point, so each one left is still far from the others.
        expect(m.route?.parts).toHaveLength(drawn);
        checkGeometry(m, new Set(Array.from({ length: drawn }, (_, i) => i + 1)));
        floor(m);
      }
    }
  });
});

// Parts of very unequal sizes: each a place far from the others, then logs with no point, which
// stay with it.
describe("a trip route whose parts differ much in size", () => {
  const partsOf = (sizes: readonly number[]) =>
    build(sizes.flatMap((n, i) => [{ lat: -40 + i * 5, lng: 10 }, ...Array.from({ length: n - 1 }, () => ({ toFind: "Stall" }))]));
  const check = (sizes: readonly number[], aspect: ShareOptions["aspect"]) => {
    const t = partsOf(sizes);
    const m = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" });
    checkGeometry(m, new Set(routePoints(t, all(t), "city", none, routeCap(aspect)).filter((p) => p.point).map((p) => p.number)));
    for (const x of m.route?.tiles ?? []) expect(Math.min(x.box.width, x.box.height) / m.width, `tile ${String(x.number)} of ${sizes.join(",")} at ${aspect}`).toBeGreaterThanOrEqual(0.08);
  };

  // Found by the property above: the second part's eight tiles were squeezed into a quarter's height.
  it("keeps a large part's tiles readable when the parts wrap into rows", () => {
    check([1, 8, 1, 1], "1:1");
  });

  it("does so for any sizes within the cap", () => {
    fc.assert(
      fc.property(fc.constantFrom("1:1" as const, "4:5" as const, "9:16" as const), fc.array(fc.integer({ min: 1, max: 14 }), { minLength: 2, maxLength: 16 }), (aspect, raw) => {
        // Cut the sizes off at the cap, so nothing is merged.
        let left = routeCap(aspect);
        const sizes = raw.flatMap((n) => {
          const take = Math.min(n, left);
          left -= take;
          return take > 0 ? [take] : [];
        });
        fc.pre(sizes.length >= 2);
        check(sizes, aspect);
      }),
      { numRuns: 300 },
    );
  });
});

describe("which side and which way round", () => {
  it("stands a tile on its dot's side while that column has room", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }).chain(routeCase), ({ trip: t, aspect, place }) => {
        const route = shareImageModel(t, selectAllToShare(t), "route", options({ aspect, place }), none, { kind: "drawn" }).route;
        route?.parts.forEach(({ box }, part) => {
          const tiles = route.tiles.filter((x) => x.part === part);
          const centre = box.x + box.width / 2;
          const onLeft = (b: Box) => b.x + b.width / 2 < centre;
          const left = tiles.filter((x) => onLeft(x.box)).length;
          // One column has no sides to choose between.
          if (new Set(tiles.map((x) => x.box.x)).size < 2) return;
          const full = Math.ceil(tiles.length / 2);
          for (const d of route.dots.filter((x) => x.part === part)) {
            const tile = tiles.find((x) => x.number === d.number);
            if (!tile) continue;
            // A dot on the middle line, but for rounding, has no side.
            if (d.x < centre - tol && !onLeft(tile.box)) expect(left, `tile ${String(d.number)} crossed over to the right`).toBe(full);
            if (d.x > centre + tol && onLeft(tile.box)) expect(tiles.length - left, `tile ${String(d.number)} crossed over to the left`).toBe(full);
          }
        });
      }),
      { numRuns: 80 },
    );
  });

  it("keeps north up and east right for places well apart", () => {
    const steps = [0, 1, 2, 3, 4, 5, 6, 7];
    fc.assert(
      fc.property(fc.shuffledSubarray(steps, { minLength: 8 }), fc.constantFrom("1:1" as const, "4:5" as const, "9:16" as const), (order, aspect) => {
        const places = order.map((east, north) => ({ lat: 39.6 + north * 0.05, lng: 116.2 + east * 0.05 }));
        const t = build(places);
        const dots = shareImageModel(t, all(t), "route", options({ aspect }), none, { kind: "drawn" }).route?.dots ?? [];
        const numbersBy = (value: (i: number) => number) => places.map((_, i) => i).sort((a, b) => value(a) - value(b)).map((i) => i + 1);
        const dotsBy = (value: (d: XY) => number) => [...dots].sort((a, b) => value(a) - value(b)).map((d) => d.number);
        expect(dotsBy((d) => d.x)).toEqual(numbersBy((i) => places[i]?.lng ?? 0));
        expect(dotsBy((d) => -d.y)).toEqual(numbersBy((i) => places[i]?.lat ?? 0));
      }),
    );
  });
});

describe("which points merge", () => {
  const at = (lat: number, name: string) => ({ lat, lng: 116.4, name });
  const labels = (t: ShareTrip, max: number) => routePoints(t, all(t), "exact", none, max).map((p) => p.label);

  it("merges pointed pairs before a log with no point", () => {
    const t = build([at(39.9, "Gate"), { toFind: "Stall" }, at(40.0, "Bell"), at(40.1, "Drum")]);
    expect(labels(t, 3)).toEqual(["Gate", "Stall", "Bell +1"]);
  });

  it("then merges a log with no point into the one before it", () => {
    const t = build([at(39.9, "Gate"), { toFind: "Stall" }, at(40.0, "Bell")]);
    expect(labels(t, 2)).toEqual(["Gate +1", "Bell"]);
    expect(routePoints(t, all(t), "exact", none, 2)[0]?.logIds).toEqual(["l1", "l2"]);
  });

  it("or into the one after it when it comes first, keeping that one's tile and position", () => {
    const t = build([{ toFind: "Stall" }, at(39.9, "Gate"), { toFind: "Kiosk" }, at(40.0, "Bell")]);
    const [first, ...rest] = routePoints(t, all(t), "exact", none, 3);
    expect(first).toMatchObject({ label: "Gate +1", logIds: ["l1", "l2"], photo: "ph2-1", point: { lat: 39.9, lng: 116.4 } });
    expect(rest.map((p) => p.label)).toEqual(["Kiosk", "Bell"]);
  });

  it("takes the earlier pair on a tie", () => {
    // The middle one is exactly as far from each of the others.
    const t = build([at(-0.01, "South"), at(0, "Middle"), at(0.01, "North")]);
    expect(labels(t, 2)).toEqual(["South +1", "North"]);
  });
});

describe("a group made one point", () => {
  const palace = "g1" as GroupId;
  const t = build(
    [
      { lat: 39.9, lng: 116.4, name: "Hall 1", photos: 2, cover: 2 },
      { lat: 39.901, lng: 116.4, name: "Hall 2" },
      { lat: 39.902, lng: 116.4, name: "Hall 3" },
      { lat: 40.0, lng: 116.4, name: "Lake" },
    ],
    [{ name: "Palace", from: 1, to: 3 }],
  );
  const known: KnownCities = new Map([["p1" as PlaceId, "Beijing"], ["p2" as PlaceId, "Elsewhere"], ["p3" as PlaceId, "Elsewhere"]]);

  it("is labelled by its first stop's city in city mode, and not at all when the place is hidden", () => {
    expect(routePoints(t, all(t), "city", known, 2)[0]).toMatchObject({ groupId: palace, label: "Beijing" });
    const [hidden] = routePoints(t, all(t), "hidden", known, 2);
    expect(hidden?.groupId).toBe(palace);
    expect(hidden?.label).toBeUndefined();
  });

  it("shows the cover chosen for it on its tile, while ticked", () => {
    // The first stop's other photo: neither that stop's cover nor what the group would show unchosen.
    const chosen: ShareTrip = { ...t, groups: t.groups?.map((g) => ({ ...g, cover: "ph1-1" as PhotoId })) ?? [] };
    expect(routePoints(chosen, all(chosen), "exact", none, 2)[0]?.photo).toBe("ph1-1");
    const [unticked] = routePoints(chosen, toggleSharePhoto(chosen, all(chosen), "ph1-1" as PhotoId), "exact", none, 2);
    expect(unticked).toMatchObject({ groupId: palace, photo: "ph1-2" });
  });

  it("shows its first ticked photo in time order when its cover is not ticked", () => {
    // The cover is the first stop's second photo; unticked, its first is the earliest ticked.
    const s = toggleSharePhoto(t, all(t), "ph1-2" as PhotoId);
    expect(routePoints(t, s, "exact", none, 2)[0]?.photo).toBe("ph1-1");
    // Not the first stop's own tile photo, which is its cover or else its first: the earliest of all.
    const early: ShareTrip = { ...t, photos: t.photos.map((p) => (p.id === "ph2-1" ? { ...p, time: { ...p.time, instant: p.time.instant - 3_600_000 } } : p)) };
    expect(routePoints(early, toggleSharePhoto(early, all(early), "ph1-2" as PhotoId), "exact", none, 2)[0]?.photo).toBe("ph2-1");
  });
});

describe("a header over two months", () => {
  it("names both months", () => {
    const day = 24 * 60;
    // The logs count from 5 Dec: 38 days before is 28 Oct, 33 days before 2 Nov.
    const t = build([{ lat: 39.91, lng: 116.39, at: -38 * day }, { lat: 39.92, lng: 116.39, at: -33 * day }]);
    expect(ofRole(shareImageModel(t, all(t), "route", options(), none, { kind: "drawn" }), "summary")).toEqual(["28 Oct – 2 Nov · 2 stops"]);
  });
});

// ---- A real map behind the route (sharing.md, "Trip route"; the route-map plan, revisions 1 and 2).

const credit = "OpenFreeMap © OpenMapTiles Data from OpenStreetMap";
const onMap: ShareBackground = { kind: "map", credit };
const drawnBackground: ShareBackground = { kind: "drawn" };
const onMapModel = (t: ShareTrip, extra: Partial<ShareOptions> = {}) => shareImageModel(t, all(t), "route", options({ place: "exact", ...extra }), none, onMap);
const aspects = ["1:1", "4:5", "9:16"] as const;

/** Web Mercator, as the map draws it: a whole world is 512 CSS px wide at zoom 0, drawn at MAP_PIXEL_RATIO. */
const worldX = (lng: number) => (lng + 180) / 360;
const worldY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};
const turn = (zoom: number) => 512 * 2.5 * 2 ** zoom;

/** Each dot with the place it stands for. */
function dotsWithPlaces(t: ShareTrip, route: Route, extra: Partial<ShareOptions> = {}) {
  const o = options({ place: "exact", ...extra });
  const points = routePoints(t, all(t), o.place, none, routeCap(o.aspect));
  return route.dots.map((d) => {
    const at = points.find((p) => p.number === d.number)?.point;
    if (!at) throw new Error(`dot ${String(d.number)} has no place`);
    return { dot: d, at };
  });
}

/** Where a dot's place lies on its part's map. */
function onItsMap(route: Route, part: number, at: { lat: number; lng: number }): XY {
  const p = route.parts[part];
  if (!p?.map) throw new Error(`part ${String(part)} has no map`);
  return mapPoint(p.map, p.box, at);
}

/** Every dot's centre at least a dot's width inside the space between its part's tile columns. */
function expectMargin(route: Route): void {
  for (const d of route.dots) {
    const area = between(route, d.part);
    const inside = Math.min(d.x - area.x, area.x + area.width - d.x, d.y - area.y, area.y + area.height - d.y);
    expect(inside, `dot ${String(d.number)} a dot's width inside the space between the columns`).toBeGreaterThanOrEqual(2 * d.radius - tol);
  }
}

/** Six stops a few km apart in Beijing. */
const beijingStops = [
  { lat: 39.9163, lng: 116.3972, name: "Palace" },
  { lat: 39.9055, lng: 116.3976, name: "Square" },
  { lat: 39.9255, lng: 116.3966, name: "Jingshan" },
  { lat: 39.947, lng: 116.417, name: "Lama Temple" },
  { lat: 39.8822, lng: 116.4066, name: "Temple of Heaven" },
  { lat: 39.94, lng: 116.383, name: "Houhai" },
];

describe("where a place lies on a part's map", () => {
  const box = { x: 32, y: 300, width: 1016, height: 700 };

  it("is drawn at 2.5 times the map's pixels", () => {
    expect(MAP_PIXEL_RATIO).toBe(2.5);
  });

  it("puts the map's centre at the middle of the part", () => {
    const at = mapPoint({ center: { lat: 39.9, lng: 116.4 }, zoom: 13 }, box, { lat: 39.9, lng: 116.4 });
    expect(at.x).toBeCloseTo(box.x + box.width / 2, 6);
    expect(at.y).toBeCloseTo(box.y + box.height / 2, 6);
  });

  it("is Web Mercator at the map's zoom, north up and east right", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -70, max: 70, noNaN: true }),
        fc.double({ min: -179, max: 179, noNaN: true }),
        fc.double({ min: 2, max: 16, noNaN: true }),
        fc.double({ min: -0.2, max: 0.2, noNaN: true }),
        fc.double({ min: -0.2, max: 0.2, noNaN: true }),
        (lat, lng, zoom, dLat, dLng) => {
          const center = { lat, lng };
          const at = { lat: lat + dLat, lng: lng + dLng };
          const got = mapPoint({ center, zoom }, box, at);
          const scale = turn(zoom);
          expect(got.x).toBeCloseTo(box.x + box.width / 2 + (worldX(at.lng) - worldX(lng)) * scale, 3);
          expect(got.y).toBeCloseTo(box.y + box.height / 2 + (worldY(at.lat) - worldY(lat)) * scale, 3);
        },
      ),
    );
  });

  it("takes the short way across the 180th meridian", () => {
    const view = { center: { lat: -16.8, lng: 179.99 }, zoom: 10 };
    const east = mapPoint(view, box, { lat: -16.8, lng: -179.99 });
    expect(east.x).toBeGreaterThan(box.x + box.width / 2);
    expect(east.x).toBeCloseTo(box.x + box.width / 2 + (0.02 / 360) * turn(10), 3);
  });
});

describe("a trip route on the map", () => {
  it("draws the map, not the made-up pattern, with a map for every part", () => {
    const t = build([...beijingStops, { lat: 31.23, lng: 121.47, name: "Bund" }]);
    const route = onMapModel(t).route;
    expect(route?.decoration).toBe(false);
    expect(route?.parts).toHaveLength(2);
    for (const part of route?.parts ?? []) expect(part.map).toBeDefined();
  });

  it("stands every dot at its place's true position on its part's map", () => {
    const t = build(beijingStops);
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      for (const { dot, at } of dotsWithPlaces(t, route, { aspect })) {
        const spot = onItsMap(route, dot.part, at);
        expect(Math.hypot(dot.x - spot.x, dot.y - spot.y), `dot ${String(dot.number)} at ${aspect}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("draws places far enough apart to scale, as on the map", () => {
    const t = build(beijingStops);
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      const placed = dotsWithPlaces(t, route, { aspect });
      const ratios = placed.flatMap((a, i) =>
        placed.slice(i + 1).map((b) => Math.hypot(a.dot.x - b.dot.x, a.dot.y - b.dot.y) / Math.hypot(worldX(a.at.lng) - worldX(b.at.lng), worldY(a.at.lat) - worldY(b.at.lat))),
      );
      // One scale for every pair: image pixels per world turn.
      // Within a pixel or two on the shortest pair.
      for (const r of ratios) expect(Math.abs(r / (ratios[0] ?? 1) - 1), aspect).toBeLessThan(0.05);
      expect(Math.abs((ratios[0] ?? 0) / turn(route.parts[0]?.map?.zoom ?? 0) - 1), aspect).toBeLessThan(0.05);
    }
  });

  it("fits the map to the dots, every one a dot's width inside the space between the tile columns", () => {
    const t = build(beijingStops);
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      expectMargin(route);
      // Fitted: the dots reach across most of the room left inside that margin, one way or the other.
      const area = between(route, 0);
      const margin = 2 * (route.dots[0]?.radius ?? 0);
      const reach = Math.max(extent(route.dots.map((d) => d.x)) / (area.width - 2 * margin), extent(route.dots.map((d) => d.y)) / (area.height - 2 * margin));
      expect(reach, aspect).toBeGreaterThanOrEqual(0.85);
      expect(route.parts[0]?.map?.zoom, aspect).toBeLessThan(16);
    }
  });

  it("sets two logs at one place side by side, 4 px clear, one of them at the place", () => {
    const hall = { lat: 39.9163, lng: 116.3972, name: "Hall" };
    const t = build([hall, hall]);
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      const [a, b] = route.dots;
      if (!a || !b) throw new Error("two dots expected");
      expect(Math.hypot(a.x - b.x, a.y - b.y), aspect).toBeGreaterThanOrEqual(a.radius + b.radius + 4 - tol);
      expect(Math.hypot(a.x - b.x, a.y - b.y), aspect).toBeLessThanOrEqual(a.radius + b.radius + 4 + 4);
      const spot = onItsMap(route, 0, hall);
      expect(Math.min(...route.dots.map((d) => Math.hypot(d.x - spot.x, d.y - spot.y))), aspect).toBeLessThanOrEqual(1);
      expectMargin(route);
    }
  });

  it("moves crowded dots only as far as overlapping needs, with no cap, and keeps them inside the margin", () => {
    // Eight logs within a couple of metres: at most six fit round the first, so one must go further.
    const t = build(Array.from({ length: 8 }, (_, i) => ({ lat: 39.9163 + i * 0.000002, lng: 116.3972 + (i % 3) * 0.000002, name: `Hall ${String(i + 1)}` })));
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      for (let i = 0; i < route.dots.length; i++) {
        for (let j = i + 1; j < route.dots.length; j++) {
          const [a, b] = [route.dots[i], route.dots[j]];
          if (a && b) expect(Math.hypot(a.x - b.x, a.y - b.y), `dots ${String(a.number)} and ${String(b.number)} at ${aspect}`).toBeGreaterThanOrEqual(a.radius + b.radius + 4 - tol);
        }
      }
      const moved = dotsWithPlaces(t, route, { aspect }).map(({ dot, at }) => {
        const spot = onItsMap(route, dot.part, at);
        return Math.hypot(dot.x - spot.x, dot.y - spot.y);
      });
      expect(Math.max(...moved), aspect).toBeGreaterThan(2 * (route.dots[0]?.radius ?? 0));
      expect(Math.min(...moved), aspect).toBeLessThanOrEqual(1);
      // And no further: a dot that moved stands just clear of another, within one step of the search.
      route.dots.forEach((a, i) => {
        if ((moved[i] ?? 0) <= 1) return;
        const nearest = Math.min(...route.dots.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius));
        expect(nearest, `dot ${String(a.number)} at ${aspect}`).toBeLessThanOrEqual(4 + 4 + tol);
      });
      expectMargin(route);
    }
  });

  it("shows a part with one place no closer than zoom 16, the dot in the middle", () => {
    // Beijing's stops, then one in Shanghai: a part of its own with one place.
    const t = build([...beijingStops, { lat: 31.2397, lng: 121.4998, name: "Bund" }]);
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      expect(route.parts[1]?.map?.zoom, aspect).toBeCloseTo(16, 6);
      const dot = route.dots.find((d) => d.part === 1);
      const area = between(route, 1);
      expect(dot?.x, aspect).toBeCloseTo(area.x + area.width / 2, 0);
      expect(dot?.y, aspect).toBeCloseTo(area.y + area.height / 2, 0);
      const spot = onItsMap(route, 1, { lat: 31.2397, lng: 121.4998 });
      expect(Math.hypot((dot?.x ?? 0) - spot.x, (dot?.y ?? 0) - spot.y), aspect).toBeLessThanOrEqual(1);
    }
  });

  it("gives places more than 150 km apart a map each, every dot on its own part's map", () => {
    // Spread north to south: side by side at 1:1 a part is too narrow for stops a few km apart east
    // to west, whose dots would overlap and so, as sharing.md has it, not stay at their places.
    const shanghai = [
      { lat: 31.2993, lng: 121.5146, name: "Wujiaochang" },
      { lat: 31.2397, lng: 121.4998, name: "Bund" },
      { lat: 31.1686, lng: 121.4737, name: "Longhua" },
    ];
    const t = build([...beijingStops.slice(0, 3), ...shanghai]);
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      expect(route.parts, aspect).toHaveLength(2);
      expect(route.parts[0]?.map?.center.lat, aspect).toBeCloseTo(39.9, 0);
      expect(route.parts[1]?.map?.center.lat, aspect).toBeCloseTo(31.2, 0);
      for (const { dot, at } of dotsWithPlaces(t, route, { aspect })) {
        const spot = onItsMap(route, dot.part, at);
        expect(Math.hypot(dot.x - spot.x, dot.y - spot.y), `dot ${String(dot.number)} at ${aspect}`).toBeLessThanOrEqual(1);
      }
      expectMargin(route);
    }
  });

  it("draws places either side of the 180th meridian as neighbours", () => {
    // Taveuni, Fiji, and the sea just east of it: a few km apart, either side of 180°.
    const t = build([
      { lat: -16.8, lng: 179.96, name: "West" },
      { lat: -16.75, lng: -179.97, name: "East" },
      { lat: -16.85, lng: 179.9, name: "Further west" },
    ]);
    for (const aspect of aspects) {
      const route = onMapModel(t, { aspect }).route;
      if (!route) throw new Error("no route");
      expect(route.parts, aspect).toHaveLength(1);
      const center = route.parts[0]?.map?.center.lng ?? NaN;
      expect(center >= -180 && center < 180, `centre ${String(center)} at ${aspect}`).toBe(true);
      for (const { dot, at } of dotsWithPlaces(t, route, { aspect })) {
        const spot = onItsMap(route, dot.part, at);
        expect(Math.hypot(dot.x - spot.x, dot.y - spot.y), `dot ${String(dot.number)} at ${aspect}`).toBeLessThanOrEqual(1);
      }
      const [west, east] = [route.dots.find((d) => d.number === 1), route.dots.find((d) => d.number === 2)];
      expect((east?.x ?? 0) > (west?.x ?? 0), aspect).toBe(true);
      expect(route.parts[0]?.map?.zoom ?? 0, aspect).toBeGreaterThan(8);
    }
  });

  it("is the same image for the same choices", () => {
    const t = build(beijingStops);
    expect(onMapModel(t)).toEqual(onMapModel(t));
  });
});

describe("the map's credit", () => {
  const t = build(beijingStops);
  const creditOf = (m: ShareImageModel) => m.texts.filter((x) => x.role === "credit");

  it.each([true, false])("is written at the image's bottom left, under the route, with the mark %s", (mark) => {
    for (const aspect of aspects) {
      const m = onMapModel(t, { aspect, mark });
      const [c, ...more] = creditOf(m);
      expect(more, aspect).toEqual([]);
      expect(c?.text, aspect).toBe(credit);
      if (!c) continue;
      const title = m.texts.find((x) => x.role === "title");
      expect(c.box.x, aspect).toBeCloseTo(title?.box.x ?? -1, 6);
      expect(c.align ?? "left", aspect).toBe("left");
      expect(c.box.y + c.box.height, aspect).toBeLessThanOrEqual(m.height);
      expect(c.box.y + c.box.height, aspect).toBeGreaterThan(m.height * 0.9);
      for (const part of m.route?.parts ?? []) expect(c.box.y, aspect).toBeGreaterThanOrEqual(part.box.y + part.box.height);
      for (const tile of m.route?.tiles ?? []) expect(overlaps(c.box, tile.box), aspect).toBe(false);
      const markText = m.texts.find((x) => x.role === "mark");
      if (mark) {
        expect(markText, aspect).toBeDefined();
        if (markText) {
          expect(overlaps(c.box, markText.box), aspect).toBe(false);
          // In the one footer row.
          expect(c.box.y < markText.box.y + markText.box.height && markText.box.y < c.box.y + c.box.height, aspect).toBe(true);
        }
      } else {
        expect(markText, aspect).toBeUndefined();
      }
    }
  });

  it("is not there on the drawn background", () => {
    for (const mark of [true, false]) {
      const m = shareImageModel(t, all(t), "route", options({ place: "exact", mark }), none, drawnBackground);
      expect(creditOf(m)).toEqual([]);
      expect(m.route?.decoration).toBe(true);
      for (const part of m.route?.parts ?? []) expect(part.map).toBeUndefined();
    }
  });
});

// Revision 1, item 1: with the place hidden, the drawn background, no map and no credit
// (open-questions.md, "A map with hidden places").
describe("a trip route with the place hidden", () => {
  it("is drawn on the drawn background, with no map and no credit, even when the map is offered", () => {
    const t = build([...beijingStops, { lat: 31.2397, lng: 121.4998, name: "Bund" }]);
    for (const aspect of aspects) {
      const m = onMapModel(t, { aspect, place: "hidden" });
      expect(m.route?.decoration, aspect).toBe(true);
      expect(m.texts.filter((x) => x.role === "credit"), aspect).toEqual([]);
      for (const part of m.route?.parts ?? []) expect(part.map, aspect).toBeUndefined();
      expect(m, aspect).toEqual(shareImageModel(t, all(t), "route", options({ aspect, place: "hidden" }), none, drawnBackground));
    }
  });
});

describe("a postcard or a collage with the map offered", () => {
  it("is the same as without it", () => {
    const t = build(beijingStops);
    for (const layout of ["postcard", "collage"] as const) {
      for (const aspect of aspects) {
        expect(shareImageModel(t, all(t), layout, options({ aspect }), none, onMap), `${layout} at ${aspect}`).toEqual(shareImageModel(t, all(t), layout, options({ aspect }), none, drawnBackground));
      }
    }
  });
});

describe("a trip route on the map, for every route", () => {
  it("stands dots on their map or only as far off as overlapping needs, keeps the margin, and its tiles and lines as on the drawn background", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }).chain(routeCase), ({ trip: t, aspect, place }) => {
        const s = selectAllToShare(t);
        const m = shareImageModel(t, s, "route", options({ aspect, place }), none, onMap);
        const points = routePoints(t, s, place, none, routeCap(aspect));
        checkGeometry(m, new Set(points.filter((p) => p.point).map((p) => p.number)));
        const route = m.route;
        if (!route) throw new Error("no route");
        if (place === "hidden") {
          expect(route.decoration).toBe(true);
          expect(route.parts.every((p) => p.map === undefined)).toBe(true);
          return;
        }
        expect(route.decoration).toBe(false);
        expect(m.texts.filter((x) => x.role === "credit").map((x) => x.text)).toEqual([credit]);
        for (const part of route.parts) {
          expect(part.map).toBeDefined();
          expect(part.map?.zoom ?? Infinity).toBeLessThanOrEqual(16 + 1e-9);
          const lng = part.map?.center.lng ?? NaN;
          expect(lng >= -180 && lng < 180).toBe(true);
        }
        for (let i = 0; i < route.dots.length; i++) {
          for (let j = i + 1; j < route.dots.length; j++) {
            const [a, b] = [route.dots[i], route.dots[j]];
            if (a && b) expect(Math.hypot(a.x - b.x, a.y - b.y), `dots ${String(a.number)} and ${String(b.number)}`).toBeGreaterThanOrEqual(a.radius + b.radius + 4 - tol);
          }
        }
        expectMargin(route);
        // The first dot placed in a part has nothing to clear, so stands at its place.
        route.parts.forEach((_, part) => {
          const here = route.dots.filter((d) => d.part === part);
          if (here.length === 0) return;
          const off = here.map((d) => {
            const at = points.find((p) => p.number === d.number)?.point;
            const spot = at ? onItsMap(route, part, at) : { x: Infinity, y: Infinity };
            return Math.hypot(d.x - spot.x, d.y - spot.y);
          });
          expect(Math.min(...off), `part ${String(part)}`).toBeLessThanOrEqual(1);
        });
      }),
      { numRuns: 80 },
    );
  });
});
