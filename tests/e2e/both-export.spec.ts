import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { isPhone } from "./map-helpers";
import { strToU8, unzipSync, zipSync } from "fflate";
import { count, createTrip, createTripAndImport, expectCardMeta, expectedLogs, fixtureBytes, imported, logCard, logOf, storedTripIds, tripName } from "./import-helpers";

// Exporting a trip as one zip, and importing it on a device with none: spec/features/trips.md,
// "Exporting a trip", and spec/trip-format.md, "Where the folders live". The many ways an
// archive can be wrong are in src/storage/trip-archive.test.ts; here is what a user meets.
test.use({ timezoneId: "Asia/Taipei" });

const logs = expectedLogs();
const onList = imported.filter((f) => (f.todo ?? []).length > 0);
// The trip page's count also holds estimated photos still marked.
// Photos at a place with no name are on the list too, and the fake points of interest name none.
const tripTodo = onList.length + count("estimated") + count("placed");
const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

/** Opens the trip menu beside the title and saves the export; gives the file's name and path. */
async function exportTrip(page: Page, screenshot?: string): Promise<{ name: string; path: string }> {
  await page.getByRole("button", { name: "Trip menu" }).click();
  const item = page.getByText("Export trip", { exact: true });
  await expect(item).toBeVisible();
  if (screenshot) await page.screenshot({ path: test.info().outputPath(screenshot), animations: "disabled" });
  const download = page.waitForEvent("download");
  await item.click();
  const saved = await download;
  const path = test.info().outputPath(saved.suggestedFilename());
  await saved.saveAs(path);
  return { name: saved.suggestedFilename(), path };
}

/** The files of a zip by path, as base64, without the folder entries some tools add. */
function zipFiles(path: string): Record<string, string> {
  const entries = unzipSync(new Uint8Array(readFileSync(path)));
  return Object.fromEntries(
    Object.entries(entries)
      .filter(([name]) => !name.endsWith("/"))
      .map(([name, bytes]) => [name, Buffer.from(bytes).toString("base64")]),
  );
}

/** Every file in the browser's file storage, by path, as base64, read straight from it. */
function deviceFiles(page: Page): Promise<Record<string, string>> {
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

/** A page in a context of its own, at this project's size: another device, with no trip. */
async function freshPage(browser: Browser): Promise<Page> {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use;
  const options = Object.fromEntries(
    Object.entries({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL: baseURL ?? "http://localhost:5174", timezoneId: "Asia/Taipei" }).filter(([, v]) => v !== undefined),
  ) as BrowserContextOptions;
  return (await browser.newContext(options)).newPage();
}

/** Picks `path` through "Import a trip" on the new-trip form. */
async function importTrip(page: Page, path: string) {
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
}

/** Writes a zip of `entries` (stored, or deflated as other tools do) and gives its path. */
function writeZip(file: string, entries: Record<string, Uint8Array>, level: 0 | 6 = 0): string {
  const path = test.info().outputPath(file);
  writeFileSync(path, zipSync(entries, { level }));
  return path;
}

// A trip in the documented layout, as in both-stored-trip.spec.ts, to build archives from by hand.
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
const kyotoPhotos = {
  "kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg": new Uint8Array(fixtureBytes("gps-and-zone.jpg")),
  "kyoto/photos/2026-10-22_15-00-00_bbbbbbbbbbbb.jpg": new Uint8Array(fixtureBytes("visit-a-second.jpg")),
};
const kyotoEntries = (json: unknown = kyoto) => ({ "kyoto/trip.json": strToU8(JSON.stringify(json, null, 2)), ...kyotoPhotos });

test("exports a trip as one zip, named by the trip and its first day, holding its folder as it is", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  const exported = await exportTrip(page, "trip-menu.png");

  // The first log's local date, as the timeline shows it.
  const firstDay = (logs[0]?.files[0]?.localTime ?? "").slice(0, 10);
  expect(exported.name).toBe(`${tripName} ${firstDay}.zip`);
  // Unzipped, it is the trip's folder: the files the device keeps, byte for byte.
  const [tripId] = await storedTripIds(page);
  const files = zipFiles(exported.path);
  expect(Object.keys(files).every((name) => name.startsWith(`${tripId ?? "?"}/`))).toBe(true);
  expect(files).toEqual(await deviceFiles(page));
  expect(Object.keys(files).filter((name) => name.includes("/photos/"))).toHaveLength(imported.length);
});

