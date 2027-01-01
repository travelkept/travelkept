import { describe, expect, it } from "vitest";
import type { KeptHistory, LogId, Photo, PhotoId, PhotoReading, Place, PlaceId, PoiCandidate, TripContents, TripId } from "../src/domain";
import type { PointsOfInterest } from "../src/providers";
import { TripStore } from "../src/storage";
import { fakeFolder, type Folder } from "../src/storage/trip-store";
import { runImport } from "../src/ui";
import { runHistoryImport } from "../src/ui/run-history-import";
import { unstamped } from "./unstamped";

// The location history kept on the device for a trip, as the import routines use and keep it:
// spec/features/location-history.md, "What is kept" (when it is kept, a later import adding to it,
// later photo imports placing from it, a kept part that cannot be read) and "The result" (the kept
// line, a failed keep); spec/features/photo-import.md, "After import" (the summary's counts). What
// the screens show of it is in tests/e2e/both-kept-history.spec.ts; these are the outcomes behind
// them, and the failures a browser cannot cause.
//
// What the routines are given and give back, beyond what they had:
//   runHistoryImport(file, { ...deps, keptHistory }): HistoryOutcome &
//     { kept?: { days: { first; last }[] }; keptError?: unknown; keepError?: unknown }
//   runImport(files, { ...deps, keptHistory }): ImportOutcome & { keptError?: unknown },
//     its summary with fromHistory (new photos placed from the kept history) and
//     fromHistoryEarlier (earlier imports' photos placed from it)
// where `keptHistory` is what TripStore.keptHistory(id) gave for the trip.

type Deps = Parameters<typeof runImport>[1];
type Kept = Awaited<ReturnType<TripStore["keptHistory"]>>;

const tripId = "trip-1" as TripId;
const plus9 = { kind: "offset", minutes: 540 } as const;
/** The instant of `hour:minute` on `day` October 2026 at +09:00. */
const on = (day: number, hour: number, minute = 0) => Date.UTC(2026, 9, day, hour - 9, minute);
const T = (hour: number, minute = 0) => on(1, hour, minute);
const at = (instant: number) => ({ instant, zone: plus9, zoneSource: "metadata" }) as const;

const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 35.0, lng: 135.75, name: "Hotel", source: "search" };
/** A shrine about 5.5 km north of the hotel. */
const shrine = { lat: 35.05, lng: 135.75 };
/** A lake about 9 km east of the hotel. */
const lake = { lat: 35.0, lng: 135.85 };

function photo(id: string, logId: string, instant: number, fields: Partial<Photo> = {}): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: id.padEnd(64, "0"), time: at(instant), timeSource: "metadata", coords: { kind: "absent" }, ...fields };
}

