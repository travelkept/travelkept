import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  collageCounts,
  defaultLayout,
  defaultShareOptions,
  knownCities,
  layoutFits,
  layoutPhotos,
  placesToLookUpCity,
  routeStops,
  selectAllToShare,
  shareImageModel,
  stopRuns,
  toggleShareLog,
  toggleSharePhoto,
  noSelection,
  unknownCityCount,
  validCity,
  type GroupId,
  type KnownCities,
  type Log,
  type LogId,
  type PhotoId,
  type Place,
  type PlaceId,
  type ShareImageModel,
  type ShareLayoutKind,
  type ShareOptions,
  type SharePhoto,
  type ShareSelection,
  type ShareTrip,
  type TripId,
  type Zone,
} from "./index";

// Step 2 of sharing a trip as an image, "Layout" (spec/features/sharing.md, written in this change
// from the PR 6 plan, revisions 2 to 5): A Postcard (one photo, place and date over it), D Trip
// route (title, dates, numbered route map, stop list, 4 photos; needs logs in 2 different cities,
// or two places 10 km apart while any city is unknown), C Collage (4, 6 or 9 photos, optional
// caption; needs 4). A layout that doesn't fit gives its reason. The defaults, the stops of D, which
// photos fill each layout, and every text on the image come from here; the screen only paints them.
// The image never shows coordinates, a log's description or an email (sharing.md, "Privacy").
//
// Signatures, exported from src/domain/index.ts (ShareTrip, SharePhoto, ShareSelection as in
// share-selection.test.ts):
//
//   // Place gains `city?: { name: string; lat: number; lng: number }`: the city looked up for the
//   // point it holds. It is valid only while that point is the place's own.
//   function validCity(place: Place): string | undefined
//   type KnownCities = ReadonlyMap<PlaceId, string>
//   function knownCities(places: readonly Place[]): Map<PlaceId, string>        // every valid city
//   // The ticked logs' places with a point and no known city, each once, in time order.
//   function placesToLookUpCity(trip, selection, known: KnownCities): Place[]
//   // How many of the ticked logs' places with a point have no known city ("City not known for N places").
//   function unknownCityCount(trip, selection, known: KnownCities): number
//
//   type ShareLayoutKind = "postcard" | "route" | "collage"
//   type LayoutFit = { fits: true }
//     | { fits: false; why: "photos"; need: number; have: number }   // A needs 1, C needs 4
//     | { fits: false; why: "cities" }                               // D
//   function layoutFits(trip, selection, known): Record<ShareLayoutKind, LayoutFit>
//   function defaultLayout(trip, selection, known): ShareLayoutKind | undefined   // undefined: none fits
//   function collageCounts(trip, selection): (4 | 6 | 9)[]                         // those within what is ticked
//
//   type PlaceMode = "city" | "exact" | "hidden"
//   interface RouteStop { number: number; logIds: LogId[]; placeId?: PlaceId; point?: { lat: number; lng: number }; label?: string; date: LocalDate }
//   function routeStops(trip, selection, mode: PlaceMode, known): RouteStop[]
//   interface StopRun { from: number; to: number; label?: string }   // what the stop list and the map label
//   function stopRuns(stops: readonly RouteStop[], mode: PlaceMode): StopRun[]
//   function layoutPhotos(trip, selection, layout: ShareLayoutKind, collageCount: 4 | 6 | 9): PhotoId[]
//
//   interface ShareOptions {
//     aspect: "1:1" | "4:5" | "9:16"; place: PlaceMode; time: boolean; title: boolean; map: boolean;
//     mark: boolean; theme: "light" | "dark"; collageCount: 4 | 6 | 9; caption: string;
//   }
//   const defaultShareOptions: ShareOptions
//   interface ShareBox { x: number; y: number; width: number; height: number }
//   interface ShareImageModel {
//     width: number; height: number; theme: "light" | "dark";
//     // Every text drawn on the image, the map's labels included.
//     texts: { role: "title" | "dates" | "place" | "date" | "time" | "stop" | "map-label" | "caption" | "mark"; text: string; box: ShareBox }[];
//     photos: { id: PhotoId; box: ShareBox }[];
//     map?: { box: ShareBox; dots: { number: number; x: number; y: number }[] };   // D only, when the map option is on
//   }
//   function shareImageModel(trip, selection, layout: ShareLayoutKind, options: ShareOptions, known: KnownCities): ShareImageModel

const tripId = "trip-1" as TripId;
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };

const place = (id: string, lat: number, lng: number, name?: string): Place => ({ id: id as PlaceId, tripId, lat, lng, source: "search", ...(name ? { name } : {}) });
const station = place("station", 34.9858, 135.7588, "Kyoto Station");
const inari = place("inari", 34.9671, 135.7727, "Fushimi Inari"); // 2.4 km from the station
const castle = place("castle", 34.6873, 135.5262, "Osaka Castle"); // about 40 km from it
const unnamed = place("unnamed", 34.99, 135.76); // a point nothing named

const log = (id: string, utc: number, extra: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: { instant: utc, zone: tokyo, zoneSource: "metadata" }, createdAt: utc, ...extra });
const photo = (id: string, logId: string, utc: number, onDevice = true): SharePhoto => ({ id: id as PhotoId, logId: logId as LogId, time: { instant: utc, zone: tokyo, zoneSource: "metadata" }, onDevice });
const min = 60_000;

