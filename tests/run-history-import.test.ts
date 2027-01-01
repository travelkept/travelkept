import { describe, expect, it } from "vitest";
import type { LogId, Photo, PhotoId, Place, PlaceId, PoiCandidate, TripContents, TripId } from "../src/domain";
import type { PointsOfInterest } from "../src/providers";
import { TripStore } from "../src/storage";
import { fakeFolder } from "../src/storage/trip-store";
import { runHistoryImport } from "../src/ui/run-history-import";

// A location history import with looking up names automatically turned off in the trip menu
// (spec/features/location-history.md, "What the app does": "New places ... are named from points of
// interest as an import names its new places", "The result": "the naming of new places in the same
// words as an import's summary"; spec/features/photo-import.md, "Looking up names"; spec/features/
// timeline.md, "Card size", the row "Look up names automatically  On · Off"). While it is Off the
// new places it makes, from a stay or from a point while moving, are not asked about and not owed
// a lookup; the result counts them to name, with the line "Place names weren't looked up: turned off
// in the trip menu.". Off is checked before the network. What a user sees of it is in
// tests/e2e/one-name-lookup-setting.spec.ts; here the outcome behind it.
//
// HistoryDeps takes NamingDeps, which gains, from the plan:
//   lookUpAutomatically?: () => boolean   // read before naming starts and before each ask; absent is On
// and HistoryOutcome's `naming` (a NamingOutcome) gains `off?: true`.

const tripId = "trip-1" as TripId;
const plus9 = { kind: "offset", minutes: 540 } as const;
/** The instant of `hour:minute` on 1 October 2026 at +09:00. */
const T = (hour: number, minute = 0) => Date.UTC(2026, 9, 1, hour - 9, minute);
const at = (instant: number) => ({ instant, zone: plus9, zoneSource: "metadata" }) as const;

const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 35.0, lng: 135.75, name: "Hotel", source: "search" };
/** A shrine about 5.5 km north of the hotel. */
const shrine = { lat: 35.05, lng: 135.75 };
/** A lake about 9 km east of the hotel. */
const lake = { lat: 35.0, lng: 135.85 };

function photo(id: string, logId: string, instant: number, fields: Partial<Photo> = {}): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: id.padEnd(64, "0"), time: at(instant), timeSource: "metadata", coords: { kind: "absent" }, ...fields };
}

/**
 * The hotel at 09:00 and 20:00, each from a photo with its own coordinates, and two photos an
 * earlier import left without a place, at 12:20 and 16:20.
 */
