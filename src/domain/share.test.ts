import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonical, tripCopy } from "../../tests/sync-copies";
import {
  approximatePoint,
  changeTime,
  instantFromWallClock,
  mergeShared,
  missingFrom,
  privateCount,
  shareContents,
  sharedPhotos,
  type ChangeTime,
  type Group,
  type GroupId,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type ShareChoices,
  type TripContents,
  type TripId,
} from "./index";

// Sharing a trip as a file: spec/features/trips.md, "Exporting a trip" ("What is left out", "Show
// as area only") and "Import a trip" ("Merge"); spec/trip-format.md, "trip.json" and "Where the
// folders live" (the share export, a place shown as area only); spec/features/sync.md,
// "Conflicts" (a merge from a file never deletes, never puts a rough point over an exact one, and
// keeps the device's copy at the same change time). What a user sees of it is in
// tests/e2e/both-share-export.spec.ts, both-share-import.spec.ts and one-share-merge.spec.ts.

const tripId = "trip-1" as TripId;
const plus9 = { kind: "offset", minutes: 540 } as const;
const T0 = Date.UTC(2026, 11, 1, 9, 0);
const LATER = T0 + 60_000;
const t = (ms: number): ChangeTime => changeTime(ms);

const at = (hour: number, minute = 0) => ({
  instant: instantFromWallClock({ year: 2026, month: 11, day: 20, hour, minute, second: 0 }, plus9),
  zone: plus9,
  zoneSource: "metadata" as const,
});

// Coordinates with many digits, so an exact number left in the file shows in its text.
const inn: Place = { id: "inn" as PlaceId, tripId, lat: 35.01234567, lng: 135.76543211, name: "Ryokan Yachiyo", providerId: "osm:N4242", source: "search", changedAt: t(T0) };
const shrine: Place = {
  id: "shrine" as PlaceId,
  tripId,
  lat: 34.96712345,
  lng: 135.77298765,
  source: "inferred",
  candidates: [{ name: "Fushimi Inari", tag: "amenity=place_of_worship", distanceMeters: 12, providerId: "osm:W1" }],
  changedAt: t(T0),
};
const secret: Place = { id: "secret" as PlaceId, tripId, lat: 35.02, lng: 135.78, name: "Friend's flat", source: "manual", changedAt: t(T0) };
const cafe: Place = { id: "cafe" as PlaceId, tripId, lat: 35.005, lng: 135.76, name: "Cafe", source: "search", changedAt: t(T0) };

const log = (id: string, hour: number, fields: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: at(hour), createdAt: T0, changedAt: t(T0), ...fields });
const photo = (id: string, logId: string, hour: number, fields: Partial<Photo> = {}): Photo => ({
  id: id as PhotoId,
  tripId,
  logId: logId as LogId,
  contentHash: id.padEnd(64, "0"),
  time: at(hour),
  timeSource: "metadata",
  coords: { kind: "absent" },
  changedAt: t(T0),
  ...fields,
});
const group = (id: string, name: string, logIds: string[], fields: Partial<Group> = {}): Group => ({ id: id as GroupId, tripId, name, logIds: logIds as LogId[], changedAt: t(T0), ...fields });

/**
 * A day in Kyoto:
 * - a, at the inn, 9:00: a1 with its own point, a2 with none;
 * - b, at the shrine (unnamed, with candidates), 10:00: b1 with its own point;
 * - c, private, at the friend's flat, which no other log is at, 11:00: c1, itself marked too;
 * - d, at the inn, 12:00: d1, and d2 marked private;
 * - e, at the cafe, 13:00: e1;
 * - f, private, at the cafe, 14:00: f1;
 * - group G1 over a, b and c, group G2 over e and f; a log deleted earlier.
 */
