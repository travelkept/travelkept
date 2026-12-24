import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { groupMarks, hull, routeThroughGroups, showsAsOne, STREET_ZOOM, type GroupMark, type GroupRouteSegment, type RouteEnd, type ScreenPoint } from "./group-map";
import {
  groupsWithStops,
  groupSummary,
  instantFromWallClock,
  routeSegments,
  timeline,
  type Group,
  type GroupId,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type RouteSegment,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// Groups on the map: spec/features/map.md, "Groups on the map" (one marker zoomed out, in place of
// the markers of the places whose logs are all its stops; its middle, cover, day color and count;
// the route simplified through it; the outline zoomed in; shared places; stops without places or
// photos; the current log; same-name groups), "Lines between places" and "Map and timeline
// together" (the segment leading to the current log is highlighted; longitudes across the date
// line). What a user sees of it is in tests/e2e/both-group-map.spec.ts.
//
// The contract for src/domain/group-map.ts, settled here (exported from the domain's index.ts too):
//
//   /** The zoom of street level: a group never shows as one marker at or past it. */
//   export const STREET_ZOOM: number; // 17
//
//   /** A group as the map draws it. Only groups with at least one stop at a place have one. */
//   export interface GroupMark {
//     group: Group;
//     /** The places whose logs are all its stops: the ones its marker stands for. May be empty. */
//     placeIds: PlaceId[];
//     /** Every place one of its stops is at, for its outline and its frame. Never empty. */
//     stopPlaceIds: PlaceId[];
//     /** Its first stop's day number, for its ring's and outline's color. */
//     day: number;
//     /** How many stops it has, as its card counts them, stops without a place included. */
//     stops: number;
//     /** Its card's first photo (groupSummary's mosaic[0]); absent when it has no photos. */
//     cover?: Photo;
//     /**
//      * Where its marker stands: the middle of the box around `placeIds`, longitudes taken across
//      * the date line as the map fits places, the longitude given in [-180, 180]. Absent when
//      * `placeIds` is empty: such a group has no marker.
//      */
//     middle?: { lat: number; lng: number };
//   }
//   export function groupMarks(contents: TripContents, groups: readonly GroupStops[]): GroupMark[];
//
//   /** One end of a line on the map: a place's marker or a group's marker. */
//   export type RouteEnd = { kind: "place"; id: PlaceId } | { kind: "group"; id: GroupId };
//   /** A line of the route as drawn with groups shown as one. */
//   export interface GroupRouteSegment {
//     from: RouteEnd;
//     to: RouteEnd;
//     /** Every log the line leads to: it is highlighted while any of them is current. */
//     logIds: LogId[];
//     /** The day number of the (first) log it leads to, for its color. */
//     day: number;
//   }
//   /**
//    * The route with each place in `collapsed` (a place hidden in a group's marker, to that group)
//    * replaced by its group's point, in route order: lines between one group's places are dropped
//    * (their logs carried by the line that came into the group), a line repeated to or from a
//    * group point is drawn once with every log it leads to, other lines are kept as they are.
//    */
//   export function routeThroughGroups(segments: readonly RouteSegment[], collapsed: ReadonlyMap<PlaceId, GroupId>): GroupRouteSegment[];
//
//   export interface ScreenPoint { x: number; y: number }
//   /** The convex hull of the points: its corners in order around it, no point twice, none in a straight side. */
//   export function hull(points: readonly ScreenPoint[]): ScreenPoint[];
//
//   /**
//    * Whether a group shows as one marker: its stops' places, as on screen, fit within three
//    * markers' width across and down, and the map is zoomed out further than STREET_ZOOM.
//    */
//   export function showsAsOne(points: readonly ScreenPoint[], markerWidth: number, zoom: number): boolean;

const plus8: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip-1" as TripId;

const at = (hour: number, minute = 0, day = 5) => ({
  instant: instantFromWallClock({ year: 2026, month: 12, day, hour, minute, second: 0 }, plus8),
  zone: plus8,
  zoneSource: "metadata" as const,
});
const place = (id: string, lat: number, lng: number, name?: string): Place => ({ id: id as PlaceId, tripId, lat, lng, source: name ? "search" : "inferred", ...(name ? { name } : {}) });
const P = (id: string) => id as PlaceId;
const G = (id: string) => id as GroupId;
const L = (...ids: string[]) => ids as LogId[];
let created = 0;
function log(id: string, time: ReturnType<typeof at>, placeId?: string): Log {
  created += 1;
  return { id: id as LogId, tripId, time, createdAt: created, ...(placeId ? { placeId: placeId as PlaceId } : {}) };
}
function photo(id: string, logId: string, time: ReturnType<typeof at>): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: id.padEnd(64, "0"), time, timeSource: "metadata", coords: { kind: "absent" } };
}
const group = (id: string, name: string, ...logIds: string[]): Group => ({ id: id as GroupId, tripId, name, logIds: L(...logIds) });

