import { afterEach, describe, expect, it } from "vitest";
import type { LogId, Photo, PhotoId, TripContents, TripId } from "../src/domain";
import { TripStore } from "../src/storage";
import { fakeFolder, type Folder } from "../src/storage/trip-store";
import { openTrip, TripUrls } from "../src/ui/open-trip";

// spec/trip-format.md, "Names follow edits": "If a rename is interrupted, the hash still finds the
// files and the app corrects the name the next time it opens the trip." Opening a trip joins the
// storage area and the screen's photo URLs, so this runs here, over the in-memory folder, which
// src/ui may not import. What a user sees of it is in tests/e2e/both-photo-names.spec.ts.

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
const contents: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [],
  logs: [{ id: "log-1" as LogId, tripId, time: photo.time, createdAt: 0 }],
  photos: [photo],
};
const right = "trip-1/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg";
const stale = "trip-1/photos/2026-10-22_12-21-19_3f9a1c2e04d7.jpg";

let urls = new TripUrls();
afterEach(() => {
  urls.revokeAll();
  urls = new TripUrls();
});

/** A folder holding the trip saved, with its photo under the stale name. */
async function staleTrip(folder: Folder = fakeFolder()): Promise<Folder> {
  await new TripStore(folder).save({ contents, unknown: new Map() }, undefined);
  await folder.write(stale, new Blob(["jpeg"]));
  return folder;
}

/** The text of the blob behind a URL `openTrip` made. */
const textAt = async (url: string | undefined) => (url === undefined ? undefined : (await fetch(url)).text());

describe("openTrip", () => {
  it("renames a photo file whose name disagrees with its record, and opens with the photo", async () => {
    const folder = await staleTrip();

    const opened = await openTrip(new TripStore(folder), tripId, urls);

    if (!opened || !("trip" in opened)) throw new Error(`not opened: ${JSON.stringify(opened)}`);
    expect(await textAt(opened.trip.photos[photo.id])).toBe("jpeg");
    expect(await folder.list("trip-1/photos")).toEqual(["2026-10-22_13-21-19_3f9a1c2e04d7.jpg"]);
  });

  it("corrects the names before reading the photos, so it reads the photo under its corrected name", async () => {
    const inner = await staleTrip();
    const reads: string[] = [];
    const folder: Folder = {
      list: (dir) => inner.list(dir),
      read: (path) => {
        reads.push(path);
        return inner.read(path);
      },
      write: (path, data) => inner.write(path, data),
      remove: (path) => inner.remove(path),
      rename: (from, to) => inner.rename(from, to),
    };

    await openTrip(new TripStore(folder), tripId, urls);

    expect(reads).toContain(right);
    expect(reads).not.toContain(stale);
  });

  // A rename the device refuses is left for the next open; the photo is found by its hash.
  it("still opens with the photo when renaming its file fails", async () => {
    const inner = await staleTrip();
    const folder: Folder = {
      list: (dir) => inner.list(dir),
      read: (path) => inner.read(path),
      write: (path, data) => inner.write(path, data),
      remove: (path) => inner.remove(path),
      rename: () => Promise.reject(new DOMException("The file could not be renamed (test)", "NoModificationAllowedError")),
    };

    const opened = await openTrip(new TripStore(folder), tripId, urls);

    if (!opened || !("trip" in opened)) throw new Error(`not opened: ${JSON.stringify(opened)}`);
    expect(await textAt(opened.trip.photos[photo.id])).toBe("jpeg");
    expect(await inner.list("trip-1/photos")).toEqual(["2026-10-22_12-21-19_3f9a1c2e04d7.jpg"]);
  });

  // spec/trip-format.md, "Changing the format": the app "never rewrites" a newer version's file,
  // and a file that fails the check is "never partly loaded". Its photo files are left as they are.
  const refusals: [string, (json: Record<string, unknown>) => unknown][] = [
    ["saved by a newer version", (json) => ({ ...json, schemaVersion: 2 })],
    ["that fails the check", (json) => ({ ...json, logs: [{ ...(json.logs as object[])[0], placeId: "nowhere" }] })],
  ];
  for (const [what, change] of refusals) {
    it(`renames nothing in a trip ${what}`, async () => {
      const folder = await staleTrip();
      const json = JSON.parse((await (await folder.read("trip-1/trip.json"))?.text()) ?? "{}") as Record<string, unknown>;
      await folder.write("trip-1/trip.json", new Blob([JSON.stringify(change(json))]));

      const opened = await openTrip(new TripStore(folder), tripId, urls);

      expect(opened).toMatchObject({ refused: {} });
      expect(await folder.list("trip-1/photos")).toEqual(["2026-10-22_12-21-19_3f9a1c2e04d7.jpg"]);
    });
  }
});
