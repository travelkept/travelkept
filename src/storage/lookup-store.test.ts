import { describe, expect, it } from "vitest";
import { type LogId, type Photo, type PhotoId, type TripContents, type TripId } from "../domain";
import { lookupStore, TripStore } from "./index";
import { fakeFolder, type Folder } from "./trip-store";

// Keeping place lookups on the device, the store (the plan's "PR B FINAL design (PM 09:08)",
// approved by the user, and what it keeps of revision 1, items 3, 6 and 7; spec/trip-format.md,
// "Where the folders live" and "Deleting"; spec/features/trips.md, "Deleting a trip";
// spec/concepts.md, "Trip"):
//
// - one JSON file per kind ("poi": a nearby-places answer per exact point; "circle": a complete
//   circle's places; "city": per 4-decimal cell) in `.lookups/` at the top of the app's storage,
//   beside the trips' folders; a dot cannot start a trip's identifier, so it is never read as a trip;
// - places (points and circles) are kept 30 days, cities 60, from when they were written; expired
//   entries are removed when the file is loaded and when it is written;
// - 1000 entries a kind at most, the one written longest ago dropped first;
// - a file that fails its check is dropped, unlike `.history`: it is only a cache;
// - each entry records the trips that asked; removing a trip for good (Delete now, the removal
//   after 30 days, a removal by sync or from another device, all through TripStore's
//   removeForGood and purge) removes its tag from every entry and deletes the entries left with
//   none, after the kept location history and before trip.json; a failure fails the removal, so it
//   is tried again. A trip kept under a new identifier (keepUnder) has its tags moved, not cleared.
//
// Signatures (proposed):
//
//   // src/storage/lookup-store.ts, exported from src/storage/index.ts: the domain's LookupMemory
//   // (src/domain/lookup-keys.test.ts) over `folder`, reading the time from `now`.
//   function lookupStore(folder: Folder, options: { now: () => number }): LookupMemory
//   // TripStoreOptions gains:
//   lookups?: Pick<LookupMemory, "dropTrip" | "retag">
//
// Keys and values are opaque here: what they hold is the providers' (src/providers/kept-lookups.test.ts).
// Searches are not kept.

const DAY = 86_400_000;
const t0 = Date.UTC(2027, 0, 1, 9, 0);
const tripA = "trip-a" as TripId;
const tripB = "trip-b" as TripId;
const tripC = "trip-c" as TripId;

const candidates = [{ providerId: "osm:W9001", tags: { name: "Longshan Temple", amenity: "place_of_worship" }, lat: 25.0372, lng: 121.4999 }];
const results = { centre: { lat: 34.994303, lng: 135.7844389 }, radiusMeters: 100, found: [] };

/** A clock the test moves. */
function clock(start = t0) {
  let at = start;
  return { now: () => at, set: (ms: number) => { at = ms; } };
}

/** Every file under `.lookups/`, by path, as text. */
async function lookupFiles(folder: Folder): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const name of await folder.list(".lookups")) files[`.lookups/${name}`] = (await (await folder.read(`.lookups/${name}`))?.text()) ?? "";
  return files;
}

const allText = async (folder: Folder) => Object.values(await lookupFiles(folder)).join("\n");

/** A folder that records each write and remove, and fails writes under `.lookups/` while `failLookups` is set. */
function recorded(inner: Folder = fakeFolder()) {
  const ops: string[] = [];
  const control = { failLookups: false };
  const folder: Folder = {
    list: (dir) => inner.list(dir),
    read: (path) => inner.read(path),
    rename: (from, to) => inner.rename(from, to),
    async write(path, data) {
      ops.push(`write ${path}`);
      if (control.failLookups && path.startsWith(".lookups")) throw new DOMException("The disk is full (test)", "QuotaExceededError");
      await inner.write(path, data);
    },
    async remove(path) {
      ops.push(`remove ${path}`);
      if (control.failLookups && path.startsWith(".lookups")) throw new DOMException("The file could not be removed (test)", "InvalidStateError");
      await inner.remove(path);
    },
  };
  return { folder, ops, control };
}