const owner: TripContents = {
  trip: { id: tripId, name: "Kyoto", homeZone: plus9, changedAt: t(T0) },
  places: [inn, shrine, secret, cafe],
  logs: [
    log("a", 9, { placeId: inn.id }),
    log("b", 10, { placeId: shrine.id, description: "Gate" }),
    log("c", 11, { placeId: secret.id, private: true }),
    log("d", 12, { placeId: inn.id }),
    log("e", 13, { placeId: cafe.id }),
    log("f", 14, { placeId: cafe.id, private: true }),
  ],
  photos: [
    photo("a1", "a", 9, { coords: { kind: "present", lat: 35.01231111, lng: 135.76549999 } }),
    photo("a2", "a", 9, { time: at(9, 30) }),
    photo("b1", "b", 10, { coords: { kind: "present", lat: 34.96719999, lng: 135.77291111 } }),
    photo("c1", "c", 11, { private: true, coords: { kind: "present", lat: 35.02, lng: 135.78 } }),
    photo("d1", "d", 12, { coords: { kind: "present", lat: 35.01238888, lng: 135.76547777 } }),
    photo("d2", "d", 12, { time: at(12, 30), private: true }),
    photo("e1", "e", 13),
    photo("f1", "f", 14),
  ],
  groups: [group("G1", "Morning", ["a", "b", "c"]), group("G2", "Afternoon", ["e", "f"])],
  removed: [{ kind: "log", id: "gone", at: t(T0 - 1000) }],
};

const choices = (leaveOutPrivate: boolean, areaOnly: string[] = []): ShareChoices => ({ leaveOutPrivate, areaOnly: new Set(areaOnly as PlaceId[]) });
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id).sort();
const find = <T extends { id: string }>(xs: readonly T[], id: string): T => {
  const found = xs.find((x) => x.id === id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};
const meters = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
};
/** `item` without its private mark, as a share export writes it. */
function unmarked<T extends object>(item: T): T {
  const copy = { ...item };
  delete (copy as { private?: true }).private;
  return copy;
}
/** Whether any item of `c` carries a private mark. */
const anyPrivate = (c: TripContents) => c.logs.some((l) => "private" in l) || c.photos.some((p) => "private" in p);

// trips.md, "What is left out".
describe("shareContents, leaving out private", () => {
  const shared = shareContents(owner, choices(true));

  it("leaves out private logs, their photos, private photos, and places only those logs were at", () => {
    expect(ids(shared.contents.logs)).toEqual(["a", "b", "d", "e"]);
    expect(ids(shared.contents.photos)).toEqual(["a1", "a2", "b1", "d1", "e1"]);
    expect(ids(shared.contents.places)).toEqual(["cafe", "inn", "shrine"]);
  });

  it("takes a left-out log out of its group, and leaves out a group left with fewer than two stops", () => {
    expect(shared.contents.groups?.map((g) => [g.id, g.logIds])).toEqual([["G1", ["a", "b"]]]);
  });

  it("is partial and records no deletions, so nothing it left out reads as deleted", () => {
    expect(shared.partial).toBe(true);
    expect(shared.contents.removed ?? []).toEqual([]);
  });

  it("holds no private marks", () => {
    expect(anyPrivate(shared.contents)).toBe(false);
  });

  it("changes nothing else of what it keeps", () => {
    expect(find(shared.contents.photos, "d1")).toEqual(find(owner.photos, "d1"));
    expect(find(shared.contents.photos, "a1")).toEqual(find(owner.photos, "a1"));
    expect(find(shared.contents.logs, "b")).toEqual(find(owner.logs, "b"));
    expect(find(shared.contents.places, "inn")).toEqual(inn);
    expect(shared.contents.trip).toEqual(owner.trip);
    expect(shared.approximatePhotos).toEqual([]);
  });

  // "Showing a place as area only leaves nothing out": nor does a switch with nothing to leave out.
  it("is not partial, and keeps the deletions, when nothing is marked private", () => {
    const plain: TripContents = {
      ...owner,
      logs: owner.logs.map(unmarked),
      photos: owner.photos.map(unmarked),
    };
    const result = shareContents(plain, choices(true));
    expect(result.partial).toBe(false);
    expect(result.contents.removed).toEqual(owner.removed);
    expect(ids(result.contents.logs)).toEqual(ids(owner.logs));
  });
});

