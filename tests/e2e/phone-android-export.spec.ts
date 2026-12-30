import { readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { fixtureBytes } from "./import-helpers";
import { appUserAgent, bridgeRecord, chunkLimit, failureMessage, postedTypes, releaseSave, runInApp, savedFile } from "./android-helpers";
import { closeSheetIfOpen, exportSheet, fallbackNote, saveFromSheet, shareCalls, sheetButton, stubWebShare } from "./share-helpers";

// Exporting a trip inside the Android app: spec/features/trips.md, "Exporting a trip" (in the app,
// the archive is saved to Downloads), and spec/platform.md, "The Android app" (the bridge saves a
// file to Downloads). A WebView ignores blob downloads, so the page hands the zip to the app's
// bridge, in chunks, under the same name the browser would give it. Export trip goes through its
// sheet (both-share-export.spec.ts), which in the app offers Save alone, never Share. The app
// exists on Android phones only, so this runs at phone size.
test.use({ timezoneId: "Asia/Taipei", userAgent: appUserAgent });

/** The same instant on every page, so two exports of one trip are the same bytes. */
const exportTime = new Date("2026-11-05T09:00:00+08:00");

// A trip in the documented layout (spec/trip-format.md), as in both-export.spec.ts, whose photo
// is large enough that its export takes several chunks: about 1.5 MB.
const time = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });
const kyoto = {
  schemaVersion: 1,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" },
  places: [{ id: "kinkakuji", lat: 35.0394, lng: 135.7292, name: "Kinkaku-ji", source: "search" }],
  logs: [{ id: "gold", time: time("2026-10-22T04:21:19Z"), createdAt: "2026-10-22T04:21:19Z", placeId: "kinkakuji" }],
  photos: [
    { id: "p1", logId: "gold", contentHash: "3f9a1c2e04d7".padEnd(64, "0"), time: time("2026-10-22T04:21:19Z"), timeSource: "metadata", coords: { kind: "present", lat: 35.0394, lng: 135.7292 } },
  ],
};
const exportName = "Kyoto weekend 2026-10-22.zip";
const lisbon = { schemaVersion: 1, trip: { id: "lisbon", name: "Lisbon", homeZone: "Europe/Lisbon" }, places: [], logs: [], photos: [] };

/** A real photo followed by 1.5 MB of bytes that do not repeat: still a photo a browser can show. */
function largePhoto(): Buffer {
  const padding = Buffer.alloc(1_500_000);
  let x = 2463534242;
  for (let i = 0; i < padding.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    padding[i] = x & 0xff;
  }
  return Buffer.concat([fixtureBytes("gps-and-zone.jpg"), padding]);
}
const photo = largePhoto();

/** Writes the trips into the browser's file storage and opens the app on them. */
async function seed(page: Page, open: string) {
  await page.clock.setFixedTime(exportTime);
  await page.goto("/");
  const files: Record<string, string> = {
    "kyoto/trip.json": Buffer.from(JSON.stringify(kyoto, null, 2)).toString("base64"),
    "kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg": photo.toString("base64"),
    "lisbon/trip.json": Buffer.from(JSON.stringify(lisbon, null, 2)).toString("base64"),
  };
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
  }, files);
  await page.goto(open);
}

const openTrip = async (page: Page, query = "") => {
  await seed(page, `/?${query}trip=kyoto`);
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
};

/** In the open export sheet: Export, then Save, which in the app is offered alone. */
async function saveInApp(page: Page) {
  await expect(exportSheet(page)).toBeVisible();
  await sheetButton(page, "Export").click();
  await expect(sheetButton(page, "Save")).toBeVisible({ timeout: 30_000 });
  await expect(sheetButton(page, "Share")).toHaveCount(0);
  // Saving to Downloads is how the app always exports, so nothing says sharing is missing.
  await expect(exportSheet(page).getByText(fallbackNote)).toHaveCount(0);
  await sheetButton(page, "Save").click();
}

async function exportFromTripMenu(page: Page) {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText("Export trip", { exact: true }).click();
  await saveInApp(page);
}

