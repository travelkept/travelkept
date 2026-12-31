import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { shownImage } from "./card-helpers";
import { fixtureBytes } from "./import-helpers";
import { confirmPreview } from "./share-helpers";

// spec/trip-format.md, "Layout": "The name is the photo's local time, then its hash", and "Names
// follow edits": "If a rename is interrupted, the hash still finds the files and the app corrects
// the name the next time it opens the trip." Today a stale name reaches the device through a trip
// archive whose photo files are named otherwise than its trip.json says (renamed by hand, an old
// export, a rename interrupted elsewhere): "Where the folders live", importing and replacing. The
// rules for each kind of stale name are in src/storage/trip-store.test.ts; here is what a user
// meets: the trip opens with its photos, and the device then keeps them under their right names.
test.use({ timezoneId: "Asia/Taipei" });

const time = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });
const kyoto = {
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
const gold = fixtureBytes("gps-and-zone.jpg").toString("base64");
const tea = fixtureBytes("visit-a-second.jpg").toString("base64");

// The names the records give: 04:21:19 and 06:00:00 UTC at +09:00.
const rightNames = { "kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg": gold, "kyoto/photos/2026-10-22_15-00-00_bbbbbbbbbbbb.jpg": tea };

// The zip's names: the first photo an hour early, as before a camera clock was corrected; the
// second undated, as before it had a time.
const staleZip = (file: string, json: unknown = kyoto): string => {
  const path = test.info().outputPath(file);
  writeFileSync(
    path,
    zipSync(
      {
        "kyoto/trip.json": strToU8(JSON.stringify(json, null, 2)),
        "kyoto/photos/2026-10-22_12-21-19_3f9a1c2e04d7.jpg": new Uint8Array(fixtureBytes("gps-and-zone.jpg")),
        "kyoto/photos/undated_bbbbbbbbbbbb.jpg": new Uint8Array(fixtureBytes("visit-a-second.jpg")),
      },
      { level: 0 },
    ),
  );
  return path;
};

/** Every file under `top` in the browser's file storage, by path, as base64, read straight from it. */
function filesUnder(page: Page, top: string): Promise<Record<string, string>> {
  return page.evaluate(async (top) => {
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const files: Record<string, string> = {};
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of (dir as Dir).entries()) {
        if (handle instanceof FileSystemDirectoryHandle) await walk(handle, `${prefix}${name}/`);
        else {
          // A file the app renames or removes while this walks is skipped; the next walk sees the result.
          const file = await handle.getFile().catch(() => undefined);
          if (!file) continue;
          let binary = "";
          for (const b of new Uint8Array(await file.arrayBuffer())) binary += String.fromCharCode(b);
          files[`${prefix}${name}`] = btoa(binary);
        }
      }
    };
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(top).catch(() => undefined);
    if (dir) await walk(dir, `${top}/`);
    return files;
  }, top);
}

/** The photo files under kyoto/photos, by path, as base64. */
async function photoFiles(page: Page): Promise<Record<string, string>> {
  return Object.fromEntries(Object.entries(await filesUnder(page, "kyoto")).filter(([path]) => path.includes("/photos/")));
}

/** The name in kyoto/trip.json, read straight from the browser's file storage. */
async function storedName(page: Page): Promise<string | undefined> {
  // While a replace is running, a file can go between listing the folder and reading it: that
  // reading is not done yet, so the poll asks again.
  const files = await filesUnder(page, "kyoto").catch((e: unknown) => {
    if (e instanceof Error && e.message.includes("NotFoundError")) return undefined;
    throw e;
  });
  const base64 = files?.["kyoto/trip.json"];
  return base64 === undefined ? undefined : (JSON.parse(Buffer.from(base64, "base64").toString("utf8")) as { trip: { name: string } }).trip.name;
}

/** Picks `path` through "Import a trip", on the new-trip form or the trip list. */
async function importTrip(page: Page, path: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
}

/** Both logs show their photo. */
async function expectPhotosShown(page: Page) {
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  for (const id of ["gold", "tea"]) {
    const card = page.locator(`[data-log-id="${id}"]`);
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => shownImage(card), `the ${id} log's photo`).toMatch(/^blob:/);
  }
}

test("imports a trip whose photo files are named otherwise than its record, and keeps them under the record's names", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();

  await importTrip(page, staleZip("stale-names.zip"));
  await confirmPreview(page);

  await expectPhotosShown(page);
  await page.screenshot({ path: test.info().outputPath("photo-names-imported.png"), animations: "disabled" });
  await expect.poll(() => photoFiles(page)).toEqual(rightNames);

  // Kept so, not only shown.
  await page.reload();
  await expectPhotosShown(page);
  expect(await photoFiles(page)).toEqual(rightNames);
});

test("replaces a held trip with one whose photo files are named otherwise than its record, keeping each photo once under the record's name", async ({ page }) => {
  // The device holds an older version of the trip, its first photo already under the right name.
  const held = { ...kyoto, trip: { ...kyoto.trip, name: "Kyoto (old)" }, logs: [kyoto.logs[0]], photos: [kyoto.photos[0]] };
  await page.goto("/");
  await page.evaluate(
    async ({ json, gold }) => {
      const trip = await (await navigator.storage.getDirectory()).getDirectoryHandle("kyoto", { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(await trip.getDirectoryHandle("photos", { create: true }), "2026-10-22_13-21-19_3f9a1c2e04d7.jpg", new Blob([Uint8Array.from(atob(gold), (c) => c.charCodeAt(0))]));
      await write(trip, "trip.json", new Blob([json]));
      // A second trip, so the app opens on the list of trips.
      const lisbon = await (await navigator.storage.getDirectory()).getDirectoryHandle("lisbon", { create: true });
      await write(lisbon, "trip.json", new Blob([JSON.stringify({ schemaVersion: 1, trip: { id: "lisbon", name: "Lisbon", homeZone: "Europe/Lisbon" }, places: [], logs: [], photos: [] })]));
    },
    { json: JSON.stringify(held, null, 2), gold },
  );
  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();

  await importTrip(page, staleZip("stale-names-again.zip"));
  const choice = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Keep both" }) });
  await choice.getByRole("button", { name: "Replace", exact: true }).click();
  await page.getByRole("dialog").filter({ hasText: /removed/i }).last().getByRole("button", { name: "Replace", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The zip's trip.json is written last: once it is there, the replace is done.
  await expect.poll(() => storedName(page)).toBe("Kyoto weekend");

  await page.goto("/?trip=kyoto");
  await expectPhotosShown(page);
  await page.screenshot({ path: test.info().outputPath("photo-names-replaced.png"), animations: "disabled" });
  await expect.poll(() => photoFiles(page)).toEqual(rightNames);
});