// Thu 22 Oct 08:30 in Kyoto is still 21 Oct in UTC: dates are read in each log's own zone.
const t1 = Date.UTC(2026, 9, 21, 23, 30);
const t2 = Date.UTC(2026, 9, 22, 1, 0); // 22 Oct 10:00
const t3 = Date.UTC(2026, 9, 22, 2, 0); // 22 Oct 11:00
const t4 = Date.UTC(2026, 9, 23, 3, 0); // 23 Oct 12:00
const t5 = Date.UTC(2026, 9, 23, 8, 0); // 23 Oct 17:00
const t6 = Date.UTC(2026, 9, 23, 10, 0); // 23 Oct 19:00
const t7 = Date.UTC(2026, 9, 23, 12, 0); // 23 Oct 21:00
const t8 = Date.UTC(2026, 9, 23, 13, 0); // 23 Oct 22:00

const trip: ShareTrip = {
  name: "Japan",
  places: [station, inari, castle, unnamed],
  logs: [
    log("l1", t1, { placeId: station.id }),
    log("l2", t2, { placeId: inari.id }),
    log("l3", t3, { placeId: inari.id }), // the same place as l2, next: the same stop
    log("l4", t4, { placeId: castle.id, title: "Castle picnic" }),
    log("l5", t5, { placeId: unnamed.id, description: "Hotel room 1234, door code 9876" }),
    log("l6", t6, { toFind: { name: "Ramen stall" } }),
    log("l7", t7, { placeId: station.id }),
    log("l8", t8), // a note: no place, no photos
  ],
  photos: [
    photo("s1", "l1", t1),
    photo("s2", "l1", t1 + min),
    photo("i1", "l2", t2),
    photo("i2", "l2", t2 + min),
    photo("i3", "l2", t2 + 2 * min),
    photo("i4", "l3", t3),
    photo("c1", "l4", t4),
    photo("c2", "l4", t4 + min),
    photo("cx", "l4", t4 - min, false), // no copy on this device: never on the image
    photo("u1", "l5", t5),
    photo("r1", "l6", t6),
    photo("s3", "l7", t7),
  ],
};

const kyotoOsaka: KnownCities = new Map([
  [station.id, "Kyoto"],
  [inari.id, "Kyoto"],
  [castle.id, "Osaka"],
  [unnamed.id, "Kyoto"],
]);
const none: KnownCities = new Map();

/** The logs ticked by tapping each, with their photos that are here. */
const pick = (...ids: string[]): ShareSelection => ids.reduce((s, id) => toggleShareLog(trip, s, id as LogId), noSelection);
const options = (extra: Partial<ShareOptions> = {}): ShareOptions => ({ ...defaultShareOptions, ...extra });
const textsOf = (m: ShareImageModel) => m.texts.map((t) => t.text);
const ofRole = (m: ShareImageModel, role: string) => m.texts.filter((t) => t.role === role).map((t) => t.text);

describe("a place's city", () => {
  it("is valid while it was looked up for the place's own point", () => {
    expect(validCity({ ...station, city: { name: "Kyoto", lat: station.lat, lng: station.lng } })).toBe("Kyoto");
  });

  it("is not valid once the place has moved, so it is looked up again", () => {
    expect(validCity({ ...station, lat: station.lat + 0.01, city: { name: "Kyoto", lat: station.lat, lng: station.lng } })).toBeUndefined();
    expect(validCity({ ...station, lng: station.lng - 0.01, city: { name: "Kyoto", lat: station.lat, lng: station.lng } })).toBeUndefined();
  });

  it("is unknown for a place never looked up", () => {
    expect(validCity(station)).toBeUndefined();
  });

  it("gathers every valid city of a trip's places, and no stale one", () => {
    const places = [
      { ...station, city: { name: "Kyoto", lat: station.lat, lng: station.lng } },
      { ...castle, city: { name: "Kyoto", lat: 0, lng: 0 } },
      inari,
    ];
    expect([...knownCities(places)]).toEqual([[station.id, "Kyoto"]]);
  });

  // Revision 4: lookups run only for places of ticked logs.
  it("is looked up only for the ticked logs' places that have a point and no known city, each once", () => {
    const asked = placesToLookUpCity(trip, pick("l2", "l3", "l4", "l6", "l8"), new Map([[castle.id, "Osaka"]]));
    expect(asked.map((p) => p.id)).toEqual([inari.id]);
    expect(placesToLookUpCity(trip, pick("l1", "l4"), none).map((p) => p.id)).toEqual([station.id, castle.id]);
    expect(placesToLookUpCity(trip, noSelection, none)).toEqual([]);
  });

  it("counts the ticked places whose city is not known, each place once", () => {
    expect(unknownCityCount(trip, pick("l2", "l3", "l4"), none)).toBe(2);
    expect(unknownCityCount(trip, pick("l2", "l3", "l4"), new Map([[inari.id, "Kyoto"]]))).toBe(1);
    expect(unknownCityCount(trip, pick("l1", "l4"), kyotoOsaka)).toBe(0);
    // A log with no point has no city to know.
    expect(unknownCityCount(trip, pick("l6", "l8"), none)).toBe(0);
  });
});