describe("shareContents, with Leave out private off", () => {
  const shared = shareContents(owner, choices(false));

  it("keeps every log, photo, place and group, without their private marks", () => {
    expect(ids(shared.contents.logs)).toEqual(ids(owner.logs));
    expect(ids(shared.contents.photos)).toEqual(ids(owner.photos));
    expect(ids(shared.contents.places)).toEqual(ids(owner.places));
    expect(shared.contents.groups?.map((g) => g.logIds)).toEqual([["a", "b", "c"], ["e", "f"]]);
    expect(anyPrivate(shared.contents)).toBe(false);
  });

  it("is not partial and keeps the deletions", () => {
    expect(shared.partial).toBe(false);
    expect(shared.contents.removed).toEqual(owner.removed);
  });
});

// trips.md, "What is left out": "no log whose photos are all private (its place and time come from
// them)".
describe("shareContents, a log whose photos are all private", () => {
  const allPrivate: TripContents = { ...owner, photos: owner.photos.map((p) => (p.logId === "b" || p.id === "e1" ? { ...p, private: true as const } : p)) };

  it("is left out as a private log is, with a place only such logs were at, and as a stop of a group", () => {
    const { contents, partial } = shareContents(allPrivate, choices(true));
    expect(ids(contents.logs)).toEqual(["a", "d"]);
    expect(ids(contents.places)).toEqual(["inn"]);
    expect(contents.groups ?? []).toEqual([]);
    expect(partial).toBe(true);
  });

  it("is kept with Leave out private off, and a log with no photos is never left out for them", () => {
    expect(ids(shareContents(allPrivate, choices(false)).contents.logs)).toEqual(ids(owner.logs));
    const noPhotos: TripContents = { ...owner, logs: [...owner.logs, log("note", 16)] };
    expect(ids(shareContents(noPhotos, choices(true)).contents.logs)).toContain("note");
  });
});

// trip-format.md, "Where the folders live", "A place shown as area only".
describe("shareContents, showing a place as area only", () => {
  const shared = shareContents(owner, choices(true, ["inn", "shrine"]));
  const sharedInn = find(shared.contents.places, "inn");

  it("rounds the place's point, marks it approximate and keeps its name", () => {
    expect(sharedInn).toMatchObject({ ...approximatePoint(inn), name: "Ryokan Yachiyo", approximate: true });
  });

  it("drops the place's provider identifier and candidates", () => {
    expect(sharedInn).not.toHaveProperty("providerId");
    const sharedShrine = find(shared.contents.places, "shrine");
    expect(sharedShrine).toMatchObject({ ...approximatePoint(shrine), approximate: true });
    expect(sharedShrine).not.toHaveProperty("candidates");
    expect(sharedShrine).not.toHaveProperty("providerId");
  });

  // trip-format.md: "loses its provider identifier, candidates, `lookUp` and unknown fields".
  it("drops the lookup the place is owed, which at the rounded point would offer wrong names", () => {
    const owed: TripContents = { ...owner, places: owner.places.map((p) => (p.id === "shrine" ? { ...p, lookUp: true as const } : p)) };
    expect(find(shareContents(owed, choices(false, ["shrine"])).contents.places, "shrine")).not.toHaveProperty("lookUp");
  });

  it("rounds each photo's own point at that place, not to the place's, and marks it approximate", () => {
    for (const id of ["a1", "d1", "b1"]) {
      const before = find(owner.photos, id).coords;
      if (before.kind !== "present") throw new Error("fixture");
      expect(find(shared.contents.photos, id).coords).toEqual({ kind: "present", ...approximatePoint(before), approximate: true });
    }
  });

  it("leaves a photo with no point of its own without one", () => {
    expect(find(shared.contents.photos, "a2").coords).toEqual({ kind: "absent" });
  });

  it("lists every photo in the file of a log at such a place, with or without a point, for its copy to be rewritten", () => {
    expect([...shared.approximatePhotos].sort()).toEqual(["a1", "a2", "b1", "d1"]);
  });

  it("leaves the exact numbers nowhere in the file", () => {
    const text = JSON.stringify(shared.contents);
    for (const n of [inn.lat, inn.lng, shrine.lat, shrine.lng, 35.01231111, 135.76549999, 34.96719999, 135.77291111, 35.01238888, 135.76547777]) {
      expect(text).not.toContain(String(n));
    }
  });

  it("leaves other places and their photos exact", () => {
    expect(find(shared.contents.places, "cafe")).toEqual(cafe);
    expect(find(shared.contents.photos, "e1")).toEqual(find(owner.photos, "e1"));
  });

  // "Showing a place as area only leaves nothing out."
  it("is not partial by itself", () => {
    const alone = shareContents(owner, choices(false, ["inn"]));
    expect(alone.partial).toBe(false);
    expect(alone.contents.removed).toEqual(owner.removed);
  });

  it("does not list a photo left out as private", () => {
    const withPrivate = shareContents(owner, choices(false, ["inn"]));
    expect([...withPrivate.approximatePhotos].sort()).toEqual(["a1", "a2", "d1", "d2"]);
    expect([...shared.approximatePhotos]).not.toContain("d2");
  });
});

