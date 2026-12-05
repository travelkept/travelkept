import { describe, expect, it } from "vitest";
import { tripSummary, type Log, type LogId, type Photo, type PhotoId, type TripId } from "../domain";
import { TripStore, fakeFolder, type Folder } from "./trip-store";

const tripId = "trip-1" as TripId;
const photo: Photo = {
  id: "photo-1" as PhotoId,
  tripId,
  logId: "log-1" as LogId,
  contentHash: "3f9a1c2e04d7".padEnd(64, "0"),
  time: { instant: Date.UTC(2026, 9, 22, 4, 21, 19), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" },
  timeSource: "metadata",
  coords: { kind: "absent" },
};
const contents = {
  trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } } as const,
  places: [],
  logs: [{ id: "log-1" as LogId, tripId, time: photo.time, createdAt: 0 }],
  photos: [photo],
};

describe("TripStore", () => {
  it("keeps a trip as a folder with trip.json and its photos", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.savePhoto(photo, new Blob(["jpeg"]));

    expect(await folder.list("")).toEqual(["trip-1"]);
    expect((await folder.list("trip-1")).sort()).toEqual(["photos", "trip.json"]);
    expect(await folder.list("trip-1/photos")).toEqual(["2026-10-22_13-21-19_3f9a1c2e04d7.jpg"]);
    expect(await store.load(tripId)).toEqual({ ok: true, file: { contents, unknown: new Map() } });
    expect(await (await store.photo(photo))?.text()).toBe("jpeg");
  });

  it("refuses a trip whose file names another folder", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    const text = await (await folder.read("trip-1/trip.json"))?.text();
    await folder.write("copied/trip.json", new Blob([text ?? ""]));
    expect(await store.load("copied" as TripId)).toMatchObject({ ok: false, reason: "invalid", detail: expect.stringContaining("trip.id") as string });
  });

  it("keeps one file for a photo saved twice", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.savePhoto(photo, new Blob(["first"]));
    await store.savePhoto(photo, new Blob(["second"]));
    expect(await folder.list("trip-1/photos")).toHaveLength(1);
  });

  // spec/features/trips.md, "Creating a trip": saved at once, empty.
  it("creates a new trip as a folder holding an empty trip", async () => {
    const store = new TripStore(fakeFolder());
    await store.create(contents.trip);
    expect(await store.tripIds()).toEqual([tripId]);
    expect(await store.load(tripId)).toEqual({ ok: true, file: { contents: { trip: contents.trip, places: [], logs: [], photos: [] }, unknown: new Map() } });
  });

  it("refuses to create a trip over one already there", async () => {
    const store = new TripStore(fakeFolder());
    await store.save({ contents, unknown: new Map() });
    await expect(store.create(contents.trip)).rejects.toThrow();
    expect(await store.load(tripId)).toEqual({ ok: true, file: { contents, unknown: new Map() } });
  });

  // spec/trip-format.md, "Where the folders live": a folder without trip.json, or with an empty
  // one, is what a stopped import or first save leaves. It is not a trip.
  it("treats a folder whose trip.json is empty as no trip", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/trip.json", new Blob([]));
    expect(await new TripStore(folder).load(tripId)).toBeUndefined();
  });

  it("treats a folder without trip.json as no trip", async () => {
    const folder = fakeFolder();
    await folder.write("trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", new Blob(["left over"]));
    expect(await new TripStore(folder).load(tripId)).toBeUndefined();
  });

  it("knows no trip it was never given", async () => {
    const store = new TripStore(fakeFolder());
    expect(await store.tripIds()).toEqual([]);
    expect(await store.load(tripId)).toBeUndefined();
  });
});

// spec/features/trips.md, "Several trips": the list has a row per trip, and a row that says so for
// a trip that cannot be read. spec/trip-format.md, "Where the folders live": a folder without
// trip.json, or with an empty one, is not a trip and is not listed.
describe("TripStore.list", () => {
  const otherId = "trip-2" as TripId;
  const other = { trip: { id: otherId, name: "Osaka", homeZone: { kind: "iana", name: "Asia/Tokyo" } } as const, places: [], logs: [], photos: [] };
  const byId = <T extends { id: string }>(entries: T[]) => [...entries].sort((a, b) => a.id.localeCompare(b.id));

  it("lists nothing on a device with no trip", async () => {
    expect(await new TripStore(fakeFolder()).list()).toEqual([]);
  });

  it("gives each trip's summary, as the domain sums a trip up", async () => {
    const store = new TripStore(fakeFolder());
    await store.save({ contents, unknown: new Map() });
    await store.save({ contents: other, unknown: new Map() });

    expect(byId(await store.list())).toEqual([
      { id: tripId, summary: tripSummary(contents) },
      { id: otherId, summary: tripSummary(other) },
    ]);
  });

  it("passes over a folder without trip.json and one with an empty trip.json", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await folder.write("left-over/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", new Blob(["half written"]));
    await folder.write("half-saved/trip.json", new Blob([]));

    expect((await store.list()).map((e) => e.id)).toEqual([tripId]);
  });

  it("lists a trip whose file is broken as an error naming the field, beside the trips that open", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    const text = await (await folder.read("trip-1/trip.json"))?.text();
    const json = JSON.parse(text ?? "{}") as { trip: { id: string }; logs: { placeId?: string }[] };
    json.trip.id = "broken";
    Object.assign(json.logs[0] ?? {}, { placeId: "nowhere" });
    await folder.write("broken/trip.json", new Blob([JSON.stringify(json)]));
    await folder.write("not-json/trip.json", new Blob(["{ half a file"]));

    const entries = byId(await store.list());

    expect(entries.map((e) => e.id)).toEqual(["broken", "not-json", tripId]);
    expect(entries[0]).toMatchObject({ id: "broken", error: { reason: "invalid", detail: expect.stringContaining("logs[0].placeId") as string } });
    expect(entries[1]).toMatchObject({ id: "not-json", error: { reason: "invalid" } });
    expect(entries[2]).toEqual({ id: tripId, summary: tripSummary(contents) });
  });

  it("lists a trip saved by a newer version as such", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    const text = await (await folder.read("trip-1/trip.json"))?.text();
    await folder.write("trip-1/trip.json", new Blob([JSON.stringify({ ...(JSON.parse(text ?? "{}") as object), schemaVersion: 2 })]));

    expect(await store.list()).toEqual([{ id: tripId, error: { reason: "newer-version", detail: expect.any(String) as string } }]);
  });
});