describe("lookupStore: keeping and reading answers", () => {
  it("gives back an answer put, and nothing for a key never put", async () => {
    const store = lookupStore(fakeFolder(), clock());
    await store.put("poi", "k1", candidates, tripA);
    expect(await store.get("poi", "k1", tripA)).toMatchObject({ value: candidates });
    expect(await store.get("poi", "k2", tripA)).toBeUndefined();
  });

  it("keeps each kind apart: a key of one kind is not another kind's", async () => {
    const store = lookupStore(fakeFolder(), clock());
    await store.put("city", "same", "臺北市", tripA);
    expect(await store.get("circle", "same", tripA)).toBeUndefined();
    expect(await store.get("circle", "same", tripA)).toBeUndefined();
    expect(await store.get("city", "same", tripA)).toMatchObject({ value: "臺北市" });
  });

  it("keeps the answers through a new store on the same folder, as after a reload", async () => {
    const folder = fakeFolder();
    const time = clock();
    const first = lookupStore(folder, time);
    await first.put("poi", "k1", candidates, tripA);
    await first.put("city", "c1", "臺北市", tripA);
    await first.put("circle", "s1", results, tripA);

    const again = lookupStore(folder, time);
    expect(await again.get("poi", "k1", tripA)).toMatchObject({ value: candidates });
    expect(await again.get("city", "c1", tripA)).toMatchObject({ value: "臺北市" });
    expect(await again.get("circle", "s1", tripA)).toMatchObject({ value: results });
  });

  // "Empty is an answer": a city not found, nothing at a point, an empty tile.
  it("keeps an answer of nothing, told apart from no answer kept, through a reload", async () => {
    const folder = fakeFolder();
    await lookupStore(folder, clock()).put("city", "c1", undefined, tripA);
    await lookupStore(folder, clock()).put("circle", "r1", undefined, tripA);
    await lookupStore(folder, clock()).put("poi", "t1", [], tripA);

    const again = lookupStore(folder, clock());
    expect(await again.get("city", "c1", tripA)).toMatchObject({ value: undefined });
    expect(await again.get("circle", "r1", tripA)).toMatchObject({ value: undefined });
    expect(await again.get("poi", "t1", tripA)).toMatchObject({ value: [] });
    expect(await again.get("city", "c2", tripA)).toBeUndefined();
  });

  it("replaces an answer put again under the same key", async () => {
    const store = lookupStore(fakeFolder(), clock());
    await store.put("city", "c1", "臺北市", tripA);
    await store.put("city", "c1", "新北市", tripA);
    expect(await store.get("city", "c1", tripA)).toMatchObject({ value: "新北市" });
  });

  it("writes only under .lookups/, one file for each kind", async () => {
    const folder = fakeFolder();
    const store = lookupStore(folder, clock());
    await store.put("poi", "k1", candidates, tripA);
    await store.put("circle", "r1", undefined, tripA);
    await store.put("city", "c1", "臺北市", tripA);
    await store.put("circle", "s1", results, tripA);
    await store.put("poi", "k2", [], tripA);

    expect(await folder.list("")).toEqual([".lookups"]);
    expect(await folder.list(".lookups")).toHaveLength(3);
    for (const text of Object.values(await lookupFiles(folder))) expect(() => JSON.parse(text) as unknown).not.toThrow();
  });

  // "Look up again" and a second "Nearby places".
  it("forgets an answer, through a reload too", async () => {
    const folder = fakeFolder();
    const store = lookupStore(folder, clock());
    await store.put("poi", "k1", candidates, tripA);
    await store.put("poi", "k2", candidates, tripA);
    await store.forget("poi", "k1");
    expect(await store.get("poi", "k1", tripA)).toBeUndefined();
    const again = lookupStore(folder, clock());
    expect(await again.get("poi", "k1", tripA)).toBeUndefined();
    expect(await again.get("poi", "k2", tripA)).toMatchObject({ value: candidates });
  });
});