// trips.md, "Exporting a trip": "3 logs and 12 photos are private". "A private log's photos count
// as private."
describe("privateCount", () => {
  it("counts private logs, and private photos with the photos of private logs, each once", () => {
    expect(privateCount(owner)).toEqual({ logs: 2, photos: 3 });
  });

  it("counts nothing in a trip with nothing marked", () => {
    expect(privateCount(shareContents(owner, choices(false)).contents)).toEqual({ logs: 0, photos: 0 });
  });
});

// trips.md, "Exporting a trip": the size counts "only the photos the file will hold".
describe("sharedPhotos", () => {
  it("gives the photos the file will hold, following Leave out private", () => {
    expect(ids(sharedPhotos(owner, choices(true)))).toEqual(["a1", "a2", "b1", "d1", "e1"]);
    expect(ids(sharedPhotos(owner, choices(false)))).toEqual(ids(owner.photos));
  });

  it("gives the same photos whatever is shown as area only", () => {
    expect(ids(sharedPhotos(owner, choices(true, ["inn"])))).toEqual(ids(sharedPhotos(owner, choices(true))));
  });

  it("agrees with what shareContents keeps, for any choice", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.subarray(["inn", "shrine", "secret", "cafe"]), (leaveOut, areaOnly) => {
        const chosen = choices(leaveOut, areaOnly);
        expect(ids(sharedPhotos(owner, chosen))).toEqual(ids(shareContents(owner, chosen).contents.photos));
      }),
    );
  });
});

// trip-format.md: "its point snapped to the centre of a grid cell about 1 km across (0.01° of
// latitude, and as wide in longitude, by distance), the same for every point in the cell".
describe("approximatePoint", () => {
  const lat = fc.double({ min: -90, max: 90, noNaN: true });
  const lng = fc.double({ min: -180, max: 180, noNaN: true });
  const valid = (p: { lat: number; lng: number }) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

  it("is within 1 km of the point, anywhere on Earth", () => {
    fc.assert(
      fc.property(lat, lng, (y, x) => {
        const rounded = approximatePoint({ lat: y, lng: x });
        expect(valid(rounded)).toBe(true);
        expect(meters({ lat: y, lng: x }, rounded)).toBeLessThanOrEqual(1000);
      }),
    );
  });

  it("changes nothing when rounded again", () => {
    fc.assert(
      fc.property(lat, lng, (y, x) => {
        const once = approximatePoint({ lat: y, lng: x });
        expect(approximatePoint(once)).toEqual(once);
      }),
    );
  });

  it("gives every point of a cell the same point", () => {
    // Away from the poles and the antimeridian, where cells are whole and narrow; a cell is 0.01°
    // high and at least 0.01° wide, so a point within 0.0049° of a cell's centre each way is in it.
    const offset = fc.double({ min: -0.0049, max: 0.0049, noNaN: true });
    fc.assert(
      fc.property(fc.double({ min: -80, max: 80, noNaN: true }), fc.double({ min: -179, max: 179, noNaN: true }), offset, offset, (y, x, dy, dx) => {
        const centre = approximatePoint({ lat: y, lng: x });
        expect(approximatePoint({ lat: centre.lat + dy, lng: centre.lng + dx })).toEqual(centre);
      }),
    );
  });

  it("moves a point given with many digits", () => {
    const rounded = approximatePoint(inn);
    expect(rounded.lat).not.toBe(inn.lat);
    expect(rounded.lng).not.toBe(inn.lng);
  });

  it.each([
    ["the north pole", 90, 12.5],
    ["the south pole", -90, -77],
    ["just short of the north pole", 89.9999, 179.9999],
    ["the antimeridian, east", 64.5, 180],
    ["the antimeridian, west", -16.8, -180],
    ["just east of the antimeridian", -16.8, 179.99999],
    ["just west of the antimeridian", -16.8, -179.99999],
  ])("gives a point on Earth, within 1 km, at %s", (_, y, x) => {
    const rounded = approximatePoint({ lat: y, lng: x });
    expect(valid(rounded)).toBe(true);
    expect(meters({ lat: y, lng: x }, rounded)).toBeLessThanOrEqual(1000);
  });
});