/** Every file in `folder`, by path, as text. */
async function filesOf(folder: Folder, dir = ""): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const name of await folder.list(dir)) {
    const path = dir === "" ? name : `${dir}/${name}`;
    const blob = await folder.read(path);
    if (blob) files[path] = await blob.text();
    else Object.assign(files, await filesOf(folder, path));
  }
  return files;
}

/** A folder that records each write and remove, and fails the remove of `failRemove` as a broken disk would. */
function recorded(failRemove?: string): { folder: Folder; ops: string[] } {
  const inner = fakeFolder();
  const ops: string[] = [];
  return {
    ops,
    folder: {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: async (path, data) => {
        ops.push(`write ${path}`);
        await inner.write(path, data);
      },
      remove: async (path) => {
        ops.push(`remove ${path}`);
        if (path === failRemove) throw new Error("The folder could not be removed (test)");
        await inner.remove(path);
      },
    },
  };
}

// spec/features/trips.md, "Deleting a trip"; spec/trip-format.md, "Where the folders live":
// "Deleting a trip removes its trip.json first, then its folder."
describe("TripStore.delete", () => {
  const otherId = "trip-2" as TripId;
  const otherPhoto: Photo = { ...photo, id: "photo-9" as PhotoId, tripId: otherId };
  const other = { trip: { id: otherId, name: "Japan again", homeZone: { kind: "iana", name: "Asia/Tokyo" } } as const, places: [], logs: [{ ...contents.logs[0], tripId: otherId } as Log], photos: [otherPhoto] };

  it("removes the trip's folder with its photos", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.savePhoto(photo, new Blob(["jpeg"]));

    await store.delete(tripId);

    expect(await folder.list("")).toEqual([]);
    expect(await store.list()).toEqual([]);
    expect(await store.load(tripId)).toBeUndefined();
  });

  // concepts.md, "Trip": nothing is shared between trips, even the same picture.
  it("leaves another trip holding the same photo as it was", async () => {
    const folder = fakeFolder();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.savePhoto(photo, new Blob(["jpeg"]));
    await store.save({ contents: other, unknown: new Map() });
    await store.savePhoto(otherPhoto, new Blob(["jpeg"]));
    const before = Object.fromEntries(Object.entries(await filesOf(folder)).filter(([path]) => path.startsWith("trip-2/")));

    await store.delete(tripId);

    expect(await filesOf(folder)).toEqual(before);
    expect(await (await store.photo(otherPhoto))?.text()).toBe("jpeg");
  });

  it("removes trip.json before the rest of the folder", async () => {
    const { folder, ops } = recorded();
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.savePhoto(photo, new Blob(["jpeg"]));
    ops.length = 0;

    await store.delete(tripId);

    const removes = ops.filter((op) => op.startsWith("remove "));
    expect(removes[0]).toBe("remove trip-1/trip.json");
    expect(removes.at(-1)).toBe("remove trip-1");
    expect(ops.filter((op) => op.startsWith("write "))).toEqual([]);
  });

  // "... so a delete that stops halfway leaves a folder that is not a trip": never a listed trip
  // without its photos.
  it("leaves no listed trip when removing the folder fails after trip.json", async () => {
    const { folder } = recorded("trip-1");
    const store = new TripStore(folder);
    await store.save({ contents, unknown: new Map() });
    await store.savePhoto(photo, new Blob(["jpeg"]));

    await expect(store.delete(tripId)).rejects.toThrow("The folder could not be removed (test)");

    expect(await store.list()).toEqual([]);
    expect(await store.load(tripId)).toBeUndefined();
  });

  // "A trip that cannot be read can be deleted too."
  it("deletes a trip whose file cannot be read", async () => {
    const folder = fakeFolder();
    await folder.write("broken/trip.json", new Blob(["{ half a file"]));
    await folder.write("broken/photos/x.jpg", new Blob(["jpeg"]));

    await new TripStore(folder).delete("broken" as TripId);

    expect(await folder.list("")).toEqual([]);
  });
});