const gate = place("gate", 39.9087, 116.3975, "Tiananmen");
const ptA = place("pt-a", 39.913, 116.397);
const ptB = place("pt-b", 39.915, 116.396);
const ptC = place("pt-c", 39.917, 116.399);
const ptD = place("pt-d", 39.919, 116.397);
const park = place("park", 39.925, 116.3966, "Jingshan Park");
const heaven = place("heaven", 39.8822, 116.4066, "Temple of Heaven");

/**
 * Day 1, Sat 5 Dec, Beijing: gate 10:30 at Tiananmen; a 11:18 at pt-a; hall 11:42 at pt-b; c 12:10
 * at pt-c; tea 12:25 without a place; d 12:40 at pt-d; park 15:00 at Jingshan Park. Day 2, Sun 6
 * Dec: heaven 09:00 at the Temple of Heaven. Photos: one at the gate, none on a, two on hall (11:42,
 * 11:50), one on c, one at the park.
 */
function beijing(groups: Group[], extra: { logs?: Log[]; places?: Place[]; photos?: Photo[] } = {}): TripContents {
  return {
    trip: { id: tripId, name: "Beijing", homeZone: plus8 },
    places: [gate, ptA, ptB, ptC, ptD, park, heaven, ...(extra.places ?? [])],
    logs: [
      log("gate", at(10, 30), "gate"),
      log("a", at(11, 18), "pt-a"),
      log("hall", at(11, 42), "pt-b"),
      log("c", at(12, 10), "pt-c"),
      log("tea", at(12, 25)),
      log("d", at(12, 40), "pt-d"),
      log("park", at(15), "park"),
      log("heaven", at(9, 0, 6), "heaven"),
      ...(extra.logs ?? []),
    ],
    photos: [
      photo("g1", "gate", at(10, 30)),
      photo("h2", "hall", at(11, 50)),
      photo("h1", "hall", at(11, 42)),
      photo("c1", "c", at(12, 10)),
      photo("k1", "park", at(15)),
      ...(extra.photos ?? []),
    ],
    groups,
  };
}

const palace = group("fc", "Forbidden City", "a", "d");
const marksOf = (contents: TripContents) => groupMarks(contents, groupsWithStops(contents.groups ?? [], contents.logs));
const sorted = (ids: readonly string[]) => [...ids].sort();
function markOf(contents: TripContents, id: string): GroupMark {
  const found = marksOf(contents).find((m) => m.group.id === id);
  if (!found) throw new Error(`no mark for ${id}`);
  return found;
}

