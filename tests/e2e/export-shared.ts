import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { expectedLogs, fixtureBytes } from "./import-helpers";
import { confirmPreview } from "./share-helpers";

// Steps shared by both-export.spec.ts and one-export.spec.ts.

export const logs = expectedLogs();

/** Every file in the browser's file storage, by path, as base64, read straight from it. */
export function deviceFiles(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const files: Record<string, string> = {};
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of (dir as Dir).entries()) {
        if (handle instanceof FileSystemDirectoryHandle) await walk(handle, `${prefix}${name}/`);
        else {
          let binary = "";
          for (const b of new Uint8Array(await (await handle.getFile()).arrayBuffer())) binary += String.fromCharCode(b);
          files[`${prefix}${name}`] = btoa(binary);
        }
      }
    };
    await walk(await navigator.storage.getDirectory(), "");
    return files;
  });
}

/** Picks `path` through "Import a trip" on the new-trip form, and nothing more. */
export async function pickTripFile(page: Page, path: string) {
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
}

/** Picks `path` through "Import a trip" on the new-trip form and imports it from its preview. */
export async function importTrip(page: Page, path: string) {
  await pickTripFile(page, path);
  await confirmPreview(page);
}

/** Writes a zip of `entries` (stored, or deflated as other tools do) and gives its path. */
export function writeZip(file: string, entries: Record<string, Uint8Array>, level: 0 | 6 = 0): string {
  const path = test.info().outputPath(file);
  writeFileSync(path, zipSync(entries, { level }));
  return path;
}

// A trip in the documented layout, as in both-stored-trip.spec.ts, to build archives from by hand.
export const time = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });

export const kyoto = {
  schemaVersion: 1,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" },
  places: [{ id: "kinkakuji", lat: 35.0394, lng: 135.7292, name: "Kinkaku-ji", source: "search" }],
  logs: [
    { id: "gold", time: time("2026-10-22T04:21:19Z"), createdAt: "2026-10-22T04:21:19Z", placeId: "kinkakuji" },
    { id: "tea", time: time("2026-10-22T06:00:00Z"), createdAt: "2026-10-22T06:00:00Z", placeId: "kinkakuji" },
  ],
  photos: [
    { id: "p1", logId: "gold", contentHash: "3f9a1c2e04d7".padEnd(64, "0"), time: time("2026-10-22T04:21:19Z"), timeSource: "metadata", coords: { kind: "present", lat: 35.0394, lng: 135.7292 } },
    { id: "p2", logId: "tea", contentHash: "b".repeat(64), time: time("2026-10-22T06:00:00Z"), timeSource: "metadata", coords: { kind: "present", lat: 35.0394, lng: 135.7292 } },
  ],
};

export const kyotoPhotos = {
  "kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg": new Uint8Array(fixtureBytes("gps-and-zone.jpg")),
  "kyoto/photos/2026-10-22_15-00-00_bbbbbbbbbbbb.jpg": new Uint8Array(fixtureBytes("visit-a-second.jpg")),
};

export const kyotoEntries = (json: unknown = kyoto) => ({ "kyoto/trip.json": strToU8(JSON.stringify(json, null, 2)), ...kyotoPhotos });