// Cities: 60 days (the design).
describe("lookupStore: a city's 60 days", () => {
  it("still gives an answer written 59 days ago", async () => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put("city", "c1", "臺北市", tripA);
    time.set(t0 + 59 * DAY);
    expect(await lookupStore(folder, time).get("city", "c1", tripA)).toMatchObject({ value: "臺北市" });
  });

  it("gives nothing for an answer written more than 60 days ago", async () => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put("city", "c1", "臺北市", tripA);
    time.set(t0 + 60 * DAY + 60_000);
    expect(await lookupStore(folder, time).get("city", "c1", tripA)).toBeUndefined();
  });

  it("gives nothing for an answer that expires while the store is open", async () => {
    const time = clock();
    const store = lookupStore(fakeFolder(), time);
    await store.put("circle", "s1", results, tripA);
    time.set(t0 + 61 * DAY);
    expect(await store.get("circle", "s1", tripA)).toBeUndefined();
  });

  // Reading an answer is not writing it: 60 days count from when the service answered.
  it("counts the 60 days from when the answer was written, not from when it was last read", async () => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put("city", "c1", "臺北市", tripA);
    time.set(t0 + 50 * DAY);
    expect(await lookupStore(folder, time).get("city", "c1", tripB)).toMatchObject({ value: "臺北市" });
    time.set(t0 + 61 * DAY);
    expect(await lookupStore(folder, time).get("city", "c1", tripB)).toBeUndefined();
  });

  it("removes expired answers from the file at the next write", async () => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put("city", "expired-key-c1", "臺北市", tripA);
    await lookupStore(folder, time).put("circle", "expired-key-s1", results, tripA);
    time.set(t0 + 61 * DAY);
    const store = lookupStore(folder, time);
    await store.put("city", "fresh-key-c2", "高雄市", tripA);
    await store.put("circle", "fresh-key-s2", results, tripA);

    const text = await allText(folder);
    expect(text).not.toContain("expired-key");
    expect(text).toContain("fresh-key-c2");
    expect(text).toContain("fresh-key-s2");
  });

  it("restarts the 60 days for an answer written again", async () => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put("city", "c1", "臺北市", tripA);
    time.set(t0 + 50 * DAY);
    await lookupStore(folder, time).put("city", "c1", "臺北市", tripA);
    time.set(t0 + 100 * DAY);
    expect(await lookupStore(folder, time).get("city", "c1", tripA)).toMatchObject({ value: "臺北市" });
  });
});

describe("lookupStore: the caps", () => {
  // 1000 of each kind, the one written longest ago dropped first (revision 1, item 6).
  it.each<["city" | "poi" | "circle", (n: number) => unknown]>([
    ["city", (n) => `City ${String(n)}`],
    ["poi", () => candidates],
    ["circle", (n) => ({ centre: { lat: 25 + n / 1e4, lng: 121 }, radiusMeters: 100, found: [] })],
  ])("keeps at most 1000 %s entries, dropping the one written longest ago", async (kind, value) => {
    const folder = fakeFolder();
    const time = clock();
    const store = lookupStore(folder, time);
    for (let n = 0; n <= 1000; n += 1) {
      time.set(t0 + n * 1000);
      await store.put(kind, `key-${String(n)}`, value(n), tripA);
    }
    const again = lookupStore(folder, time);
    expect(await again.get(kind, "key-0", tripA)).toBeUndefined();
    expect(await again.get(kind, "key-1", tripA)).toMatchObject({ value: value(1) });
    expect(await again.get(kind, "key-1000", tripA)).toMatchObject({ value: value(1000) });
  }, 60_000);

  it("drops the entry written longest ago, not the one put first, when an older one was written again", async () => {
    const folder = fakeFolder();
    const time = clock();
    const store = lookupStore(folder, time);
    for (let n = 0; n < 1000; n += 1) {
      time.set(t0 + n * 1000);
      await store.put("city", `key-${String(n)}`, "臺北市", tripA);
    }
    time.set(t0 + 2_000_000);
    await store.put("city", "key-0", "新北市", tripA);
    time.set(t0 + 2_001_000);
    await store.put("city", "key-new", "高雄市", tripA);

    const again = lookupStore(folder, time);
    expect(await again.get("city", "key-0", tripA)).toMatchObject({ value: "新北市" });
    expect(await again.get("city", "key-1", tripA)).toBeUndefined();
    expect(await again.get("city", "key-2", tripA)).toMatchObject({ value: "臺北市" });
    expect(await again.get("city", "key-new", tripA)).toMatchObject({ value: "高雄市" });
  }, 60_000);

  it("a kind's cap leaves the other kinds alone", async () => {
    const folder = fakeFolder();
    const time = clock();
    const store = lookupStore(folder, time);
    await store.put("city", "the-city", "臺北市", tripA);
    for (let n = 0; n <= 1000; n += 1) {
      time.set(t0 + 1000 + n * 1000);
      await store.put("poi", `key-${String(n)}`, [], tripA);
    }
    expect(await lookupStore(folder, time).get("city", "the-city", tripA)).toMatchObject({ value: "臺北市" });
  }, 60_000);
});