describe("groupMarks", () => {
  // "the group shows as one marker at the middle of those places, in place of their markers".
  it("stands for the places of its stops, its count taking in stops without a place", () => {
    const mark = markOf(beijing([palace]), "fc");
    expect(mark.group.name).toBe("Forbidden City");
    expect(sorted(mark.placeIds)).toEqual(sorted(["pt-a", "pt-b", "pt-c", "pt-d"]));
    expect(sorted(mark.stopPlaceIds)).toEqual(sorted(["pt-a", "pt-b", "pt-c", "pt-d"]));
    // "counted as its card counts them, stops without a place included": a, hall, c, tea, d.
    expect(mark.stops).toBe(5);
  });

  // "Its middle is the middle of the box around the places it stands for".
  it("puts its marker in the middle of the box around its places, not at their average", () => {
    const mark = markOf(beijing([palace]), "fc");
    expect(mark.middle?.lat).toBeCloseTo((39.913 + 39.919) / 2, 9);
    expect(mark.middle?.lng).toBeCloseTo((116.396 + 116.399) / 2, 9);
  });

  // "ringed in its first stop's day's color".
  it("takes its first stop's day number", () => {
    const evening = group("ev", "Evening walk", "park", "heaven");
    expect(markOf(beijing([palace, evening]), "fc").day).toBe(1);
    expect(markOf(beijing([palace, evening]), "ev").day).toBe(1);
    const nextDay = beijing([group("t", "Temple", "heaven", "late")], { logs: [log("late", at(10, 0, 6), "heaven")] });
    expect(markOf(nextDay, "t").day).toBe(2);
  });

  // "showing the group's cover (its card's first photo)".
  it("shows its card's first photo as its cover", () => {
    const contents = beijing([palace]);
    const mark = markOf(contents, "fc");
    const [stops] = groupsWithStops(contents.groups ?? [], contents.logs);
    if (!stops) throw new Error("no group");
    expect(mark.cover?.id).toBe("h1");
    expect(mark.cover?.id).toBe(groupSummary(contents, stops.stops).mosaic[0]?.id);
  });

  // "A group without photos has a blank marker".
  it("has no cover when its stops have no photos", () => {
    const contents = { ...beijing([palace]), photos: beijing([]).photos.filter((p) => !["h1", "h2", "c1"].includes(p.id)) };
    expect(markOf(contents, "fc").cover).toBeUndefined();
  });

  // "A place with any log that is not a stop of the group ... keeps its own marker ... The group's
  // marker stands only for places whose logs are all its stops".
  it("leaves out a place also visited outside the group, which keeps its own marker", () => {
    const contents = beijing([palace], { logs: [log("again", at(10, 0, 6), "pt-a")] });
    const mark = markOf(contents, "fc");
    expect(sorted(mark.placeIds)).toEqual(sorted(["pt-b", "pt-c", "pt-d"]));
    expect(sorted(mark.stopPlaceIds)).toEqual(sorted(["pt-a", "pt-b", "pt-c", "pt-d"]));
    // The middle is that of the places it stands for only.
    expect(mark.middle?.lat).toBeCloseTo((39.915 + 39.919) / 2, 9);
    expect(mark.middle?.lng).toBeCloseTo((116.396 + 116.399) / 2, 9);
  });

  // "a stop of another group included".
  it("leaves out a place that is also a stop of another group, for both groups", () => {
    const contents = beijing([group("fc", "Forbidden City", "a", "c"), group("north", "North side", "d", "park")], {
      logs: [log("back", at(16), "pt-a")],
    });
    // back (16:00, at pt-a) is no stop of either group; hall is moved to pt-d, where d, a stop of
    // the other group, is.
    const shared = { ...contents, logs: contents.logs.map((l) => (l.id === "hall" ? { ...l, placeId: P("pt-d") } : l)) };
    const fc = markOf(shared, "fc");
    const north = markOf(shared, "north");
    expect(sorted(fc.placeIds)).toEqual(["pt-c"]);
    expect(sorted(fc.stopPlaceIds)).toEqual(sorted(["pt-a", "pt-c", "pt-d"]));
    expect(sorted(north.placeIds)).toEqual(["park"]);
    expect(sorted(north.stopPlaceIds)).toEqual(sorted(["park", "pt-d"]));
  });

  // "a group with no such place has no marker of its own, and shows its outline when zoomed in".
  it("keeps a group whose places are all shared, with no place of its own and no middle", () => {
    const contents = beijing([group("ev", "Evening walk", "park", "heaven")], {
      logs: [log("lunch", at(14), "park"), log("again", at(11, 0, 6), "heaven")],
    });
    // Its span runs from the park (15:00) to the Temple of Heaven (09:00 the next day): lunch
    // (14:00) and again (11:00 the next day) lie outside it, so both places are shared.
    const mark = markOf(contents, "ev");
    expect(mark.placeIds).toEqual([]);
    expect(sorted(mark.stopPlaceIds)).toEqual(sorted(["heaven", "park"]));
    expect(mark.middle).toBeUndefined();
  });

  // "a group none of whose stops has a place has no marker and no outline".
  it("draws nothing for a group none of whose stops has a place", () => {
    const contents = beijing([group("snacks", "Snacks", "s1", "s2")], { logs: [log("s1", at(13)), log("s2", at(13, 30))] });
    expect(marksOf(contents).map((m) => m.group.id)).toEqual([]);
  });

  // "one whose stops are all at one place shows as one marker in that place's".
  it("puts a group whose stops are all at one place at that place", () => {
    const contents = beijing([group("jp", "Jingshan Park walk", "park", "p2")], { logs: [log("p2", at(15, 30), "park")] });
    const mark = markOf(contents, "jp");
    expect(mark.placeIds).toEqual(["park"]);
    expect(mark.stopPlaceIds).toEqual(["park"]);
    expect(mark.middle?.lat).toBeCloseTo(park.lat, 9);
    expect(mark.middle?.lng).toBeCloseTo(park.lng, 9);
  });

  // "taken across the date line as the map fits places".
  it("takes its middle across the date line", () => {
    const west = place("west", -17.0, 179.9);
    const east = place("east", -17.2, -179.9);
    const contents = beijing([group("dl", "Date line", "w", "e")], {
      places: [west, east],
      logs: [log("w", at(9, 0, 7), "west"), log("e", at(10, 0, 7), "east")],
    });
    const mark = markOf(contents, "dl");
    expect(mark.middle?.lat).toBeCloseTo(-17.1, 9);
    // Halfway along the short way round: on the date line, not at the 0° meridian.
    expect(Math.abs(mark.middle?.lng ?? 0)).toBeCloseTo(180, 9);
  });

  // "Groups with the same name ... are separate groups on the map too."
  it("keeps groups with the same name apart, each with its own places", () => {
    const contents = beijing([group("fc1", "Forbidden City", "a", "hall"), group("fc2", "Forbidden City", "c", "d")]);
    const marks = marksOf(contents);
    expect(marks.map((m) => m.group.id)).toEqual(["fc1", "fc2"]);
    expect(sorted(marks[0]?.placeIds ?? [])).toEqual(sorted(["pt-a", "pt-b"]));
    expect(sorted(marks[1]?.placeIds ?? [])).toEqual(sorted(["pt-c", "pt-d"]));
    expect(marks.map((m) => m.stops)).toEqual([2, 3]);
  });

  it("gives no mark when the trip has no groups", () => {
    expect(marksOf(beijing([]))).toEqual([]);
  });

  // Every group's places, whatever the trip: a place is hidden in a group's marker exactly when
  // every log at it is a stop of that group, so a place is hidden in one marker at most.
  it("hides a place in a group's marker exactly when all its logs are that group's stops", () => {
    const placeIds = ["p0", "p1", "p2", "p3"];
    const trip = fc.record({
      logs: fc.array(fc.option(fc.constantFrom(...placeIds), { nil: undefined }), { minLength: 2, maxLength: 12 }),
      cuts: fc.array(fc.nat(), { maxLength: 6 }),
    });
    fc.assert(
      fc.property(trip, ({ logs: placeOf, cuts }) => {
        const logs = placeOf.map((p, i) => log(`l${String(i)}`, at(8, i * 4), p));
        // Groups from disjoint runs: each pair of cut points makes one run of at least two logs.
        const points = [...new Set(cuts.map((c) => c % logs.length))].sort((x, y) => x - y);
        const groups: Group[] = [];
        for (let i = 0; i + 1 < points.length; i += 2) {
          const [from, to] = [points[i] ?? 0, points[i + 1] ?? 0];
          if (to > from) groups.push(group(`g${String(i)}`, "Same name", `l${String(from)}`, `l${String(to)}`));
        }
        const contents: TripContents = {
          trip: { id: tripId, name: "Random", homeZone: plus8 },
          places: placeIds.map((id, i) => place(id, 39.9 + i / 100, 116.4)),
          logs,
          photos: [],
          groups,
        };
        const shown = groupsWithStops(groups, logs);
        const marks = groupMarks(contents, shown);
        const hiddenIn = new Map<string, string>();
        for (const g of shown) {
          const mark = marks.find((m) => m.group.id === g.group.id);
          const stopPlaces = new Set(g.stops.flatMap((s) => (s.placeId ? [s.placeId] : [])));
          if (stopPlaces.size === 0) {
            expect(mark).toBeUndefined();
            continue;
          }
          if (!mark) throw new Error("a group with places has a mark");
          expect(sorted(mark.stopPlaceIds)).toEqual(sorted([...stopPlaces]));
          expect(mark.stops).toBe(g.stops.length);
          const stopIds = new Set<string>(g.stops.map((s) => s.id));
          for (const p of stopPlaces) {
            const allStops = logs.filter((l) => l.placeId === p).every((l) => stopIds.has(l.id));
            expect(mark.placeIds.includes(p)).toBe(allStops);
            if (allStops) {
              expect(hiddenIn.has(p)).toBe(false);
              hiddenIn.set(p, g.group.id);
            }
          }
          expect(mark.middle === undefined).toBe(mark.placeIds.length === 0);
        }
      }),
    );
  });
});