describe("which layouts fit", () => {
  it("fits a postcard with one photo ticked, and says a photo is needed without one", () => {
    expect(layoutFits(trip, pick("l7"), kyotoOsaka).postcard).toEqual({ fits: true });
    expect(layoutFits(trip, pick("l8"), kyotoOsaka).postcard).toEqual({ fits: false, why: "photos", need: 1, have: 0 });
  });

  it("fits a collage with 4 photos ticked, and says how many are needed with fewer", () => {
    expect(layoutFits(trip, pick("l1", "l7"), kyotoOsaka).collage).toEqual({ fits: false, why: "photos", need: 4, have: 3 });
    expect(layoutFits(trip, pick("l1", "l3", "l7", "l4"), kyotoOsaka).collage).toEqual({ fits: true });
  });

  // Revision 3, C: photos with no copy here don't count toward a layout's need.
  it("counts no photo that is not on this device toward a collage's four", () => {
    // l4 has c1, c2 here and cx elsewhere: with l1's two, four here.
    expect(layoutFits(trip, pick("l4", "l1"), kyotoOsaka).collage).toEqual({ fits: true });
    expect(layoutFits(trip, pick("l4", "l7"), kyotoOsaka).collage).toEqual({ fits: false, why: "photos", need: 4, have: 3 });
  });

  it("fits a trip route over logs in two different known cities", () => {
    expect(layoutFits(trip, pick("l1", "l4"), kyotoOsaka).route).toEqual({ fits: true });
  });

  it("does not fit a trip route over logs all in one known city, however far apart", () => {
    expect(layoutFits(trip, pick("l1", "l2", "l7"), kyotoOsaka).route).toEqual({ fits: false, why: "cities" });
    // 40 km apart, but both known to be in Kyoto: the known cities decide.
    const sameCity = new Map([[station.id, "Kyoto"], [castle.id, "Kyoto"]]);
    expect(layoutFits(trip, pick("l1", "l4"), sameCity).route).toEqual({ fits: false, why: "cities" });
  });

  // Revision 2, item 6 (PM-approved fallback): with any ticked place's city unknown, two places at
  // least 10 km apart, so D works offline.
  it("fits a trip route over two places 10 km apart or more while a city is unknown", () => {
    expect(layoutFits(trip, pick("l1", "l4"), none).route).toEqual({ fits: true });
    expect(layoutFits(trip, pick("l1", "l4"), new Map([[station.id, "Kyoto"]])).route).toEqual({ fits: true });
  });

  it("does not fit a trip route over places all within 10 km while a city is unknown", () => {
    expect(layoutFits(trip, pick("l1", "l2"), none).route).toEqual({ fits: false, why: "cities" });
    expect(layoutFits(trip, pick("l1", "l2", "l5"), new Map([[station.id, "Kyoto"]])).route).toEqual({ fits: false, why: "cities" });
  });

  it("does not count a log with no point toward a trip route's two cities", () => {
    expect(layoutFits(trip, pick("l1", "l6", "l8"), kyotoOsaka).route).toEqual({ fits: false, why: "cities" });
  });

  it("fits nothing with nothing ticked", () => {
    const fits = layoutFits(trip, noSelection, kyotoOsaka);
    expect([fits.postcard.fits, fits.route.fits, fits.collage.fits]).toEqual([false, false, false]);
  });
});

describe("the layout chosen at first", () => {
  it("is a postcard for one log", () => {
    expect(defaultLayout(trip, pick("l2"), kyotoOsaka)).toBe("postcard");
  });

  it("is a postcard for one log even with photos enough for a collage", () => {
    const many: ShareTrip = { ...trip, logs: [log("x", t1, { placeId: station.id })], photos: Array.from({ length: 6 }, (_, i) => photo(`x${String(i)}`, "x", t1 + i * min)) };
    expect(defaultLayout(many, selectAllToShare(many), kyotoOsaka)).toBe("postcard");
  });

  it("is a trip route for two logs or more when it fits", () => {
    expect(defaultLayout(trip, pick("l1", "l4"), kyotoOsaka)).toBe("route");
  });

  it("is the first that fits, in the order postcard, route, collage, when a trip route does not", () => {
    expect(defaultLayout(trip, pick("l1", "l2", "l3", "l7"), kyotoOsaka)).toBe("postcard");
  });

  it("is none when no layout fits", () => {
    expect(defaultLayout(trip, pick("l8"), kyotoOsaka)).toBeUndefined();
    expect(defaultLayout(trip, noSelection, kyotoOsaka)).toBeUndefined();
  });

  // Revision 3, A: decided with the cities known when step 2 is entered.
  it("follows the cities known when it is decided", () => {
    expect(defaultLayout(trip, pick("l1", "l2"), none)).toBe("postcard");
    const farApartOneCity = new Map([[station.id, "Kyoto"], [castle.id, "Kyoto"]]);
    expect(defaultLayout(trip, pick("l1", "l4"), none)).toBe("route");
    expect(defaultLayout(trip, pick("l1", "l4"), farApartOneCity)).toBe("postcard");
  });
});