// Places: 30 days (the design); cities: 60, below.
describe("lookupStore: a place's 30 days", () => {
  it.each(["poi", "circle"] as const)("still gives a %s written 29 days ago, with when it was written", async (kind) => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put(kind, "k1", candidates, tripA);
    time.set(t0 + 29 * DAY);
    expect(await lookupStore(folder, time).get(kind, "k1", tripA)).toEqual({ value: candidates, writtenAt: t0 });
  });

  it.each(["poi", "circle"] as const)("gives nothing for a %s written more than 30 days ago, and removes it from the file at the next write", async (kind) => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put(kind, "expired-key", candidates, tripA);
    time.set(t0 + 30 * DAY + 60_000);
    const store = lookupStore(folder, time);
    expect(await store.get(kind, "expired-key", tripA)).toBeUndefined();
    await store.put(kind, "fresh-key", candidates, tripA);
    const text = await allText(folder);
    expect(text).not.toContain("expired-key");
    expect(text).toContain("fresh-key");
  });
});

// The wrapper looks for a kept circle holding a point among all of them.
describe("lookupStore: listing a kind", () => {
  it("lists every entry of a kind, with its key, value and when it was written, and none of another kind", async () => {
    const folder = fakeFolder();
    const time = clock();
    const store = lookupStore(folder, time);
    const circle = { centre: { lat: 25, lng: 121 }, radiusMeters: 100, found: candidates };
    await store.put("circle", "c1", circle, tripA);
    time.set(t0 + 1000);
    await store.put("circle", "c2", { ...circle, found: [] }, tripB);
    await store.put("poi", "p1", candidates, tripA);

    const listed = await lookupStore(folder, time).list("circle");
    expect(listed.sort((a, b) => a.key.localeCompare(b.key))).toEqual([
      { key: "c1", value: circle, writtenAt: t0 },
      { key: "c2", value: { ...circle, found: [] }, writtenAt: t0 + 1000 },
    ]);
  });

  it("lists no expired entry", async () => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put("circle", "c1", { centre: { lat: 25, lng: 121 }, radiusMeters: 100, found: [] }, tripA);
    time.set(t0 + 31 * DAY);
    expect(await lookupStore(folder, time).list("circle")).toEqual([]);
  });
});

// trip-format.md, ".lookups": a cache file that fails its check is dropped, unlike .history.
describe("lookupStore: a file that cannot be read", () => {
  it.each<[string, string]>([
    ["not JSON", "{ half a file"],
    ["empty", ""],
    ["JSON of another shape", "[1, 2, 3]"],
    ["a number", "42"],
    ["entries with no time", JSON.stringify({ entries: { k1: { value: "x" } } })],
  ])("is read as nothing kept when it is %s, and the store keeps working", async (_, broken) => {
    const folder = fakeFolder();
    const time = clock();
    await lookupStore(folder, time).put("city", "c1", "臺北市", tripA);
    const [name] = await folder.list(".lookups");
    expect(name).toBeDefined();
    await folder.write(`.lookups/${name ?? ""}`, new Blob([broken]));

    const store = lookupStore(folder, time);
    expect(await store.get("city", "c1", tripA)).toBeUndefined();
    await store.put("city", "c2", "高雄市", tripA);
    expect(await lookupStore(folder, time).get("city", "c2", tripA)).toMatchObject({ value: "高雄市" });
  });

  it("a broken file of one kind leaves the other kinds' answers", async () => {
    const folder = fakeFolder();
    const time = clock();
    const store = lookupStore(folder, time);
    await store.put("city", "c1", "臺北市", tripA);
    const [cityFile] = await folder.list(".lookups");
    await store.put("circle", "s1", results, tripA);
    await folder.write(`.lookups/${cityFile ?? ""}`, new Blob(["{ half a file"]));

    expect(await lookupStore(folder, time).get("circle", "s1", tripA)).toMatchObject({ value: results });
  });
});