// ---- The route

const seg = (from: string, to: string, logId: string, day = 1): RouteSegment => ({ from: P(from), to: P(to), logId: logId as LogId, day });
const end = (e: RouteEnd) => (e.kind === "group" ? `[${e.id}]` : e.id);
/** Each line as "from>to@log,log/day". */
const view = (segments: readonly GroupRouteSegment[]) => segments.map((s) => `${end(s.from)}>${end(s.to)}@${s.logIds.join(",")}/${String(s.day)}`);
const hidden = (entries: Record<string, string>) => new Map(Object.entries(entries).map(([p, g]) => [P(p), G(g)]));

describe("routeThroughGroups", () => {
  // "the places it stands for count as one point at the marker, so the line comes in to it and
  // goes out once, and lines between those places are not drawn".
  it("comes in to the group's point once and goes out once, drawing no line between its places", () => {
    const route = [seg("gate", "a", "a"), seg("a", "b", "hall"), seg("b", "c", "c"), seg("c", "d", "d"), seg("d", "park", "park")];
    const lines = routeThroughGroups(route, hidden({ a: "fc", b: "fc", c: "fc", d: "fc" }));
    expect(lines.map((s) => `${end(s.from)}>${end(s.to)}`)).toEqual(["gate>[fc]", "[fc]>park"]);
  });

  // "the line leading to it is highlighted, whichever of its stops is current".
  it("highlights the line in whichever of the group's stops is current, and not the line out", () => {
    const route = [seg("gate", "a", "a"), seg("a", "b", "hall"), seg("b", "c", "c"), seg("c", "d", "d"), seg("d", "park", "park")];
    const [lineIn, lineOut] = routeThroughGroups(route, hidden({ a: "fc", b: "fc", c: "fc", d: "fc" }));
    expect(sorted(lineIn?.logIds ?? [])).toEqual(sorted(["a", "hall", "c", "d"]));
    // "The segment leading to the current log is highlighted": the line out leads to the park.
    expect(lineOut?.logIds).toEqual(["park"]);
  });

  it("keeps each line's day for its color", () => {
    const route = [seg("gate", "a", "a", 1), seg("a", "b", "b", 1), seg("b", "heaven", "heaven", 2)];
    expect(view(routeThroughGroups(route, hidden({ a: "fc", b: "fc" })))).toEqual(["gate>[fc]@a,b/1", "[fc]>heaven@heaven/2"]);
  });

  // "a line to a place that keeps its own marker (below) is drawn to that marker as usual", and
  // "A stop at a place that keeps its own marker ... the line runs to it".
  it("draws lines to a shared place's own marker, each leading to its own stop", () => {
    const route = [seg("gate", "a", "s1"), seg("a", "shared", "s2"), seg("shared", "b", "s3"), seg("b", "park", "park")];
    const lines = routeThroughGroups(route, hidden({ a: "fc", b: "fc" }));
    expect(view(lines)).toEqual(["gate>[fc]@s1/1", "[fc]>shared@s2/1", "shared>[fc]@s3/1", "[fc]>park@park/1"]);
  });

  // "Only lines that meet the group's point are merged where they repeat".
  it("draws a line repeated to the group's point once, leading to every log it led to", () => {
    const route = [seg("x", "a", "s1"), seg("a", "x", "x2"), seg("x", "b", "s3"), seg("b", "y", "y")];
    const lines = routeThroughGroups(route, hidden({ a: "fc", b: "fc" }));
    expect(lines.map((s) => `${end(s.from)}>${end(s.to)}`)).toEqual(["x>[fc]", "[fc]>x", "[fc]>y"]);
    expect(sorted(lines[0]?.logIds ?? [])).toEqual(sorted(["s1", "s3"]));
    expect(lines[1]?.logIds).toEqual(["x2"]);
  });

  // "other repeated lines stay, each in its day's color".
  it("leaves repeated lines that do not meet a group as they are", () => {
    const route = [seg("p", "q", "q1", 1), seg("q", "p", "p2", 1), seg("p", "q", "q3", 2), seg("q", "a", "a", 2)];
    expect(view(routeThroughGroups(route, hidden({ a: "fc" })))).toEqual(["p>q@q1/1", "q>p@p2/1", "p>q@q3/2", "q>[fc]@a/2"]);
  });

  // "Groups with the same name ... are separate groups on the map too."
  it("keeps two groups apart, drawing the line between their points", () => {
    const route = [seg("x", "a", "a"), seg("a", "b", "b"), seg("b", "c", "c"), seg("c", "d", "d"), seg("d", "y", "y")];
    const lines = routeThroughGroups(route, hidden({ a: "fc1", b: "fc1", c: "fc2", d: "fc2" }));
    expect(view(lines)).toEqual(["x>[fc1]@a,b/1", "[fc1]>[fc2]@c,d/1", "[fc2]>y@y/1"]);
  });

  // Zoomed in, nothing shows as one: "the stops' own markers show with the route between them".
  it("leaves the route as it is when no group shows as one", () => {
    const route = [seg("gate", "a", "a"), seg("a", "b", "hall"), seg("b", "a", "back"), seg("a", "a", "again")];
    expect(view(routeThroughGroups(route, new Map()))).toEqual(["gate>a@a/1", "a>b@hall/1", "b>a@back/1", "a>a@again/1"]);
  });

  it("draws nothing for no route", () => {
    expect(routeThroughGroups([], hidden({ a: "fc" }))).toEqual([]);
  });

  // Over every route and every choice of hidden places: no line ends at a hidden place, no line
  // runs from a group's point to itself, no line meeting a group's point is drawn twice, every
  // line not meeting a hidden place is kept as it was and in order, no log is led to by two lines,
  // and a line that came into a group still leads to its log.
  it("simplifies any route through any groups by the same rules", () => {
    const placeIds = ["p0", "p1", "p2", "p3", "p4", "p5"];
    const input = fc.record({
      path: fc.array(fc.constantFrom(...placeIds), { minLength: 0, maxLength: 16 }),
      groupOf: fc.array(fc.constantFrom<string | undefined>(undefined, "g1", "g2"), { minLength: placeIds.length, maxLength: placeIds.length }),
    });
    fc.assert(
      fc.property(input, ({ path, groupOf: assign }) => {
        const route = path.slice(1).map((to, i) => seg(path[i] ?? "", to, `l${String(i + 1)}`, 1 + Math.floor(i / 5)));
        const collapsed = new Map(placeIds.flatMap((p, i) => {
          const g = assign[i];
          return g ? [[P(p), G(g)] as const] : [];
        }));
        const lines = routeThroughGroups(route, collapsed);

        const isHidden = (e: RouteEnd) => e.kind === "place" && collapsed.has(e.id);
        const key = (s: GroupRouteSegment) => `${end(s.from)}>${end(s.to)}`;
        for (const s of lines) {
          expect(isHidden(s.from) || isHidden(s.to)).toBe(false);
          if (s.from.kind === "group" && s.to.kind === "group") expect(s.from.id).not.toBe(s.to.id);
        }
        const meeting = lines.filter((s) => s.from.kind === "group" || s.to.kind === "group").map(key);
        expect(new Set(meeting).size).toBe(meeting.length);

        const untouched = route.filter((s) => !collapsed.has(s.from) && !collapsed.has(s.to));
        const plain = lines.filter((s) => s.from.kind === "place" && s.to.kind === "place");
        expect(view(plain)).toEqual(untouched.map((s) => `${s.from}>${s.to}@${s.logId}/${String(s.day)}`));

        const led = lines.flatMap((s) => s.logIds);
        expect(new Set(led).size).toBe(led.length);

        for (const s of route) {
          const into = collapsed.get(s.to);
          if (into === undefined || collapsed.get(s.from) === into) continue;
          const carrying = lines.find((line) => line.logIds.includes(s.logId));
          expect(carrying?.to).toEqual({ kind: "group", id: into });
        }
      }),
    );
  });

  // routeThroughGroups takes routeSegments' lines as they are.
  it("takes the route of a trip's timeline", () => {
    const contents = beijing([palace]);
    const route = routeSegments(timeline(contents.logs));
    const lines = routeThroughGroups(route, hidden({ "pt-a": "fc", "pt-b": "fc", "pt-c": "fc", "pt-d": "fc" }));
    expect(lines.map((s) => `${end(s.from)}>${end(s.to)}`)).toEqual(["gate>[fc]", "[fc]>park", "park>heaven"]);
  });
});

