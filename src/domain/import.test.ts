import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { editLog } from "./edit";
import { groupsWithStops } from "./index";
import { importPhotos, type PhotoReading, type TripContents } from "./import";
import type { Group, GroupId, Log, LogId, Photo, PhotoId, Place, PlaceId, TripId } from "./model";
import { instantFromWallClock, type Zone } from "./time";

// The rules of spec/features/photo-import.md, "Placing photos", "Duplicates" and "After import".
// What a user sees of them is in tests/e2e/both-import*.spec.ts and tests/e2e/both-visits.spec.ts.
// Results are compared by structure (which photos share a log, places, marks), never by the
// identifiers the import makes up.

const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const plus9: Zone = { kind: "offset", minutes: 540 };
const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };
const tripId = "trip-1" as TripId;
const empty: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: taipei },
  places: [],
  logs: [],
  photos: [],
};
const NOW = 1_000;

// Nara Park, a spot about 33 m away, and Todai-ji's Great Buddha Hall about 1 km away.
const nara = { kind: "present", lat: 34.685, lng: 135.843 } as const;
const naraNearby = { kind: "present", lat: 34.6853, lng: 135.843 } as const;
/** About `meters` north of Nara Park. */
const north = (meters: number) => ({ kind: "present", lat: 34.685 + meters / 111_195, lng: 135.843 }) as const;
const todaiji = { kind: "present", lat: 34.689, lng: 135.8398 } as const;
const absent = { kind: "absent" } as const;
const stripped = { kind: "stripped" } as const;
const at = (hour: number, minute = 0, day = 1) => ({ year: 2026, month: 10, day, hour, minute, second: 0 });
/** The instant of `at(hour, minute)` read at +09:00. */
const instantAt = (hour: number, minute = 0, day = 1) => instantFromWallClock(at(hour, minute, day), plus9);
/** A time from a photo's metadata at `hour:minute` on `day`, at +09:00: for a log in the trip on another day. */
const metaAt = (hour: number, minute = 0, day = 1) => ({ instant: instantAt(hour, minute, day), zone: plus9, zoneSource: "metadata" as const });

function photo(hash: string, overrides: Partial<PhotoReading> = {}): PhotoReading {
  return {
    contentHash: hash,
    capturedAt: at(12),
    offset: plus9,
    coords: nara,
    modifiedAt: Date.UTC(2026, 10, 1),
    ...overrides,
  };
}
/** A photo with no capture time, whose file was saved at `hour:minute`. */
const fromFile = (hash: string, hour: number, minute: number, coords: PhotoReading["coords"] = absent) =>
  photo(hash, { capturedAt: undefined, offset: undefined, coords, modifiedAt: instantAt(hour, minute) });

/** The trip after importing `readings` into `contents`. */
const imported = (contents: TripContents, readings: PhotoReading[], now = NOW): TripContents => importPhotos(contents, readings, now).contents;

function photoOf(c: TripContents, hash: string): Photo {
  const p = c.photos.find((x) => x.contentHash === hash);
  if (!p) throw new Error(`no photo ${hash}`);
  return p;
}
function logOf(c: TripContents, hash: string): Log {
  const id = photoOf(c, hash).logId;
  const log = c.logs.find((l) => l.id === id);
  if (!log) throw new Error(`photo ${hash} is in a log that is not in the trip`);
  return log;
}
/** Whether the photos `hashes` share one log. */
const together = (c: TripContents, ...hashes: string[]) => new Set(hashes.map((h) => photoOf(c, h).logId)).size === 1;
const photosIn = (c: TripContents, logId: LogId) => c.photos.filter((p) => p.logId === logId).map((p) => p.contentHash).sort();

/** What the import left for a photo: its log's place, its own estimate, its log's to-do reasons. */
const outcome = (c: TripContents, hash: string) => ({ placeId: logOf(c, hash).placeId, estimated: photoOf(c, hash).estimated, todo: [...(logOf(c, hash).todo ?? [])].sort() });
const placedAt = (placeId: PlaceId | undefined) => ({ placeId, estimated: undefined, todo: [] });
const estimatedAt = (placeId: PlaceId | undefined) => ({ placeId, estimated: "neighbours", todo: [] });
const toPlace = { placeId: undefined, estimated: undefined, todo: ["no-place"] };

// ---- an existing trip, for logs and photos that are already in it ----

const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 34.685, lng: 135.843, name: "Hotel", source: "search" };
type ExistingPhoto =
  | "placed" // coordinates of its own, time from the photo: vouches for its log's place
  | "unplaced" // no coordinates and not estimated
  | "estimated" // no coordinates, estimated from its neighbours
  | "file" // coordinates of its own, but its time came from the file
  | "none"; // a log with no photo, as one written by hand
/** A log already in the trip at `hour:minute`, holding one photo of the given kind. */
function existing(id: string, hour: number, minute: number, fields: Partial<Log> = {}, kind: ExistingPhoto = "placed") {
  const log: Log = { id: id as LogId, tripId, time: { instant: instantAt(hour, minute), zone: plus9, zoneSource: "metadata" }, createdAt: 0, ...fields };
  const base: Photo = { id: `photo-${id}` as PhotoId, tripId, logId: log.id, contentHash: `existing-${id}`, time: log.time, timeSource: "metadata", coords: nara };
  const photos: Photo[] =
    kind === "none"
      ? []
      : [
          kind === "placed"
            ? base
            : kind === "file"
              ? { ...base, timeSource: "file" }
              : kind === "estimated"
                ? { ...base, coords: absent, estimated: "neighbours" as const }
                : { ...base, coords: absent },
        ];
  return { log, photos };
}
function tripWith(...items: { log: Log; photos: Photo[] }[]): TripContents {
  return { ...empty, places: [hotel], logs: items.map((i) => i.log), photos: items.flatMap((i) => i.photos) };
}

// A shop about 300 m north of the hotel: another place, but a short walk away.
const shopSpot = north(300);
const shop: Place = { id: "shop" as PlaceId, tripId, lat: shopSpot.lat, lng: shopSpot.lng, name: "Shop", source: "search" };
/** `item` with its photos taken at the shop rather than at the hotel. */
const atShop = (item: { log: Log; photos: Photo[] }) => ({ log: item.log, photos: item.photos.map((p) => ({ ...p, coords: shopSpot })) });
/** A trip with these logs at the hotel and the shop. */
const tripAlsoAtShop = (...items: { log: Log; photos: Photo[] }[]): TripContents => ({ ...tripWith(...items), places: [hotel, shop] });