describe("lookupStore: the trips that asked", () => {
  it("clears an answer only one trip asked for when that trip is dropped, through a reload", async () => {
    const folder = fakeFolder();
    const store = lookupStore(folder, clock());
    await store.put("poi", "k1", candidates, tripA);
    await store.put("circle", "s1", results, tripA);
    await store.put("city", "c1", "臺北市", tripB);
    await store.dropTrip(tripA);

    expect(await store.get("poi", "k1", tripC)).toBeUndefined();
    const again = lookupStore(folder, clock());
    expect(await again.get("poi", "k1", tripC)).toBeUndefined();
    expect(await again.get("circle", "s1", tripC)).toBeUndefined();
    expect(await again.get("city", "c1", tripC)).toMatchObject({ value: "臺北市" });
  });

  it("keeps an answer another trip asked for too, until that trip is dropped as well", async () => {
    const folder = fakeFolder();
    const store = lookupStore(folder, clock());
    await store.put("city", "c1", "臺北市", tripA);
    await store.put("city", "c1", "臺北市", tripB);
    await store.dropTrip(tripA);
    expect(await lookupStore(folder, clock()).get("city", "c1", tripB)).toMatchObject({ value: "臺北市" });

    await lookupStore(folder, clock()).dropTrip(tripB);
    expect(await lookupStore(folder, clock()).get("city", "c1", tripC)).toBeUndefined();
  });

  // A kept answer given to another trip records that trip too (the plan's revision 1, item 3:
  // "each entry records the trip ids that asked").
  it("records a trip given a kept answer, so dropping the trip that first asked keeps it", async () => {
    const folder = fakeFolder();
    const store = lookupStore(folder, clock());
    await store.put("circle", "s1", results, tripA);
    expect(await store.get("circle", "s1", tripB)).toMatchObject({ value: results });
    await lookupStore(folder, clock()).dropTrip(tripA);
    expect(await lookupStore(folder, clock()).get("circle", "s1", tripB)).toMatchObject({ value: results });
  });

  it("moves a trip's tags to its new identifier, so dropping the old one keeps them and dropping the new one clears them", async () => {
    const folder = fakeFolder();
    const store = lookupStore(folder, clock());
    await store.put("city", "c1", "臺北市", tripA);
    await store.put("circle", "s1", results, tripA);
    await store.retag(tripA, tripB);
    await store.dropTrip(tripA);
    expect(await lookupStore(folder, clock()).get("circle", "s1", tripB)).toMatchObject({ value: results });

    await lookupStore(folder, clock()).dropTrip(tripB);
    const again = lookupStore(folder, clock());
    expect(await again.get("city", "c1", tripC)).toBeUndefined();
    expect(await again.get("circle", "s1", tripC)).toBeUndefined();
  });

  it("rejects a drop that cannot be written, the answers still kept", async () => {
    const { folder, control } = recorded();
    await lookupStore(folder, clock()).put("city", "c1", "臺北市", tripA);
    control.failLookups = true;
    await expect(lookupStore(folder, clock()).dropTrip(tripA)).rejects.toThrow("(test)");
    control.failLookups = false;
    expect(await lookupStore(folder, clock()).get("city", "c1", tripA)).toMatchObject({ value: "臺北市" });
  });

  it("dropping a trip that asked nothing changes nothing", async () => {
    const folder = fakeFolder();
    const store = lookupStore(folder, clock());
    await store.put("city", "c1", "臺北市", tripA);
    await store.dropTrip(tripC);
    expect(await lookupStore(folder, clock()).get("city", "c1", tripA)).toMatchObject({ value: "臺北市" });
  });
});

// ---- TripStore and the kept lookups