// ---- The outline

const pt = (x: number, y: number): ScreenPoint => ({ x, y });
const cross = (o: ScreenPoint, a: ScreenPoint, b: ScreenPoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const same = (a: ScreenPoint, b: ScreenPoint) => a.x === b.x && a.y === b.y;
const asSet = (points: readonly ScreenPoint[]) => points.map((p) => `${String(p.x)},${String(p.y)}`).sort();

/** Whether `p` lies inside the convex polygon `corners`, or on its edge. */
function contains(corners: readonly ScreenPoint[], p: ScreenPoint): boolean {
  if (corners.length === 1) return same(corners[0] ?? pt(NaN, NaN), p);
  if (corners.length === 2) {
    const [a, b] = corners as [ScreenPoint, ScreenPoint];
    return cross(a, b, p) === 0 && Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
  }
  const signs = corners.map((a, i) => Math.sign(cross(a, corners[(i + 1) % corners.length] ?? a, p)));
  return signs.every((s) => s >= 0) || signs.every((s) => s <= 0);
}

describe("hull", () => {
  // "the smallest shape that wraps the places of its stops".
  it("wraps the places in the fewest corners, leaving inner places inside", () => {
    const corners = hull([pt(0, 0), pt(10, 0), pt(5, 3), pt(10, 10), pt(0, 10), pt(4, 6)]);
    expect(asSet(corners)).toEqual(asSet([pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]));
  });

  it("goes round in order, not across", () => {
    const corners = hull([pt(10, 10), pt(0, 0), pt(10, 0), pt(0, 10)]);
    const turns = corners.map((a, i) => Math.sign(cross(a, corners[(i + 1) % 4] ?? a, corners[(i + 2) % 4] ?? a)));
    expect(new Set(turns).size).toBe(1);
  });

  // "Two stops at one place make a round outline": one point, which the screens pad into a circle.
  it("is the place itself for stops all at one place", () => {
    expect(hull([pt(3, 4)])).toEqual([pt(3, 4)]);
    expect(hull([pt(3, 4), pt(3, 4), pt(3, 4)])).toEqual([pt(3, 4)]);
  });

  it("is the two ends for places in a line", () => {
    expect(asSet(hull([pt(0, 0), pt(2, 2), pt(1, 1), pt(3, 3)]))).toEqual(asSet([pt(0, 0), pt(3, 3)]));
    expect(asSet(hull([pt(5, 0), pt(5, 9), pt(5, 4)]))).toEqual(asSet([pt(5, 0), pt(5, 9)]));
  });

  it("is nothing for no places", () => {
    expect(hull([])).toEqual([]);
  });

  it("wraps every place, with corners only at places, each once, and no straight corner", () => {
    const point = fc.record({ x: fc.integer({ min: -50, max: 50 }), y: fc.integer({ min: -50, max: 50 }) });
    fc.assert(
      fc.property(fc.array(point, { minLength: 1, maxLength: 30 }), (points) => {
        const corners = hull(points);
        expect(corners.length).toBeGreaterThan(0);
        for (const c of corners) expect(points.some((p) => same(p, c))).toBe(true);
        expect(new Set(asSet(corners)).size).toBe(corners.length);
        for (const p of points) expect(contains(corners, p)).toBe(true);
        if (corners.length >= 3) {
          const turns = corners.map((a, i) => Math.sign(cross(a, corners[(i + 1) % corners.length] ?? a, corners[(i + 2) % corners.length] ?? a)));
          expect(turns.every((t) => t === turns[0] && t !== 0)).toBe(true);
        }
      }),
    );
  });
});

// ---- When a group shows as one

describe("showsAsOne", () => {
  const marker = 36;

  // "while the places of its stops would fit within about three markers' width on screen".
  it("shows as one while its places fit within three markers' width", () => {
    expect(showsAsOne([pt(100, 100), pt(100 + 2 * marker, 100 + marker)], marker, 14)).toBe(true);
    expect(showsAsOne([pt(100, 100), pt(100 + 4 * marker, 100)], marker, 14)).toBe(false);
  });

  it("counts the places' height on screen as well as their width", () => {
    expect(showsAsOne([pt(100, 100), pt(110, 100 + 4 * marker)], marker, 14)).toBe(false);
  });

  // "and the map is zoomed out further than street level".
  it("never shows as one at street level or closer, even for one place", () => {
    expect(showsAsOne([pt(50, 50)], marker, STREET_ZOOM - 0.1)).toBe(true);
    expect(showsAsOne([pt(50, 50)], marker, STREET_ZOOM)).toBe(false);
    expect(showsAsOne([pt(50, 50), pt(60, 55)], marker, STREET_ZOOM + 2)).toBe(false);
  });

  it("puts street level at zoom 17", () => {
    expect(STREET_ZOOM).toBe(17);
  });

  // "a group none of whose stops has a place has no marker".
  it("does not show as one without places", () => {
    expect(showsAsOne([], marker, 10)).toBe(false);
  });

  it("depends on how far apart the places are, not where they are, and zooming out never splits it", () => {
    const point = fc.record({ x: fc.double({ min: -500, max: 500, noNaN: true }), y: fc.double({ min: -500, max: 500, noNaN: true }) });
    fc.assert(
      fc.property(
        fc.array(point, { minLength: 1, maxLength: 8 }),
        fc.record({ dx: fc.integer({ min: -1000, max: 1000 }), dy: fc.integer({ min: -1000, max: 1000 }) }),
        fc.double({ min: 0, max: STREET_ZOOM - 1, noNaN: true }),
        (points, shift, zoom) => {
          const one = showsAsOne(points, marker, zoom);
          expect(showsAsOne(points.map((p) => pt(p.x + shift.dx, p.y + shift.dy)), marker, zoom)).toBe(one);
          // One zoom step out halves every distance on screen.
          if (one) expect(showsAsOne(points.map((p) => pt(p.x / 2, p.y / 2)), marker, zoom - 1)).toBe(true);
        },
      ),
    );
  });
});
