import { writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { shownImage } from "./card-helpers";
import { expectedLogs, fixtureBytes, fixturePaths, holdReads, imported, installReadGate, releaseReads, storedTripIds } from "./import-helpers";
import { isPhone } from "./map-helpers";

// Several trips on one device: spec/features/trips.md, "Several trips", "Deleting a trip" and
// "Exporting a trip" (importing a trip the device already holds); spec/trip-format.md, "Where the
// folders live"; spec/platform.md, "Installing" and "Working offline". The rules behind the list
// (span, order, copy name) are in src/domain/trip-summary.test.ts, and what each step writes in
// src/storage; here is what a user meets.
test.use({ timezoneId: "Asia/Taipei" });

// ---- Trips written straight into the browser's file storage, in the layout of spec/trip-format.md.

interface StoredTrip {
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
const kyotoJson = {
  schemaVersion: 1,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" },
  places: [],
  logs: [
    { id: "gold", time: at("2026-10-20T03:00:00Z", "+09:00"), createdAt: "2026-10-20T03:00:00Z" },
    { id: "tea", time: at("2026-10-24T03:00:00Z", "+09:00"), createdAt: "2026-10-24T03:00:00Z" },
  ],
  photos: [photoRecord("p1", "gold", hashes.a, "2026-10-20T03:00:00Z", "+09:00"), photoRecord("p2", "tea", hashes.b, "2026-10-24T03:00:00Z", "+09:00")],
};
const kyotoPhotos = { "2026-10-20_12-00-00_3f9a1c2e04d7.jpg": "gps-and-zone.jpg", "2026-10-24_12-00-00_bbbbbbbbbbbb.jpg": "visit-a-second.jpg" };
const kyoto: StoredTrip = { json: kyotoJson, photos: kyotoPhotos };

/** Taipei: one log on 5 Mar 2026 at +08:00, one photo. */
const taipei: StoredTrip = {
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
const lisbon: StoredTrip = { json: { schemaVersion: 1, trip: { id: "lisbon", name: "Lisbon", homeZone: "Europe/Lisbon" }, places: [], logs: [], photos: [] } };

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
async function seed(page: Page, trips: Record<string, StoredTrip>, files: Record<string, string> = {}) {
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
function filesUnder(page: Page, top: string): Promise<Record<string, string>> {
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
async function storedJson(page: Page, id: string): Promise<{ trip: { id: string; name: string } } & Record<string, unknown>> {
  const files = await filesUnder(page, id);
  const base64 = files[`${id}/trip.json`];
  if (base64 === undefined) throw new Error(`no ${id}/trip.json`);
  return JSON.parse(Buffer.from(base64, "base64").toString("utf8")) as { trip: { id: string; name: string } };
}

// ---- What a user sees.

const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips" });
const rows = (page: Page) => page.getByRole("listitem");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const tripHeading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const backToTrips = (page: Page) => page.getByRole("button", { name: "Back to trips" }).or(page.getByRole("link", { name: "Back to trips" }));
const unreadText = "Couldn't read this trip";
const addressNames = (id: string) => new RegExp(`[?&]trip=${id}(&|$)`);

async function openFromList(page: Page, name: string) {
  await row(page, name).getByText(name, { exact: true }).click();
  await expect(tripHeading(page, name)).toBeVisible();
}

async function openTripMenu(page: Page) {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(page.getByRole("button", { name: "Trip menu" })).toHaveAttribute("aria-expanded", "true");
}

/** Opens "Delete trip" from the trip menu and gives the confirm. */
async function askToDelete(page: Page): Promise<Locator> {
  await openTripMenu(page);
  await page.getByRole("button", { name: "Delete trip" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

/** Picks `path` through "Import a trip" on the trip list. */
async function importFromList(page: Page, path: string) {
  await expect(listHeading(page)).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
}

/** Writes a zip of the trip's folder, as an export would, and gives its path. */
function writeZip(file: string, id: string, trip: StoredTrip): string {
  const entries: Record<string, Uint8Array> = { [`${id}/trip.json`]: strToU8(JSON.stringify(trip.json, null, 2)) };
  for (const [name, fixture] of Object.entries(trip.photos ?? {})) entries[`${id}/photos/${name}`] = new Uint8Array(fixtureBytes(fixture));
  const path = test.info().outputPath(file);
  writeFileSync(path, zipSync(entries, { level: 0 }));
  return path;
}

/** The zip's version of Kyoto: renamed, three logs (20, 22 and 25 Oct) and three photos, one of them the device's first. */
const kyotoLater = (name = "Kyoto again"): StoredTrip => ({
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

const four = { oslo, taipei, kyoto, lisbon };

// ---- Opening the app.

test("opens to the new-trip form when the device holds no trip", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(listHeading(page)).toHaveCount(0);
});

test("lists every trip with its name, span and photo count, trips with no logs first, then newest first", async ({ page }) => {
  await seed(page, four);

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  for (const [i, name] of ["Lisbon", "Kyoto weekend", "Taipei day", "Oslo"].entries()) await expect(rows(page).nth(i)).toContainText(name);
  await expect(row(page, "Kyoto weekend")).toContainText("20 – 24 Oct 2026");
  await expect(row(page, "Kyoto weekend")).toContainText("2 photos");
  await expect(row(page, "Lisbon")).toContainText("No logs yet");
  await expect(row(page, "Lisbon")).toContainText("0 photos");
  await expect(row(page, "Taipei day")).toContainText(/5 Mar 2026/);
  await expect(row(page, "Taipei day")).toContainText("1 photo");
  await expect(row(page, "Oslo")).toContainText(/10 Jun 2025/);
  // The cover is the first photo of the first log; a trip with none has a plain tile.
  await expect(row(page, "Kyoto weekend").locator('img[src^="blob:"], [style*="blob:"]').first()).toBeVisible();
  await expect(row(page, "Lisbon").locator('img[src^="blob:"], [style*="blob:"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New trip" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import a trip" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("trip-list.png"), animations: "disabled" });
});

test("opens a trip from its row, the address naming it", async ({ page }) => {
  await seed(page, four);

  await openFromList(page, "Kyoto weekend");

  await expect(page).toHaveURL(addressNames("kyoto"));
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
});

test("goes back to the list from the trip's back control", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");

  await backToTrips(page).click();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

test("goes back to the list with the browser's back", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
});

test("stays in the open trip on reload", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Taipei day");

  await page.reload();

  await expect(tripHeading(page, "Taipei day")).toBeVisible();
  await expect(page).toHaveURL(addressNames("taipei"));
});

// "beside any other part of the address"
test("keeps the rest of the address when opening a trip", async ({ page }) => {
  await seed(page, four);
  await page.goto("/?update-ready");

  await openFromList(page, "Kyoto weekend");

  await expect(page).toHaveURL(addressNames("kyoto"));
  await expect(page).toHaveURL(/[?&]update-ready/);
});

// "A trip opened from a link goes back to the list, never out of the app."
test("goes from a trip opened by a link back to the list, not out of the app", async ({ page, context }) => {
  await seed(page, four);
  const linked = await context.newPage();
  await linked.goto("/?trip=kyoto");
  await expect(tripHeading(linked, "Kyoto weekend")).toBeVisible();

  await backToTrips(linked).click();

  await expect(listHeading(linked)).toBeVisible();
  await expect(linked).not.toHaveURL(/[?&]trip=/);
  await linked.close();
});

// "An address naming a trip the device does not hold opens the list, with a notice."
test("opens the list with a notice when the address names a trip the device does not hold", async ({ page }) => {
  await seed(page, four);

  await page.goto("/?trip=nowhere");

  await expect(listHeading(page)).toBeVisible();
  await expect(page.getByText(/isn't on this device/)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  await page.screenshot({ path: test.info().outputPath("list-missing-notice.png"), animations: "disabled" });
});

// Only one of the device's trip identifiers is opened: a path in the address names no trip.
for (const id of ["../kyoto", "kyoto/..", "kyoto/photos", "."]) {
  test(`treats the address naming "${id}" as a trip the device does not hold`, async ({ page }) => {
    await seed(page, four);

    await page.goto(`/?trip=${encodeURIComponent(id)}`);

    await expect(listHeading(page)).toBeVisible();
    await expect(page.getByText(/isn't on this device/)).toBeVisible();
    await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
  });
}

// "... or the new-trip form when there is no trip, with a notice that the trip is not on this device."
test("opens the new-trip form with a notice when the address names a trip and the device holds none", async ({ page }) => {
  await page.goto("/?trip=nowhere");

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await expect(page.getByText(/isn't on this device/)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await page.screenshot({ path: test.info().outputPath("new-trip-missing-notice.png"), animations: "disabled" });
});

// "An address naming a trip that cannot be read opens the list, where its row says why, and the address loses the trip."
test("opens the list when the address names a trip that cannot be read, the address losing it", async ({ page }) => {
  await seed(page, { broken, kyoto });

  await page.goto("/?trip=broken");

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page).filter({ hasText: unreadText })).toHaveCount(1);
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await page.screenshot({ path: test.info().outputPath("unreadable-row.png"), animations: "disabled" });
});

// spec/platform.md, "Installing": "the new-trip form and the trip list say how, above the form or the list".
test.describe("in a browser on an iPhone", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" });

  test("shows the home-screen steps above the trip list", async ({ page }) => {
    await seed(page, four);

    const steps = page.getByText(/Share[\s\S]*Add to Home Screen/);
    await expect(steps).toBeVisible();
    const [stepsBox, listBox] = [await steps.boundingBox(), await rows(page).first().boundingBox()];
    if (!stepsBox || !listBox) throw new Error("not on screen");
    expect(stepsBox.y).toBeLessThan(listBox.y);
    await page.screenshot({ path: test.info().outputPath("install-above-list.png"), animations: "disabled" });
  });
});

// ---- Creating a trip from the list (spec/features/trips.md, "Creating a trip").

test("opens the new-trip form from the list, with a way back to it", async ({ page }) => {
  await seed(page, four);

  await page.getByRole("button", { name: "New trip" }).click();
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("new-trip-from-list.png"), animations: "disabled" });
  await backToTrips(page).click();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
});

test("opens a trip created from the list, and lists it beside the others", async ({ page }) => {
  await seed(page, four);
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Porto");

  await page.getByRole("button", { name: "Create trip" }).click();

  await expect(tripHeading(page, "Porto")).toBeVisible();
  const created = (await storedTripIds(page)).filter((id) => !Object.keys(four).includes(id));
  expect(created).toHaveLength(1);
  await expect(page).toHaveURL(addressNames(created[0] ?? "?"));
  await backToTrips(page).click();
  await expect(rows(page)).toHaveCount(5);
  // Trips with no logs come first, by name among themselves: Lisbon, then Porto.
  await expect(rows(page).nth(0)).toContainText("Lisbon");
  await expect(rows(page).nth(1)).toContainText("Porto");
});

// "Opening, creating or importing a trip adds an entry after the list, so back returns to the list;
// the new-trip form is not an entry of its own."
test("goes back to the list with the browser's back after creating a trip from it", async ({ page }) => {
  await seed(page, four);
  const entries = await page.evaluate(() => history.length);
  await page.getByRole("button", { name: "New trip" }).click();
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await page.getByLabel("Name", { exact: true }).fill("Porto");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(tripHeading(page, "Porto")).toBeVisible();

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(5);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

test("goes back to the list with the browser's back after importing a trip from it", async ({ page }) => {
  await seed(page, { lisbon });
  await importFromList(page, writeZip("kyoto.zip", "kyoto", kyoto));
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

test("adds no entry when creating the first trip from the new-trip form", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  const entries = await page.evaluate(() => history.length);

  await page.getByLabel("Name", { exact: true }).fill("Porto");
  await page.getByRole("button", { name: "Create trip" }).click();

  await expect(tripHeading(page, "Porto")).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

// spec/features/trips.md, "Exporting a trip": a failed import shows its error, the device as it was.
test("shows an import's error above the list, leaving the list as it was", async ({ page }) => {
  await seed(page, four);
  const path = test.info().outputPath("not-a-trip.zip");
  writeFileSync(path, "not a zip");

  await importFromList(page, path);

  const error = page.getByRole("alert").filter({ hasText: "Couldn't import the trip" });
  await expect(error).toBeVisible();
  const [errorBox, listBox] = [await error.boundingBox(), await rows(page).first().boundingBox()];
  if (!errorBox || !listBox) throw new Error("not on screen");
  expect(errorBox.y).toBeLessThan(listBox.y);
  await expect(rows(page)).toHaveCount(4);
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon", "oslo", "taipei"]);
});

// ---- Deleting a trip (spec/features/trips.md, "Deleting a trip").

test("asks before deleting, naming the trip, and Cancel keeps it", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");

  const confirm = await askToDelete(page);

  await expect(confirm).toContainText("Kyoto weekend");
  await expect(confirm).toContainText(/photos/i);
  await expect(confirm).toContainText(/undone/i);
  await expect(confirm.getByRole("button", { name: "Export first" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("delete-confirm.png"), animations: "disabled" });

  await confirm.getByRole("button", { name: "Cancel" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  expect(await storedTripIds(page)).toContain("kyoto");
});

test("exports from the confirm with Export first, leaving the confirm open", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  const confirm = await askToDelete(page);

  const download = page.waitForEvent("download");
  await confirm.getByRole("button", { name: "Export first" }).click();

  expect((await download).suggestedFilename()).toBe("Kyoto weekend 2026-10-20.zip");
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  expect(await storedTripIds(page)).toContain("kyoto");
});

test("deletes a trip with its folder, then shows the list without it", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  const confirm = await askToDelete(page);

  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]trip=/);
  expect((await storedTripIds(page)).sort()).toEqual(["lisbon", "oslo", "taipei"]);
});

// "Creating, importing and deleting a trip replace the current entry, so back never leads to a trip that is gone."
test("never goes back to a deleted trip", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  await (await askToDelete(page)).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(listHeading(page)).toBeVisible();

  await page.goBack();

  await expect(page).not.toHaveURL(addressNames("kyoto"));
  await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
});

test("shows the new-trip form after deleting the last trip", async ({ page }) => {
  await seed(page, { lisbon });
  await openFromList(page, "Lisbon");

  await (await askToDelete(page)).getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(await storedTripIds(page)).toEqual([]);
});

// concepts.md, "Trip": nothing is shared between trips, even the same picture.
test("leaves another trip's photos when deleting a trip holding the same pictures", async ({ page }) => {
  const twin: StoredTrip = { json: { ...kyotoJson, trip: { ...kyotoJson.trip, id: "kyoto-twin", name: "Kyoto twin" } }, photos: kyotoPhotos };
  await seed(page, { kyoto, "kyoto-twin": twin });
  const before = await filesUnder(page, "kyoto-twin");
  await openFromList(page, "Kyoto weekend");

  await (await askToDelete(page)).getByRole("button", { name: "Delete", exact: true }).click();

  await expect(rows(page)).toHaveCount(1);
  expect(await filesUnder(page, "kyoto-twin")).toEqual(before);
  await openFromList(page, "Kyoto twin");
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
});

// "Delete is not offered while the trip has photos, an export or an import being processed."
test("does not offer Delete while photos are being imported", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { lisbon });
  await openFromList(page, "Lisbon");

  await holdReads(page);
  await page.getByRole("button", { name: "Add to this trip" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Import photos", { exact: true }).click();
  await (await chooser).setFiles(fixturePaths());
  await expect(page.getByRole("button", { name: "Add to this trip" })).toBeDisabled();
  await openTripMenu(page);

  const item = page.getByRole("button", { name: "Delete trip" });
  await expect(item).toBeVisible();
  await expect(item).toBeDisabled();

  await releaseReads(page);
  // "Menus": the summary opened over the open trip menu, so one tap on its Close acts and closes the menu.
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await summary.getByRole("button", { name: "Close" }).click({ timeout: 30_000 });
  await expect(summary).toBeHidden();
  await expect(page.getByRole("button", { name: "Trip menu" })).toHaveAttribute("aria-expanded", "false");
  await openTripMenu(page);
  await expect(page.getByRole("button", { name: "Delete trip" })).toBeEnabled();
});

test("does not offer Delete while the trip is being exported", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { kyoto, lisbon });
  await openFromList(page, "Kyoto weekend");

  await holdReads(page);
  await openTripMenu(page);
  const download = page.waitForEvent("download");
  await page.getByText("Export trip", { exact: true }).click();
  await openTripMenu(page);

  const item = page.getByRole("button", { name: "Delete trip" });
  await expect(item).toBeVisible();
  await expect(item).toBeDisabled();

  await releaseReads(page);
  await download;
  await expect(page.getByRole("button", { name: "Delete trip" })).toBeEnabled();
});

// "... even when that work was started and the trip left and opened again: work belongs to the
// trip, not to the screen. A second photo import into a trip waits the same way." Writes are held
// rather than reads, so the list and the trip can still be read while the import waits.
for (const way of ["the back control", "the browser's back"] as const) {
  test(`keeps Delete and a second photo import waiting after leaving with ${way} and opening the trip again`, async ({ page }) => {
    await installStorageGate(page);
    await seed(page, { lisbon, kyoto });
    await openFromList(page, "Lisbon");
    const add = page.getByRole("button", { name: "Add to this trip" });

    await holdStorage(page, "writes");
    await add.click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByText("Import photos", { exact: true }).click();
    await (await chooser).setFiles(fixturePaths());
    await expect(add).toBeDisabled();
    if (way === "the back control") await backToTrips(page).click();
    else await page.goBack();
    await expect(listHeading(page)).toBeVisible();
    await openFromList(page, "Lisbon");

    await expect(add).toBeDisabled();
    await openTripMenu(page);
    const item = page.getByRole("button", { name: "Delete trip" });
    await expect(item).toBeVisible();
    await expect(item).toBeDisabled();

    await releaseStorage(page);
    await expect(add).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator("[data-log-id]")).toHaveCount(expectedLogs().length);
    expect((await storedJson(page, "lisbon")).photos).toHaveLength(imported.length);
    if (await page.getByRole("button", { name: "Trip menu" }).getAttribute("aria-expanded") !== "true") await openTripMenu(page);
    await expect(page.getByRole("button", { name: "Delete trip" })).toBeEnabled();
  });
}

// ---- A menu on each row (spec/features/trips.md, "Several trips", "A menu on each row" and
// "Menus"; "Deleting a trip"; "Exporting a trip").

const rowMenu = (page: Page, name: string) => page.getByRole("button", { name: `Menu for ${name}`, exact: true });
const menuItem = (page: Page, name: "Export trip" | "Delete trip") => page.getByRole("button", { name, exact: true });

async function openRowMenu(page: Page, name: string) {
  await rowMenu(page, name).click();
  await expect(rowMenu(page, name)).toHaveAttribute("aria-expanded", "true");
}

/** Opens "Delete trip" from the row's menu and gives the confirm. */
async function askToDeleteFromRow(page: Page, name: string): Promise<Locator> {
  await openRowMenu(page, name);
  await menuItem(page, "Delete trip").click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

/**
 * Taps the middle of `target` where it is on screen, as a finger or a mouse would, so whatever
 * lies there (the target, or anything the app put over it) gets the tap. `menu` is what is open,
 * and the spot must lie outside it.
 */
async function tapOutside(page: Page, target: Locator, menu: Locator[]) {
  const box = await target.boundingBox();
  if (!box) throw new Error("not on screen");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  for (const item of menu) {
    const b = await item.boundingBox();
    if (b) expect(x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height, "the tap lands outside the menu").toBe(false);
  }
  if (isPhone()) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test("offers Export trip and Delete trip in a row's menu, without opening the trip", async ({ page }) => {
  await seed(page, four);
  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");

  await openRowMenu(page, "Kyoto weekend");

  await expect(menuItem(page, "Export trip")).toBeVisible();
  await expect(menuItem(page, "Delete trip")).toBeVisible();
  // The menu's items are not rows of the list.
  await expect(rows(page)).toHaveCount(4);
  await expect(listHeading(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
  await page.screenshot({ path: test.info().outputPath("trip-row-menu.png"), animations: "disabled" });
});

test("still opens the trip when the row, not its menu, is tapped", async ({ page }) => {
  await seed(page, four);
  await expect(rowMenu(page, "Kyoto weekend")).toBeVisible();

  await openFromList(page, "Kyoto weekend");

  await expect(page).toHaveURL(addressNames("kyoto"));
});

// "Exporting a trip": named by the trip's name and its first day.
test("exports a trip from its row, named by its name and first day", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  const download = page.waitForEvent("download");
  await menuItem(page, "Export trip").click();

  expect((await download).suggestedFilename()).toBe("Kyoto weekend 2026-10-20.zip");
  await expect(listHeading(page)).toBeVisible();
});

// "... a trip with no logs uses its name alone."
test("exports a trip with no logs from its row, named by its name alone", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Lisbon");

  const download = page.waitForEvent("download");
  await menuItem(page, "Export trip").click();

  expect((await download).suggestedFilename()).toBe("Lisbon.zip");
});

test("asks before deleting from a row, naming the trip", async ({ page }) => {
  await seed(page, four);

  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  await expect(confirm).toContainText("Kyoto weekend");
  await expect(confirm).toContainText(/photos/i);
  await expect(confirm).toContainText(/undone/i);
  await expect(confirm.getByRole("button", { name: "Export first" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeEnabled();
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeVisible();
});

// "Deleting from the list stays on the list, and adds no entry to the browser's history."
test("deletes a trip from its row, staying on the list with no new history entry", async ({ page }) => {
  await seed(page, four);
  const entries = await page.evaluate(() => history.length);
  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]trip=/);
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect((await storedTripIds(page)).sort()).toEqual(["lisbon", "oslo", "taipei"]);

  await page.reload();

  await expect(rows(page)).toHaveCount(3);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
});

test("shows the new-trip form after deleting the only trip from its row", async ({ page }) => {
  await seed(page, { lisbon });

  await (await askToDeleteFromRow(page, "Lisbon")).getByRole("button", { name: "Delete", exact: true }).click();

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(await storedTripIds(page)).toEqual([]);
});

// "Export first" names the file as Export trip does, by the trip's name and first day.
test("exports from a row's confirm with Export first, named by the trip, leaving the confirm open", async ({ page }) => {
  await seed(page, four);
  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  const download = page.waitForEvent("download");
  await confirm.getByRole("button", { name: "Export first" }).click();

  expect((await download).suggestedFilename()).toBe("Kyoto weekend 2026-10-20.zip");
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  expect(await storedTripIds(page)).toContain("kyoto");
});

// "Delete is not offered while the trip has photos ... being processed, even when that work was
// started and the trip left": work belongs to the trip, so its row's menu waits too. Writes are
// held so the list can still be read.
test("does not offer Delete in a row's menu while the trip's photos are being imported", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { lisbon, kyoto });
  await openFromList(page, "Lisbon");
  const add = page.getByRole("button", { name: "Add to this trip" });
  await holdStorage(page, "writes");
  await add.click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Import photos", { exact: true }).click();
  await (await chooser).setFiles(fixturePaths());
  await expect(add).toBeDisabled();
  await backToTrips(page).click();
  await expect(listHeading(page)).toBeVisible();

  await openRowMenu(page, "Lisbon");

  await expect(menuItem(page, "Delete trip")).toBeVisible();
  await expect(menuItem(page, "Delete trip")).toBeDisabled();
  await releaseStorage(page);
});

// "While a trip is being imported, the row menus wait, as 'Import a trip' and 'New trip' do."
test("disables the row menus while a trip is being imported", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { kyoto, lisbon, broken });
  await expect(rowMenu(page, "Kyoto weekend")).toBeEnabled();
  const unreadDelete = rows(page).filter({ hasText: unreadText }).getByRole("button", { name: /^Delete/ });
  await expect(unreadDelete).toBeEnabled();

  await holdReads(page);
  await importFromList(page, writeZip("taipei.zip", "taipei", taipei));
  await expect(unreadDelete).toBeDisabled();

  await expect(page.getByRole("button", { name: "Import a trip" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "New trip" })).toBeDisabled();
  await expect(rowMenu(page, "Kyoto weekend")).toBeDisabled();
  await expect(rowMenu(page, "Lisbon")).toBeDisabled();

  await releaseReads(page);
  await expect(tripHeading(page, "Taipei day")).toBeVisible({ timeout: 30_000 });
  await backToTrips(page).click();
  await expect(rowMenu(page, "Kyoto weekend")).toBeEnabled();
});

// "Menus": "Escape or choosing an item returns focus to the menu's button."
test("closes a row's menu on Escape, focus back on its button", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await page.keyboard.press("Escape");

  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(rowMenu(page, "Kyoto weekend")).toBeFocused();
});

test("closes a row's menu after Export trip, focus back on its button", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  const download = page.waitForEvent("download");
  await menuItem(page, "Export trip").click();
  await download;

  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(rowMenu(page, "Kyoto weekend")).toBeFocused();
});

// "... a tap outside only closes it, so a tap meant to dismiss never opens a trip."
test("closes a row's menu on a tap outside it, without opening the trip tapped", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Oslo");

  await tapOutside(page, row(page, "Lisbon").getByText("Lisbon", { exact: true }), [menuItem(page, "Export trip"), menuItem(page, "Delete trip")]);

  await expect(rowMenu(page, "Oslo")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(listHeading(page)).toBeVisible();
  await expect(tripHeading(page, "Lisbon")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

test("closes a row's menu when its button is tapped again", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await rowMenu(page, "Kyoto weekend").click();

  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
});

// "One is open at a time": opened by keyboard, so no tap outside closes the first.
test("keeps one row menu open at a time, opening another by keyboard", async ({ page }) => {
  await seed(page, four);
  await openRowMenu(page, "Kyoto weekend");

  await rowMenu(page, "Taipei day").focus();
  await page.keyboard.press("Enter");

  await expect(rowMenu(page, "Taipei day")).toHaveAttribute("aria-expanded", "true");
  await expect(rowMenu(page, "Kyoto weekend")).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(1);
});

// ---- The trip page's menus follow the same rules (spec/features/trips.md, "Menus").

const tripMenuButton = (page: Page) => page.getByRole("button", { name: "Trip menu" });
const addButton = (page: Page) => page.getByRole("button", { name: "Add to this trip" });
const importPhotosItem = (page: Page) => page.getByText("Import photos", { exact: true });

async function openAddMenu(page: Page) {
  await addButton(page).click();
  await expect(addButton(page)).toHaveAttribute("aria-expanded", "true");
}

test("closes the trip menu on Escape, focus back on its button", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  await openTripMenu(page);

  await page.keyboard.press("Escape");

  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(tripMenuButton(page)).toBeFocused();
});

test("closes the trip menu on a tap outside it", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");
  await openTripMenu(page);

  await tapOutside(page, tripHeading(page, "Kyoto weekend"), [menuItem(page, "Export trip"), menuItem(page, "Delete trip")]);

  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
});

test("closes the add menu on Escape, focus back on its button", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Lisbon");
  await openAddMenu(page);
  await expect(importPhotosItem(page)).toBeVisible();

  await page.keyboard.press("Escape");

  await expect(addButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(importPhotosItem(page)).toBeHidden();
  await expect(addButton(page)).toBeFocused();
});

test("closes the add menu on a tap outside it", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Lisbon");
  await openAddMenu(page);

  await tapOutside(page, tripHeading(page, "Lisbon"), [importPhotosItem(page)]);

  await expect(addButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(importPhotosItem(page)).toBeHidden();
});

// "One is open at a time": opened by keyboard, so no tap outside closes the first.
test("keeps one of the trip menu and the add menu open at a time", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Lisbon");
  await openTripMenu(page);

  await addButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(addButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(menuItem(page, "Export trip")).toHaveCount(0);

  await tripMenuButton(page).focus();
  await page.keyboard.press("Enter");

  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(addButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(importPhotosItem(page)).toBeHidden();
});

// ---- A trip that cannot be read (spec/features/trips.md, "Several trips").

const broken: StoredTrip = { json: { ...kyotoJson, trip: { ...kyotoJson.trip, id: "broken", name: "Broken" }, logs: [{ ...kyotoJson.logs[0], placeId: "nowhere" }, kyotoJson.logs[1]] } };
const newer: StoredTrip = { json: { ...kyotoJson, schemaVersion: 2, trip: { ...kyotoJson.trip, id: "newer", name: "Newer" } } };

test("lists trips that cannot be read last, as rows that say so, and the others still open", async ({ page }) => {
  // Written first and named to come early, so the order is the app's, not the folders'.
  await seed(page, { broken, newer, ...four });

  await expect(rows(page)).toHaveCount(6);
  for (const [i, name] of ["Lisbon", "Kyoto weekend", "Taipei day", "Oslo"].entries()) await expect(rows(page).nth(i)).toContainText(name);
  await expect(rows(page).nth(4)).toContainText(unreadText);
  await expect(rows(page).nth(5)).toContainText(unreadText);
  await expect(page.getByRole("heading", { name: "New trip" })).toHaveCount(0);

  await openFromList(page, "Taipei day");
  await expect(page.locator('[data-log-id="noodles"]')).toBeVisible();
});

test("shows a broken trip's error one tap away from its row", async ({ page }) => {
  await seed(page, { broken, kyoto });
  const unread = rows(page).filter({ hasText: unreadText });

  await unread.getByRole("button", { name: "View details" }).click();

  await expect(page.getByText(/logs\[0\]\.placeId/).first()).toBeVisible();
});

test("deletes a trip that cannot be read from its row", async ({ page }) => {
  await seed(page, { broken, kyoto });
  const unread = rows(page).filter({ hasText: unreadText });

  await unread.getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();

  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).filter({ hasText: unreadText })).toHaveCount(0);
  expect(await storedTripIds(page)).toEqual(["kyoto"]);
});

// ---- Importing a trip the device already holds (spec/features/trips.md, "Exporting a trip").

const choice = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Keep both" }) });

test("asks what to do with a trip the device already holds, showing both versions", async ({ page }) => {
  await seed(page, { kyoto, lisbon });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  for (const text of ["Kyoto weekend", "20 – 24 Oct 2026", "2 photos", "2 logs", "Kyoto again", "20 – 25 Oct 2026", "3 photos", "3 logs"]) await expect(dialog).toContainText(text);
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("same-trip-choice.png"), animations: "disabled" });
});

test("changes nothing when the choice is cancelled", async ({ page }) => {
  await seed(page, { kyoto, lisbon });
  const before = await filesUnder(page, "kyoto");
  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  await choice(page).getByRole("button", { name: "Cancel" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
  expect(await filesUnder(page, "kyoto")).toEqual(before);
});

test("replaces the device's version after a confirm, keeping its identifier", async ({ page }) => {
  await seed(page, { kyoto, lisbon });
  const later = kyotoLater();
  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", later));

  await choice(page).getByRole("button", { name: "Replace", exact: true }).click();
  const confirm = page.getByRole("dialog").filter({ hasText: /removed/i }).last();
  await expect(confirm).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("replace-confirm.png"), animations: "disabled" });
  await confirm.getByRole("button", { name: "Replace", exact: true }).click();

  await expect.poll(async () => (await storedJson(page, "kyoto")).trip.name).toBe("Kyoto again");
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
  // The new record's photos, and none it does not name.
  expect(Object.keys(await filesUnder(page, "kyoto")).sort()).toEqual(["kyoto/photos/2026-10-20_12-00-00_3f9a1c2e04d7.jpg", "kyoto/photos/2026-10-22_12-00-00_dddddddddddd.jpg", "kyoto/photos/2026-10-25_12-00-00_eeeeeeeeeeee.jpg", "kyoto/trip.json"]);
  await page.goto("/");
  await expect(row(page, "Kyoto again")).toContainText("3 photos");
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
});

test("keeps both, adding the zip's trip as a copy with its photos", async ({ page }) => {
  await seed(page, { kyoto, lisbon });
  const before = await filesUnder(page, "kyoto");
  await importFromList(page, writeZip("kyoto-same-name.zip", "kyoto", kyotoLater("Kyoto weekend")));

  await choice(page).getByRole("button", { name: "Keep both" }).click();

  await expect.poll(async () => (await storedTripIds(page)).length).toBe(3);
  const [copyId] = (await storedTripIds(page)).filter((id) => id !== "kyoto" && id !== "lisbon");
  if (copyId === undefined) throw new Error("no copy stored");
  expect(await storedJson(page, copyId)).toMatchObject({ trip: { id: copyId, name: "Kyoto weekend (copy)" } });
  const copied = await filesUnder(page, copyId);
  expect(copied[`${copyId}/photos/2026-10-22_12-00-00_dddddddddddd.jpg`]).toBe(fixtureBytes("visit-a-fourth.jpg").toString("base64"));
  expect(Object.keys(copied).filter((p) => p.includes("/photos/"))).toHaveLength(3);
  expect(await filesUnder(page, "kyoto")).toEqual(before);
  await page.goto("/");
  await expect(row(page, "Kyoto weekend (copy)")).toContainText("3 photos");
  await expect(rows(page).filter({ hasText: "Kyoto weekend" }).filter({ hasText: "2 photos" })).toHaveCount(1);
});

// "When the device's version was saved by a newer version of the app, Replace is not offered ...;
// the choice says why."
test("offers no Replace when the device's version was saved by a newer version", async ({ page }) => {
  await seed(page, { kyoto: { json: { ...kyotoJson, schemaVersion: 2 } }, lisbon });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/newer version/);
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("same-trip-newer.png"), animations: "disabled" });
});

// "When the device's version is broken, Replace is offered and says that version cannot be read."
test("offers Replace when the device's version is broken, saying it can't be read", async ({ page }) => {
  await seed(page, { kyoto: { json: "{ half a file" }, lisbon });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/can't be read|cannot be read/);
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toBeVisible();
});

// "Replace is not offered while the device's version has photos, an export or an import being
// processed; the choice says to wait, and Keep both stays offered."
test("offers no Replace while the device's version has photos being imported, saying to wait, and Keep both still works", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { lisbon, kyoto });
  await openFromList(page, "Lisbon");
  await holdStorage(page, "writes");
  await page.getByRole("button", { name: "Add to this trip" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Import photos", { exact: true }).click();
  await (await chooser).setFiles(fixturePaths());
  await expect(page.getByRole("button", { name: "Add to this trip" })).toBeDisabled();
  await backToTrips(page).click();

  await importFromList(page, writeZip("lisbon.zip", "lisbon", lisbon));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/wait/i);
  const replace = dialog.getByRole("button", { name: "Replace", exact: true });
  if ((await replace.count()) > 0) await expect(replace).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Keep both" })).toBeEnabled();

  await page.screenshot({ path: test.info().outputPath("same-trip-wait.png"), animations: "disabled" });

  await releaseStorage(page);

  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toBeEnabled({ timeout: 30_000 });
  await expect(dialog).not.toContainText(/wait/i);

  await dialog.getByRole("button", { name: "Keep both" }).click();
  await expect(tripHeading(page, "Lisbon (copy)")).toBeVisible();
  expect(await storedTripIds(page)).toHaveLength(3);
});