/** The hotel at 09:00 and at 20:00 on 1 October, each from a photo with its own coordinates. */
const hotelDay: TripContents = {
  trip: { id: tripId, name: "Kyoto", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [hotel],
  logs: [
    { id: "morning" as LogId, tripId, time: at(T(9)), createdAt: 0, placeId: hotel.id },
    { id: "evening" as LogId, tripId, time: at(T(20)), createdAt: 0, placeId: hotel.id },
  ],
  photos: [photo("a", "morning", T(9), { coords: { kind: "present", lat: hotel.lat, lng: hotel.lng } }), photo("b", "evening", T(20), { coords: { kind: "present", lat: hotel.lat, lng: hotel.lng } })],
};
/** The same day with a photo an earlier import left without a place at 12:20. */
const withWaiting: TripContents = {
  ...hotelDay,
  logs: [...hotelDay.logs, { id: "waiting" as LogId, tripId, time: at(T(12, 20)), createdAt: 0, todo: ["no-place"] }],
  photos: [...hotelDay.photos, photo("c", "waiting", T(12, 20))],
};

const oneDay = [{ first: "2026-10-01", last: "2026-10-01" }];
/** Moving past the shrine around noon. */
const passingShrine: KeptHistory = { days: oneDay, history: { stays: [], points: [{ instant: T(11, 50), ...shrine }, { instant: T(12, 30), ...shrine }] } };
/** A stay at the shrine from 11:00 to 13:00. */
const stayingAtShrine: KeptHistory = { days: oneDay, history: { stays: [{ start: T(11), end: T(13), ...shrine }], points: [] } };

/** A folder holding `seed`, and `kept` for it when given; writes whose path `fails` names fail. */
async function storeWith(seed: TripContents, kept?: KeptHistory | string, fails: (path: string) => boolean = () => false) {
  const inner = fakeFolder();
  const setup = new TripStore(inner);
  await setup.save({ contents: seed, unknown: new Map() }, undefined);
  if (typeof kept === "string") await inner.write(`.history/${tripId}.json`, new Blob([kept]));
  else if (kept) await setup.keepHistory(tripId, kept);
  const writes: string[] = [];
  /** What each write was given, in order: the trip as saved at each step. */
  const written: { path: string; data: Blob }[] = [];
  const folder: Folder = {
    ...inner,
    write(path, data) {
      writes.push(path);
      written.push({ path, data });
      if (fails(path)) return Promise.reject(new Error("disk full"));
      return inner.write(path, data);
    },
  };
  const store = new TripStore(folder);
  const savedContents = async () => {
    const loaded = await store.load(tripId);
    if (!loaded?.ok) throw new Error("no trip saved");
    return loaded.file.contents;
  };
  const keptText = async () => (await inner.read(`.history/${tripId}.json`))?.text();
  return { store, savedContents, writes, written, keptText };
}

/** Points of interest that find nothing, recording each point asked about. */
function asking() {
  const asked: { lat: number; lng: number }[] = [];
  const poi: PointsOfInterest = {
    near(point) {
      asked.push({ lat: point.lat, lng: point.lng });
      return Promise.resolve([] as PoiCandidate[]);
    },
    nearEach(points) {
      asked.push(...points.map((p) => ({ lat: p.lat, lng: p.lng })));
      return Promise.resolve(points.map(() => [] as PoiCandidate[]));
    },
  };
  return { poi, asked };
}
const naming = () => ({ pointsOfInterest: asking().poi, isOnline: () => true, names: "local" as const });

/** A valid SHA-256 shape for a short name: its letters' codes in hexadecimal, padded with zeros. */
const hexOf = (name: string) => Array.from({ length: name.length }, (_, i) => name.charCodeAt(i).toString(16)).join("").padEnd(64, "0");
/** A photo without coordinates taken at `hour:minute` on 1 October at +09:00. */
const noCoords = (hash: string, hour: number, minute = 0, day = 1): PhotoReading => ({
  contentHash: hexOf(hash),
  capturedAt: { year: 2026, month: 10, day, hour, minute, second: 0 },
  offset: plus9,
  coords: { kind: "absent" },
  modifiedAt: 0,
});
function photoFiles(byName: Record<string, PhotoReading>) {
  const readPhoto: Deps["readPhoto"] = (file: File) => {
    const r = byName[file.name];
    if (!r) return Promise.reject(new Error(`unexpected file ${file.name}`));
    return Promise.resolve({ kind: "read" as const, reading: r, pixels: new Blob([file.name]) });
  };
  return { files: Object.keys(byName).map((name) => new File([name], name, { type: "image/jpeg" })), readPhoto };
}
const writeCopy: Deps["writeCopy"] = (pixels: Blob) => Promise.resolve(pixels);

const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
const placeAt = (c: TripContents, spot: { lat: number; lng: number }) => c.places.find((p) => near(p, spot));
/** The place of the photo whose hash starts with `hash`, and its mark. */
function where(c: TripContents, hash: string): { place: Place | undefined; estimated: string | undefined } {
  const p = c.photos.find((x) => x.contentHash === hexOf(hash)) ?? c.photos.find((x) => x.contentHash.startsWith(hash));
  if (!p) throw new Error(`no photo ${hash}`);
  const placeId = c.logs.find((l) => l.id === p.logId)?.placeId;
  return { place: c.places.find((x) => x.id === placeId), estimated: p.estimated };
}

/** A GPX track of `points`. */
function gpx(points: { instant: number; lat: number; lng: number }[]): File {
  const pts = points.map((p) => `<trkpt lat="${String(p.lat)}" lon="${String(p.lng)}"><time>${new Date(p.instant).toISOString()}</time></trkpt>`).join("\n");
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
${pts}
</trkseg></trk></gpx>`;
  return new File([text], "track.gpx", { type: "application/gpx+xml" });
}

async function importPhotos(store: TripStore, contents: TripContents, byName: Record<string, PhotoReading>, keptHistory: Kept, pointsOfInterest: PointsOfInterest = asking().poi) {
  const { files, readPhoto } = photoFiles(byName);
  return runImport(files, { contents, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest, isOnline: () => true, names: "local" as const, keptHistory });
}
async function importHistory(store: TripStore, contents: TripContents, file: File) {
  const keptHistory = await store.keptHistory(tripId);
  return runHistoryImport(file, { contents, store, now: 1_000, ...naming(), keptHistory });
}

// "Later photo imports place from it: after an import has placed what it can from coordinates and
// from neighbours, the photos an import may place again that are still without a place, earlier
// imports' included, are placed from the kept part by the rules of 'What the app does'."
describe("runImport placing from the kept location history", () => {
  it("places a new photo without coordinates where the kept history says, marked as estimated from history, and counts it", async () => {
    const { store, savedContents } = await storeWith(hotelDay, passingShrine);

    const outcome = await importPhotos(store, hotelDay, { "noon.jpg": noCoords("n", 12) }, await store.keptHistory(tripId));

    const placed = where(outcome.contents, "n");
    expect(placed.place).toMatchObject({ ...shrine, source: "inferred" });
    expect(placed.estimated).toBe("history");
    expect(outcome.summary).toMatchObject({ selected: 1, placed: 0, estimated: 0, toPlace: 0, fromHistory: 1, fromHistoryEarlier: 0, estimatedEarlier: 0 });
    expect(outcome.keptError).toBeUndefined();
    expect(await savedContents()).toEqual(outcome.contents);
  });

  // photo-import.md, "After import": "earlier photos placed from it ('N earlier photos placed from location history')".
  it("places photos earlier imports left without a place too, counting them apart", async () => {
    const { store } = await storeWith(withWaiting, passingShrine);

    const outcome = await importPhotos(store, withWaiting, { "noon.jpg": noCoords("n", 12) }, await store.keptHistory(tripId));

    expect(where(outcome.contents, "n").estimated).toBe("history");
    expect(where(outcome.contents, "c")).toMatchObject({ estimated: "history" });
    expect(where(outcome.contents, "c").place).toMatchObject(shrine);
    // R6: "N earlier photos placed by estimate" stays the neighbours' count.
    expect(outcome.summary).toMatchObject({ fromHistory: 1, fromHistoryEarlier: 1, estimatedEarlier: 0, toPlace: 0 });
  });

  // location-history.md, "What the app does": a stay elsewhere between two photos ends their visit,
  // and "What is kept": later imports place by the same rules.
  it("puts photos at one place before and after a kept stay elsewhere into two logs at that place", async () => {
    const stays = [{ start: T(11, 55), end: T(12, 2), ...shrine }, { start: T(12, 5), end: T(12, 10), ...lake }, { start: T(12, 13), end: T(12, 20), ...shrine }];
    const { store } = await storeWith(hotelDay, { days: oneDay, history: { stays, points: [] } });

    const outcome = await importPhotos(store, hotelDay, { "noon.jpg": noCoords("n", 12), "quarter.jpg": noCoords("q", 12, 15) }, await store.keptHistory(tripId));

    const logOf = (hash: string) => outcome.contents.photos.find((p) => p.contentHash === hexOf(hash))?.logId;
    expect(where(outcome.contents, "n")).toMatchObject({ estimated: "history", place: shrine });
    expect(where(outcome.contents, "q")).toMatchObject({ estimated: "history", place: { id: where(outcome.contents, "n").place?.id } });
    expect(logOf("n")).not.toBe(logOf("q"));
  });

  // location-history.md, "What the app does": a photo placed from a point while moving keeps its own
  // point, "and to photo imports that place from the history kept for the trip".
  it("puts a new photo placed from the kept history while moving past the hotel, within a short walk of it, at its own point", async () => {
    const sixtyNorth = { lat: hotel.lat + 60 / 111_195, lng: hotel.lng };
    const passingHotel: KeptHistory = { days: oneDay, history: { stays: [], points: [{ instant: T(11, 50), ...sixtyNorth }, { instant: T(12, 10), ...sixtyNorth }] } };
    const { store } = await storeWith(hotelDay, passingHotel);

    const outcome = await importPhotos(store, hotelDay, { "noon.jpg": noCoords("n", 12) }, await store.keptHistory(tripId));

    const placed = where(outcome.contents, "n");
    expect(placed.estimated).toBe("history");
    expect(placed.place?.id).not.toBe(hotel.id);
    expect(placed.place).toMatchObject({ source: "inferred" });
    expect(placed.place?.lat).toBeCloseTo(sixtyNorth.lat, 6);
    expect(placed.place?.lng).toBeCloseTo(sixtyNorth.lng, 6);
    expect(outcome.summary).toMatchObject({ fromHistory: 1 });
  });

  it("places from the kept history only after the photos' neighbours", async () => {
    // A photo at 09:30 between the hotel at 09:00 and a new photo at the hotel at 10:00: its
    // neighbours agree, though the kept history has it at the lake.
    const kept: KeptHistory = { days: oneDay, history: { stays: [{ start: T(9, 10), end: T(9, 50), ...lake }], points: [] } };
    const { store } = await storeWith(hotelDay, kept);

    const outcome = await importPhotos(
      store,
      hotelDay,
      { "half-past.jpg": noCoords("h", 9, 30), "ten.jpg": { ...noCoords("t", 10), coords: { kind: "present", lat: hotel.lat, lng: hotel.lng } } },
      await store.keptHistory(tripId),
    );

    expect(where(outcome.contents, "h")).toMatchObject({ estimated: "neighbours", place: { id: hotel.id } });
    expect(outcome.summary).toMatchObject({ estimated: 1, fromHistory: 0 });
  });

  it("leaves a photo the kept history says nothing about on the to-do list, counted as not placed", async () => {
    const { store } = await storeWith(hotelDay, passingShrine);

    const outcome = await importPhotos(store, hotelDay, { "dinner.jpg": noCoords("d", 18) }, await store.keptHistory(tripId));

    expect(where(outcome.contents, "d").place).toBeUndefined();
    expect(outcome.summary).toMatchObject({ toPlace: 1, fromHistory: 0 });
  });

  // "Photos outside the kept days, as when the trip's dates have moved since, are simply not placed
  // from it"; the day either side covers "photos imported later that make the trip a day longer".
  it("places a photo of the day after the trip from the day kept beside it, and not one days later", async () => {
    // Kept when the trip was only 1 October: its day either side runs to the end of 2 October.
    const kept: KeptHistory = { days: oneDay, history: { stays: [], points: [{ instant: T(11, 50), ...shrine }, { instant: T(12, 30), ...shrine }, { instant: on(2, 9, 50), ...lake }, { instant: on(2, 10, 10), ...lake }] } };
    const { store } = await storeWith(hotelDay, kept);

    const outcome = await importPhotos(store, hotelDay, { "fifth.jpg": noCoords("f", 12, 0, 5), "second.jpg": noCoords("s", 10, 0, 2) }, await store.keptHistory(tripId));

    expect(where(outcome.contents, "s")).toMatchObject({ estimated: "history", place: lake });
    expect(where(outcome.contents, "f").place).toBeUndefined();
    expect(outcome.summary).toMatchObject({ fromHistory: 1, toPlace: 1 });
  });

  it("places nothing from history when none is kept", async () => {
    const { store } = await storeWith(hotelDay);

    const outcome = await importPhotos(store, hotelDay, { "noon.jpg": noCoords("n", 12) }, undefined);

    expect(where(outcome.contents, "n").place).toBeUndefined();
    expect(outcome.summary.toPlace).toBe(1);
    expect(outcome.summary.fromHistory ?? 0).toBe(0);
    expect(outcome.keptError).toBeUndefined();
  });

  // "A kept part that cannot be read is an error ... a photo import places nothing from it."
  it("places nothing from a kept history that cannot be read, and gives its error", async () => {
    const { store, keptText } = await storeWith(withWaiting, "{ half a file");
    const keptHistory = await store.keptHistory(tripId);
    expect(keptHistory).toMatchObject({ ok: false });

    const outcome = await importPhotos(store, withWaiting, { "noon.jpg": noCoords("n", 12) }, keptHistory);

    expect(where(outcome.contents, "n").place).toBeUndefined();
    expect(where(outcome.contents, "c").place).toBeUndefined();
    expect(outcome.summary).toMatchObject({ toPlace: 1, fromHistoryEarlier: 0 });
    expect(outcome.summary.fromHistory ?? 0).toBe(0);
    expect(outcome.keptError).toBeInstanceOf(Error);
    // Left as it is: "Forget it" still removes it.
    expect(await keptText()).toBe("{ half a file");
  });

  // "... places and naming": a new place is looked up as a history import looks up its own.
  it("looks up a new place made from a stay, as a history import does", async () => {
    const { store } = await storeWith(hotelDay, stayingAtShrine);
    const { poi, asked } = asking();

    const outcome = await importPhotos(store, hotelDay, { "noon.jpg": noCoords("n", 12) }, await store.keptHistory(tripId), poi);

    expect(where(outcome.contents, "n").place).toMatchObject(shrine);
    expect(asked.filter((p) => near(p, shrine))).toHaveLength(1);
    expect(outcome.naming.toName).toBe(1);
  });

  // location-history.md, "What is kept": "the same ... naming (every new place looked up, from a
  // stay or a point while moving)".
  it("looks up a new place made from a point while moving once, as any new place", async () => {
    const { store } = await storeWith(hotelDay, passingShrine);
    const { poi, asked } = asking();

    const outcome = await importPhotos(store, hotelDay, { "noon.jpg": noCoords("n", 12) }, await store.keptHistory(tripId), poi);

    expect(asked.filter((p) => near(p, shrine))).toHaveLength(1);
    // Answered, so no longer owed a lookup.
    expect(placeAt(outcome.contents, shrine)?.lookUp).toBeUndefined();
    expect(outcome.naming.toName).toBe(1);
  });

  it("changes nothing when the same photos are imported again", async () => {
    const { store, savedContents } = await storeWith(withWaiting, passingShrine);
    const keptHistory = await store.keptHistory(tripId);
    const byName = { "noon.jpg": noCoords("n", 12), "dinner.jpg": noCoords("d", 18) };

    const first = await importPhotos(store, withWaiting, byName, keptHistory);
    const again = await importPhotos(store, first.contents, byName, keptHistory);

    expect(again.contents).toEqual(first.contents);
    expect(again.summary).toMatchObject({ duplicates: 2, fromHistory: 0, fromHistoryEarlier: 0 });
    expect(await savedContents()).toEqual(first.contents);
  });

  it("places the same whatever order the photos were chosen in", async () => {
    const a = await storeWith(withWaiting, passingShrine);
    const b = await storeWith(withWaiting, passingShrine);
    const one = await importPhotos(a.store, withWaiting, { "noon.jpg": noCoords("n", 12), "later.jpg": noCoords("l", 12, 10) }, await a.store.keptHistory(tripId));
    const two = await importPhotos(b.store, withWaiting, { "later.jpg": noCoords("l", 12, 10), "noon.jpg": noCoords("n", 12) }, await b.store.keptHistory(tripId));
    const shape = (c: TripContents) => c.photos.map((p) => [p.contentHash, where(c, p.contentHash).place?.lat, where(c, p.contentHash).estimated]).sort();
    expect(shape(two.contents)).toEqual(shape(one.contents));
    expect(two.summary).toEqual(one.summary);
  });
});

// "Each history import that reads a file keeps the file's part within those days, after the trip
// and the names of its new places are saved."
describe("runHistoryImport keeping the trip's part of the file", () => {
  const file = () => gpx([
    { instant: T(11, 50), ...shrine },
    { instant: T(12, 30), ...shrine },
    // A week later: outside the trip's days and the day either side.
    { instant: on(8, 12), ...lake },
  ]);

  it("keeps the part within the trip's days, and says for which days", async () => {
    const { store } = await storeWith(withWaiting);

    const outcome = await importHistory(store, withWaiting, file());

    expect(outcome.summary.fromHistory).toBe(1);
    expect(outcome.kept).toEqual({ days: oneDay });
    const read = await store.keptHistory(tripId);
    expect(read).toMatchObject({ ok: true, kept: { days: oneDay } });
    const points = read?.ok ? read.kept.history.points : [];
    expect(points.map((p) => p.instant).sort((x, y) => x - y)).toEqual([T(11, 50), T(12, 30)]);
  });

  // "the point is later photos": kept also when "No photo in this trip is waiting for a place."
  it("keeps it also when no photo is waiting for a place", async () => {
    const { store, savedContents } = await storeWith(hotelDay);

    const outcome = await importHistory(store, hotelDay, file());

    expect(outcome.summary.nothingToPlace).toBe(true);
    expect(outcome.kept).toEqual({ days: oneDay });
    expect(await store.keptHistory(tripId)).toMatchObject({ ok: true, kept: { days: oneDay } });
    expect(unstamped(await savedContents())).toEqual(hotelDay);
  });

  it("keeps it after the trip is saved", async () => {
    const { store, writes } = await storeWith(withWaiting);

    await importHistory(store, withWaiting, file());

    const tripAt = writes.lastIndexOf(`${tripId}/trip.json`);
    const keptAt = writes.indexOf(`.history/${tripId}.json`);
    expect(tripAt).toBeGreaterThan(-1);
    expect(keptAt).toBeGreaterThan(tripAt);
  });

  // "after the trip and the names of its new places are saved": a stay (from a Timeline export,
  // as GPX has only positions) makes a new place, looked up
  // for a name; what the lookup found is in the trip saved before the kept part is written.
  it("keeps it after what the lookup found for the new places is saved", async () => {
    const { store, written } = await storeWith(withWaiting);
    const candidate: PoiCandidate = { name: "Fushimi Inari", tag: "amenity=place_of_worship", distanceMeters: 10, providerId: "osm:N1" };
    const poi: PointsOfInterest = {
      near: () => Promise.resolve([candidate]),
      nearEach: (points) => Promise.resolve(points.map(() => [candidate])),
    };

    const timeline = JSON.stringify({
      semanticSegments: [{ startTime: new Date(T(11)).toISOString(), endTime: new Date(T(13)).toISOString(), visit: { topCandidate: { placeLocation: { latLng: `${String(shrine.lat)}°, ${String(shrine.lng)}°` } } } }],
    });
    const file = new File([timeline], "Timeline.json", { type: "application/json" });

    const outcome = await runHistoryImport(file, {
      contents: withWaiting, store, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local" as const, keptHistory: await store.keptHistory(tripId),
    });

    // The stay at the shrine made a new place, and the lookup found it a candidate.
    const made = placeAt(outcome.contents, shrine);
    expect(made).toBeDefined();
    expect(made?.name ?? made?.candidates?.[0]?.name).toBe("Fushimi Inari");
    const keptAt = written.findIndex((w) => w.path === `.history/${tripId}.json`);
    expect(keptAt).toBeGreaterThan(-1);
    const lastTrip = written.slice(0, keptAt).filter((w) => w.path === `${tripId}/trip.json`).at(-1);
    expect(lastTrip, "the trip was saved before the kept part").toBeDefined();
    const savedThen = (await lastTrip?.data.text()) ?? "";
    expect(savedThen).toContain("Fushimi Inari");
    // Nothing about the trip is saved after the kept part.
    expect(written.slice(keptAt + 1).filter((w) => w.path === `${tripId}/trip.json`)).toEqual([]);
  });

  // "Nothing new is kept when the file holds no position within the trip's span ... What was kept before stays as it was."
  it("keeps nothing when the file has nothing within the trip's span", async () => {
    const { store } = await storeWith(withWaiting);

    const outcome = await importHistory(store, withWaiting, gpx([{ instant: Date.UTC(2026, 8, 12, 1), ...lake }, { instant: Date.UTC(2026, 8, 12, 2), ...lake }]));

    expect(outcome.summary.outsideSpan).toBe(true);
    expect(outcome.kept).toBeUndefined();
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  it("leaves what was kept before as it was when the file has nothing within the trip's span, and still says it is kept", async () => {
    const { store, keptText } = await storeWith(withWaiting, passingShrine);
    const before = await keptText();

    const outcome = await importHistory(store, withWaiting, gpx([{ instant: Date.UTC(2026, 8, 12, 1), ...lake }]));

    expect(outcome.kept).toEqual({ days: oneDay });
    expect(await keptText()).toBe(before);
  });

  // "A later history import adds to it rather than replacing it."
  it("adds the file's part to what was kept before", async () => {
    const earlier: KeptHistory = { days: [{ first: "2026-09-20", last: "2026-09-21" }], history: { stays: [], points: [{ instant: Date.UTC(2026, 8, 20, 3), ...lake }] } };
    const { store } = await storeWith(withWaiting, earlier);

    const outcome = await importHistory(store, withWaiting, file());

    const days = [{ first: "2026-09-20", last: "2026-09-21" }, { first: "2026-10-01", last: "2026-10-01" }];
    expect(outcome.kept).toEqual({ days });
    const read = await store.keptHistory(tripId);
    expect(read).toMatchObject({ ok: true, kept: { days } });
    expect((read?.ok ? read.kept.history.points : []).map((p) => p.instant).sort((x, y) => x - y)).toEqual([Date.UTC(2026, 8, 20, 3), T(11, 50), T(12, 30)]);
  });

  it("changes nothing kept when the same file is imported again", async () => {
    const { store, keptText } = await storeWith(withWaiting);
    const first = await importHistory(store, withWaiting, file());
    const kept = await keptText();

    await importHistory(store, first.contents, file());

    expect(await keptText()).toBe(kept);
  });

  // "A kept part that cannot be read ... A history import then places from its file but leaves the kept part as it is."
  it("places from its file but leaves a kept part that cannot be read as it is, giving its error", async () => {
    const { store, keptText, savedContents } = await storeWith(withWaiting, "{ half a file");

    const outcome = await importHistory(store, withWaiting, file());

    expect(outcome.summary.fromHistory).toBe(1);
    expect(where(await savedContents(), "c").estimated).toBe("history");
    expect(await keptText()).toBe("{ half a file");
    expect(outcome.kept).toBeUndefined();
    expect(outcome.keptError).toBeInstanceOf(Error);
  });

  // R11, "The result": "when keeping failed, 'Couldn't keep the location history on this device'".
  it("keeps the placed photos and gives the error when the kept part cannot be written", async () => {
    const { store, savedContents } = await storeWith(withWaiting, undefined, (path) => path.startsWith(".history/"));

    const outcome = await importHistory(store, withWaiting, file());

    expect(outcome.summary.fromHistory).toBe(1);
    expect(where(await savedContents(), "c").estimated).toBe("history");
    expect(outcome.kept).toBeUndefined();
    expect(outcome.keepError).toBeInstanceOf(Error);
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  it("leaves what was kept before as it was when writing fails", async () => {
    const { store, keptText } = await storeWith(withWaiting, passingShrine, (path) => path.startsWith(".history/"));
    const before = await keptText();

    const outcome = await importHistory(store, withWaiting, gpx([{ instant: T(15), ...lake }, { instant: T(15, 30), ...lake }]));

    expect(outcome.keepError).toBeInstanceOf(Error);
    // "beside the line of what was kept before, if anything, which stays as it was".
    expect(outcome.kept).toEqual({ days: oneDay });
    expect(await keptText()).toBe(before);
  });

  it("keeps nothing for a file that cannot be read", async () => {
    const { store } = await storeWith(withWaiting);
    await expect(importHistory(store, withWaiting, new File(["Shopping list"], "notes.txt"))).rejects.toThrow();
    expect(await store.keptHistory(tripId)).toBeUndefined();
  });

  it("lets a later photo import place from what it kept", async () => {
    const { store } = await storeWith(hotelDay);
    const history = await importHistory(store, hotelDay, file());

    const outcome = await importPhotos(store, history.contents, { "noon.jpg": noCoords("n", 12) }, await store.keptHistory(tripId));

    expect(where(outcome.contents, "n")).toMatchObject({ estimated: "history", place: shrine });
    expect(outcome.summary.fromHistory).toBe(1);
  });
});

// photo-import.md, "Turned off by the user": "The same holds for ... those placed from kept history."
describe("a photo import placing from kept history with looking up names automatically turned off", () => {
  it("places the photo from the history and asks nothing about the new place, which is owed no lookup", async () => {
    const { store, savedContents } = await storeWith(hotelDay, passingShrine);
    const { poi, asked } = asking();
    const { files, readPhoto } = photoFiles({ "noon.jpg": noCoords("noon", 12, 20) });

    const outcome = await runImport(files, { contents: hotelDay, store, readPhoto, writeCopy, now: 1_000, pointsOfInterest: poi, isOnline: () => true, names: "local", keptHistory: await store.keptHistory(tripId), lookUpAutomatically: () => false });

    expect(outcome.summary.fromHistory).toBe(1);
    expect(asked).toEqual([]);
    expect(outcome.naming).toMatchObject({ toName: 1, off: true });
    expect(placeAt(await savedContents(), shrine)?.lookUp).toBeUndefined();
  });
});
