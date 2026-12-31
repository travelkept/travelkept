import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { isPhone } from "./map-helpers";
import { strToU8, unzipSync } from "fflate";
import { count, createTrip, createTripAndImport, expectCardMeta, imported, logCard, logOf, storedTripIds, tripName } from "./import-helpers";
import { deviceFiles, importTrip, pickTripFile, writeZip, time, kyoto, logs, kyotoPhotos, kyotoEntries } from "./export-shared";
import { exportSheet, saveFromSheet } from "./share-helpers";

// Exporting a trip as one zip, and importing it on a device with none: spec/features/trips.md,
// "Exporting a trip", and spec/trip-format.md, "Where the folders live". The many ways an
// archive can be wrong are in src/storage/trip-archive.test.ts; here is what a user meets. Export
// trip goes through its sheet and Save, with its choices as they are; what the sheet offers is in
// both-share-export.spec.ts, and the preview on import in both-share-import.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });
const onList = imported.filter((f) => (f.todo ?? []).length > 0);
// The trip page's count also holds estimated photos still marked.
// Photos at a place with no name are on the list too, and the fake points of interest name none.
const tripTodo = onList.length + count("estimated") + count("placed");
const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

/** Opens the trip menu beside the title and saves the export through its sheet; gives the file's name and path. */
async function exportTrip(page: Page, screenshot?: string): Promise<{ name: string; path: string }> {
  await page.getByRole("button", { name: "Trip menu" }).click();
  const item = page.getByText("Export trip", { exact: true });
  await expect(item).toBeVisible();
  if (screenshot) await page.screenshot({ path: test.info().outputPath(screenshot), animations: "disabled" });
  await item.click();
  await expect(exportSheet(page)).toBeVisible();
  const saved = await saveFromSheet(page);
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

/**
 * Files by path with trip.json read as JSON, without what only sharing adds: `partial`, which every
 * shared file says (spec/trip-format.md, "trip.json"), and `trip.importedFrom`, set by importing one.
 */
function comparable(files: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(files).map(([name, base64]): [string, unknown] => {
      if (!name.endsWith("/trip.json")) return [name, base64];
      const json = JSON.parse(Buffer.from(base64, "base64").toString("utf8")) as { partial?: boolean; trip: Record<string, unknown> };
      Reflect.deleteProperty(json.trip, "importedFrom");
      if (json.partial === false) delete json.partial;
      return [name, json];
    }),
  );
}

/** A page in a context of its own, at this project's size: another device, with no trip. */
async function freshPage(browser: Browser): Promise<Page> {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use;
  const options = Object.fromEntries(
    Object.entries({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL: baseURL ?? "http://localhost:5174", timezoneId: "Asia/Taipei" }).filter(([, v]) => v !== undefined),
  ) as BrowserContextOptions;
  return (await browser.newContext(options)).newPage();
}

test("exports a trip as one zip, named by the trip and its first day, holding its folder as it is", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  const exported = await exportTrip(page, "trip-menu.png");

  // The first log's local date, as the timeline shows it.
  const firstDay = (logs[0]?.files[0]?.localTime ?? "").slice(0, 10);
  expect(exported.name).toBe(`${tripName} ${firstDay}.zip`);
  // Unzipped, it is the trip's folder: the files the device keeps, the photos byte for byte, and,
  // with nothing private and no place shown as area only, the same trip.json.
  const [tripId] = await storedTripIds(page);
  const files = zipFiles(exported.path);
  expect(Object.keys(files).every((name) => name.startsWith(`${tripId ?? "?"}/`))).toBe(true);
  expect(comparable(files)).toEqual(comparable(await deviceFiles(page)));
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
  expect(comparable(await deviceFiles(other))).toEqual(comparable(await deviceFiles(page)));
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

// "A file that cannot be imported says why in plain words, above the list or the form, which stays
// as it was, with the error a click away"; nothing of it is stored. The same on the list, with the
// screenshots, is in both-share-import.spec.ts.
const damaged = "This trip file is damaged or incomplete.";
// [what, the file, the plain words, what the error says once its details are open]
const broken: [string, () => string, string, RegExp][] = [
  ["a trip file with a field at fault", () => writeZip("broken.zip", kyotoEntries({ ...kyoto, logs: [{ ...kyoto.logs[0], placeId: "nowhere" }, kyoto.logs[1]] })), damaged, /logs\[0\]\.placeId/],
  ["a trip file from a newer version", () => writeZip("newer.zip", kyotoEntries({ ...kyoto, schemaVersion: 3 })), "This trip file was made by a newer version of TravelKept. Update the app to import it.", /newer version/],
  ["a trip file at the top of the zip, not in a folder", () => writeZip("rootless.zip", { "trip.json": strToU8(JSON.stringify(kyoto)) }), damaged, /trip\.json/],
  ["a path leaving the trip's folder", () => writeZip("escape.zip", { ...kyotoEntries(), "kyoto/photos/../../escape.jpg": strToU8("x") }), damaged, /\.\./],
  ["a file that is not a zip", () => {
    const path = test.info().outputPath("not-a-zip.zip");
    writeFileSync(path, "just some text");
    return path;
  }, "This isn't a TravelKept trip file.", /not a zip/],
];

for (const [what, make, words, details] of broken) {
  test(`shows why an export with ${what} cannot be imported, keeping the form and storing nothing`, async ({ page }) => {
    const path = make();
    await page.goto("/");
    await page.getByLabel("Name", { exact: true }).fill("Half typed");

    await pickTripFile(page, path);

    const notice = page.getByRole("alert");
    await expect(notice).toContainText(words);
    await notice.getByRole("button", { name: "View details" }).click();
    await expect(notice).toContainText(details);
    await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Half typed");
    expect(await storedTripIds(page)).toEqual([]);
    if (what.startsWith("a trip file with a field")) await page.screenshot({ path: test.info().outputPath("import-error.png"), animations: "disabled" });
  });
}