describe("how many photos a collage can hold", () => {
  const withPhotos = (n: number): ShareTrip => ({
    ...trip,
    logs: [log("x", t1)],
    photos: Array.from({ length: n }, (_, i) => photo(`x${String(i)}`, "x", t1 + i * min)),
  });
  it.each<[number, number[]]>([
    [3, []],
    [4, [4]],
    [5, [4]],
    [6, [4, 6]],
    [8, [4, 6]],
    [9, [4, 6, 9]],
    [12, [4, 6, 9]],
  ])("offers, with %i photos ticked, %j", (n, counts) => {
    const t = withPhotos(n);
    expect(collageCounts(t, selectAllToShare(t))).toEqual(counts);
  });
});

describe("the stops of a trip route", () => {
  const all = () => pick("l1", "l2", "l3", "l4", "l5", "l6", "l7");

  // Revision 4, item 2: consecutive ticked logs at the same place are one stop, in every place mode.
  it("makes consecutive logs at the same place one stop, numbered in time order", () => {
    const stops = routeStops(trip, all(), "city", kyotoOsaka);
    expect(stops.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(stops.map((s) => s.logIds)).toEqual([["l1"], ["l2", "l3"], ["l4"], ["l5"], ["l6"], ["l7"]]);
  });

  it("groups by place in every place mode, so a city never merges stops", () => {
    for (const mode of ["city", "exact", "hidden"] as const) expect(routeStops(trip, all(), mode, kyotoOsaka)).toHaveLength(6);
  });

  it("keeps a place visited again later a stop of its own", () => {
    const stops = routeStops(trip, all(), "exact", kyotoOsaka);
    expect(stops[0]?.placeId).toBe(station.id);
    expect(stops[5]?.placeId).toBe(station.id);
  });

  it("lists a log with no point, with no dot", () => {
    const stops = routeStops(trip, all(), "exact", kyotoOsaka);
    expect(stops[4]?.point).toBeUndefined();
    expect(stops[0]?.point).toEqual({ lat: station.lat, lng: station.lng });
  });

  it("labels each stop by its city in city mode", () => {
    expect(routeStops(trip, all(), "city", kyotoOsaka).map((s) => s.label)).toEqual(["Kyoto", "Kyoto", "Osaka", "Kyoto", undefined, "Kyoto"]);
  });

  it("leaves a stop whose city is not known with no label in city mode", () => {
    const known = new Map([[station.id, "Kyoto"]]);
    expect(routeStops(trip, pick("l1", "l4"), "city", known).map((s) => s.label)).toEqual(["Kyoto", undefined]);
  });

  // Revision 3, B: the log's own title, else its place's name, else its place to find's name.
  it("labels a stop in exact mode by its log's own title, its place's name or its place to find", () => {
    expect(routeStops(trip, all(), "exact", kyotoOsaka).map((s) => s.label)).toEqual(["Kyoto Station", "Fushimi Inari", "Castle picnic", undefined, "Ramen stall", "Kyoto Station"]);
  });

  it("leaves a stop at an unnamed place with no label, never its coordinates", () => {
    const [stop] = routeStops(trip, pick("l5"), "exact", kyotoOsaka);
    expect(stop?.label).toBeUndefined();
  });

  it("labels no stop in hidden mode", () => {
    expect(routeStops(trip, all(), "hidden", kyotoOsaka).every((s) => s.label === undefined)).toBe(true);
  });

  it("dates each stop by its first log's date read in its own zone", () => {
    expect(routeStops(trip, all(), "city", kyotoOsaka).map((s) => s.date)).toEqual(["2026-10-22", "2026-10-22", "2026-10-23", "2026-10-23", "2026-10-23", "2026-10-23"]);
  });
});

// Revision 5: in city mode, consecutive stops in the same known city share one label, on the map
// and in the stop list ("1–2 Kyoto · 3 Osaka"); display only, each stop keeps its dot and number.
describe("the labels of a trip route's stops", () => {
  const noNote = () => pick("l1", "l2", "l3", "l4", "l5", "l7");

  it("shares one label over consecutive stops in the same known city", () => {
    const stops = routeStops(trip, noNote(), "city", kyotoOsaka);
    expect(stopRuns(stops, "city")).toEqual([
      { from: 1, to: 2, label: "Kyoto" },
      { from: 3, to: 3, label: "Osaka" },
      { from: 4, to: 5, label: "Kyoto" },
    ]);
  });

  it("never runs stops whose city is unknown together", () => {
    // The station and Fushimi Inari unknown, Osaka known.
    const stops = routeStops(trip, pick("l1", "l2", "l4"), "city", new Map([[castle.id, "Osaka"]]));
    expect(stopRuns(stops, "city")).toEqual([
      { from: 1, to: 1 },
      { from: 2, to: 2 },
      { from: 3, to: 3, label: "Osaka" },
    ]);
  });

  it("keeps one entry per stop in exact and hidden modes", () => {
    const stops = routeStops(trip, noNote(), "exact", kyotoOsaka);
    expect(stopRuns(stops, "exact").map((r) => [r.from, r.to])).toEqual([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]);
    expect(stopRuns(routeStops(trip, noNote(), "hidden", kyotoOsaka), "hidden").every((r) => r.label === undefined && r.from === r.to)).toBe(true);
  });

  it("writes the stop list in city mode as runs, '1–2 Kyoto · 3 Osaka'", () => {
    const model = shareImageModel(trip, noNote(), "route", options({ place: "city" }), kyotoOsaka);
    expect(ofRole(model, "stop").join(" · ")).toBe("1–2 Kyoto · 3 Osaka · 4–5 Kyoto");
  });

  it("puts one map label next to each run, and keeps every stop's own dot and number", () => {
    const model = shareImageModel(trip, noNote(), "route", options({ place: "city", map: true }), kyotoOsaka);
    expect(ofRole(model, "map-label")).toEqual(["Kyoto", "Osaka", "Kyoto"]);
    expect(model.map?.dots.map((d) => d.number)).toEqual([1, 2, 3, 4, 5]);
  });

  it("never gives the same label to two consecutive entries, for any trip", () => {
    fc.assert(
      fc.property(shareCase, ({ trip: t, selection, known }) => {
        const runs = stopRuns(routeStops(t, selection, "city", known), "city");
        for (let i = 1; i < runs.length; i++) {
          const [a, b] = [runs[i - 1], runs[i]];
          if (a?.label !== undefined) expect(b?.label).not.toBe(a.label);
          // The runs cover the stops in order, with no gap.
          expect(b?.from).toBe((a?.to ?? 0) + 1);
        }
      }),
    );
  });
});

describe("which photos fill each layout", () => {
  it("fills a postcard with the first ticked photo in time order", () => {
    expect(layoutPhotos(trip, pick("l4", "l2"), "postcard", 4)).toEqual(["i1"]);
  });

  it("fills a collage with the first ticked photos in time order, as many as chosen", () => {
    expect(layoutPhotos(trip, pick("l1", "l2", "l4"), "collage", 6)).toEqual(["s1", "s2", "i1", "i2", "i3", "c1"]);
    expect(layoutPhotos(trip, pick("l1", "l2", "l4"), "collage", 4)).toEqual(["s1", "s2", "i1", "i2"]);
  });

  it("leaves out photos that are not on this device", () => {
    expect(layoutPhotos(trip, pick("l4"), "postcard", 4)).toEqual(["c1"]);
    expect(layoutPhotos(trip, pick("l4", "l1"), "collage", 4)).not.toContain("cx");
  });

  // Revision 2, item 7: the first ticked photo of each of the first 4 stops.
  it("fills a trip route with the first ticked photo of each of the first four stops", () => {
    expect([...layoutPhotos(trip, pick("l1", "l2", "l3", "l4", "l5", "l7"), "route", 4)].sort()).toEqual(["c1", "i1", "s1", "u1"]);
  });

  it("fills a trip route of fewer than four stops with the next ticked photos in time order", () => {
    expect([...layoutPhotos(trip, pick("l1", "l4"), "route", 4)].sort()).toEqual(["c1", "c2", "s1", "s2"]);
  });

  it("fills a trip route with what there is when fewer than four photos are ticked", () => {
    expect([...layoutPhotos(trip, pick("l7", "l4"), "route", 4)].sort()).toEqual(["c1", "c2", "s3"]);
  });
});

// sharing.md, "Step 2": "A cover the user chose wins where a layout picks one photo for a log or a
// group, as long as that photo is ticked (the user's decision, December 2026)".
describe("which photos fill each layout, with covers the user chose", () => {
  const covered = (covers: Record<string, string>, base: ShareTrip = trip): ShareTrip => ({
    ...base,
    logs: base.logs.map((l) => (l.id in covers ? { ...l, cover: covers[l.id] as PhotoId } : l)),
  });
  const pickIn = (t: ShareTrip, ...ids: string[]): ShareSelection => ids.reduce((s, id) => toggleShareLog(t, s, id as LogId), noSelection);

  // "The postcard shows the chosen cover of the first ticked log instead of the first ticked photo."
  it("fills a postcard with the first ticked log's chosen cover", () => {
    const t = covered({ l2: "i3" });
    expect(layoutPhotos(t, pickIn(t, "l4", "l2"), "postcard", 4)).toEqual(["i3"]);
  });

  it("fills a postcard with the first ticked photo when the first ticked log's chosen cover is not ticked", () => {
    const t = covered({ l2: "i3" });
    const unticked = toggleSharePhoto(t, pickIn(t, "l2", "l4"), "i3" as PhotoId);
    expect(layoutPhotos(t, unticked, "postcard", 4)).toEqual(["i1"]);
  });

  it("passes over a later ticked log's chosen cover for the postcard", () => {
    const t = covered({ l4: "c2" });
    expect(layoutPhotos(t, pickIn(t, "l2", "l4"), "postcard", 4)).toEqual(["i1"]);
  });

  // trip-format.md, "A cover is read from its photos": one naming a photo not in its log is ignored.
  it("ignores a chosen cover that names a photo of another log", () => {
    const t = covered({ l2: "c1" });
    expect(layoutPhotos(t, pickIn(t, "l2", "l4"), "postcard", 4)).toEqual(["i1"]);
  });

  // "When every ticked photo is in the stops of one group, the group's chosen cover comes before that."
  it("fills a postcard with a group's chosen cover when every ticked photo is in its stops", () => {
    const grouped = { ...covered({ l2: "i2" }), groups: [{ id: "g" as GroupId, tripId, name: "Fushimi Inari", logIds: ["l2", "l3"] as LogId[], cover: "i4" as PhotoId }] };
    expect(layoutPhotos(grouped, pickIn(grouped, "l2", "l3"), "postcard", 4)).toEqual(["i4"]);
    // A photo ticked outside the group: the first ticked log's chosen cover again.
    expect(layoutPhotos(grouped, pickIn(grouped, "l2", "l3", "l4"), "postcard", 4)).toEqual(["i2"]);
  });

  // "The trip route takes, for each of its first four stops, its first log's chosen cover instead
  // of its first ticked photo".
  it("fills a trip route with each stop's first log's chosen cover", () => {
    const t = covered({ l2: "i3", l3: "i4", l4: "c2" });
    expect([...layoutPhotos(t, pickIn(t, "l1", "l2", "l3", "l4", "l5", "l7"), "route", 4)].sort()).toEqual(["c2", "i3", "s1", "u1"]);
  });

  // "and fills with the next ticked photos, skipping one already used".
  it("fills a trip route of fewer than four stops with the next ticked photos, never one used twice", () => {
    const t = covered({ l2: "i3" });
    const photos = layoutPhotos(t, pickIn(t, "l1", "l2"), "route", 4);
    expect([...photos].sort()).toEqual(["i1", "i3", "s1", "s2"]);
    expect(new Set(photos).size).toBe(photos.length);
  });

  // "The collage is unchanged."
  it("fills a collage as before, whatever covers are chosen", () => {
    const t = covered({ l2: "i3", l4: "c2" });
    expect(layoutPhotos(t, pickIn(t, "l1", "l2", "l4"), "collage", 4)).toEqual(["s1", "s2", "i1", "i2"]);
  });
});

describe("the image's layout", () => {
  it.each<[ShareOptions["aspect"], number]>([
    ["1:1", 1],
    ["4:5", 5 / 4],
    ["9:16", 16 / 9],
  ])("is %s", (aspect, ratio) => {
    for (const layout of ["postcard", "route", "collage"] as const) {
      const model = shareImageModel(trip, pick("l1", "l2", "l4"), layout, options({ aspect }), kyotoOsaka);
      expect(model.height / model.width).toBeCloseTo(ratio, 2);
    }
  });

  it("starts with the place as its city, time, title, map and mark on, light", () => {
    expect(defaultShareOptions).toMatchObject({ place: "city", time: true, title: true, map: true, mark: true, theme: "light" });
  });

  it("shows a postcard's place as its city in city mode", () => {
    const model = shareImageModel(trip, pick("l1"), "postcard", options({ place: "city" }), kyotoOsaka);
    expect(textsOf(model)).toContain("Kyoto");
    expect(textsOf(model).join("\n")).not.toContain("Kyoto Station");
  });

  it("shows no place on a postcard whose city is not known in city mode", () => {
    const model = shareImageModel(trip, pick("l1"), "postcard", options({ place: "city" }), none);
    expect(ofRole(model, "place")).toEqual([]);
    expect(textsOf(model).join("\n")).not.toContain("Kyoto");
  });

  it("shows a postcard's place by its exact name in exact mode, or its log's own title", () => {
    expect(textsOf(shareImageModel(trip, pick("l1"), "postcard", options({ place: "exact" }), kyotoOsaka))).toContain("Kyoto Station");
    expect(textsOf(shareImageModel(trip, pick("l4"), "postcard", options({ place: "exact" }), kyotoOsaka))).toContain("Castle picnic");
  });

  it("shows no place for a log at an unnamed place in exact mode, never its coordinates", () => {
    const model = shareImageModel(trip, pick("l5"), "postcard", options({ place: "exact" }), kyotoOsaka);
    expect(ofRole(model, "place")).toEqual([]);
    expect(textsOf(model).join("\n")).not.toMatch(/\d[.,]\d/);
  });

  it("shows no place at all in hidden mode", () => {
    const model = shareImageModel(trip, pick("l1"), "postcard", options({ place: "hidden" }), kyotoOsaka);
    expect(textsOf(model).join("\n")).not.toMatch(/Kyoto/);
  });

  it("dates a postcard by its log's date read in the log's own zone", () => {
    const text = textsOf(shareImageModel(trip, pick("l1"), "postcard", options(), kyotoOsaka)).join("\n");
    expect(text).toContain("22 Oct");
    expect(text).not.toContain("21 Oct");
  });

  it("shows the time, in the log's own zone, when one log is shared and time is on", () => {
    expect(textsOf(shareImageModel(trip, pick("l1"), "postcard", options({ time: true }), kyotoOsaka)).join("\n")).toMatch(/\b0?8:30\b/);
  });

  it("shows no time when time is off", () => {
    expect(textsOf(shareImageModel(trip, pick("l1"), "postcard", options({ time: false }), kyotoOsaka)).join("\n")).not.toMatch(/\d:\d\d/);
  });

  it("shows no time when more than one log is shared, even with time on", () => {
    for (const layout of ["postcard", "route", "collage"] as const) {
      const model = shareImageModel(trip, pick("l1", "l2", "l4"), layout, options({ time: true }), kyotoOsaka);
      expect(textsOf(model).join("\n")).not.toMatch(/\d:\d\d/);
    }
  });

  it("shows the trip's title when title is on, and not when off", () => {
    expect(ofRole(shareImageModel(trip, pick("l1", "l4"), "route", options({ title: true }), kyotoOsaka), "title")).toEqual(["Japan"]);
    expect(textsOf(shareImageModel(trip, pick("l1", "l4"), "route", options({ title: false }), kyotoOsaka))).not.toContain("Japan");
  });

  it("draws a trip route's map with one numbered dot per stop with a point, when map is on", () => {
    const model = shareImageModel(trip, pick("l1", "l2", "l3", "l4", "l5", "l6", "l7"), "route", options({ map: true }), kyotoOsaka);
    expect(model.map?.dots.map((d) => d.number)).toEqual([1, 2, 3, 4, 6]);
  });

  it("draws no map when map is off, and none on a postcard or a collage", () => {
    expect(shareImageModel(trip, pick("l1", "l4"), "route", options({ map: false }), kyotoOsaka).map).toBeUndefined();
    expect(shareImageModel(trip, pick("l1", "l4"), "postcard", options({ map: true }), kyotoOsaka).map).toBeUndefined();
    expect(shareImageModel(trip, pick("l1", "l2", "l4"), "collage", options({ map: true }), kyotoOsaka).map).toBeUndefined();
  });

  it("lists stops as 'Stop 1 · 22 Oct' in hidden mode", () => {
    const model = shareImageModel(trip, pick("l1", "l4"), "route", options({ place: "hidden" }), kyotoOsaka);
    expect(ofRole(model, "stop")).toEqual(expect.arrayContaining(["Stop 1 · 22 Oct", "Stop 2 · 23 Oct"]));
    expect(textsOf(model).join("\n")).not.toMatch(/Kyoto|Osaka|Castle/);
  });

  it("labels the map in exact mode by each stop's label, and an unnamed place not at all", () => {
    const model = shareImageModel(trip, pick("l1", "l2", "l4", "l5"), "route", options({ place: "exact", map: true }), kyotoOsaka);
    expect(ofRole(model, "map-label")).toEqual(["Kyoto Station", "Fushimi Inari", "Castle picnic"]);
  });

  it("shows the TravelKept mark when on, and not when off", () => {
    expect(textsOf(shareImageModel(trip, pick("l1"), "postcard", options({ mark: true }), kyotoOsaka))).toContain("TravelKept");
    expect(textsOf(shareImageModel(trip, pick("l1"), "postcard", options({ mark: false }), kyotoOsaka))).not.toContain("TravelKept");
  });

  it("shows a collage's caption when one is written, and none when empty", () => {
    expect(ofRole(shareImageModel(trip, pick("l1", "l2"), "collage", options({ caption: "Autumn in Kansai" }), kyotoOsaka), "caption")).toEqual(["Autumn in Kansai"]);
    expect(ofRole(shareImageModel(trip, pick("l1", "l2"), "collage", options({ caption: "" }), kyotoOsaka), "caption")).toEqual([]);
  });

  it("holds one photo on a postcard, up to four on a trip route and the chosen count on a collage", () => {
    const s = pick("l1", "l2", "l3", "l4", "l5", "l7");
    expect(shareImageModel(trip, s, "postcard", options(), kyotoOsaka).photos).toHaveLength(1);
    expect(shareImageModel(trip, s, "route", options(), kyotoOsaka).photos).toHaveLength(4);
    expect(shareImageModel(trip, s, "collage", options({ collageCount: 9 }), kyotoOsaka).photos).toHaveLength(9);
    expect(shareImageModel(trip, s, "collage", options({ collageCount: 6 }), kyotoOsaka).photos.map((p) => p.id)).toEqual(layoutPhotos(trip, s, "collage", 6));
  });

  it("follows the theme chosen", () => {
    expect(shareImageModel(trip, pick("l1"), "postcard", options({ theme: "dark" }), kyotoOsaka).theme).toBe("dark");
  });

  it("never writes a log's description", () => {
    for (const layout of ["postcard", "route", "collage"] as const) {
      for (const place of ["city", "exact", "hidden"] as const) {
        const model = shareImageModel(trip, pick("l1", "l2", "l4", "l5"), layout, options({ place }), kyotoOsaka);
        expect(textsOf(model).join("\n")).not.toContain("door code");
      }
    }
  });
});

// Only the approved: the photos and, if written, the caption; the mark when on.
describe("a collage's texts", () => {
  it("are the caption and the mark alone, whatever the other options", () => {
    const model = shareImageModel(trip, pick("l1", "l4"), "collage", options({ place: "exact", time: true, title: true, caption: "Kansai" }), kyotoOsaka);
    expect(model.texts.map((t) => t.role)).toEqual(["caption", "mark"]);
    const bare = shareImageModel(trip, pick("l1", "l4"), "collage", options({ mark: false }), kyotoOsaka);
    expect(bare.texts).toEqual([]);
  });
});

describe("a trip route with a city unknown", () => {
  it("fits over two different known cities, however close", () => {
    // All within 3 km, and the unnamed point's city not known.
    const known = new Map([[station.id, "Kyoto"], [inari.id, "Uji"]]);
    expect(layoutFits(trip, pick("l1", "l2", "l5"), known).route).toEqual({ fits: true });
  });
});

// ---- Every trip and every choice: the image never shows coordinates or a description.

const letters = fc.stringMatching(/^[a-z]{1,8}( [a-z]{1,8})?$/);
const zones: Zone[] = [tokyo, { kind: "offset", minutes: -600 }, { kind: "iana", name: "Europe/Lisbon" }];

const shareCase = fc
  .record({
    places: fc.array(
      fc.record({
        lat: fc.double({ min: -80, max: 80, noNaN: true }),
        lng: fc.double({ min: -179, max: 179, noNaN: true }),
        name: fc.option(letters, { nil: undefined }),
        city: fc.option(letters, { nil: undefined }),
      }),
      { minLength: 1, maxLength: 5 },
    ),
    logs: fc.array(
      fc.record({
        minutes: fc.integer({ min: 0, max: 60 * 24 * 6 }),
        zone: fc.integer({ min: 0, max: zones.length - 1 }),
        place: fc.option(fc.nat(), { nil: undefined }),
        toFind: fc.option(letters, { nil: undefined }),
        title: fc.option(letters, { nil: undefined }),
        description: fc.option(fc.stringMatching(/^[0-9a-f]{4,12}$/), { nil: undefined }),
        photos: fc.array(fc.record({ offset: fc.integer({ min: 0, max: 120 }), onDevice: fc.boolean() }), { maxLength: 4 }),
        ticked: fc.boolean(),
      }),
      { minLength: 1, maxLength: 8 },
    ),
    tripName: letters,
  })
  .map(({ places: ps, logs: ls, tripName }) => {
    const places: Place[] = ps.map((p, i) => ({
      id: `p${String(i)}` as PlaceId,
      tripId,
      lat: p.lat,
      lng: p.lng,
      source: "inferred",
      ...(p.name ? { name: p.name } : {}),
    }));
    const known = new Map(ps.flatMap((p, i) => (p.city ? [[`p${String(i)}` as PlaceId, p.city] as const] : [])));
    const base = Date.UTC(2026, 9, 20);
    const logs: Log[] = ls.map((l, i) => {
      const at = places[l.place === undefined ? -1 : l.place % places.length];
      return {
        id: `l${String(i)}` as LogId,
        tripId,
        time: { instant: base + l.minutes * min, zone: zones[l.zone] ?? tokyo, zoneSource: "metadata" },
        createdAt: i,
        ...(at ? { placeId: at.id } : l.toFind ? { toFind: { name: l.toFind } } : {}),
        ...(l.title ? { title: l.title } : {}),
        ...(l.description ? { description: `Secret-${l.description}` } : {}),
      };
    });
    const photos: SharePhoto[] = ls.flatMap((l, i) =>
      l.photos.map((p, j) => ({
        id: `ph${String(i)}-${String(j)}` as PhotoId,
        logId: `l${String(i)}` as LogId,
        time: { instant: base + (l.minutes + p.offset) * min, zone: zones[l.zone] ?? tokyo, zoneSource: "metadata" as const },
        onDevice: p.onDevice,
      })),
    );
    const t: ShareTrip = { name: tripName, places, logs, photos };
    const selection = ls.reduce<ShareSelection>((s, l, i) => (l.ticked ? toggleShareLog(t, s, `l${String(i)}` as LogId) : s), noSelection);
    return { trip: t, selection, known };
  });

const shareOptions: fc.Arbitrary<ShareOptions> = fc.record({
  aspect: fc.constantFrom("1:1" as const, "4:5" as const, "9:16" as const),
  place: fc.constantFrom("city" as const, "exact" as const, "hidden" as const),
  time: fc.boolean(),
  title: fc.boolean(),
  map: fc.boolean(),
  mark: fc.boolean(),
  theme: fc.constantFrom("light" as const, "dark" as const),
  collageCount: fc.constantFrom(4 as const, 6 as const, 9 as const),
  caption: fc.oneof(fc.constant(""), letters),
});
const layoutKind = fc.constantFrom<ShareLayoutKind>("postcard", "route", "collage");

describe("the image's texts, for every trip and every choice", () => {
  it("never hold coordinates or a log's description", () => {
    fc.assert(
      fc.property(shareCase, layoutKind, shareOptions, ({ trip: t, selection, known }, layout, opts) => {
        const text = textsOf(shareImageModel(t, selection, layout, opts, known)).join("\n");
        // Any decimal number, as a latitude or longitude is written, and any degree sign.
        expect(text).not.toMatch(/\d[.,]\d/);
        expect(text).not.toContain("°");
        // A whole number such as 0 is in every time of day, so only fractions can be looked for.
        for (const value of t.places.flatMap((p) => [p.lat, p.lng]).filter((v) => !Number.isInteger(v))) {
          expect(text).not.toContain(String(value));
        }
        expect(text).not.toContain("Secret-");
      }),
    );
  });

  it("show only photos that were ticked and are on this device", () => {
    fc.assert(
      fc.property(shareCase, layoutKind, shareOptions, ({ trip: t, selection, known }, layout, opts) => {
        for (const p of shareImageModel(t, selection, layout, opts, known).photos) {
          expect(selection.photos.has(p.id)).toBe(true);
          expect(t.photos.find((x) => x.id === p.id)?.onDevice).toBe(true);
        }
      }),
    );
  });
});