// trips.md, "Import a trip", "Merge"; sync.md, "Conflicts".
describe("mergeShared", () => {
  // A friend imported the owner's file (private left out, the inn as area only), edited it later,
  // and shared it back with nothing left out.
  const friendCopy = shareContents(owner, choices(true, ["inn"])).contents;
  const friendEdited: TripContents = {
    ...friendCopy,
    places: friendCopy.places.map((p) => (p.id === "inn" ? { ...p, name: "Yachiyo", changedAt: t(LATER) } : p)),
    logs: friendCopy.logs.map((l) => (l.id === "a" ? { ...l, description: "Breakfast", changedAt: t(LATER) } : l.id === "b" ? { ...l, description: "Big gate" } : l)),
    photos: friendCopy.photos.map((p) => (p.id === "a1" || p.id === "a2" ? { ...p, changedAt: t(LATER) } : p)),
    groups: (friendCopy.groups ?? []).map((g) => (g.id === "G1" ? { ...g, name: "Temples", changedAt: t(LATER) } : g)),
  };
  const back = shareContents(friendEdited, choices(true));
  const merged = mergeShared(owner, back.contents, back.partial);

  it("takes the file's later changes", () => {
    expect(find(merged.logs, "a").description).toBe("Breakfast");
    expect(find(merged.places, "inn").name).toBe("Yachiyo");
    expect(find(merged.groups ?? [], "G1").name).toBe("Temples");
  });

  it("keeps the device's version of an item both changed at the same time", () => {
    expect(find(merged.logs, "b").description).toBe("Gate");
  });

  it("keeps the device's exact point, provider identifier and photo points where the file's are approximate", () => {
    const mergedInn = find(merged.places, "inn");
    expect(mergedInn).toMatchObject({ lat: inn.lat, lng: inn.lng, providerId: inn.providerId });
    expect(mergedInn).not.toHaveProperty("approximate");
    expect(find(merged.photos, "a1").coords).toEqual(find(owner.photos, "a1").coords);
    expect(find(merged.photos, "a2").coords).toEqual({ kind: "absent" });
  });

  it("keeps the device's candidates for a place the file has as approximate", () => {
    const shrineFile = shareContents(owner, choices(false, ["shrine"])).contents;
    const newer: TripContents = { ...shrineFile, places: shrineFile.places.map((p) => (p.id === "shrine" ? { ...p, changedAt: t(LATER) } : p)) };
    const result = find(mergeShared(owner, newer, false).places, "shrine");
    expect(result).toMatchObject({ lat: shrine.lat, lng: shrine.lng, candidates: shrine.candidates });
    expect(result).not.toHaveProperty("approximate");
  });

  it("keeps everything the file left out, with its private marks", () => {
    expect(find(merged.logs, "c")).toEqual(find(owner.logs, "c"));
    expect(find(merged.logs, "f")).toEqual(find(owner.logs, "f"));
    expect(find(merged.photos, "d2")).toEqual(find(owner.photos, "d2"));
    expect(ids(merged.places)).toEqual(ids(owner.places));
  });

  it("keeps a group's stops the file left out, in time order", () => {
    expect(find(merged.groups ?? [], "G1").logIds).toEqual(["a", "b", "c"]);
    expect(find(merged.groups ?? [], "G2").logIds).toEqual(["e", "f"]);
  });

  it("keeps a private first stop the file left out of a group it renamed", () => {
    // c's only photo loses its mark too, or c would be left out for it.
    const first: TripContents = {
      ...owner,
      logs: owner.logs.map((l) => (l.id === "a" ? { ...l, private: true as const } : l.id === "c" ? unmarked(l) : l)),
      photos: owner.photos.map((p) => (p.id === "c1" ? unmarked(p) : p)),
    };
    const file = shareContents(first, choices(true)).contents;
    expect(find(file.groups ?? [], "G1").logIds).toEqual(["b", "c"]);
    const renamed = { ...file, groups: (file.groups ?? []).map((g) => (g.id === "G1" ? { ...g, name: "Temples", changedAt: t(LATER) } : g)) };
    const result = mergeShared(first, renamed, true);
    expect(find(result.groups ?? [], "G1")).toMatchObject({ name: "Temples", logIds: ["a", "b", "c"] });
    expect(find(result.logs, "a")).toMatchObject({ private: true });
  });

  // With Leave out private off, the file holds the private log, unmarked, and a later change to it.
  it("keeps the device's private mark on an item the file changed later", () => {
    const full = shareContents(owner, choices(false)).contents;
    const later: TripContents = {
      ...full,
      logs: full.logs.map((l) => (l.id === "c" ? { ...l, description: "Dinner", changedAt: t(LATER) } : l)),
      photos: full.photos.map((p) => (p.id === "d2" ? { ...p, changedAt: t(LATER) } : p)),
    };
    const result = mergeShared(owner, later, false);
    expect(find(result.logs, "c")).toMatchObject({ description: "Dinner", private: true });
    expect(find(result.photos, "d2")).toMatchObject({ private: true });
  });

  it("deletes nothing the file records as deleted, even from a whole file", () => {
    const full = shareContents(owner, choices(false)).contents;
    const deleting: TripContents = {
      ...full,
      logs: full.logs.filter((l) => l.id !== "e"),
      photos: full.photos.filter((p) => p.logId !== "e"),
      removed: [...(full.removed ?? []), { kind: "log", id: "e", at: t(LATER) }, { kind: "photo", id: "e1", at: t(LATER) }],
    };
    const result = mergeShared(owner, deleting, false);
    expect(find(result.logs, "e")).toEqual(find(owner.logs, "e"));
    expect(find(result.photos, "e1")).toEqual(find(owner.photos, "e1"));
  });

  it("adds what the file adds", () => {
    const added: TripContents = {
      ...back.contents,
      logs: [...back.contents.logs, log("g", 15, { placeId: cafe.id, changedAt: t(LATER) })],
      photos: [...back.contents.photos, photo("g1", "g", 15, { changedAt: t(LATER) })],
    };
    const result = mergeShared(owner, added, true);
    expect(find(result.logs, "g").placeId).toBe("cafe");
    expect(find(result.photos, "g1").logId).toBe("g");
  });
});