const photo: Photo = {
  id: "photo-1" as PhotoId,
  tripId: tripA,
  logId: "log-1" as LogId,
  contentHash: "3f9a1c2e04d7".padEnd(64, "0"),
  time: { instant: Date.UTC(2026, 9, 22, 4, 21, 19), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" },
  timeSource: "metadata",
  coords: { kind: "absent" },
};
const japan: TripContents = {
  trip: { id: tripA, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [],
  logs: [{ id: "log-1" as LogId, tripId: tripA, time: photo.time, createdAt: 0 }],
  photos: [photo],
};
const osaka: TripContents = { trip: { id: tripB, name: "Osaka", homeZone: { kind: "iana", name: "Asia/Tokyo" } }, places: [], logs: [], photos: [] };

/** A trip store and a lookup store on one folder, holding Japan (trip-a) and Osaka (trip-b), Japan's and Osaka's lookups kept. */
async function tripsWithLookups(folder: Folder = fakeFolder(), time = clock(), options: { inDrive?: (id: TripId) => boolean } = {}) {
  const lookups = lookupStore(folder, time);
  const store = new TripStore(folder, { now: time.now, lookups, ...options });
  await store.save({ contents: japan, unknown: new Map() }, undefined);
  await store.savePhoto(photo, new Blob(["jpeg"]));
  await store.save({ contents: osaka, unknown: new Map() }, undefined);
  await store.keepHistory(tripA, { days: [{ first: "2026-10-22", last: "2026-10-22" }], history: { stays: [], points: [] } });
  // Japan alone asked about one tile; Japan and Osaka both about another; Japan alone about a cell.
  await lookups.put("poi", "japan-only", candidates, tripA);
  await lookups.put("poi", "shared", candidates, tripA);
  await lookups.put("poi", "shared", candidates, tripB);
  await lookups.put("circle", "japan-cell", results, tripA);
  return { folder, store, time };
}

/**
 * Which of the trips' answers are still in the files. Read from the files rather than with `get`,
 * which would record the reading trip as one that asked.
 */
async function kept(folder: Folder) {
  const text = await allText(folder);
  return { japanOnly: text.includes("japan-only"), shared: text.includes("shared"), japanCell: text.includes("japan-cell") };
}

describe("TripStore and .lookups", () => {
  // A dot cannot start a trip's identifier (trip-format.md, "Where the folders live").
  it("never lists .lookups as a trip, among the trips or in Recently deleted", async () => {
    const { store } = await tripsWithLookups();
    expect((await store.tripIds()).sort()).toEqual([tripA, tripB]);
    expect((await store.list()).map((t) => t.id).sort()).toEqual([tripA, tripB]);
    expect(await store.recentlyDeleted()).toEqual([]);
  });

  // Delete now (trips.md, "Deleting a trip").
  it("removing a trip for good clears the entries only it asked for, tiles and cells, and keeps those another trip asked for", async () => {
    const { folder, store } = await tripsWithLookups();
    await store.moveToRecentlyDeleted(tripA);
    await store.removeForGood(tripA);
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });

  // The plan's revision 1, item 3: "Trips in Recently deleted still hold their tags."
  it("keeps an answer a trip in Recently deleted asked for", async () => {
    const { folder, store } = await tripsWithLookups();
    await store.moveToRecentlyDeleted(tripB);
    await store.moveToRecentlyDeleted(tripA);
    await store.removeForGood(tripA);
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });

  it("moving a trip to Recently deleted clears nothing", async () => {
    const { folder, store } = await tripsWithLookups();
    await store.moveToRecentlyDeleted(tripA);
    expect(await kept(folder)).toEqual({ japanOnly: true, shared: true, japanCell: true });
  });

  // trip-format.md, "Deleting", as the plan orders it: the kept history, then the lookups, then
  // trip.json, then the folder.
  it("clears the lookups after the kept history and before trip.json", async () => {
    const { folder, ops } = recorded();
    const { store } = await tripsWithLookups(folder);
    await store.moveToRecentlyDeleted(tripA);
    ops.length = 0;
    await store.removeForGood(tripA);

    const history = ops.indexOf(`remove .history/${tripA}.json`);
    const lookups = ops.findIndex((op) => op.includes(" .lookups"));
    const record = ops.indexOf(`remove ${tripA}/trip.json`);
    expect(history).toBeGreaterThanOrEqual(0);
    expect(lookups).toBeGreaterThan(history);
    expect(record).toBeGreaterThan(lookups);
  });

  // "A failure fails the delete so it is tried again (not silent)."
  it("fails the removal when the lookups cannot be cleared, leaving the trip in Recently deleted, and a second try clears them", async () => {
    const { folder, control } = recorded();
    const { store } = await tripsWithLookups(folder);
    await store.moveToRecentlyDeleted(tripA);
    control.failLookups = true;

    await expect(store.removeForGood(tripA)).rejects.toThrow("(test)");
    expect((await store.recentlyDeleted()).map((t) => t.id)).toEqual([tripA]);
    expect(await folder.read(`${tripA}/trip.json`)).toBeDefined();
    expect(await kept(folder)).toEqual({ japanOnly: true, shared: true, japanCell: true });

    control.failLookups = false;
    await store.removeForGood(tripA);
    expect(await store.recentlyDeleted()).toEqual([]);
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });

  // "A trip that can't be read: clearing needs no read (tags)."
  it("clears the lookups of a trip that cannot be read", async () => {
    const { folder, store } = await tripsWithLookups();
    await folder.write(`${tripA}/trip.json`, new Blob(["{ half a file"]));
    await store.moveToRecentlyDeleted(tripA);
    await store.removeForGood(tripA);
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });

  // The removal after 30 days on this device (trips.md, "Deleting a trip").
  it("the removal after 30 days clears the lookups of the trips it removes", async () => {
    const time = clock();
    const { folder, store } = await tripsWithLookups(fakeFolder(), time);
    await store.moveToRecentlyDeleted(tripA);
    time.set(t0 + 30 * DAY + 60_000);
    await store.removeExpired();
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });

  it("the removal after 30 days fails when the lookups cannot be cleared, and clears them when tried again", async () => {
    const { folder, control } = recorded();
    const time = clock();
    const { store } = await tripsWithLookups(folder, time);
    await store.moveToRecentlyDeleted(tripA);
    time.set(t0 + 30 * DAY + 60_000);
    control.failLookups = true;
    await expect(store.removeExpired()).rejects.toThrow("(test)");
    expect(await store.tripIds()).toContain(tripA);

    control.failLookups = false;
    await store.removeExpired();
    expect(await store.tripIds()).not.toContain(tripA);
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });

  // Sync's removals, by the 30 days and from another device, purge (src/storage/sync-run.ts).
  it("a purge, as sync removes a trip, clears the lookups as a removal does", async () => {
    const { folder, store } = await tripsWithLookups();
    await store.purge(tripA);
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });

  it("a purge fails when the lookups cannot be cleared, leaving trip.json", async () => {
    const { folder, control } = recorded();
    const { store } = await tripsWithLookups(folder);
    control.failLookups = true;
    await expect(store.purge(tripA)).rejects.toThrow("(test)");
    expect(await folder.read(`${tripA}/trip.json`)).toBeDefined();
  });

  it("removing for good records the removal before clearing the lookups", async () => {
    const order: string[] = [];
    const folder = fakeFolder();
    const time = clock();
    const lookups = lookupStore(folder, time);
    const store = new TripStore(folder, {
      now: time.now,
      lookups: {
        dropTrip: async (id) => { order.push("lookups"); await lookups.dropTrip(id); },
        retag: (from, to) => lookups.retag(from, to),
      },
      recordRemoval: (id) => { order.push(`record ${id}`); },
    });
    await store.save({ contents: japan, unknown: new Map() }, undefined);
    await store.removeForGood(tripA);
    expect(order).toEqual([`record ${tripA}`, "lookups"]);
  });

  // The plan's revision 1, item 3: "keepUnder (trip kept under a new id) re-tags, it does not clear."
  it("keeping a trip under a new identifier keeps its lookups, and removing the copy for good clears them", async () => {
    const { folder, store } = await tripsWithLookups();
    const copyId = "trip-copy" as TripId;
    await store.keepUnder(tripA, copyId);
    expect(await kept(folder)).toEqual({ japanOnly: true, shared: true, japanCell: true });

    await store.moveToRecentlyDeleted(copyId);
    await store.removeForGood(copyId);
    expect(await kept(folder)).toEqual({ japanOnly: false, shared: true, japanCell: false });
  });
});