test("offers to import a trip beside creating one", async ({ page }) => {
  await page.goto("/");

  const open = page.getByRole("button", { name: "Import a trip" });
  await expect(open).toBeVisible();
  await expect(page.getByRole("button", { name: "Create trip" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await open.click();
  const picker = await chooser;
  expect(picker.isMultiple()).toBe(false);
  expect(await picker.element().getAttribute("accept")).toMatch(/zip/);
  await page.screenshot({ path: test.info().outputPath("new-trip-import.png"), animations: "disabled" });
});

test("imports an exported trip on a device with no trip, as it was saved", async ({ page, browser }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const exported = await exportTrip(page);

  const other = await freshPage(browser);
  await other.goto("/");
  await importTrip(other, exported.path);

  await expect(other.getByRole("heading", { name: tripName })).toBeVisible();
  await expect(other.locator("[data-log-id]")).toHaveCount(logs.length);
  for (const log of logs) {
    const card = logCard(other, log);
    await expectCardMeta(card, log);
    if (log.estimated > 0) await expect(card).toContainText(`${String(log.estimated)} of ${String(log.files.length)} estimated`);
    if (log.todo.length > 0 || log.files.some((f) => f.outcome !== "to-place")) await expect(card).toContainText("To do");
    else await expect(card).not.toContainText("To do");
  }
  await expect.poll(() => shownImage(logCard(other, logOf("no-gps.jpg")))).toMatch(/^blob:/);
  await expect(other.getByRole("button", { name: `To do · ${String(tripTodo)}` })).toBeVisible();
  expect(await deviceFiles(other)).toEqual(await deviceFiles(page));
  await other.screenshot({ path: test.info().outputPath("imported-trip.png"), animations: "disabled" });

  // It is kept, not only shown.
  await other.reload();
  await expect(other.getByRole("heading", { name: tripName })).toBeVisible();
  await expect(other.locator("[data-log-id]")).toHaveCount(logs.length);
  await other.context().close();
});

test("names the export of a trip with no logs by its name alone, without characters a file name cannot hold", async ({ page }) => {
  await createTrip(page, "Tokyo/Kyoto: day 1");

  const exported = await exportTrip(page);

  expect(exported.name).toBe("Tokyo-Kyoto- day 1.zip");
  const [tripId] = await storedTripIds(page);
  expect(Object.keys(zipFiles(exported.path))).toEqual([`${tripId ?? "?"}/trip.json`]);
});

test.describe("on a device in another zone than the trip", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  // 20:00 UTC on 22 Oct is 05:00 on 23 Oct in Kyoto, and still 22 Oct in Los Angeles.
  test("names the export by the first log's date as the timeline shows it", async ({ page }) => {
    const late = { ...kyoto, logs: [{ ...kyoto.logs[0], time: time("2026-10-22T20:00:00Z") }], photos: [] };
    await page.goto("/");
    await page.evaluate(async (text) => {
      const trip = await (await navigator.storage.getDirectory()).getDirectoryHandle("kyoto", { create: true });
      const stream = await (await trip.getFileHandle("trip.json", { create: true })).createWritable();
      await stream.write(text);
      await stream.close();
    }, JSON.stringify(late));
    await page.goto("/?trip=kyoto");
    await expect(page.getByText(/Fri 23 Oct/).first()).toBeVisible();

    expect((await exportTrip(page)).name).toBe("Kyoto weekend 2026-10-23.zip");
  });
});

// spec/trip-format.md: "a user may unzip one, look, and zip the folder again with any tool".
test("imports an export zipped again by another tool, compressed and with the files it adds", async ({ page }) => {
  const path = writeZip(
    "rezipped.zip",
    {
      "kyoto/": new Uint8Array(),
      "kyoto/photos/": new Uint8Array(),
      ...kyotoEntries(),
      "kyoto/.DS_Store": strToU8("finder"),
      "__MACOSX/kyoto/._trip.json": strToU8("resource fork"),
      "__MACOSX/kyoto/photos/._2026-10-22_13-21-19_3f9a1c2e04d7.jpg": strToU8("resource fork"),
    },
    6,
  );
  await page.goto("/");

  await importTrip(page, path);

  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect(page.locator('[data-log-id="gold"]')).toContainText("Kinkaku-ji");
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
  expect(Object.keys(await deviceFiles(page)).sort()).toEqual(["kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "kyoto/photos/2026-10-22_15-00-00_bbbbbbbbbbbb.jpg", "kyoto/trip.json"]);
});

// "A photo with no file in the archive opens without its copy, as one whose copy is missing on the device."
test("imports an export missing a photo's file, with that photo not loaded", async ({ page }) => {
  const path = writeZip("missing-photo.zip", {
    "kyoto/trip.json": strToU8(JSON.stringify(kyoto, null, 2)),
    "kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg": kyotoPhotos["kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg"],
  });
  await page.goto("/");

  await importTrip(page, path);

  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
  const tea = page.locator('[data-log-id="tea"]');
  await expect(tea.locator(".photo-count")).toHaveText("1 photo");
  if (isPhone()) {
    expect(await shownImage(tea)).toBe("");
  } else {
    // A desktop card shows each photo large: the missing one is a tile saying so, once in view.
    await tea.scrollIntoViewIfNeeded();
    await expect(tea.getByText(/not loaded/i)).toBeVisible();
    expect(await shownImage(tea)).toBe("");
  }
});

// "An archive that cannot be imported shows the error naming what is wrong, above the form, which
// stays as it was"; nothing of it is stored.
const broken: [string, () => string, RegExp][] = [
  ["a trip file with a field at fault", () => writeZip("broken.zip", kyotoEntries({ ...kyoto, logs: [{ ...kyoto.logs[0], placeId: "nowhere" }, kyoto.logs[1]] })), /logs\[0\]\.placeId/],
  // Text people read has no semicolons: two short sentences.
  ["a trip file from a newer version", () => writeZip("newer.zip", kyotoEntries({ ...kyoto, schemaVersion: 2 })), /The exported trip was saved by a newer version of the app\. To open it, update the app/],
  ["a trip file at the top of the zip, not in a folder", () => writeZip("rootless.zip", { "trip.json": strToU8(JSON.stringify(kyoto)) }), /trip\.json/],
  ["a path leaving the trip's folder", () => writeZip("escape.zip", { ...kyotoEntries(), "kyoto/photos/../../escape.jpg": strToU8("x") }), /\.\./],
  ["a file that is not a zip", () => {
    const path = test.info().outputPath("not-a-zip.zip");
    writeFileSync(path, "just some text");
    return path;
  }, /not a zip/],
];

for (const [what, make, says] of broken) {
  test(`shows why an export with ${what} cannot be imported, keeping the form and storing nothing`, async ({ page }) => {
    const path = make();
    await page.goto("/");
    await page.getByLabel("Name", { exact: true }).fill("Half typed");

    await importTrip(page, path);

    const notice = page.getByRole("alert");
    await expect(notice).toContainText(says);
    await expect(notice.getByRole("button", { name: "View details" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Half typed");
    expect(await storedTripIds(page)).toEqual([]);
    if (what.startsWith("a trip file with a field")) await page.screenshot({ path: test.info().outputPath("import-error.png"), animations: "disabled" });
  });
}

// spec/trip-format.md: importing "removes what it wrote if anything fails, so a trip is never partly imported".
test("shows the error when saving an imported trip fails, and keeps no part of the trip", async ({ page }) => {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json") return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      return create.call(this, options);
    };
  });
  const path = writeZip("full-disk.zip", kyotoEntries());
  await page.goto("/");
  await page.getByLabel("Name", { exact: true }).fill("Half typed");

  await importTrip(page, path);

  const notice = page.getByRole("alert");
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  // "... above the form, which stays as it was".
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Half typed");
  expect(await storedTripIds(page)).toEqual([]);
});

// spec/implementation-guidelines.md, "Errors": an export that fails says so, and the trip stays.
test("shows the error when an export fails, keeping the trip on screen", async ({ page }) => {
  await createTrip(page, "Kyoto weekend");
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  // The trip is loaded; from now on reading a stored file fails, as a broken disk would.
  await page.evaluate(() => {
    FileSystemFileHandle.prototype.getFile = () => Promise.reject(new DOMException("The file could not be read (test)", "NotReadableError"));
  });

  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText("Export trip", { exact: true }).click();

  // Reads after the break fail too, so a late re-read of the trip list may add its own notice.
  const notice = page.getByRole("alert").filter({ hasText: "Couldn't export the trip" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The file could not be read (test)");
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New trip" })).toHaveCount(0);
});
