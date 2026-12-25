import { writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { fixtureBytes } from "./import-helpers";

// Steps shared by both-trip-list.spec.ts and one-trip-list.spec.ts.

// ---- Trips written straight into the browser's file storage, in the layout of spec/trip-format.md.

export interface StoredTrip {
  /** trip.json, as an object or as raw text (for a broken file). */
  json: unknown;
  /** Photo copies: file name in photos/ to fixture file. */
  photos?: Record<string, string>;
}

const at = (instant: string, zone: string) => ({ instant, zone, zoneSource: "metadata" });

const hashes = { a: "3f9a1c2e04d7".padEnd(64, "0"), b: "b".repeat(64), c: "c".repeat(64), d: "d".repeat(64), e: "e".repeat(64) };

function photoRecord(id: string, logId: string, hash: string, instant: string, zone: string) {
  return { id, logId, contentHash: hash, time: at(instant, zone), timeSource: "metadata", coords: { kind: "absent" } };
}

/** Kyoto: logs on 20 and 24 Oct 2026 at +09:00, two photos. */
export const kyotoJson = {
  schemaVersion: 1,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" },
  places: [],
  logs: [
    { id: "gold", time: at("2026-10-20T03:00:00Z", "+09:00"), createdAt: "2026-10-20T03:00:00Z" },
    { id: "tea", time: at("2026-10-24T03:00:00Z", "+09:00"), createdAt: "2026-10-24T03:00:00Z" },
  ],
  photos: [photoRecord("p1", "gold", hashes.a, "2026-10-20T03:00:00Z", "+09:00"), photoRecord("p2", "tea", hashes.b, "2026-10-24T03:00:00Z", "+09:00")],
};

export const kyotoPhotos = { "2026-10-20_12-00-00_3f9a1c2e04d7.jpg": "gps-and-zone.jpg", "2026-10-24_12-00-00_bbbbbbbbbbbb.jpg": "visit-a-second.jpg" };

export const kyoto: StoredTrip = { json: kyotoJson, photos: kyotoPhotos };

/** Taipei: one log on 5 Mar 2026 at +08:00, one photo. */
export const taipei: StoredTrip = {
  json: {
    schemaVersion: 1,
    trip: { id: "taipei", name: "Taipei day", homeZone: "Asia/Taipei" },
    places: [],
    logs: [{ id: "noodles", time: at("2026-03-05T02:00:00Z", "+08:00"), createdAt: "2026-03-05T02:00:00Z" }],
    photos: [photoRecord("p1", "noodles", hashes.c, "2026-03-05T02:00:00Z", "+08:00")],
  },
  photos: { "2026-03-05_10-00-00_cccccccccccc.jpg": "gps-no-zone.jpg" },
};

/** Lisbon: no logs yet. */
export const lisbon: StoredTrip = { json: { schemaVersion: 1, trip: { id: "lisbon", name: "Lisbon", homeZone: "Europe/Lisbon" }, places: [], logs: [], photos: [] } };

/** Oslo: one log on 10 Jun 2025, no photos. */
const oslo: StoredTrip = {
  json: {
    schemaVersion: 1,
    trip: { id: "oslo", name: "Oslo", homeZone: "Europe/Oslo" },
    places: [],
    logs: [{ id: "fjord", time: at("2025-06-10T08:00:00Z", "+02:00"), createdAt: "2025-06-10T08:00:00Z" }],
    photos: [],
  },
};

/** Opens the app, writes `trips` (folder name to trip) into its file storage, and reloads. */
export async function seed(page: Page, trips: Record<string, StoredTrip>, files: Record<string, string> = {}) {
  await page.goto("/");
  const all: Record<string, string> = {};
  for (const [id, trip] of Object.entries(trips)) {
    all[`${id}/trip.json`] = Buffer.from(typeof trip.json === "string" ? trip.json : JSON.stringify(trip.json, null, 2)).toString("base64");
    for (const [name, fixture] of Object.entries(trip.photos ?? {})) all[`${id}/photos/${name}`] = fixtureBytes(fixture).toString("base64");
  }
  for (const [path, text] of Object.entries(files)) all[path] = Buffer.from(text).toString("base64");
  await page.evaluate(async (files) => {
    for (const [path, base64] of Object.entries(files)) {
      const parts = path.split("/");
      const name = parts.pop() ?? "";
      let dir = await navigator.storage.getDirectory();
      for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
      const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await stream.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
      await stream.close();
    }
  }, all);
  await page.reload();
}

/** Every file under `top` in the browser's file storage, by path, as base64, read straight from it. */
export function filesUnder(page: Page, top: string): Promise<Record<string, string>> {
  return page.evaluate(async (top) => {
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const files: Record<string, string> = {};
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of (dir as Dir).entries()) {
        if (handle instanceof FileSystemDirectoryHandle) await walk(handle, `${prefix}${name}/`);
        else {
          // A file the app removes while this walks (replacing a trip drops photos last) is skipped.
          const file = await handle.getFile().catch((e: unknown) => {
            if (e instanceof DOMException && e.name === "NotFoundError") return undefined;
            throw e;
          });
          if (!file) continue;
          let binary = "";
          for (const b of new Uint8Array(await file.arrayBuffer())) binary += String.fromCharCode(b);
          files[`${prefix}${name}`] = btoa(binary);
        }
      }
    };
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(top).catch(() => undefined);
    // A walk that lands during the app's write or removal fails partway; the next one sees the result.
    for (let attempt = 0; dir; attempt++) {
      try {
        await walk(dir, `${top}/`);
        break;
      } catch (e) {
        const busy = e instanceof DOMException && (e.name === "NotFoundError" || e.name === "NotReadableError");
        if (!busy || attempt >= 20) throw e;
        for (const key of Object.keys(files)) Reflect.deleteProperty(files, key);
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    return files;
  }, top);
}

/** A folder's trip.json, parsed, read straight from the browser's file storage. */
export async function storedJson(page: Page, id: string): Promise<{ trip: { id: string; name: string } } & Record<string, unknown>> {
  const files = await filesUnder(page, id);
  const base64 = files[`${id}/trip.json`];
  if (base64 === undefined) throw new Error(`no ${id}/trip.json`);
  return JSON.parse(Buffer.from(base64, "base64").toString("utf8")) as { trip: { id: string; name: string } };
}

// ---- What a user sees.

export const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips" });

export const rows = (page: Page) => page.getByRole("listitem");

export const row = (page: Page, name: string) => rows(page).filter({ hasText: name });

export const tripHeading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

export const backToTrips = (page: Page) => page.getByRole("button", { name: "Back to trips" }).or(page.getByRole("link", { name: "Back to trips" }));

export const unreadText = "Couldn't read this trip";

export async function openFromList(page: Page, name: string) {
  await row(page, name).getByText(name, { exact: true }).click();
  await expect(tripHeading(page, name)).toBeVisible();
}

export async function openTripMenu(page: Page) {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByRole("button", { name: "Trip menu" })).toHaveAttribute("aria-expanded", "true");
}

