import { describe, expect, it } from "vitest";
import type { LogId, Photo, PhotoId, TripId } from "../domain";
import { TripStore, fakeFolder } from "./trip-store";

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
  // one, is what a stopped opening or first save leaves. It is not a trip.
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