const waitingDay: TripContents = {
  trip: { id: tripId, name: "Kyoto", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [hotel],
  logs: [
    { id: "morning" as LogId, tripId, time: at(T(9)), createdAt: 0, placeId: hotel.id },
    { id: "noon" as LogId, tripId, time: at(T(12, 20)), createdAt: 0, todo: ["no-place"] },
    { id: "afternoon" as LogId, tripId, time: at(T(16, 20)), createdAt: 0, todo: ["no-place"] },
    { id: "evening" as LogId, tripId, time: at(T(20)), createdAt: 0, placeId: hotel.id },
  ],
  photos: [
    photo("a", "morning", T(9), { coords: { kind: "present", lat: hotel.lat, lng: hotel.lng } }),
    photo("c", "noon", T(12, 20)),
    photo("d", "afternoon", T(16, 20)),
    photo("b", "evening", T(20), { coords: { kind: "present", lat: hotel.lat, lng: hotel.lng } }),
  ],
};

/** A GPX track: moving past the shrine around noon, and past the lake in the afternoon. */
function track(): File {
  const points = [
    { instant: T(11, 50), ...shrine },
    { instant: T(12, 30), ...shrine },
    { instant: T(16, 0), ...lake },
    { instant: T(16, 40), ...lake },
  ];
  const pts = points.map((p) => `<trkpt lat="${String(p.lat)}" lon="${String(p.lng)}"><time>${new Date(p.instant).toISOString()}</time></trkpt>`).join("\n");
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
${pts}
</trkseg></trk></gpx>`;
  return new File([text], "track.gpx", { type: "application/gpx+xml" });
}

async function storeWith(seed: TripContents) {
  const folder = fakeFolder();
  const store = new TripStore(folder);
  await store.save({ contents: seed, unknown: new Map() }, undefined);
  const savedContents = async () => {
    const loaded = await store.load(tripId);
    if (!loaded?.ok) throw new Error("no trip saved");
    return loaded.file.contents;
  };
  return { store, savedContents };
}

/** Points of interest that find one place everywhere, recording each point asked about. */
function asking() {
  const asked: { lat: number; lng: number }[] = [];
  const found: PoiCandidate[] = [{ name: "Riverside Park", tag: "leisure=park", distanceMeters: 12, providerId: "osm:W9001" }];
  const poi: PointsOfInterest = {
    near(point) {
      asked.push({ lat: point.lat, lng: point.lng });
      return Promise.resolve(found);
    },
    nearEach(points) {
      asked.push(...points.map((p) => ({ lat: p.lat, lng: p.lng })));
      return Promise.resolve(points.map(() => found));
    },
  };
  return { poi, asked };
}

const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
const madeBy = (c: TripContents) => c.places.filter((p) => p.id !== hotel.id);

describe("runHistoryImport with looking up names automatically turned off", () => {
  it("places the photos but asks nothing about the new places, owes them no lookup, and counts them to name with the Off line", async () => {
    const { store, savedContents } = await storeWith(waitingDay);
    const { poi, asked } = asking();

    const outcome = await runHistoryImport(track(), { contents: waitingDay, store, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local", lookUpAutomatically: () => false });

    expect(outcome.summary.fromHistory).toBe(2);
    expect(asked).toEqual([]);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, off: true });
    const saved = await savedContents();
    const made = madeBy(saved);
    expect(made.some((p) => near(p, shrine))).toBe(true);
    expect(made.some((p) => near(p, lake))).toBe(true);
    expect(made.map((p) => [p.name ?? null, p.candidates ?? null, p.lookUp ?? null])).toEqual([[null, null, null], [null, null, null]]);
  });

  // "the off check comes before the offline check".
  it("offline with it Off says Off, not offline, and owes no place a lookup", async () => {
    const { store, savedContents } = await storeWith(waitingDay);
    const { poi, asked } = asking();

    const outcome = await runHistoryImport(track(), { contents: waitingDay, store, now: 1_000, pointsOfInterest: poi, isOnline: () => false, names: "local", lookUpAutomatically: () => false });

    expect(asked).toEqual([]);
    expect(outcome.naming).toEqual({ named: 0, toCheck: 0, toName: 2, toNamePhotos: 2, off: true });
    expect(outcome.naming.offline).toBeUndefined();
    expect(madeBy(await savedContents()).map((p) => p.lookUp ?? null)).toEqual([null, null]);
  });

  it("with it On looks up the new places as before, and says nothing of Off", async () => {
    const { store } = await storeWith(waitingDay);
    const { poi, asked } = asking();

    const outcome = await runHistoryImport(track(), { contents: waitingDay, store, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local", lookUpAutomatically: () => true });

    expect(asked).toHaveLength(2);
    expect(outcome.naming.off).toBeUndefined();
    expect(outcome.naming).toMatchObject({ named: 0, toName: 2 });
  });

  // For comparison: offline with it On, the new places are owed a lookup, as location-history.md says.
  it("offline with it On owes the new places a lookup, and says offline", async () => {
    const { store, savedContents } = await storeWith(waitingDay);
    const { poi } = asking();

    const outcome = await runHistoryImport(track(), { contents: waitingDay, store, now: 1_000, pointsOfInterest: poi, isOnline: () => false, names: "local" });

    expect(outcome.naming).toMatchObject({ offline: true });
    expect(outcome.naming.off).toBeUndefined();
    expect(madeBy(await savedContents()).map((p) => p.lookUp)).toEqual([true, true]);
  });
});

// The preload at import (the plan's "PR B addition: preload at import"; spec/features/photo-import.md,
// "Placing photos"; location-history.md, "What the app does": new places are named as an import
// names them): the places a location history import makes are preloaded once, before they are asked about.
describe("runHistoryImport preloading the places it will ask about", () => {
  // In time order, the shrine at noon before the lake in the afternoon: the preload joins
  // consecutive stops into runs (the plan's preload revision 4, item 5).
  it("preloads the new places' points once, in time order, before the first ask", async () => {
    const { store } = await storeWith(waitingDay);
    const { poi, asked } = asking();
    const preloaded: { lat: number; lng: number }[][] = [];
    const preload = (points: { lat: number; lng: number }[], options: { names: string; waiting?: true }) => {
      expect(asked, "preloaded before the first ask").toEqual([]);
      expect(options).toEqual({ names: "local", waiting: true });
      preloaded.push(points.map((p) => ({ lat: p.lat, lng: p.lng })));
      return Promise.resolve();
    };

    await runHistoryImport(track(), { contents: waitingDay, store, now: 1_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local" });

    expect(preloaded).toHaveLength(1);
    expect(preloaded[0]).toHaveLength(2);
    expect(near(preloaded[0]?.[0] ?? { lat: 0, lng: 0 }, shrine) && near(preloaded[0]?.[1] ?? { lat: 0, lng: 0 }, lake), "the shrine, then the lake").toBe(true);
    expect(asked).toHaveLength(2);
  });

  it("preloads nothing while looking up names automatically is Off", async () => {
    const { store } = await storeWith(waitingDay);
    const { poi } = asking();
    let preloads = 0;
    const preload = () => {
      preloads += 1;
      return Promise.resolve();
    };

    await runHistoryImport(track(), { contents: waitingDay, store, now: 1_000, pointsOfInterest: { ...poi, preload }, isOnline: () => true, names: "local", lookUpAutomatically: () => false });

    expect(preloads).toBe(0);
  });
});