/** Opens "Delete trip" from the trip menu and gives the confirm. */
export async function askToDelete(page: Page): Promise<Locator> {
  await openTripMenu(page);
  await page.getByRole("button", { name: "Delete trip" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

/** Picks `path` through "Import a trip" on the trip list. */
export async function importFromList(page: Page, path: string) {
  await expect(listHeading(page)).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
}

/** Writes a zip of the trip's folder, as an export would, and gives its path. */
export function writeZip(file: string, id: string, trip: StoredTrip): string {
  const entries: Record<string, Uint8Array> = { [`${id}/trip.json`]: strToU8(JSON.stringify(trip.json, null, 2)) };
  for (const [name, fixture] of Object.entries(trip.photos ?? {})) entries[`${id}/photos/${name}`] = new Uint8Array(fixtureBytes(fixture));
  const path = test.info().outputPath(file);
  writeFileSync(path, zipSync(entries, { level: 0 }));
  return path;
}

/** The zip's version of Kyoto: renamed, three logs (20, 22 and 25 Oct) and three photos, one of them the device's first. */
export const kyotoLater = (name = "Kyoto again"): StoredTrip => ({
  json: {
    ...kyotoJson,
    trip: { ...kyotoJson.trip, name },
    logs: [
      kyotoJson.logs[0],
      { id: "garden", time: at("2026-10-22T03:00:00Z", "+09:00"), createdAt: "2026-10-22T03:00:00Z" },
      { id: "station", time: at("2026-10-25T03:00:00Z", "+09:00"), createdAt: "2026-10-25T03:00:00Z" },
    ],
    photos: [
      kyotoJson.photos[0],
      photoRecord("p3", "garden", hashes.d, "2026-10-22T03:00:00Z", "+09:00"),
      photoRecord("p4", "station", hashes.e, "2026-10-25T03:00:00Z", "+09:00"),
    ],
  },
  photos: {
    "2026-10-20_12-00-00_3f9a1c2e04d7.jpg": "gps-and-zone.jpg",
    "2026-10-22_12-00-00_dddddddddddd.jpg": "visit-a-fourth.jpg",
    "2026-10-25_12-00-00_eeeeeeeeeeee.jpg": "no-gps.jpg",
  },
});

export const four = { oslo, taipei, kyoto, lisbon };

// ---- A menu on each row (spec/features/trips.md, "Several trips", "A menu on each row" and
// "Menus"; "Deleting a trip"; "Exporting a trip").

export const rowMenu = (page: Page, name: string) => page.getByRole("button", { name: `Menu for ${name}`, exact: true });

export const menuItem = (page: Page, name: "Export trip" | "Delete trip") => page.getByRole("button", { name, exact: true });

export async function openRowMenu(page: Page, name: string) {
  await rowMenu(page, name).click();
  await expect(rowMenu(page, name)).toHaveAttribute("aria-expanded", "true");
}

// ---- A trip that cannot be read (spec/features/trips.md, "Several trips").

export const broken: StoredTrip = { json: { ...kyotoJson, trip: { ...kyotoJson.trip, id: "broken", name: "Broken" }, logs: [{ ...kyotoJson.logs[0], placeId: "nowhere" }, kyotoJson.logs[1]] } };

// ---- Importing a trip the device already holds (spec/features/trips.md, "Exporting a trip").

export const choice = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Keep both" }) });

// ---- Never cutting off work (spec/platform.md, "Working offline"): Delete and Replace are work
// the update notice waits for.

/**
 * Holds every write of a file, or every removal, until released, as a slow disk would. It stands in
 * for the browser's file storage, not for any of the app's code.
 */
export async function installStorageGate(page: Page) {
  await page.addInitScript(() => {
    const held = { writes: false, removes: false };
    let waiters: (() => void)[] = [];
    const wait = (kind: keyof typeof held) => (held[kind] ? new Promise<void>((resolve) => waiters.push(resolve)) : Promise.resolve());
    Object.assign(window, {
      holdStorage: (kind: keyof typeof held) => {
        held[kind] = true;
      },
      releaseStorage: () => {
        held.writes = false;
        held.removes = false;
        for (const resolve of waiters) resolve();
        waiters = [];
      },
    });
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      return wait("writes").then(() => create.call(this, options));
    };
    type Remove = (this: FileSystemDirectoryHandle, name: string, options?: FileSystemRemoveOptions) => Promise<void>;
    const remove = Object.getOwnPropertyDescriptor(FileSystemDirectoryHandle.prototype, "removeEntry")?.value as Remove;
    FileSystemDirectoryHandle.prototype.removeEntry = function (this: FileSystemDirectoryHandle, name: string, options?: FileSystemRemoveOptions) {
      return wait("removes").then(() => remove.call(this, name, options));
    };
  });
}

export const holdStorage = (page: Page, kind: "writes" | "removes") =>
  page.evaluate((k) => {
    (window as unknown as { holdStorage: (kind: string) => void }).holdStorage(k);
  }, kind);

export const releaseStorage = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { releaseStorage: () => void }).releaseStorage();
  });