describe("importPhotos", () => {
  it("creates a log at the capture time read in the metadata's offset", () => {
    const after = imported(empty, [photo("a")]);
    expect(after.logs).toHaveLength(1);
    expect(logOf(after, "a")).toMatchObject({
      tripId,
      time: { instant: Date.UTC(2026, 9, 1, 3), zone: plus9, zoneSource: "metadata" },
      createdAt: NOW,
    });
  });

  it("takes the zone from the coordinates when the metadata has no offset, else the trip's", () => {
    const after = imported(empty, [photo("a", { offset: undefined, coordsZone: tokyo }), photo("b", { offset: undefined, coords: absent })]);
    expect([photoOf(after, "a").time, photoOf(after, "b").time]).toMatchObject([
      { zoneSource: "coordinates", zone: tokyo },
      { zoneSource: "trip", zone: taipei },
    ]);
  });

  it("uses the file's modification time when there is no capture time, and puts the log on the to-do list", () => {
    const modifiedAt = Date.UTC(2026, 10, 5, 8);
    const after = imported(empty, [photo("a", { capturedAt: undefined, modifiedAt })]);
    expect(logOf(after, "a").time.instant).toBe(modifiedAt);
    expect(photoOf(after, "a").timeSource).toBe("file");
    expect(logOf(after, "a").todo).toContain("time-from-file");
  });

  it("places a photo with a file time from its own coordinates, still asking about the time", () => {
    const result = importPhotos(empty, [photo("a", { capturedAt: undefined })], NOW);
    expect(logOf(result.contents, "a").placeId).toBeDefined();
    expect(logOf(result.contents, "a").todo).toEqual(["time-from-file"]);
    expect(result.summary).toMatchObject({ placed: 1, toPlace: 0 });
  });

  it("reports the photos it added, and only those, as new", () => {
    const first = imported(empty, [photo("a", { capturedAt: at(9) })]);
    const result = importPhotos(first, [photo("a", { capturedAt: at(9) }), photo("b", { capturedAt: at(15) })], NOW);
    expect(result.newPhotoIds).toEqual([photoOf(result.contents, "b").id]);
  });

  describe("visits", () => {
    // "One log per visit": a visit's photos share one log, at its first photo's time.
    it("puts photos close in place and time into one log at the first photo's time", () => {
      const after = imported(empty, [photo("c", { capturedAt: at(12, 20), coords: naraNearby }), photo("a", { capturedAt: at(12) }), photo("b", { capturedAt: at(12, 10) })]);
      expect(after.logs).toHaveLength(1);
      expect(together(after, "a", "b", "c")).toBe(true);
      expect(logOf(after, "a").time.instant).toBe(instantAt(12));
    });

    it("keeps a walk across a large site one visit: one log at one inferred place", () => {
      const walk = [0, 40, 80, 120, 160].map((m, i) => photo(`p${String(i)}`, { capturedAt: at(12, i * 5), coords: north(m) }));
      const after = imported(empty, walk);
      expect(after.places).toHaveLength(1);
      expect(after.places[0]?.source).toBe("inferred");
      expect(after.logs).toHaveLength(1);
      expect(after.logs[0]?.placeId).toBe(after.places[0]?.id);
    });

    it("starts a new log at a new place for a visit farther off", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 5), coords: todaiji })]);
      expect(after.places).toHaveLength(2);
      expect(after.logs).toHaveLength(2);
      expect(logOf(after, "a").placeId).not.toBe(logOf(after, "b").placeId);
    });

    it("makes coming back to a spot a second log at the same place", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(9) }), photo("b", { capturedAt: at(12), coords: todaiji }), photo("c", { capturedAt: at(20), coords: naraNearby })]);
      expect(after.places).toHaveLength(2);
      expect(together(after, "a", "c")).toBe(false);
      expect(logOf(after, "c").placeId).toBe(logOf(after, "a").placeId);
    });

    // "One log per visit": a visit on another day than the log's, beyond its gap, is a new log.
    it("makes photos at one spot on two days two logs at the same place", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 0, 2), coords: naraNearby })]);
      expect(after.places).toHaveLength(1);
      expect(together(after, "a", "b")).toBe(false);
    });

    // timeline.md, "Layout": a visit past midnight stays in its first photo's day.
    it("keeps a visit past midnight one log, at its first photo's time", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(23, 50) }), photo("b", { capturedAt: at(0, 10, 2) })]);
      expect(together(after, "a", "b")).toBe(true);
      expect(logOf(after, "a").time.instant).toBe(instantAt(23, 50));
    });

    // "Visits": grouping chains among photos placed from their own coordinates, so photos without
    // coordinates taken during a visit, estimated or not, do not split it.
    it("keeps one visit across photos without coordinates taken during it", () => {
      const after = imported(empty, [
        photo("a", { capturedAt: at(10) }),
        photo("b", { capturedAt: at(10, 10), coords: absent }),
        fromFile("f", 10, 12),
        photo("s", { capturedAt: at(10, 14), coords: stripped }),
        photo("c", { capturedAt: at(10, 25), coords: naraNearby }),
      ]);
      expect(together(after, "a", "b", "s", "c")).toBe(true);
      expect(together(after, "a", "f")).toBe(false);
      expect(after.places).toHaveLength(1);
    });

    // "Near an existing place": any photo of the visit, not only its first, decides.
    it("points a whole visit at an existing place when a later photo of it is near that place", () => {
      // A walk towards the hotel in 40 m steps: it starts 480 m away and ends at the hotel.
      const walk = [480, 440, 400, 360, 320, 280, 240, 200, 160, 120, 80, 40, 0].map((m, i) => photo(`w${String(i)}`, { capturedAt: at(12, i * 4), coords: north(m) }));
      const after = imported({ ...empty, places: [hotel] }, walk);
      expect(after.logs).toHaveLength(1);
      expect(after.places).toEqual([hotel]);
      expect(logOf(after, "w0").placeId).toBe(hotel.id);
    });

    it("reuses a place the user chose and leaves nothing to look at", () => {
      const after = imported({ ...empty, places: [hotel] }, [photo("a")]);
      expect(after.places).toEqual([hotel]);
      expect(outcome(after, "a")).toEqual(placedAt(hotel.id));
    });

    it("leaves a photo placed from its own coordinates off the to-do list and unmarked", () => {
      const after = imported(empty, [photo("a")]);
      expect(photoOf(after, "a").estimated).toBeUndefined();
      expect(logOf(after, "a").todo).toBeUndefined();
    });
  });

  it("tells stripped coordinates apart from missing ones, and with no neighbours places neither", () => {
    const after = imported(empty, [photo("a", { coords: stripped }), photo("b", { coords: absent })]);
    expect(after.photos.map((p) => [p.contentHash, p.coords.kind]).sort()).toEqual([
      ["a", "stripped"],
      ["b", "absent"],
    ]);
    expect([outcome(after, "a"), outcome(after, "b")]).toEqual([toPlace, toPlace]);
  });

  describe("a photo without coordinates", () => {
    it("joins the log of the earlier of its neighbours when they share a place within an hour, marked estimated", () => {
      // a and c are 40 minutes apart across midnight: two visits at one place, kept apart since c
      // starts on the next day beyond the visit's gap ("One log per visit").
      const after = imported(empty, [photo("a", { capturedAt: at(23, 40) }), photo("b", { capturedAt: at(0, 0, 2), coords: absent }), photo("c", { capturedAt: at(0, 20, 2), coords: naraNearby })]);
      expect(together(after, "a", "b")).toBe(true);
      expect(together(after, "b", "c")).toBe(false);
      expect(outcome(after, "b")).toEqual(estimatedAt(logOf(after, "a").placeId));
      expect(photoOf(after, "a").estimated).toBeUndefined();
    });

    it("joins its visit's log when its neighbours are one visit, the only photo marked", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 10), coords: absent }), photo("c", { capturedAt: at(10, 20) })]);
      expect(after.logs).toHaveLength(1);
      expect(after.photos.filter((p) => p.estimated !== undefined).map((p) => p.contentHash)).toEqual(["b"]);
    });

    it("is estimated when its neighbours are exactly an hour apart", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 30), coords: absent }), photo("c", { capturedAt: at(11) })]);
      expect(photoOf(after, "b").estimated).toBe("neighbours");
    });

    it("keeps its own zone when estimated, not the place's", () => {
      const after = imported(
        empty,
        // 09:20 in Taipei is 10:20 at +09:00, between the two.
        [photo("a", { capturedAt: at(10), coordsZone: tokyo }), photo("b", { capturedAt: at(9, 20), coords: absent, offset: undefined }), photo("c", { capturedAt: at(10, 40), coordsZone: tokyo })],
      );
      expect(photoOf(after, "b").estimated).toBe("neighbours");
      expect(photoOf(after, "b").time).toMatchObject({ zone: taipei, zoneSource: "trip" });
    });

    it("goes on the to-do list when its neighbours are at different places", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 5), coords: absent }), photo("c", { capturedAt: at(10, 10), coords: todaiji })]);
      expect(outcome(after, "b")).toEqual(toPlace);
      expect(together(after, "a", "b") || together(after, "b", "c")).toBe(false);
    });

    it("goes on the to-do list with a neighbour on one side only", () => {
      const before = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 20), coords: absent })]);
      const after = imported(empty, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      expect([outcome(before, "b"), outcome(after, "b")]).toEqual([toPlace, toPlace]);
    });

    it("goes on the to-do list when neighbours at one place are more than an hour apart, as the hotel morning and night", () => {
      const day = imported(empty, [photo("a", { capturedAt: at(8) }), photo("b", { capturedAt: at(14), coords: absent }), photo("c", { capturedAt: at(21), coords: naraNearby })]);
      expect(outcome(day, "b")).toEqual(toPlace);
      const justOver = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 30), coords: absent }), photo("c", { capturedAt: at(11, 1) })]);
      expect(outcome(justOver, "b")).toEqual(toPlace);
    });

    it("is judged with the rest of a burst without coordinates, all estimated into the same log", () => {
      const burst = ["b1", "b2", "b3"].map((h, i) => photo(h, { capturedAt: at(10, 10 + i * 10), coords: absent }));
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), ...burst, photo("c", { capturedAt: at(10, 45) })]);
      const place = logOf(after, "a").placeId;
      expect(together(after, "a", "b1", "b2", "b3")).toBe(true);
      expect(["b1", "b2", "b3"].map((h) => outcome(after, h))).toEqual([estimatedAt(place), estimatedAt(place), estimatedAt(place)]);
    });

    it("counts as stripped or missing alike: a stripped photo estimated is not on the to-do list", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 20), coords: stripped }), photo("c", { capturedAt: at(10, 40) })]);
      expect(outcome(after, "b")).toEqual(estimatedAt(logOf(after, "a").placeId));
    });

    it("is never estimated when its time came from the file, and stays in a log of its own", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), fromFile("f", 10, 20), photo("c", { capturedAt: at(10, 40) })]);
      expect(photosIn(after, logOf(after, "f").id)).toEqual(["f"]);
      expect(logOf(after, "f").placeId).toBeUndefined();
      expect(photoOf(after, "f").estimated).toBeUndefined();
      expect([...(logOf(after, "f").todo ?? [])].sort()).toEqual(["no-place", "time-from-file"]);
    });
  });

  describe("neighbours that vouch for a place", () => {
    it("include photos already in the trip, joining their log", () => {
      const trip = tripWith(existing("before", 10, 0, { placeId: hotel.id }));
      const after = imported(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      expect(logOf(after, "b").id).toBe("before");
      expect(outcome(after, "b")).toEqual(estimatedAt(hotel.id));
    });

    // "No coordinates": a log the user wrote vouches at its own time, but an import never puts
    // photos into it; the photo joins the later neighbour's log instead.
    it("include a log the user placed by hand, at its own time, the photo joining the later neighbour's log", () => {
      const written = existing("written", 10, 0, { placeId: hotel.id, description: "Breakfast" }, "none");
      const trip = tripWith(written);
      const after = imported(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      expect(together(after, "b", "c")).toBe(true);
      expect(outcome(after, "b")).toEqual(estimatedAt(hotel.id));
      expect(after.logs).toContainEqual(written.log);
      expect(photosIn(after, written.log.id)).toEqual([]);
    });

    it("give the photo a log of its own at that place when both neighbours are logs the user wrote", () => {
      const morning = existing("morning", 10, 0, { placeId: hotel.id, description: "Breakfast" }, "none");
      const noon = existing("noon", 10, 40, { placeId: hotel.id, description: "Checked out" }, "none");
      const after = imported(tripWith(morning, noon), [photo("b", { capturedAt: at(10, 20), coords: absent })]);
      expect(outcome(after, "b")).toEqual(estimatedAt(hotel.id));
      expect([morning.log.id, noon.log.id]).not.toContain(logOf(after, "b").id);
      expect(photosIn(after, logOf(after, "b").id)).toEqual(["b"]);
      expect(logOf(after, "b").time.instant).toBe(instantAt(10, 20));
      expect(after.logs).toContainEqual(morning.log);
      expect(after.logs).toContainEqual(noon.log);
    });

    // Since the log the user wrote took no photos, it still vouches, and still breaks a chain,
    // in every later import, exactly as it did before the first.
    it("keep a log the user placed by hand vouching after an import estimated a photo next to it", () => {
      const written = existing("written", 10, 0, { placeId: hotel.id }, "none");
      const first = imported(tripWith(written), [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      const later = [photo("e", { capturedAt: at(9, 20) }), photo("d", { capturedAt: at(9, 40), coords: absent })];

      const after = imported(first, later, NOW + 1);
      const untouched = imported(tripWith(written), later);
      expect(outcome(untouched, "d")).toEqual(estimatedAt(hotel.id));
      expect(outcome(after, "d")).toEqual(outcome(untouched, "d"));
      expect(together(after, "d", "e")).toBe(true);
      expect(after.logs).toContainEqual(written.log);
      expect(photosIn(after, written.log.id)).toEqual([]);
    });

    it("keep a log the user placed by hand breaking a chain after an import estimated a photo next to it", () => {
      const written = existing("written", 10, 0, { placeId: hotel.id }, "none");
      const first = imported(tripWith(written), [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      const after = imported(first, [photo("u1", { capturedAt: at(9, 58), coords: absent }), photo("u2", { capturedAt: at(10, 2), coords: absent })], NOW + 1);
      expect(together(after, "u1", "u2")).toBe(false);
      expect(photosIn(after, written.log.id)).toEqual([]);
    });

    it("leave out an estimated photo, looking past it", () => {
      const trip = tripWith(existing("guessed", 10, 0, { placeId: hotel.id }, "estimated"));
      const after = imported(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      expect(outcome(after, "b")).toEqual(toPlace);
    });

    it("leave out a photo whose time came from the file, even with coordinates", () => {
      const after = imported(empty, [fromFile("f", 10, 0, nara), photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      expect(outcome(after, "b")).toEqual(toPlace);
    });

    it("leave out an existing photo whose time came from the file", () => {
      const trip = tripWith(existing("copied", 10, 0, { placeId: hotel.id, todo: ["time-from-file"] }, "file"));
      const after = imported(trip, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      expect(outcome(after, "b")).toEqual(toPlace);
    });
  });

  describe("photos that cannot be placed", () => {
    it("share one log on the to-do list while each is within five minutes of the one before", () => {
      const after = imported(empty, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 4), coords: stripped }), photo("u3", { capturedAt: at(15, 8), coords: absent })]);
      expect(after.logs).toHaveLength(1);
      expect(together(after, "u1", "u2", "u3")).toBe(true);
      expect(outcome(after, "u1")).toEqual(toPlace);
      expect(logOf(after, "u1").time.instant).toBe(instantAt(15));
    });

    it("start a new log after a gap of more than five minutes", () => {
      const after = imported(empty, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 6), coords: absent })]);
      expect(together(after, "u1", "u2")).toBe(false);
      expect([outcome(after, "u1"), outcome(after, "u2")]).toEqual([toPlace, toPlace]);
    });

    it("start a new log after a photo placed from its own coordinates between them", () => {
      const after = imported(empty, [photo("u1", { capturedAt: at(15), coords: absent }), photo("p", { capturedAt: at(15, 2), coords: todaiji }), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
      expect(together(after, "u1", "u2")).toBe(false);
      expect([outcome(after, "u1"), outcome(after, "u2")]).toEqual([toPlace, toPlace]);
    });

    it("start a new log after a log the user placed by hand between them", () => {
      const trip = tripWith(existing("written", 15, 2, { placeId: hotel.id, description: "Tea" }, "none"));
      const after = imported(trip, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
      expect(together(after, "u1", "u2")).toBe(false);
      expect(photosIn(after, "written" as LogId)).toEqual([]);
    });

    it("stay together across a photo whose time came from the file, which keeps a log of its own", () => {
      const after = imported(empty, [photo("u1", { capturedAt: at(15), coords: absent }), fromFile("f", 15, 2), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
      expect(together(after, "u1", "u2")).toBe(true);
      expect(photosIn(after, logOf(after, "f").id)).toEqual(["f"]);
    });
  });

  describe("a photo whose time came from the file", () => {
    it("is a log of its own, even a minute from another one", () => {
      const after = imported(empty, [fromFile("f1", 15, 0), fromFile("f2", 15, 1)]);
      expect(together(after, "f1", "f2")).toBe(false);
    });

    it("is placed from its own coordinates at an existing place nearby, in a log of its own", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), fromFile("f", 10, 5, naraNearby), photo("c", { capturedAt: at(10, 10) })]);
      expect(together(after, "a", "c")).toBe(true);
      expect(photosIn(after, logOf(after, "f").id)).toEqual(["f"]);
      expect(outcome(after, "f")).toEqual({ placeId: logOf(after, "a").placeId, estimated: undefined, todo: ["time-from-file"] });
    });
  });

  describe("later imports", () => {
    it("add a visit's photo to the existing log at its place within the visit's gap", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(10) })]);
      const result = importPhotos(first, [photo("b", { capturedAt: at(10, 10), coords: naraNearby })], NOW + 1);
      expect(result.contents.logs).toHaveLength(1);
      expect(logOf(result.contents, "b").id).toBe(logOf(first, "a").id);
      expect(result.summary).toMatchObject({ selected: 1, placed: 1 });
    });

    it("move a log's time to its earliest photo when an earlier photo joins it, keeping the log", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(10, 10) })]);
      const after = imported(first, [photo("z", { capturedAt: at(10), coords: naraNearby })], NOW + 1);
      expect(logOf(after, "z").id).toBe(logOf(first, "a").id);
      expect(logOf(after, "z").time.instant).toBe(instantAt(10));
    });

    it("start a new log at the same place on another day when no photo of the existing log is within the visit's gap", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(10) })]);
      const after = imported(first, [photo("b", { capturedAt: at(14, 0, 2), coords: naraNearby })], NOW + 1);
      expect(together(after, "a", "b")).toBe(false);
      expect(logOf(after, "b").placeId).toBe(logOf(after, "a").placeId);
    });

    // "One log per visit": logs kept apart before the same-day rule stay apart; b would have
    // bridged them and joins the earlier, equally near.
    it("add a photo two existing logs could take to the earlier one, never merging the two", () => {
      const trip = tripWith(existing("first", 10, 0, { placeId: hotel.id }), existing("second", 10, 40, { placeId: hotel.id }));
      const after = imported(trip, [photo("b", { capturedAt: at(10, 20), coords: naraNearby })], NOW + 1);
      expect(logOf(after, "b").id).toBe("first");
      expect(photosIn(after, "second" as LogId)).toEqual(["existing-second"]);
      expect(after.logs).toHaveLength(2);
    });

    // "One log per visit": the gap is measured to a photo in the log placed from its own
    // coordinates, never to one estimated into it.
    it("never add a visit to a log whose only photo near it in time is estimated", () => {
      // Across midnight, so the same-day rule does not join them either.
      const lunch = existing("lunch", 23, 0, { placeId: hotel.id });
      const guessed: Photo = {
        id: "photo-guessed" as PhotoId,
        tripId,
        logId: lunch.log.id,
        contentHash: "existing-guessed",
        time: { instant: instantAt(23, 40), zone: plus9, zoneSource: "metadata" },
        timeSource: "metadata",
        coords: absent,
        estimated: "neighbours",
      };
      const trip = tripWith({ log: lunch.log, photos: [...lunch.photos, guessed] });
      // b is 20 minutes after the estimated photo and an hour after the placed one.
      const after = imported(trip, [photo("b", { capturedAt: at(0, 0, 2), coords: naraNearby })]);
      expect(logOf(after, "b").id).not.toBe(lunch.log.id);
      expect(outcome(after, "b")).toEqual(placedAt(hotel.id));
      expect(photosIn(after, lunch.log.id)).toEqual(["existing-guessed", "existing-lunch"]);
    });

    it("never add photos to a log whose time came from the file", () => {
      const first = imported(empty, [fromFile("f", 10, 0, nara)]);
      const after = imported(first, [photo("b", { capturedAt: at(10, 5), coords: naraNearby })], NOW + 1);
      expect(together(after, "f", "b")).toBe(false);
      expect(outcome(after, "b")).toEqual(placedAt(logOf(after, "f").placeId));
    });

    it("never change what the user wrote on a log or the place it is at when adding photos to it", () => {
      const trip = tripWith(existing("lunch", 10, 0, { placeId: hotel.id, description: "Lunch" }));
      const after = imported(trip, [photo("b", { capturedAt: at(10, 10), coords: naraNearby })]);
      expect(logOf(after, "b")).toMatchObject({ id: "lunch", placeId: hotel.id, description: "Lunch" });
      expect(logOf(after, "b").time.instant).toBe(instantAt(10));
    });

    it("move a photo an earlier import left unplaced into the log it is estimated into, removing the emptied log", () => {
      const first = imported(empty, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      expect(outcome(first, "b")).toEqual(toPlace);
      const leftIn = logOf(first, "b").id;

      const after = imported(first, [photo("a", { capturedAt: at(10) })], NOW + 1);
      expect(together(after, "a", "b")).toBe(true);
      expect(outcome(after, "b")).toEqual(estimatedAt(logOf(first, "c").placeId));
      expect(after.logs.map((l) => l.id)).not.toContain(leftIn);
    });

    // "After import": the summary says how many photos an earlier import left that this one placed.
    it("count photos an earlier import left that they estimated apart from their own", () => {
      const first = importPhotos(empty, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(first.summary.estimatedEarlier).toBe(0);

      const second = importPhotos(first.contents, [photo("a", { capturedAt: at(10) })], NOW + 1);
      expect(second.summary).toMatchObject({ selected: 1, placed: 1, estimated: 0, estimatedEarlier: 1, toPlace: 0 });
      expect(second.newPhotoIds).toEqual([photoOf(second.contents, "a").id]);
    });

    it("place a camera's photos imported first once the phone's photos arrive", () => {
      const camera = [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("d", { capturedAt: at(15), coords: absent })];
      const phone = [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) }), photo("e", { capturedAt: at(18), coords: todaiji })];
      const first = imported(empty, camera);
      const after = imported(first, phone, NOW + 1);

      expect(together(after, "a", "b")).toBe(true);
      expect(outcome(after, "b")).toEqual(estimatedAt(logOf(after, "a").placeId));
      // d's neighbours are at different places: it stays on the list.
      expect(outcome(after, "d")).toEqual(toPlace);
      expect(after.logs.every((l) => photosIn(after, l.id).length > 0)).toBe(true);
    });

    it("add a new photo that cannot be placed to an earlier to-do log it chains with", () => {
      const first = imported(empty, [photo("u1", { capturedAt: at(15), coords: absent })]);
      const after = imported(first, [photo("u2", { capturedAt: at(15, 3), coords: absent })], NOW + 1);
      expect(after.logs).toHaveLength(1);
      expect(logOf(after, "u2").id).toBe(logOf(first, "u1").id);
      expect(outcome(after, "u2")).toEqual(toPlace);
    });

    it("merge two to-do logs a new photo bridges into the earlier one's log, removing the later", () => {
      const first = imported(empty, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u3", { capturedAt: at(15, 8), coords: absent })]);
      expect(first.logs).toHaveLength(2);
      const after = imported(first, [photo("u2", { capturedAt: at(15, 4), coords: absent })], NOW + 1);
      expect(after.logs).toHaveLength(1);
      expect(logOf(after, "u3").id).toBe(logOf(first, "u1").id);
      expect(together(after, "u1", "u2", "u3")).toBe(true);
    });

    it("split a to-do log where a new photo placed from its own coordinates falls between its photos", () => {
      const first = imported(empty, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
      expect(together(first, "u1", "u2")).toBe(true);
      const after = imported(first, [photo("p", { capturedAt: at(15, 2), coords: todaiji })], NOW + 1);
      expect(together(after, "u1", "u2")).toBe(false);
      expect([outcome(after, "u1"), outcome(after, "u2")]).toEqual([toPlace, toPlace]);
      expect(after.logs.every((l) => photosIn(after, l.id).length > 0)).toBe(true);
    });

    // "Later imports fill in, never undo": what an earlier import estimated stays, even where
    // importing everything at once would have decided differently.
    it("never undo an earlier estimate", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
      const after = imported(first, [photo("x", { capturedAt: at(10, 25), coords: todaiji })], NOW + 1);
      expect(together(after, "a", "b")).toBe(true);
      expect(outcome(after, "b")).toEqual(outcome(first, "b"));
    });

    it("leave a log's photos alone once the user dealt with it", () => {
      // No marks: a note written by hand, and a log whose to-do the user cleared.
      const note = existing("note", 10, 25, {}, "none");
      const trip = tripWith(note, existing("cleared", 10, 20, {}, "unplaced"));
      const result = importPhotos(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })], NOW);
      expect(logOf(result.contents, "existing-cleared").id).toBe("cleared");
      expect(photoOf(result.contents, "existing-cleared").estimated).toBeUndefined();
      expect(result.contents.logs).toContainEqual(note.log);
      expect(result.summary.estimatedEarlier).toBe(0);
    });

    it("never take photos from a log with a description, even one still on the to-do list", () => {
      const trip = tripWith(existing("ramen", 10, 20, { description: "Ramen", todo: ["no-place"] }, "unplaced"));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })]);
      expect(logOf(after, "existing-ramen")).toMatchObject({ id: "ramen", description: "Ramen" });
    });

    // "Logs the user has dealt with ... or written a description or a title on, are never taken
    // photos from" (spec/concepts.md, "Invariants").
    it("never take photos from a log with a title of its own, even one still on the to-do list", () => {
      const trip = tripWith(existing("ferry", 10, 20, { title: "Ferry", todo: ["no-place"] }, "unplaced"));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })]);
      expect(logOf(after, "existing-ferry")).toMatchObject({ id: "ferry", title: "Ferry" });
      expect(photosIn(after, "ferry" as LogId)).toEqual(["existing-ferry"]);
      expect(photoOf(after, "existing-ferry").estimated).toBeUndefined();
    });

    it("never regroup a titled row with no place into a new photo's row", () => {
      const trip = tripWith(existing("ferry", 15, 2, { title: "Ferry", todo: ["no-place"] }, "unplaced"));
      const after = imported(trip, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
      expect(photosIn(after, "ferry" as LogId)).toEqual(["existing-ferry"]);
      expect(after.logs.find((l) => l.id === "ferry")).toEqual(trip.logs[0]);
    });

    // "Logs the user has dealt with ..., or chosen a cover for (the user's decision, December
    // 2026), are never taken photos from" (spec/concepts.md, "Invariants").
    it("never take photos from a log with a chosen cover, even one still on the to-do list", () => {
      const trip = tripWith(existing("ferry", 10, 20, { cover: "photo-ferry" as PhotoId, todo: ["no-place"] }, "unplaced"));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })]);
      expect(logOf(after, "existing-ferry")).toMatchObject({ id: "ferry", cover: "photo-ferry" });
      expect(photosIn(after, "ferry" as LogId)).toEqual(["existing-ferry"]);
      expect(photoOf(after, "existing-ferry").estimated).toBeUndefined();
    });

    it("never regroup a row with no place and a chosen cover into a new photo's row", () => {
      const trip = tripWith(existing("ferry", 15, 2, { cover: "photo-ferry" as PhotoId, todo: ["no-place"] }, "unplaced"));
      const after = imported(trip, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
      expect(photosIn(after, "ferry" as LogId)).toEqual(["existing-ferry"]);
      expect(after.logs.find((l) => l.id === "ferry")).toEqual(trip.logs[0]);
    });

    it("leave a log alone when it is on the list only for a reason other than no place", () => {
      const trip = tripWith(existing("newer", 10, 20, { todo: ["other"] }, "unplaced"));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })]);
      expect(logOf(after, "existing-newer").id).toBe("newer");
      expect(photoOf(after, "existing-newer").estimated).toBeUndefined();
    });

    it("leave a photo whose time came from the file where it is, unplaced", () => {
      const first = imported(empty, [fromFile("f", 10, 20)]);
      const after = imported(first, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })], NOW + 1);
      expect(logOf(after, "f").id).toBe(logOf(first, "f").id);
      expect(photosIn(after, logOf(after, "f").id)).toEqual(["f"]);
      expect(outcome(after, "f")).toEqual(outcome(first, "f"));
    });
  });

  // "One log per visit": a visit's photos go into a log already at its place, whether from an
  // earlier import or from another visit of this one, when the visit is within its gap of a photo
  // in the log that vouches and nothing between the two vouches for another place. Bursts 56 m
  // apart are more than one step of a visit apart, so they are two visits at one place.
  describe("a visit at the place of a log", () => {
    it("joins a burst a minute after another at one place, a little more than a step away, into one log", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 1), coords: north(56) })]);
      expect(after.places).toHaveLength(1);
      expect(after.logs).toHaveLength(1);
      expect(together(after, "a", "b")).toBe(true);
    });

    it("joins a burst at one place exactly the visit's gap after another", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 30), coords: north(56) })]);
      expect(together(after, "a", "b")).toBe(true);
    });

    // Across midnight, so the same-day rule does not join them either.
    it("keeps a burst at one place after midnight, a second more than the visit's gap after another, a log of its own at that place", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(23, 50) }), photo("b", { capturedAt: { ...at(0, 20, 2), second: 1 }, coords: north(56) })]);
      expect(after.places).toHaveLength(1);
      expect(together(after, "a", "b")).toBe(false);
      expect(logOf(after, "b").placeId).toBe(logOf(after, "a").placeId);
    });

    it("makes going to the shop next door and back three logs at two places, however soon", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("q", { capturedAt: at(10, 10), coords: shopSpot }), photo("c", { capturedAt: at(10, 20), coords: naraNearby })]);
      expect(after.logs).toHaveLength(3);
      expect(after.places).toHaveLength(2);
      expect(together(after, "a", "c")).toBe(false);
      expect(logOf(after, "c").placeId).toBe(logOf(after, "a").placeId);
    });

    it("starts a new log when a later import comes back after a log already in the trip at another place", () => {
      const trip = tripAlsoAtShop(existing("hotel-morning", 10, 0, { placeId: hotel.id }), atShop(existing("shop", 10, 10, { placeId: shop.id })));
      const after = imported(trip, [photo("b", { capturedAt: at(10, 20), coords: naraNearby })]);
      expect(logOf(after, "b").id).not.toBe("hotel-morning");
      expect(outcome(after, "b")).toEqual(placedAt(hotel.id));
      expect(after.logs).toHaveLength(3);
    });

    // The mirror: what lies between is this import's own photo, and the log is later in time.
    it("never adds a visit to a log in the trip when this import's own photo at another place is between them", () => {
      const trip = tripAlsoAtShop(existing("hotel-later", 10, 20, { placeId: hotel.id }));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("q", { capturedAt: at(10, 10), coords: shopSpot })]);
      expect(logOf(after, "a").id).not.toBe("hotel-later");
      expect(outcome(after, "a")).toEqual(placedAt(hotel.id));
      expect(photosIn(after, "hotel-later" as LogId)).toEqual(["existing-hotel-later"]);
    });

    it("keeps two bursts of one import apart when a log the user placed by hand at another place is between them", () => {
      const trip = tripAlsoAtShop(existing("errand", 10, 10, { placeId: shop.id }, "none"));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 20), coords: north(56) })]);
      expect(together(after, "a", "c")).toBe(false);
      expect(outcome(after, "c")).toEqual(placedAt(hotel.id));
    });

    it("never adds a later import's visit to a log when a log the user placed by hand at another place is between them", () => {
      const trip = tripAlsoAtShop(existing("hotel-morning", 10, 0, { placeId: hotel.id }), existing("errand", 10, 10, { placeId: shop.id }, "none"));
      const after = imported(trip, [photo("c", { capturedAt: at(10, 20), coords: naraNearby })]);
      expect(logOf(after, "c").id).not.toBe("hotel-morning");
      expect(outcome(after, "c")).toEqual(placedAt(hotel.id));
    });

    it("joins a visit to a log through a photo this import has just added to it", () => {
      // v1 joins the log; v2 is 50 minutes after the log's own photo but 25 after v1.
      const trip = tripWith(existing("hotel-morning", 10, 0, { placeId: hotel.id }));
      const after = imported(trip, [photo("v1", { capturedAt: at(10, 25) }), photo("v2", { capturedAt: at(10, 50), coords: north(56) })]);
      expect(logOf(after, "v1").id).toBe("hotel-morning");
      expect(logOf(after, "v2").id).toBe("hotel-morning");
      expect(after.logs).toHaveLength(1);
    });

    // N is this import's log at 23:40, E the trip's at 00:20 the next day, both at the hotel; 40
    // minutes apart across midnight, so N does not join E. The visit is 56 m from both, within the
    // visit's gap of both, so it can only join one of them.
    const newAndExisting = (hour: number, minute: number, day: number) =>
      imported(tripWith(existing("hotel-later", 0, 20, { placeId: hotel.id, time: metaAt(0, 20, 2) })), [
        photo("n", { capturedAt: at(23, 40) }),
        photo("v", { capturedAt: at(hour, minute, day), coords: north(56) }),
      ]);

    it("adds a visit two logs could take to the one nearest in time, whether this import's or the trip's", () => {
      const nearerNew = newAndExisting(23, 55, 1);
      expect(together(nearerNew, "n", "v")).toBe(true);
      expect(photosIn(nearerNew, "hotel-later" as LogId)).toEqual(["existing-hotel-later"]);

      const nearerExisting = newAndExisting(0, 5, 2);
      expect(logOf(nearerExisting, "v").id).toBe("hotel-later");
      expect(together(nearerExisting, "n", "v")).toBe(false);
    });

    it("adds a visit equally near two logs to the earlier one, this import's log before the trip's", () => {
      const after = newAndExisting(0, 0, 2);
      expect(together(after, "n", "v")).toBe(true);
      expect(photosIn(after, "hotel-later" as LogId)).toEqual(["existing-hotel-later"]);
      expect(after.logs).toHaveLength(2);
    });

    it("adds a later import's visit to the nearer in time of two logs at its place, not the earlier", () => {
      const trip = tripWith(existing("first", 10, 0, { placeId: hotel.id }), existing("second", 10, 20, { placeId: hotel.id }));
      const after = imported(trip, [photo("b", { capturedAt: at(10, 25), coords: naraNearby })]);
      expect(logOf(after, "b").id).toBe("second");
      expect(photosIn(after, "first" as LogId)).toEqual(["existing-first"]);
      expect(after.logs).toHaveLength(2);
    });

    // "No coordinates": only a photo placed from its own coordinates, with a time from the photo,
    // vouches. Here the two that do not are this import's own.
    // The photo without coordinates has no place of its own, so it only guards the outcome.
    it("looks past this import's photos that do not vouch between two bursts: a file time, and a photo without coordinates", () => {
      const after = imported(empty, [
        photo("a", { capturedAt: at(10) }),
        fromFile("f", 10, 5, shopSpot),
        photo("u", { capturedAt: at(10, 10), coords: absent }),
        photo("c", { capturedAt: at(10, 20), coords: north(56) }),
      ]);
      expect(together(after, "a", "c")).toBe(true);
      expect(together(after, "a", "f")).toBe(false);
    });

    // "One log per visit": importing the second burst later gives the same log as importing both
    // together, whichever burst comes first.
    it("gives one log for two bursts at one place, a little more than a step apart, imported together or in either order", () => {
      const bursts = fc.record({ first: fc.integer({ min: 1, max: 3 }), second: fc.integer({ min: 1, max: 3 }), gap: fc.integer({ min: 1, max: 30 }), meters: fc.integer({ min: 51, max: 95 }) });
      fc.assert(
        fc.property(bursts, ({ first, second, gap, meters }) => {
          const one = Array.from({ length: first }, (_, i) => photo(`a${String(i)}`, { capturedAt: at(10, i) }));
          const start = first - 1 + gap;
          const two = Array.from({ length: second }, (_, i) => photo(`b${String(i)}`, { capturedAt: at(10, start + i), coords: north(meters) }));
          const hashes = [...one, ...two].map((p) => p.contentHash);
          for (const after of [imported(empty, [...one, ...two]), imported(imported(empty, one), two, NOW + 1), imported(imported(empty, two), one, NOW + 1)]) {
            expect(after.logs).toHaveLength(1);
            expect(together(after, ...hashes)).toBe(true);
          }
        }),
      );
    });

    // Across midnight: the log is on the next day, so only the visit's gap joins them.
    it("joins a visit to a later log in the trip exactly the visit's gap before its photo, and not a second earlier", () => {
      const trip = tripWith(existing("hotel-later", 0, 0, { placeId: hotel.id, time: metaAt(0, 0, 2) }));
      const onTime = imported(trip, [photo("a", { capturedAt: at(23, 30), coords: north(56) })]);
      expect(logOf(onTime, "a").id).toBe("hotel-later");
      const early = imported(trip, [photo("a", { capturedAt: { ...at(23, 29), second: 59 }, coords: north(56) })]);
      expect(logOf(early, "a").id).not.toBe("hotel-later");
      expect(outcome(early, "a")).toEqual(placedAt(hotel.id));
    });

    // Guards: what the rule already did, or must keep doing.

    it("gives one log for two bursts at one place imported in two goes", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(10) })]);
      const after = imported(first, [photo("b", { capturedAt: at(10, 1), coords: north(56) })], NOW + 1);
      expect(after.logs).toHaveLength(1);
      expect(together(after, "a", "b")).toBe(true);
    });

    it("joins across a log the user placed by hand at the same place", () => {
      const trip = tripWith(existing("hotel-morning", 10, 0, { placeId: hotel.id }), existing("noted", 10, 10, { placeId: hotel.id }, "none"));
      const after = imported(trip, [photo("c", { capturedAt: at(10, 20), coords: naraNearby })]);
      expect(logOf(after, "c").id).toBe("hotel-morning");
      expect(photosIn(after, "noted" as LogId)).toEqual([]);
    });

    // The unplaced photo is in a log with no place, so it only guards the outcome.
    it("joins across photos in the trip that do not vouch: estimated, a file time, or unplaced", () => {
      const trip = tripAlsoAtShop(
        existing("hotel-morning", 10, 0, { placeId: hotel.id }),
        existing("guessed", 10, 5, { placeId: shop.id }, "estimated"),
        atShop(existing("file", 10, 8, { placeId: shop.id, todo: ["time-from-file"] }, "file")),
        existing("unplaced", 10, 12, { todo: ["no-place"] }, "unplaced"),
      );
      const after = imported(trip, [photo("c", { capturedAt: at(10, 20), coords: naraNearby })]);
      expect(logOf(after, "c").id).toBe("hotel-morning");
    });

    // open-questions.md, "Close enough": a gap at the far end of a large site, more than a short
    // walk from the point the place was put at, still splits the visit. This pins that limit.
    it("keeps a burst more than a short walk from its place's point a log of its own, even a minute after a walk across a large site", () => {
      const walk = [0, 40, 80, 120, 160].map((m, i) => photo(`w${String(i)}`, { capturedAt: at(10, i * 5), coords: north(m) }));
      const after = imported(empty, [...walk, photo("far", { capturedAt: at(10, 21), coords: north(216) })]);
      const site = after.places.find((p) => p.id === logOf(after, "w0").placeId);
      // The setup holds: the place was put more than 100 m from the burst.
      expect(site && (site.lat - nara.lat) * 111_195).toBeLessThan(216 - 100);
      expect(together(after, "w4", "far")).toBe(false);
    });

    // open-questions.md, "Close enough": a later import does not cut a visit of its own at a photo
    // already in the trip at another place. This pins that limit.
    it("still chains a later import's photos at one spot across a photo already in the trip at another place", () => {
      const trip = tripAlsoAtShop(atShop(existing("shop", 10, 10, { placeId: shop.id })));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 20), coords: naraNearby })]);
      expect(together(after, "a", "c")).toBe(true);
    });
    // open-questions.md, "Close enough": a log the user placed by hand at another place does not
    // cut a visit either. This pins that limit.
    it("still chains photos at one spot across a log the user placed by hand at another place", () => {
      const trip = tripAlsoAtShop(existing("errand", 10, 5, { placeId: shop.id }, "none"));
      const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 10), coords: naraNearby })]);
      expect(together(after, "a", "c")).toBe(true);
    });

    // open-questions.md, "Close enough": something at another place at the very instant of the
    // visit's photo is not between them, since which came first is unknown. This pins that limit.
    it("joins a visit to a log across a photo at another place taken at the same instant as the visit", () => {
      const trip = tripAlsoAtShop(existing("hotel-morning", 10, 0, { placeId: hotel.id }), atShop(existing("shop", 10, 20, { placeId: shop.id })));
      const after = imported(trip, [photo("c", { capturedAt: at(10, 20), coords: naraNearby })]);
      expect(logOf(after, "c").id).toBe("hotel-morning");
    });
  });

  // "One log per visit" (December 2026): a visit also goes into a log at its place when it starts
  // on the log's day, with nothing elsewhere between. A visit's day is its first photo's local
  // date; a log's day is that of its earliest photo placed from its own coordinates with a time
  // from the photo, each read in its own zone.
  describe("visits at one place on one day", () => {
    it("joins a morning and an afternoon at one place, with nothing elsewhere between, into one log at the morning's time", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(10, 10) }), photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(after.logs).toHaveLength(1);
      expect(together(after, "a", "b", "c")).toBe(true);
      expect(logOf(after, "a").time.instant).toBe(instantAt(10));
    });

    it("keeps a morning and an afternoon at one place apart when a visit elsewhere is between: three logs at two places", () => {
      const after = imported(empty, [photo("a", { capturedAt: at(10) }), photo("t", { capturedAt: at(12), coords: todaiji }), photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(after.logs).toHaveLength(3);
      expect(after.places).toHaveLength(2);
      expect(together(after, "a", "c")).toBe(false);
      expect(logOf(after, "c").placeId).toBe(logOf(after, "a").placeId);
    });

    it("keeps same-day visits at one place apart across a log the user wrote at another place", () => {
      const errand = existing("errand", 12, 0, { placeId: shop.id }, "none");
      const oneImport = imported(tripAlsoAtShop(errand), [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(together(oneImport, "a", "c")).toBe(false);
      expect(outcome(oneImport, "c")).toEqual(placedAt(hotel.id));

      const later = imported(tripAlsoAtShop(existing("hotel-morning", 10, 0, { placeId: hotel.id }), errand), [photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(logOf(later, "c").id).not.toBe("hotel-morning");
      expect(outcome(later, "c")).toEqual(placedAt(hotel.id));
    });

    // "No coordinates": a log whose place the user set vouches at its own time, though its photo does not.
    it("keeps same-day visits at one place apart across a log whose place the user set at another place", () => {
      const shopped = existing("shopped", 12, 0, { placeId: shop.id, placeSetByUser: true }, "unplaced");
      const after = imported(tripAlsoAtShop(shopped), [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(together(after, "a", "c")).toBe(false);
      expect(outcome(after, "c")).toEqual(placedAt(hotel.id));
    });

    it("joins same-day visits at one place across photos elsewhere that do not vouch: a file time, no coordinates, an estimate", () => {
      const guessed = existing("guessed", 13, 0, { placeId: shop.id }, "estimated");
      const after = imported(tripAlsoAtShop(guessed), [
        photo("a", { capturedAt: at(10) }),
        fromFile("f", 12, 0, shopSpot),
        photo("u", { capturedAt: at(12, 30), coords: absent }),
        photo("c", { capturedAt: at(15), coords: naraNearby }),
      ]);
      expect(together(after, "a", "c")).toBe(true);
      expect(together(after, "a", "f")).toBe(false);
    });

    it("starts a new log at the same place the next day, imported together or later", () => {
      const inOne = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(9, 0, 2), coords: naraNearby })]);
      expect(together(inOne, "a", "b")).toBe(false);
      expect(logOf(inOne, "b").placeId).toBe(logOf(inOne, "a").placeId);

      const later = imported(tripWith(existing("hotel-morning", 10, 0, { placeId: hotel.id })), [photo("b", { capturedAt: at(9, 0, 2), coords: naraNearby })]);
      expect(logOf(later, "b").id).not.toBe("hotel-morning");
      expect(outcome(later, "b")).toEqual(placedAt(hotel.id));
    });

    // "A visit to a bar from 21:30 to 01:00 is one visit and one log on the day it started."
    /** Photos at the bar every 20 minutes from 21:30 on day 1 until `until` minutes after that day's midnight. */
    const bar = (until: number) => {
      const photos: PhotoReading[] = [];
      for (let m = 21 * 60 + 30; m <= until; m += 20) {
        const t = m % (24 * 60);
        photos.push(photo(`bar${String(m)}`, { capturedAt: at(Math.floor(t / 60), t % 60, m >= 24 * 60 ? 2 : 1) }));
      }
      return photos;
    };

    it("keeps a visit to a bar from 21:30 to 01:00 one log, on the day it started", () => {
      const after = imported(empty, [...bar(24 * 60 + 50), photo("last", { capturedAt: at(1, 0, 2) })]);
      expect(after.logs).toHaveLength(1);
      expect(logOf(after, "last").time.instant).toBe(instantAt(21, 30));
    });

    it("joins a visit after midnight to the evening's log only within the visit's gap of its photos", () => {
      // The bar's photos run from 21:30 to 23:50; each visit after midnight is 56 m from them,
      // more than a step of a visit, so a visit of its own.
      const evening = bar(23 * 60 + 50);
      const within = imported(empty, [...evening, photo("v", { capturedAt: at(0, 15, 2), coords: north(56) })]);
      expect(together(within, "bar1290", "v")).toBe(true);

      const beyond = imported(empty, [...evening, photo("v", { capturedAt: at(0, 30, 2), coords: north(56) }), photo("w", { capturedAt: at(9, 0, 2), coords: north(56) })]);
      expect(together(beyond, "bar1290", "v")).toBe(false);
      expect(logOf(beyond, "v").placeId).toBe(logOf(beyond, "bar1290").placeId);
      // The next morning at the same place joins the visit after midnight, on its day.
      expect(together(beyond, "v", "w")).toBe(true);
    });

    it("adds a later import's afternoon to the morning's log from an earlier import", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(10) })]);
      const after = imported(first, [photo("c", { capturedAt: at(15), coords: naraNearby })], NOW + 1);
      expect(after.logs).toHaveLength(1);
      expect(logOf(after, "c").id).toBe(logOf(first, "a").id);
    });

    it("adds a visit earlier the same day to a later log, moving the log's time to it", () => {
      const first = imported(empty, [photo("c", { capturedAt: at(15) })]);
      const after = imported(first, [photo("a", { capturedAt: at(9), coords: naraNearby })], NOW + 1);
      expect(after.logs).toHaveLength(1);
      expect(logOf(after, "a").id).toBe(logOf(first, "c").id);
      expect(logOf(after, "a").time.instant).toBe(instantAt(9));
    });

    // "A log the user wrote (with a place and no photos), or whose time the user set, never takes a visit."
    it("never adds a same-day visit to a log whose time the user set, keeping its time", () => {
      const item = existing("set", 10, 0, { placeId: hotel.id });
      const userTime = { instant: instantAt(10, 5), zone: plus9, zoneSource: "user" as const };
      const trip = tripWith({ log: { ...item.log, time: userTime, timeSetByUser: true }, photos: item.photos });
      const after = imported(trip, [photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(logOf(after, "c").id).not.toBe("set");
      expect(outcome(after, "c")).toEqual(placedAt(hotel.id));
      expect(photosIn(after, "set" as LogId)).toEqual(["existing-set"]);
      expect(after.logs.find((l) => l.id === "set")?.time).toEqual(userTime);
    });

    it("never adds a same-day visit to a log the user wrote at its place", () => {
      const written = existing("written", 10, 0, { placeId: hotel.id, description: "Breakfast" }, "none");
      const after = imported(tripWith(written), [photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(logOf(after, "c").id).not.toBe("written");
      expect(outcome(after, "c")).toEqual(placedAt(hotel.id));
      expect(after.logs).toContainEqual(written.log);
    });

    it("never adds a same-day visit to a log whose only photo has a time from the file", () => {
      const copied = existing("copied", 10, 0, { placeId: hotel.id, todo: ["time-from-file"] }, "file");
      const after = imported(tripWith(copied), [photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(logOf(after, "c").id).not.toBe("copied");
      expect(outcome(after, "c")).toEqual(placedAt(hotel.id));
      expect(photosIn(after, "copied" as LogId)).toEqual(["existing-copied"]);
    });

    it.each<[string, Partial<Log>]>([
      ["wrote a description on", { description: "Lunch" }],
      ["wrote a title on", { title: "Lunch with Mei" }],
      ["moved photos into or out of", { photosSetByUser: true }],
      ["placed or confirmed", { placeSetByUser: true }],
    ])("adds a same-day visit to a log the user %s, changing nothing the user wrote", (_, fields) => {
      const kept = existing("kept", 10, 0, { placeId: hotel.id, ...fields });
      const after = imported(tripWith(kept), [photo("c", { capturedAt: at(15), coords: naraNearby })]);
      expect(logOf(after, "c")).toMatchObject({ ...kept.log });
      expect(photosIn(after, "kept" as LogId)).toEqual(["c", "existing-kept"]);
    });

    // A log's day is that of its earliest photo that counts, not of its time: here its time is an
    // estimated photo's late the evening before.
    it("reads a log's day from its earliest photo placed from its own coordinates, not from an earlier estimated one", () => {
      // The user moved the estimated photo in, so the log holds photos a day apart.
      const log: Log = { id: "mixed" as LogId, tripId, time: metaAt(23, 50, 1), createdAt: 0, placeId: hotel.id, photosSetByUser: true };
      const photos: Photo[] = [
        { id: "photo-guess" as PhotoId, tripId, logId: log.id, contentHash: "existing-guess", time: metaAt(23, 50, 1), timeSource: "metadata", coords: absent, estimated: "neighbours" },
        { id: "photo-placed" as PhotoId, tripId, logId: log.id, contentHash: "existing-placed", time: metaAt(9, 0, 2), timeSource: "metadata", coords: nara },
      ];
      const after = imported(tripWith({ log, photos }), [photo("c", { capturedAt: at(15, 0, 2), coords: naraNearby })]);
      expect(logOf(after, "c").id).toBe("mixed");
    });

    // "Each read in its own zone": the visit's first photo says 23:00 at +07:00, which is 01:00 the
    // next day at +09:00, the zone of the log's photo at 22:00.
    it("reads a visit's day in its own photo's zone", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(22) })]);
      const after = imported(first, [photo("c", { capturedAt: at(23), offset: { kind: "offset", minutes: 420 }, coords: naraNearby })], NOW + 1);
      expect(together(after, "a", "c")).toBe(true);
    });

    // The log's photo says 00:30 on day 2 at +09:00, which is 22:30 on day 1 at +07:00, the zone of
    // the visit an hour later: read in the visit's zone, they would share a day.
    it("reads a log's day in its own photo's zone", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(0, 30, 2) })]);
      const after = imported(first, [photo("c", { capturedAt: at(23, 30), offset: { kind: "offset", minutes: 420 }, coords: naraNearby })], NOW + 1);
      expect(together(after, "a", "c")).toBe(false);
    });

    // "Importing in parts gives the same logs as importing together, with two exceptions." These
    // pin those limits.
    it("lets a later import's photo bridge two logs at one place across midnight join only the earlier", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(23) }), photo("b", { capturedAt: at(0, 0, 2), coords: north(56) })]);
      expect(together(first, "a", "b")).toBe(false);
      const after = imported(first, [photo("x", { capturedAt: at(23, 30), coords: north(25) })], NOW + 1);
      expect(together(after, "a", "x")).toBe(true);
      expect(together(after, "a", "b")).toBe(false);
      // Imported together, the three are one visit.
      expect(imported(empty, [photo("a", { capturedAt: at(23) }), photo("x", { capturedAt: at(23, 30), coords: north(25) }), photo("b", { capturedAt: at(0, 0, 2), coords: north(56) })]).logs).toHaveLength(1);
    });

    it("never splits a log when a later import adds a photo elsewhere between its photos", () => {
      const first = imported(empty, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(15) })]);
      const after = imported(first, [photo("shop", { capturedAt: at(12), coords: todaiji })], NOW + 1);
      expect(together(after, "a", "c")).toBe(true);
      expect(together(after, "a", "shop")).toBe(false);
      expect(after.logs).toHaveLength(2);
    });

    // "When two logs qualify, the one nearest in time takes the visit, the earlier on a tie. Logs
    // already in the trip are never merged with each other."
    describe("two logs already in the trip at one place on one day", () => {
      const twoLogs = () => tripWith(existing("morning", 10, 0, { placeId: hotel.id }), existing("noon", 12, 0, { placeId: hotel.id }));
      const visitAt = (hour: number, minute = 0) => imported(twoLogs(), [photo("v", { capturedAt: at(hour, minute), coords: naraNearby })]);

      it("add a visit to the nearer in time, never merging them", () => {
        expect(logOf(visitAt(15), "v").id).toBe("noon");
        expect(logOf(visitAt(10, 50), "v").id).toBe("morning");
        for (const after of [visitAt(15), visitAt(10, 50)]) {
          expect(after.logs).toHaveLength(2);
          expect(photosIn(after, "morning" as LogId)).toContain("existing-morning");
          expect(photosIn(after, "noon" as LogId)).toContain("existing-noon");
        }
      });

      it("add a visit equally near both to the earlier", () => {
        const after = visitAt(11);
        expect(logOf(after, "v").id).toBe("morning");
        expect(photosIn(after, "noon" as LogId)).toEqual(["existing-noon"]);
        expect(after.logs).toHaveLength(2);
      });
    });
  });

  it("creates one photo for the same photo selected twice or already in the trip, changing nothing the second time", () => {
    const first = importPhotos(empty, [photo("a"), photo("a")], NOW);
    expect(first.contents.photos).toHaveLength(1);
    expect(first.summary.duplicates).toBe(1);
    const again = importPhotos(first.contents, [photo("a")], NOW);
    expect(again.contents).toEqual(first.contents);
    expect(again.newPhotoIds).toEqual([]);
    expect(again.summary.duplicates).toBe(1);
  });

  // "After import": the summary counts photos, not logs.
  it("summarizes photos placed from their coordinates, estimated, left to place and already there", () => {
    const result = importPhotos(
      empty,
      [
        photo("a", { capturedAt: at(10) }),
        photo("a2", { capturedAt: at(10, 5), coords: naraNearby }),
        photo("b", { capturedAt: at(10, 20), coords: stripped }),
        photo("c", { capturedAt: at(10, 40) }),
        photo("d", { capturedAt: at(15), coords: absent }),
        photo("e", { capturedAt: undefined, coords: absent }),
        photo("a", { capturedAt: at(10) }),
      ],
      NOW,
    );
    expect(result.summary).toEqual({ selected: 7, placed: 3, estimated: 1, toPlace: 2, duplicates: 1, estimatedEarlier: 0 });
  });
});