// "A folder that is not a trip is replaced without asking."
test("imports over a folder left by a stopped import without asking", async ({ page }) => {
  await seed(page, { lisbon }, { "kyoto/photos/2026-10-24_12-00-00_bbbbbbbbbbbb.jpg": "half written" });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  await expect(tripHeading(page, "Kyoto again")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep both" })).toHaveCount(0);
  expect(await storedJson(page, "kyoto")).toMatchObject({ trip: { name: "Kyoto again" } });
  expect(Object.keys(await filesUnder(page, "kyoto"))).not.toContain("kyoto/photos/2026-10-24_12-00-00_bbbbbbbbbbbb.jpg");
});

// ---- Never cutting off work (spec/platform.md, "Working offline"): Delete and Replace are work
// the update notice waits for.

/**
 * Holds every write of a file, or every removal, until released, as a slow disk would. It stands in
 * for the browser's file storage, not for any of the app's code.
 */
async function installStorageGate(page: Page) {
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

const holdStorage = (page: Page, kind: "writes" | "removes") =>
  page.evaluate((k) => {
    (window as unknown as { holdStorage: (kind: string) => void }).holdStorage(k);
  }, kind);
const releaseStorage = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { releaseStorage: () => void }).releaseStorage();
  });

const reloadButton = (page: Page) => page.getByRole("button", { name: "Reload", exact: true });
const updateNotice = (page: Page) => page.getByText("A new version is ready").locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reload' or @aria-label='Reload']][1]");