// spec/features/sync.md, "Conflicts" and "Deleting": what was deleted after a change stays deleted,
// and what was changed after the deletion comes back.
describe("mergeShared, with what the device deleted", () => {
  const without = (kind: "log" | "place", id: string, at: number): TripContents => ({
    ...owner,
    logs: owner.logs.filter((l) => !(kind === "log" && l.id === id)),
    places: owner.places.filter((p) => !(kind === "place" && p.id === id)),
    photos: owner.photos.filter((p) => !(kind === "log" && p.logId === id)),
    removed: [{ kind, id, at: t(at) }],
  });
  const file = shareContents(owner, choices(false)).contents;

  it.each([
    ["after the file's version", LATER],
    ["at the time of the file's version", T0],
  ])("keeps deleted an item deleted %s", (_, when) => {
    const result = mergeShared(without("log", "e", when), file, false);
    expect(ids(result.logs)).not.toContain("e");
    expect(ids(result.photos)).not.toContain("e1");
  });

  it("brings back an item the file changed after the deletion", () => {
    const edited: TripContents = { ...file, logs: file.logs.map((l) => (l.id === "e" ? { ...l, description: "Again", changedAt: t(LATER) } : l)) };
    expect(find(mergeShared(without("log", "e", T0), edited, false).logs, "e").description).toBe("Again");
  });

  it("brings back a place a log of the file points at, though the device deleted it", () => {
    const device = without("place", "cafe", LATER);
    const own: TripContents = { ...device, logs: device.logs.filter((l) => l.placeId !== "cafe"), photos: device.photos.filter((p) => p.logId !== "e" && p.logId !== "f") };
    const added: TripContents = { ...file, logs: [...file.logs, log("g", 15, { placeId: cafe.id, changedAt: t(LATER) })] };
    const result = mergeShared(own, added, false);
    expect(find(result.logs, "g").placeId).toBe("cafe");
    expect(ids(result.places)).toContain("cafe");
  });

  it("drops a photo of the file whose log is not in the result", () => {
    // The log stays deleted, and the photo the file adds to it goes with it.
    const added: TripContents = { ...file, photos: [...file.photos, photo("e2", "e", 13, { changedAt: t(LATER) })] };
    const result = mergeShared(without("log", "e", T0), added, false);
    expect(ids(result.logs)).not.toContain("e");
    expect(ids(result.photos)).not.toContain("e2");
  });

  it("keeps the device's photo where the file's later version of it is in a log that is not in the result", () => {
    // The device deleted log e after moving its photo to d, and the file changed the photo since.
    const deleted = without("log", "e", LATER);
    const device: TripContents = { ...deleted, photos: [...deleted.photos, photo("e1", "d", 13)] };
    const newer: TripContents = { ...file, photos: file.photos.map((p) => (p.id === "e1" ? { ...p, changedAt: t(LATER) } : p)) };
    expect(find(mergeShared(device, newer, false).photos, "e1").logId).toBe("d");
  });
});