// What the user did by editing (spec/features/timeline.md, "Editing a log"; photo-import.md,
// "Placing photos", "Dealing with the to-do list"; spec/concepts.md, "Invariants") and how later
// imports treat it.
describe("importPhotos after the user's edits", () => {
  const userAt = (hour: number, minute = 0) => ({ instant: instantAt(hour, minute), zone: plus9, zoneSource: "user" as const });
  const withGap = (minutes: number): TripContents => ({ ...empty, trip: { ...empty.trip, unplacedGapMinutes: minutes } });

  // "One log per visit": a log whose time the user set never takes a visit, even within its gap.
  it("never adds a visit to a log whose time the user set, keeping its time", () => {
    const item = existing("set", 10, 30, { placeId: hotel.id });
    const trip = tripWith({ log: { ...item.log, time: userAt(10, 40), timeSetByUser: true }, photos: item.photos });
    const after = imported(trip, [photo("z", { capturedAt: at(10, 25), coords: naraNearby })]);
    expect(logOf(after, "z").id).not.toBe("set");
    expect(outcome(after, "z")).toEqual(placedAt(hotel.id));
    expect(photosIn(after, "set" as LogId)).toEqual(["existing-set"]);
    expect(after.logs.find((l) => l.id === "set")).toMatchObject({ time: userAt(10, 40), timeSetByUser: true });
  });

  it("still moves a log's time to an earlier photo when the user did not set it", () => {
    const after = imported(tripWith(existing("plain", 10, 30, { placeId: hotel.id })), [photo("z", { capturedAt: at(10, 25), coords: naraNearby })]);
    expect(logOf(after, "z").id).toBe("plain");
    expect(logOf(after, "z").time.instant).toBe(instantAt(10, 25));
  });

  // "Logs the user has dealt with (placed, confirmed, edited, split or moved photos in or out of)
  // ... are never taken photos from."
  it.each<[string, Partial<Log>]>([
    ["timed", { timeSetByUser: true }],
    ["split, or moved photos in or out of", { photosSetByUser: true }],
  ])("never takes photos from a log with no place the user %s", (_, fields) => {
    const trip = tripWith(existing("dealt", 10, 20, { todo: ["no-place"], ...fields }, "unplaced"));
    const after = imported(trip, [photo("a", { capturedAt: at(10) }), photo("c", { capturedAt: at(10, 40) })]);
    expect(logOf(after, "existing-dealt").id).toBe("dealt");
    expect(photoOf(after, "existing-dealt").estimated).toBeUndefined();
    expect(photosIn(after, "dealt" as LogId)).toEqual(["existing-dealt"]);
  });

  it("never regroups a row with no place the user split into a new photo's row", () => {
    const trip = tripWith(existing("split", 15, 2, { todo: ["no-place"], photosSetByUser: true }, "unplaced"));
    const after = imported(trip, [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
    expect(photosIn(after, "split" as LogId)).toEqual(["existing-split"]);
  });

  // "No coordinates": "a log the user placed by hand, or whose place the user set or confirmed,
  // vouches at its own time."
  it("estimates a photo next to a log whose place the user confirmed, though its own photos do not vouch, joining that log", () => {
    const confirmed = existing("confirmed", 10, 0, { placeId: hotel.id, placeSetByUser: true }, "unplaced");
    const after = imported(tripWith(confirmed), [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
    expect(outcome(after, "b")).toEqual(estimatedAt(hotel.id));
    expect(logOf(after, "b").id).toBe("confirmed");
  });

  it("does not estimate from a log whose only photo was estimated until the user confirms its place", () => {
    const guessed = existing("guessed", 10, 0, { placeId: hotel.id }, "estimated");
    const after = imported(tripWith(guessed), [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
    expect(outcome(after, "b")).toEqual(toPlace);
  });

  it("breaks a chain of photos with no place at a log whose place the user set", () => {
    const given = existing("given", 15, 2, { placeId: hotel.id, placeSetByUser: true }, "unplaced");
    const after = imported(tripWith(given), [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 4), coords: absent })]);
    expect(together(after, "u1", "u2")).toBe(false);
  });

  // R3, R9: a log the user placed or confirmed can still take in a visit; its place stays.
  it("adds a visit to a log the user placed, keeping its place", () => {
    const placed = existing("placed", 10, 0, { placeId: hotel.id, placeSetByUser: true });
    const after = imported(tripWith(placed), [photo("b", { capturedAt: at(10, 10), coords: naraNearby })]);
    expect(logOf(after, "b")).toMatchObject({ id: "placed", placeId: hotel.id, placeSetByUser: true });
  });

  it("keeps vouching at its own time for a log written by hand that the user moved a photo into", () => {
    // A log written by hand that the user moved a photo into has photos now, and keeps its time
    // and its place as the user's: it still vouches at its own time.
    const kept = existing("kept", 10, 0, { placeId: hotel.id, timeSetByUser: true, placeSetByUser: true, photosSetByUser: true }, "unplaced");
    const after = imported(tripWith(kept), [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
    expect(outcome(after, "b")).toEqual(estimatedAt(hotel.id));
    expect(logOf(after, "existing-kept")).toMatchObject({ id: "kept", time: kept.log.time });
  });

  // "Time is right" changes only the mark: the photo's time still came from the file, so it still
  // never vouches (photo-import.md, "Dealing with the to-do list").
  it("still never estimates from a photo whose file time the user confirmed", () => {
    const confirmed = existing("copied", 10, 0, { placeId: hotel.id }, "file");
    const after = imported(tripWith(confirmed), [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })]);
    expect(outcome(after, "b")).toEqual(toPlace);
  });

  // "Photos that cannot be placed ... chain in time, each within the trip's gap of the one before
  // (five minutes unless the user chose otherwise)."
  it("chains photos with no place within the gap the trip chose", () => {
    const twenty = [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 20), coords: absent })];
    expect(together(imported(withGap(30), twenty), "u1", "u2")).toBe(true);
    expect(together(imported(withGap(5), twenty), "u1", "u2")).toBe(false);
  });

  it("makes each photo with no place its own log when the trip's gap is off", () => {
    const after = imported(withGap(0), [photo("u1", { capturedAt: at(15), coords: absent }), photo("u2", { capturedAt: at(15, 1), coords: absent })]);
    expect(together(after, "u1", "u2")).toBe(false);
    expect([outcome(after, "u1"), outcome(after, "u2")]).toEqual([toPlace, toPlace]);
  });

  it("keeps the trip's gap as it was", () => {
    expect(imported(withGap(30), [photo("a")]).trip.unplacedGapMinutes).toBe(30);
  });
});