async function exportFromRow(page: Page) {
  await seed(page, "/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await page.getByRole("button", { name: "Menu for Kyoto weekend", exact: true }).click();
  await page.getByRole("button", { name: "Export trip", exact: true }).click();
  await saveInApp(page);
}


/** Counts every browser download the page starts from now on. */
function countDownloads(page: Page): () => number {
  let downloads = 0;
  page.on("download", () => {
    downloads++;
  });
  return () => downloads;
}

/** The same trip exported in a plain browser, at this size, with no bridge: its name and bytes. */
async function browserExport(browser: Browser): Promise<{ name: string; bytes: Buffer }> {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use;
  const options = Object.fromEntries(
    Object.entries({ viewport, deviceScaleFactor, isMobile, hasTouch, baseURL: baseURL ?? "http://localhost:5174", timezoneId: "Asia/Taipei" }).filter(([, v]) => v !== undefined),
  ) as BrowserContextOptions;
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await openTrip(page);
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText("Export trip", { exact: true }).click();
  const saved = await saveFromSheet(page);
  const path = test.info().outputPath(`browser-${saved.suggestedFilename()}`);
  await saved.saveAs(path);
  await context.close();
  return { name: saved.suggestedFilename(), bytes: readFileSync(path) };
}

/** Expects the bridge got the trip's zip whole: the browser's name and bytes, in chunks the app takes. */
async function expectHandedToApp(page: Page, browser: Browser, kind: "arrayBuffer" | "base64") {
  const file = await savedFile(page);
  const browserFile = await browserExport(browser);

  expect(browserFile.name).toBe(exportName);
  expect(file.name).toBe(browserFile.name);
  const bytes = Buffer.from(file.base64, "base64");
  expect(file.size).toBe(bytes.length);
  expect(bytes.equals(browserFile.bytes), "the app saves the bytes the browser download gives").toBe(true);
  // Larger than one chunk, so it came in several, each within the limit, all the kind the app takes.
  expect(bytes.length).toBeGreaterThan(2 * chunkLimit);
  expect(file.chunkSizes.length).toBeGreaterThanOrEqual(3);
  expect(file.chunkSizes.every((size) => size > 0 && size <= chunkLimit)).toBe(true);
  expect(file.chunkKinds.every((k) => k === kind)).toBe(true);
  // start, chunks, end: in that order, once.
  const types = await postedTypes(page);
  expect(types.filter((t) => t !== "save-chunk")).toEqual(["hello", "save-start", "save-end"]);
}

test("hands the trip's zip to the app in chunks of bytes, named and made as the browser's download, starting no download", async ({ page, browser }) => {
  await runInApp(page, { arrayBuffers: true });
  await openTrip(page);
  const downloads = countDownloads(page);

  await exportFromTripMenu(page);

  await expectHandedToApp(page, browser, "arrayBuffer");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  expect(downloads(), "no browser download starts in the app").toBe(0);
});

test("hands the trip's zip to the app as base64 chunks when the app takes no ArrayBuffers", async ({ page, browser }) => {
  await runInApp(page, { arrayBuffers: false });
  await openTrip(page);
  const downloads = countDownloads(page);

  await exportFromTripMenu(page);

  await expectHandedToApp(page, browser, "base64");
  expect((await bridgeRecord(page)).received.filter((r) => r.kind === "arrayBuffer")).toEqual([]);
  expect(downloads(), "no browser download starts in the app").toBe(0);
});

test("hands the zip to the app when exporting from the trip's row on the list", async ({ page, browser }) => {
  await runInApp(page);
  const downloads = countDownloads(page);

  await exportFromRow(page);

  await expectHandedToApp(page, browser, "arrayBuffer");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  expect(downloads(), "no browser download starts in the app").toBe(0);
});

// spec/implementation-guidelines.md, "Errors": an export that fails says so, and the trip stays.
test("shows the error when the app cannot save the export, keeping the trip on screen", async ({ page }) => {
  await runInApp(page, { save: "fail" });
  await openTrip(page);
  const downloads = countDownloads(page);

  await exportFromTripMenu(page);

  await savedFile(page);
  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Couldn't export the trip");
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText(failureMessage);
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("app-export-failed.png"), animations: "disabled" });
  expect(downloads(), "a failed save does not fall back to a browser download").toBe(0);
});

test("shows the error when the app cannot save an export started from the list", async ({ page }) => {
  await runInApp(page, { save: "fail" });

  await exportFromRow(page);

  await savedFile(page);
  await expect(page.getByRole("alert")).toContainText("Couldn't export the trip");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
});

// spec/platform.md, "Never cutting off work": an export is work until the app says the file is
// saved, so Reload waits for the app's answer, not only for the zip to be made.
test("disables Reload until the app says the export is saved", async ({ page }) => {
  const readyText = "A new version is ready";
  const reload = page.getByRole("button", { name: "Reload", exact: true });
  const notice = page.getByText(readyText).locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reload' or @aria-label='Reload']][1]");
  await runInApp(page, { save: "hold" });
  await openTrip(page, "update-ready&");
  await expect(page.getByText(readyText)).toBeVisible();
  await expect(reload).toBeEnabled();

  await exportFromTripMenu(page);

  // The zip is made and handed over; the app has not answered yet.
  await savedFile(page);
  await expect(reload).toBeDisabled();
  await expect(notice).toContainText(/finish/i);
  await page.screenshot({ path: test.info().outputPath("app-export-saving.png"), animations: "disabled" });

  await releaseSave(page);
  await expect(reload).toBeEnabled();
  await expect(notice).not.toContainText(/finish/i);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// spec/features/trips.md, "Deleting a trip": a trip with an export running cannot be deleted, and
// an export in the app runs until the app says the file is saved.
test("does not offer Delete while the app's save is pending, and does again once it is saved", async ({ page }) => {
  const deleteItem = page.getByRole("button", { name: "Delete trip", exact: true });
  await runInApp(page, { save: "hold" });
  await openTrip(page);
  await exportFromTripMenu(page);
  await savedFile(page);
  await closeSheetIfOpen(page);

  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(deleteItem).toBeVisible();
  await expect(deleteItem).toBeDisabled();
  await page.keyboard.press("Escape");

  await releaseSave(page);
  await page.getByRole("button", { name: "Trip menu" }).click();
  await expect(deleteItem).toBeEnabled();
});

// The existing browser path stays as it was: a plain page with no bridge still downloads.
test("still downloads the export in a browser, with no bridge", async ({ page }) => {
  await openTrip(page);
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText("Export trip", { exact: true }).click();

  expect((await saveFromSheet(page)).suggestedFilename()).toBe(exportName);
});

// trips.md, "Share or save": "The Android app, which cannot use a browser download, offers Save alone".
test("offers Save alone in the app, even where its WebView says it could share the file", async ({ page }) => {
  await stubWebShare(page, { canShare: "yes", share: "resolve" });
  await runInApp(page);
  await openTrip(page);

  await exportFromTripMenu(page);

  expect((await savedFile(page)).name).toBe(exportName);
  expect(await shareCalls(page)).toBe(0);
});