// The properties: whatever the device holds and whatever file comes, partial or whole.

const PICKS = 16;
/** The device's copy, with some logs and photos marked private. */
const deviceCopy = fc.tuple(tripCopy(), fc.array(fc.boolean(), { minLength: PICKS, maxLength: PICKS })).map(([c, marks]): TripContents => ({
  ...c,
  logs: c.logs.map((l, i) => (marks[i] ? { ...l, private: true as const } : l)),
  photos: c.photos.map((p, i) => (marks[8 + i] ? { ...p, private: true as const } : p)),
}));
/**
 * A file of the same trip: another copy, made rough in places as a share export would make it
 * (places and photo points rounded and marked approximate, their provider identifiers dropped, no
 * private marks), whole or partial.
 */
const fileCopy = fc.tuple(tripCopy(), fc.array(fc.boolean(), { minLength: PICKS, maxLength: PICKS }), fc.boolean()).map(([c, rough, partial]) => {
  const roughPlaces = new Set(c.places.filter((_, i) => rough[i]).map((p) => p.id));
  const contents: TripContents = {
    ...c,
    places: c.places.map((p) => (roughPlaces.has(p.id) ? { ...p, ...approximatePoint(p), approximate: true as const } : p)),
    photos: c.photos.map((p, i) => {
      const atRough = roughPlaces.has(c.logs.find((l) => l.id === p.logId)?.placeId ?? ("" as PlaceId)) || rough[8 + i];
      return atRough && p.coords.kind === "present" ? { ...p, coords: { kind: "present" as const, ...approximatePoint(p.coords), approximate: true as const } } : p;
    }),
  };
  return { contents, partial };
});
/** Or a real share export of a device's copy, with any choices. */
const exported = fc.tuple(deviceCopy, fc.boolean(), fc.array(fc.boolean(), { minLength: 4, maxLength: 4 })).map(([c, leaveOut, picks]) => {
  const result = shareContents(c, { leaveOutPrivate: leaveOut, areaOnly: new Set(c.places.filter((_, i) => picks[i]).map((p) => p.id)) });
  return { contents: result.contents, partial: result.partial };
});
const anyFile = fc.oneof(fileCopy, exported);

const isApproximate = (coords: Photo["coords"]) => coords.kind === "present" && "approximate" in coords;