async function expectReloadHeld(page: Page) {
  await expect(reloadButton(page)).toBeDisabled();
  await expect(updateNotice(page)).toContainText(/finish/i);
}

test("disables Reload while a trip is being deleted", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, four);
  await page.goto("/?update-ready&trip=kyoto");
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
  const confirm = await askToDelete(page);

  await holdStorage(page, "removes");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect(listHeading(page)).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
});

test("disables Reload while a trip is being replaced", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { kyoto, lisbon });
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));
  await choice(page).getByRole("button", { name: "Replace", exact: true }).click();
  const confirm = page.getByRole("dialog").filter({ hasText: /removed/i }).last();

  await holdStorage(page, "writes");
  await confirm.getByRole("button", { name: "Replace", exact: true }).click();

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect.poll(async () => (await storedJson(page, "kyoto")).trip.name).toBe("Kyoto again");
  await expect(reloadButton(page)).toBeEnabled();
});

// "Export first" on a row that cannot be read is work too.
test("disables Reload while a trip that cannot be read is exported from its row", async ({ page }) => {
  await installReadGate(page);
  await seed(page, { broken, kyoto });
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  await rows(page).filter({ hasText: unreadText }).getByRole("button", { name: /^Delete/ }).click();

  await holdReads(page);
  const download = page.waitForEvent("download");
  await page.getByRole("dialog").getByRole("button", { name: "Export first" }).click();

  await expectReloadHeld(page);
  await releaseReads(page);
  await download;
  await expect(reloadButton(page)).toBeEnabled();
});

// Deleting and exporting from a row are work as much as from the trip menu.
test("disables Reload while a trip is being deleted from its row", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, four);
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  const confirm = await askToDeleteFromRow(page, "Kyoto weekend");

  await holdStorage(page, "removes");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(reloadButton(page)).toBeEnabled();
});

test("disables Reload while a trip is being exported from its row", async ({ page }) => {
  await installReadGate(page);
  await seed(page, four);
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  await openRowMenu(page, "Kyoto weekend");

  await holdReads(page);
  const download = page.waitForEvent("download");
  await menuItem(page, "Export trip").click();

  await expectReloadHeld(page);
  await releaseReads(page);
  await download;
  await expect(reloadButton(page)).toBeEnabled();
});