// A photo added to a log by hand (photo-import.md, "Overview"; timeline.md, "Editing a log",
// "Adding photos"): it stays where the user put it, and one with coordinates and a time from the
// photo counts as placed from its own coordinates at its log's place, so it vouches for that place
// and a later visit there can join its log. Its own coordinates here are about 1 km away, at
// Todai-ji, so a rule reading them rather than its log's place would decide otherwise.
describe("importPhotos after a photo added by hand", () => {
  /** `contents` with `readings` added by hand to the log `logId`, as the edit form saves them. */
  const handAdded = (contents: TripContents, logId: string, readings: PhotoReading[]): TripContents =>
    editLog(
      contents,
      { logId: logId as LogId, time: { kind: "kept" }, place: { kind: "kept" }, moves: [], add: readings },
      { newPlace: () => "new-place" as PlaceId, newLog: () => "new-log" as LogId },
      NOW,
    );
  // A log at the hotel whose only photo was estimated: on its own it vouches for nothing.
  const guessed = () => tripWith(existing("guessed", 9, 50, { placeId: hotel.id }, "estimated"));
  const far = photo("by-hand", { capturedAt: at(10), coords: todaiji });

  it("neither moves nor re-places a photo added by hand, nor marks it estimated", () => {
    const before = handAdded(guessed(), "guessed", [far]);
    const after = imported(before, [photo("t", { capturedAt: at(10, 2), coords: todaiji }), photo("n", { capturedAt: at(10, 4), coords: absent })], NOW + 1);
    expect(logOf(after, "by-hand")).toMatchObject({ id: "guessed", placeId: hotel.id });
    expect(photoOf(after, "by-hand")).toEqual(photoOf(before, "by-hand"));
    expect(logOf(after, "t").id).not.toBe("guessed");
  });

  it("changes nothing when a photo added by hand is imported again", () => {
    const before = handAdded(guessed(), "guessed", [far]);
    const again = importPhotos(before, [far], NOW + 1);
    expect(again.contents).toEqual(before);
    expect(again.newPhotoIds).toEqual([]);
  });

  it("vouches for its log's place at its own time, so a photo with no coordinates between it and the hotel is estimated there", () => {
    const before = handAdded(guessed(), "guessed", [far]);
    const after = imported(before, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW + 1);
    expect(outcome(after, "b")).toEqual(estimatedAt(hotel.id));
    // Without the photo added by hand, nothing vouches before it and it is left to place.
    const without = imported(guessed(), [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW + 1);
    expect(outcome(without, "b")).toEqual(toPlace);
  });

  it("does not vouch when its time came from the file", () => {
    const undated = fromFile("by-hand", 10, 0, todaiji);
    const before = handAdded(guessed(), "guessed", [undated]);
    expect(logOf(before, "by-hand").id).toBe("guessed");
    const after = imported(before, [photo("b", { capturedAt: at(10, 20), coords: absent }), photo("c", { capturedAt: at(10, 40) })], NOW + 1);
    expect(outcome(after, "b")).toEqual(toPlace);
  });

  it("lets a later visit to its log's place join its log", () => {
    const before = handAdded(guessed(), "guessed", [far]);
    const after = imported(before, [photo("v", { capturedAt: at(10, 5), coords: naraNearby })], NOW + 1);
    expect(logOf(after, "v").id).toBe("guessed");
    // Without it, the log's estimated photo cannot take a visit in: the visit gets a log of its own.
    expect(logOf(imported(guessed(), [photo("v", { capturedAt: at(10, 5), coords: naraNearby })], NOW + 1), "v").id).not.toBe("guessed");
  });
});

describe("importPhotos properties", () => {
  const coords = fc.oneof(
    fc.record({ kind: fc.constant("present" as const), lat: fc.double({ min: 34.68, max: 34.7, noNaN: true }), lng: fc.double({ min: 135.83, max: 135.85, noNaN: true }) }),
    fc.constant({ kind: "absent" as const }),
    fc.constant({ kind: "stripped" as const }),
  );
  const reading = fc.record({
    contentHash: fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h"),
    capturedAt: fc.option(
      fc.record({ year: fc.constant(2026), month: fc.constant(10), day: fc.integer({ min: 1, max: 3 }), hour: fc.integer({ min: 0, max: 23 }), minute: fc.constantFrom(0, 3, 20, 40), second: fc.constant(0) }),
      { nil: undefined },
    ),
    offset: fc.option(fc.constant(plus9), { nil: undefined }),
    coords,
    modifiedAt: fc.integer({ min: Date.UTC(2026, 9, 1), max: Date.UTC(2026, 9, 4) }),
  });
  // Same content means the same file, so the same reading.
  const selection = fc.array(reading, { maxLength: 12 }).map((rs) => [...new Map(rs.map((r) => [r.contentHash, r])).values()]);

  it("changes nothing when the same photos are imported again", () => {
    fc.assert(
      fc.property(selection, (photos) => {
        const once = imported(empty, photos);
        const again = importPhotos(once, photos, NOW + 1);
        expect(again.contents).toEqual(once);
        expect(again.newPhotoIds).toEqual([]);
        expect(again.summary.duplicates).toBe(photos.length);
      }),
    );
  });

  it("gives the same result whatever order the photos were selected in", () => {
    fc.assert(
      fc.property(selection.chain((photos) => fc.tuple(fc.constant(photos), fc.shuffledSubarray(photos, { minLength: photos.length }))), ([photos, shuffled]) => {
        expect(importPhotos(empty, shuffled, NOW)).toEqual(importPhotos(empty, photos, NOW));
      }),
    );
  });

  // principles.md, "Never trust metadata": a photo is not dropped and not silently placed.
  // concepts.md, "Invariants" and "Photo": a photo belongs to exactly one log, and a log's time is
  // its earliest photo's. photo-import.md: a log an import made is never left with no photos.
  it("keeps every photo, in a log at its earliest photo's time, placed only from its coordinates or by a marked estimate", () => {
    fc.assert(
      fc.property(selection, fc.nat(), (photos, cut) => {
        const split = cut % (photos.length + 1);
        const after = imported(imported(empty, photos.slice(0, split)), photos.slice(split), NOW + 1);

        expect(after.photos.map((p) => p.contentHash).sort()).toEqual(photos.map((r) => r.contentHash).sort());
        for (const log of after.logs) {
          const own = after.photos.filter((p) => p.logId === log.id);
          expect(own.length).toBeGreaterThan(0);
          expect(log.time.instant).toBe(Math.min(...own.map((p) => p.time.instant)));
        }
        for (const p of after.photos) {
          const log = logOf(after, p.contentHash);
          if (log.placeId === undefined) expect(log.todo ?? []).toContain("no-place");
          else expect(p.coords.kind === "present" || p.estimated !== undefined).toBe(true);
        }
      }),
    );
  });

  // The same two properties over trips the user has worked on: logs whose time, place or photos
  // the user set (spec/concepts.md, "Invariants") and a gap the user chose
  // (photo-import.md, "Dealing with the to-do list").
  const gap = fc.constantFrom<number | undefined>(undefined, 0, 5, 30);
  const flags = fc.array(fc.record({ time: fc.boolean(), place: fc.boolean(), photos: fc.boolean() }), { maxLength: 12 });
  /** The trip after importing `photos` with the gap chosen, then the user's marks on its logs. */
  function workedOn(photos: PhotoReading[], minutes: number | undefined, marks: { time: boolean; place: boolean; photos: boolean }[]): TripContents {
    const start: TripContents = { ...empty, trip: { ...empty.trip, ...(minutes !== undefined && { unplacedGapMinutes: minutes }) } };
    const base = imported(start, photos);
    return {
      ...base,
      logs: base.logs.map((l, i) => {
        const m = marks[i];
        if (!m) return l;
        return { ...l, ...(m.time && { timeSetByUser: true as const }), ...(m.place && l.placeId !== undefined && { placeSetByUser: true as const }), ...(m.photos && { photosSetByUser: true as const }) };
      }),
    };
  }
  const split = selection.chain((photos) => fc.tuple(fc.constant(photos), fc.nat({ max: photos.length })));

  it("changes nothing when the same photos are imported again into a trip the user has worked on", () => {
    fc.assert(
      fc.property(split, gap, flags, ([photos, cut], minutes, marks) => {
        const base = workedOn(photos.slice(0, cut), minutes, marks);
        const once = imported(base, photos.slice(cut), NOW + 1);
        const again = importPhotos(once, photos.slice(cut), NOW + 2);
        expect(again.contents).toEqual(once);
        expect(again.newPhotoIds).toEqual([]);
      }),
    );
  });

  it("gives the same result whatever order the photos were selected in, into a trip the user has worked on", () => {
    fc.assert(
      fc.property(
        split.chain(([photos, cut]) => fc.tuple(fc.constant(photos), fc.constant(cut), fc.shuffledSubarray(photos.slice(cut), { minLength: photos.length - cut }))),
        gap,
        flags,
        ([photos, cut, shuffled], minutes, marks) => {
          const base = workedOn(photos.slice(0, cut), minutes, marks);
          expect(importPhotos(base, shuffled, NOW + 1)).toEqual(importPhotos(base, photos.slice(cut), NOW + 1));
        },
      ),
    );
  });

  // "One log per visit": "importing in parts gives the same logs as importing together", with two
  // exceptions that a split by time, in daytime hours, cannot reach: bridging across midnight, and
  // a later import adding a stop between photos already in one log. Photos are at two to four
  // spots more than 2 km apart, each within 20 m of its spot, with a time from the photo.
  it("gives the same logs and places when a selection is imported in two parts split by time, in either order", () => {
    const spotsFar = [0, 1, 2, 3].map((k) => ({ lat: 34.68 + k * 0.02, lng: 135.84 }));
    const shot = (spotCount: number) =>
      fc.record({
        day: fc.integer({ min: 1, max: 3 }),
        minuteOfDay: fc.integer({ min: 8 * 60, max: 20 * 60 }),
        spot: fc.integer({ min: 0, max: spotCount - 1 }),
        // Up to about 13 m north and 11 m east: always within 20 m of the spot.
        dLat: fc.integer({ min: -12, max: 12 }),
        dLng: fc.integer({ min: -12, max: 12 }),
      });
    const day = fc
      .integer({ min: 2, max: 4 })
      .chain((spotCount) => fc.uniqueArray(shot(spotCount), { minLength: 1, maxLength: 10, selector: (r) => r.day * 10_000 + r.minuteOfDay }))
      .chain((shots) => fc.tuple(fc.constant(shots), fc.nat({ max: shots.length })));

    /** Which photos share a log, and which share a place, each as sorted groups of hashes. */
    const grouping = (c: TripContents) => {
      const groups = (key: (h: string) => string | undefined) => {
        const by = new Map<string | undefined, string[]>();
        for (const p of c.photos) by.set(key(p.contentHash), [...(by.get(key(p.contentHash)) ?? []), p.contentHash]);
        return [...by.values()].map((g) => g.sort().join(",")).sort();
      };
      return { logs: groups((h) => logOf(c, h).id), places: groups((h) => logOf(c, h).placeId) };
    };

    fc.assert(
      fc.property(day, ([shots, cut]) => {
        const ordered = [...shots].sort((a, b) => a.day - b.day || a.minuteOfDay - b.minuteOfDay);
        const readings = ordered.map((r, i) => {
          const spot = spotsFar[r.spot] ?? { lat: 34.68, lng: 135.84 };
          return photo(`p${String(i)}`, {
            capturedAt: at(Math.floor(r.minuteOfDay / 60), r.minuteOfDay % 60, r.day),
            coords: { kind: "present", lat: spot.lat + r.dLat / 100_000, lng: spot.lng + r.dLng / 100_000 },
          });
        });
        const before = readings.slice(0, cut);
        const after = readings.slice(cut);
        const all = grouping(imported(empty, readings));
        expect(grouping(imported(imported(empty, before), after, NOW + 1))).toEqual(all);
        expect(grouping(imported(imported(empty, after), before, NOW + 1))).toEqual(all);
      }),
    );
  });

  // concepts.md, "Invariants": what the user set is never re-inferred by a later import.
  it("never takes photos from a log the user worked on, and keeps a time the user set", () => {
    fc.assert(
      fc.property(split, gap, flags, ([photos, cut], minutes, marks) => {
        const base = workedOn(photos.slice(0, cut), minutes, marks);
        const after = imported(base, photos.slice(cut), NOW + 1);
        for (const l of base.logs) {
          if (!l.timeSetByUser && !l.placeSetByUser && !l.photosSetByUser) continue;
          const now = after.logs.find((x) => x.id === l.id);
          expect(now).toBeDefined();
          for (const p of base.photos.filter((q) => q.logId === l.id)) expect(photoOf(after, p.contentHash).logId).toBe(l.id);
          expect(now?.placeId).toBe(l.placeId);
          if (l.timeSetByUser) expect(now?.time).toEqual(l.time);
        }
      }),
    );
  });
});

// spec/features/photo-import.md, "Reading metadata" (the camera) and "Correcting a camera's clock"
// ("later imports shift the camera's new photos by it before placing them"; photos with no camera,
// and photos whose time came from the file, are never corrected).
describe("importPhotos and a camera's clock", () => {
  const SONY = "SONY ILCE-6000";
  const sony = (hash: string, hour: number, minute: number, overrides: Partial<PhotoReading> = {}) => photo(hash, { camera: SONY, capturedAt: at(hour, minute), coords: absent, ...overrides });
  const corrected = (offsetMinutes: number, camera = SONY): TripContents => ({ ...empty, trip: { ...empty.trip, cameraClocks: [{ camera, offsetMinutes }] } });
  const placeAt = (c: TripContents, spot: { lat: number; lng: number }) => c.places.find((p) => Math.abs(p.lat - spot.lat) < 0.0005 && Math.abs(p.lng - spot.lng) < 0.0005)?.id;

  it("keeps the camera the reading names on the photo, and none when it names none", () => {
    const after = imported(empty, [photo("a", { camera: SONY }), photo("b", { capturedAt: at(13) })]);
    expect(photoOf(after, "a").camera).toBe(SONY);
    expect(photoOf(after, "b").camera).toBeUndefined();
  });

  it("shifts a new photo of a corrected camera by its correction, keeping the zone it recorded", () => {
    const after = imported(corrected(60), [sony("s", 10, 0, { coords: nara })]);
    expect(photoOf(after, "s").time).toEqual({ instant: instantAt(11), zone: plus9, zoneSource: "metadata" });
    expect(logOf(after, "s").time.instant).toBe(instantAt(11));
  });

  it("shifts a camera that was ahead back by its correction", () => {
    expect(photoOf(imported(corrected(-30), [sony("s", 10, 0, { coords: nara })]), "s").time.instant).toBe(instantAt(9, 30));
  });

  it("does not shift photos of another camera, with no camera, or whose time came from the file", () => {
    const after = imported(corrected(60), [
      photo("other", { camera: "Canon EOS R5", capturedAt: at(10) }),
      photo("none", { capturedAt: at(10, 5) }),
      sony("file", 10, 10, { capturedAt: undefined, offset: undefined, modifiedAt: instantAt(10, 10) }),
    ]);
    expect(photoOf(after, "other").time.instant).toBe(instantAt(10));
    expect(photoOf(after, "none").time.instant).toBe(instantAt(10, 5));
    expect(photoOf(after, "file").time.instant).toBe(instantAt(10, 10));
  });

  it("places a corrected camera's photo by its corrected time", () => {
    // The phone was at Todai-ji around 10:00 and in Nara Park around 11:00; the camera, an hour behind, says 10:00.
    const readings = [
      photo("t1", { capturedAt: at(9, 50), coords: todaiji }),
      photo("t2", { capturedAt: at(10, 10), coords: todaiji }),
      photo("n1", { capturedAt: at(10, 50), coords: nara }),
      photo("n2", { capturedAt: at(11, 10), coords: nara }),
      sony("s", 10, 0),
    ];
    const uncorrected = imported(empty, readings);
    expect(outcome(uncorrected, "s")).toEqual(estimatedAt(placeAt(uncorrected, todaiji)));
    const after = imported(corrected(60), readings);
    expect(outcome(after, "s")).toEqual(estimatedAt(placeAt(after, nara)));
    expect(together(after, "n1", "s")).toBe(true);
  });

  // spec/trip-format.md, "trip.json" (photos): each photo on its camera's clock records the
  // correction applied to its time (`clockApplied`, whole minutes), so a merge with another
  // device's correction can tell what to move (spec/features/sync.md, "Conflicts").
  it("records on a new photo of a corrected camera the correction it shifted it by", () => {
    expect(photoOf(imported(corrected(60), [sony("s", 10, 0, { coords: nara })]), "s").clockApplied).toBe(60);
    expect(photoOf(imported(corrected(-30), [sony("s", 10, 0, { coords: nara })]), "s").clockApplied).toBe(-30);
  });

  it("records no correction on a new photo of a camera never corrected, nor on one with no camera or a time from the file", () => {
    const after = imported(corrected(60), [
      photo("other", { camera: "Canon EOS R5", capturedAt: at(10) }),
      photo("none", { capturedAt: at(10, 5) }),
      sony("file", 10, 10, { capturedAt: undefined, offset: undefined, modifiedAt: instantAt(10, 10) }),
    ]);
    expect(photoOf(after, "other").clockApplied ?? 0).toBe(0);
    expect(photoOf(after, "none")).not.toHaveProperty("clockApplied");
    expect(photoOf(after, "file")).not.toHaveProperty("clockApplied");
  });

  it("keeps the trip's corrections as they were", () => {
    expect(imported(corrected(60), [sony("s", 10, 0)]).trip.cameraClocks).toEqual([{ camera: SONY, offsetMinutes: 60 }]);
  });

  // spec/implementation-guidelines.md, "Properties": importing the same photos twice changes nothing.
  it("changes nothing when a corrected camera's photos are imported again", () => {
    const readings = [photo("n1", { capturedAt: at(10, 50), coords: nara }), photo("n2", { capturedAt: at(11, 10), coords: nara }), sony("s", 10, 0)];
    const once = imported(corrected(60), readings);
    expect(imported(once, readings, NOW + 1)).toEqual(once);
  });
});

// photo-import.md, "Dealing with the to-do list", "Places to find": "An import never takes photos
// from, or removes, a log with a place to find: its photos are the user's." Its photos here have no
// coordinates and no mark the user dealt with, so a rule that only looked at those would regroup
// them with a new photo with no place, or estimate them from their neighbours.
describe("importPhotos with a place to find", () => {
  const stall = { name: "Tofu stall", area: "Saga" };

  it.each<[string, PhotoReading[]]>([
    ["a photo with no place a minute later", [photo("u", { capturedAt: at(15, 3), coords: absent })]],
    ["photos at a place on both sides", [photo("a", { capturedAt: at(14, 50) }), photo("c", { capturedAt: at(15, 10) })]],
    ["a photo at a place a minute later", [photo("b", { capturedAt: at(15, 3), coords: naraNearby })]],
  ])("never takes photos from it, for %s", (_, readings) => {
    const finding = existing("finding", 15, 2, { toFind: stall }, "unplaced");
    const after = imported(tripWith(finding), readings);
    const kept = logOf(after, "existing-finding");
    expect(kept).toMatchObject({ id: "finding", toFind: stall });
    expect(kept.placeId).toBeUndefined();
    expect(photosIn(after, "finding" as LogId)).toContain("existing-finding");
    expect(photoOf(after, "existing-finding").estimated).toBeUndefined();
  });

  it("never removes one, with photos or without", () => {
    const withPhoto = existing("finding", 15, 2, { toFind: stall }, "unplaced");
    const without = existing("written", 16, 0, { toFind: { name: "Kissa Master" } }, "none");
    const after = imported(tripWith(withPhoto, without), [photo("u", { capturedAt: at(15, 3), coords: absent }), photo("v", { capturedAt: at(16), coords: absent })]);
    expect(after.logs.find((l) => l.id === "finding")?.toFind).toEqual(stall);
    expect(after.logs.find((l) => l.id === "written")?.toFind).toEqual({ name: "Kissa Master" });
  });

  it("leaves it as it was when its own photo is imported again", () => {
    const finding = existing("finding", 15, 2, { toFind: stall }, "unplaced");
    const trip = tripWith(finding);
    const after = imported(trip, [photo("existing-finding", { capturedAt: at(15, 2), coords: absent })]);
    expect(after.logs).toEqual(trip.logs);
    expect(after.photos).toEqual(trip.photos);
  });
});

// ---- Groups: spec/features/timeline.md, "When stops change": "A log that comes to lie inside the
// span joins: one an import adds"; "When an import puts an earlier photo in the first stop ... the
// stops keep together and the span follows them"; a recorded end an import removes is replaced by
// the stop next to it inside the span. What groups are is in groups.test.ts.

describe("importPhotos and groups", () => {
  const grouped = (contents: TripContents, ...logIds: LogId[]): TripContents => ({ ...contents, groups: [{ id: "g" as GroupId, tripId, name: "Nara", logIds } satisfies Group] });
  const shown = (c: TripContents) => groupsWithStops(c.groups ?? [], c.logs).map((g) => [g.group.id, g.stops.map((s) => s.id)]);
  // Nara Park at 10:00, Todai-ji at 12:00 and the shop's spot at 14:00: three logs.
  const first = imported(empty, [photo("a", { capturedAt: at(10) }), photo("b", { capturedAt: at(12), coords: todaiji }), photo("c", { capturedAt: at(14), coords: shopSpot })]);
  const [A, B, C] = ["a", "b", "c"].map((h) => logOf(first, h).id) as [LogId, LogId, LogId];

  it("lets a log the import adds inside the span join, changing no group", () => {
    const before = grouped(first, A, B, C);
    const after = imported(before, [photo("n", { capturedAt: at(11), coords: north(2000) })], NOW + 1);
    const added = logOf(after, "n").id;
    expect(after.groups).toEqual(before.groups);
    expect(shown(after)).toEqual([["g", [A, added, B, C]]]);
  });

  it("leaves a log the import adds outside the span out of the group", () => {
    const before = grouped(first, A, B);
    const after = imported(before, [photo("n", { capturedAt: at(13), coords: north(2000) })], NOW + 1);
    expect(shown(after)).toEqual([["g", [A, B]]]);
  });

  it("moves the span with an earlier photo the import puts in the first stop", () => {
    const before = grouped(first, A, B, C);
    const after = imported(before, [photo("z", { capturedAt: at(9, 55), coords: naraNearby })], NOW + 1);
    expect(logOf(after, "z").id).toBe(A);
    expect(after.groups).toEqual(before.groups);
    expect(shown(after)).toEqual([["g", [A, B, C]]]);
    expect(groupsWithStops(after.groups ?? [], after.logs)[0]?.stops[0]?.time.instant).toBe(instantAt(9, 55));
  });

  // "when it was the first or last recorded stop, the stop next to it inside the span is recorded
  // in its place, so the logs that had joined stay".
  it("records the stop next to a recorded first stop whose log the import removes", () => {
    const loose = imported(empty, [
      photo("u", { capturedAt: at(10, 20), coords: absent }),
      photo("c", { capturedAt: at(10, 40) }),
      photo("x", { capturedAt: at(11, 30), coords: todaiji }),
      photo("y", { capturedAt: at(12), coords: shopSpot }),
    ]);
    const [U, Cn, X, Y] = ["u", "c", "x", "y"].map((h) => logOf(loose, h).id) as [LogId, LogId, LogId, LogId];
    const before = grouped(loose, U, Y);
    const after = imported(before, [photo("a", { capturedAt: at(10) })], NOW + 1);
    expect(after.logs.map((l) => l.id)).not.toContain(U);
    expect(after.groups?.map((g) => g.logIds)).toEqual([[Cn, Y]]);
    expect(shown(after)).toEqual([["g", [Cn, X, Y]]]);
  });
});