describe("mergeShared, for any device copy and any file", () => {
  it("never deletes anything the device holds", () => {
    fc.assert(
      fc.property(deviceCopy, anyFile, (device, file) => {
        const result = mergeShared(device, file.contents, file.partial);
        for (const kind of ["places", "logs", "photos"] as const) {
          const have = new Set(result[kind].map((x) => x.id));
          for (const item of device[kind]) expect(have.has(item.id), `${kind} ${item.id}`).toBe(true);
        }
        const hashes = new Set(result.photos.map((p) => p.contentHash));
        for (const p of device.photos) expect(hashes.has(p.contentHash)).toBe(true);
        const groups = new Set((result.groups ?? []).map((g) => g.id));
        for (const g of device.groups ?? []) expect(groups.has(g.id), `group ${g.id}`).toBe(true);
      }),
    );
  });

  it("never puts an approximate point over the device's exact one", () => {
    fc.assert(
      fc.property(deviceCopy, anyFile, (device, file) => {
        const result = mergeShared(device, file.contents, file.partial);
        for (const was of device.places) {
          const now = find(result.places, was.id);
          expect(now).not.toHaveProperty("approximate");
          const inFile = file.contents.places.find((p) => p.id === was.id);
          if (inFile && "approximate" in inFile) expect({ lat: now.lat, lng: now.lng }).toEqual({ lat: was.lat, lng: was.lng });
        }
        for (const was of device.photos) {
          const now = find(result.photos, was.id);
          if (was.coords.kind === "present") expect(isApproximate(now.coords)).toBe(false);
          const inFile = file.contents.photos.find((p) => p.id === was.id);
          if (was.coords.kind === "present" && inFile && isApproximate(inFile.coords)) expect(now.coords).toEqual(was.coords);
        }
      }),
    );
  });

  it("keeps the device's version of a place or a log's description changed at the same time in both", () => {
    fc.assert(
      fc.property(deviceCopy, anyFile, (device, file) => {
        const result = mergeShared(device, file.contents, file.partial);
        for (const was of device.places) {
          const other = file.contents.places.find((p) => p.id === was.id);
          if (other?.changedAt === was.changedAt) expect(find(result.places, was.id).name).toBe(was.name);
        }
        for (const was of device.logs) {
          const other = file.contents.logs.find((l) => l.id === was.id);
          if (other?.changedAt === was.changedAt) expect(find(result.logs, was.id).description).toBe(was.description);
        }
      }),
    );
  });

  it("keeps every private mark the device holds", () => {
    fc.assert(
      fc.property(deviceCopy, anyFile, (device, file) => {
        const result = mergeShared(device, file.contents, file.partial);
        for (const l of device.logs) if ("private" in l) expect(find(result.logs, l.id)).toMatchObject({ private: true });
        for (const p of device.photos) if ("private" in p) expect(find(result.photos, p.id)).toMatchObject({ private: true });
      }),
    );
  });

  it("keeps every stop of the device's groups that the file does not hold", () => {
    fc.assert(
      fc.property(deviceCopy, exported, (device, file) => {
        const result = mergeShared(device, file.contents, file.partial);
        const inFile = new Set(file.contents.logs.map((l) => l.id));
        for (const g of device.groups ?? []) {
          const now = find(result.groups ?? [], g.id);
          for (const stop of g.logIds) if (!inFile.has(stop)) expect(now.logIds).toContain(stop);
        }
      }),
    );
  });

  it("changes nothing when the same file is merged again", () => {
    fc.assert(
      fc.property(deviceCopy, anyFile, (device, file) => {
        const once = mergeShared(device, file.contents, file.partial);
        expect(canonical(mergeShared(once, file.contents, file.partial))).toEqual(canonical(once));
      }),
    );
  });
});

// trips.md, "Import a trip", "Replace": the confirm says what the device's version loses.
describe("missingFrom", () => {
  it("counts the device's logs and photos the file does not have, and its exact places the file has as approximate", () => {
    const file = shareContents(owner, choices(true, ["inn", "shrine"])).contents;
    expect(missingFrom(owner, file)).toEqual({ logs: 2, photos: 3, approximatePlaces: 2 });
  });

  it("counts nothing for a file holding all of the device's version, exactly", () => {
    expect(missingFrom(owner, shareContents(owner, choices(false)).contents)).toEqual({ logs: 0, photos: 0, approximatePlaces: 0 });
  });

  it("does not count an approximate place the device already holds as approximate, nor one it does not hold", () => {
    const imported = shareContents(owner, choices(false, ["inn"])).contents;
    const withNew: TripContents = { ...imported, places: [...imported.places, { id: "far" as PlaceId, tripId, lat: 35.1, lng: 135.9, source: "manual", approximate: true }] };
    expect(missingFrom(imported, withNew)).toEqual({ logs: 0, photos: 0, approximatePlaces: 0 });
  });
});
