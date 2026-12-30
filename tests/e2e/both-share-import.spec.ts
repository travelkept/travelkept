import { writeFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { storedTripIds } from "./import-helpers";
import { deletedFile } from "./recently-deleted-shared";
import {
  askToDelete,
  backToTrips,
  choice,
  filesUnder,
  importFromList,
  kyotoJson,
  kyotoPhotos,
  lisbon,
  listHeading,
  openFromList,
  openTripMenu,
  row,
  rows,
  seed,
  storedJson,
  tripHeading,
  type StoredTrip,
} from "./trip-list-shared";
import { mapArea, pinCard } from "./map-helpers";
import { confirmPreview, exact, importedLine, preview, writeTripZip } from "./share-helpers";

// Importing a shared trip file: spec/features/trips.md, "Exporting a trip" ("Import a trip", "A
// trip imported from a shared file", "A trip the device already holds" with Merge, "A file that
// cannot be imported"); spec/trip-format.md, "Where the folders live" (`sharedBy`, `partial`,
// `importedFrom`, Merging); spec/features/sync.md, "Conflicts" and "Deleting a trip" (a trip
// removed for good comes back as a copy). Merge's rules, item by item, are in
// src/domain/share.test.ts; here is what a user meets.
//
// What the screens are expected to offer, by role and name:
// - after a file is picked, for a trip the device does not hold, a preview: a dialog with the
//   trip's name, the span of its logs ("20 – 24 Oct 2026"), "2 logs · 2 photos", "Shared by
//   Mina" when the file names someone, and the buttons "Import" and "Cancel";
// - for a trip the device holds, the same-trip choice (a dialog) shows both versions, "Shared by
//   Mina" under the file's, and the buttons "Replace", "Keep both", "Merge" and "Cancel". Merge is
//   not offered for a trip in Recently deleted, nor for a device version that is broken or from a
//   newer version;
// - Replace's confirm (a dialog saying the device's version is removed) adds, for a partial file:
//   "This file was shared with some things left out. Replacing removes 1 log and 1 photo of this
//   device's version that the file doesn't have, and 1 place becomes an approximate area." (each
//   part only when its count is not 0);
// - a trip imported from a shared file: "Imported from a file · Mina" (or "Imported from a file")
//   on its row and as the first line of the trip menu, which does nothing when tapped;
// - a place shown as area only: "Approximate area" on its logs' cards;
// - a file that cannot be imported: an alert with "This isn't a TravelKept trip file.", "This trip
//   file is damaged or incomplete." with the cause on a second line, or "This trip file was made
//   by a newer version of TravelKept. Update the app to import it.", and "View details".
test.use({ timezoneId: "Asia/Taipei" });

/** Kyoto as Mina shared it: the device's Kyoto weekend, with her name. */
const fromMina = { ...kyotoJson, schemaVersion: 2, sharedBy: "Mina" };
const minaFile = () => writeTripZip("kyoto-from-mina.zip", fromMina, kyotoPhotos);

/** Picks `path` through "Import a trip" on the new-trip form, and nothing more. */
async function pickOnForm(page: Page, path: string) {
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
}

/** A page in a context of its own, at this project's size: another device, with no trip. */
async function freshPage(browser: Browser): Promise<Page> {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use;
  const options = Object.fromEntries(
    Object.entries({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL: baseURL ?? "http://localhost:5174", timezoneId: "Asia/Taipei" }).filter(([, v]) => v !== undefined),
  ) as BrowserContextOptions;
  return (await browser.newContext(options)).newPage();
}

const button = (page: Page, name: string) => choice(page).getByRole("button", { name, exact: true });
const replaceConfirm = (page: Page) => page.getByRole("dialog").filter({ hasText: /removed/i }).last();

// ---- The preview.

test("previews a picked file: the trip's name, its span, its counts and who shared it, importing nothing yet", async ({ page }) => {
  await seed(page, { lisbon });

  await importFromList(page, minaFile());

  const dialog = preview(page);
  await expect(dialog).toBeVisible();
  for (const text of ["Kyoto weekend", "20 – 24 Oct 2026", "2 logs · 2 photos", "Shared by Mina"]) await expect(dialog).toContainText(text);
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  expect(await storedTripIds(page)).toEqual(["lisbon"]);
  await page.screenshot({ path: test.info().outputPath("import-preview.png"), animations: "disabled" });

  await confirmPreview(page);

  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  await expect(page.locator('[data-log-id="gold"]')).toBeVisible();
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
});

test("Cancel in the preview imports nothing and leaves the list as it was", async ({ page }) => {
  await seed(page, { lisbon });
  await importFromList(page, minaFile());

  await preview(page).getByRole("button", { name: "Cancel", exact: true }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  expect(await storedTripIds(page)).toEqual(["lisbon"]);
});

test("previews from the new-trip form too, a trip with no logs and no name given", async ({ page }) => {
  await page.goto("/");

  await pickOnForm(page, writeTripZip("lisbon.zip", lisbon.json));

  const dialog = preview(page);
  await expect(dialog).toContainText("Lisbon");
  await expect(dialog).toContainText("0 logs · 0 photos");
  await expect(dialog).not.toContainText("Shared by");
  expect(await storedTripIds(page)).toEqual([]);
  await confirmPreview(page);
  await expect(tripHeading(page, "Lisbon")).toBeVisible();
});

// ---- Where it came from.

test("says Imported from a file · Mina on the row and as the first line of the trip menu, which does nothing", async ({ page }) => {
  await seed(page, { lisbon });
  await importFromList(page, minaFile());
  await confirmPreview(page);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();

  await backToTrips(page).click();
  await expect(row(page, "Kyoto weekend")).toContainText(importedLine("Mina"));
  await expect(row(page, "Lisbon")).not.toContainText("Imported from a file");
  await page.screenshot({ path: test.info().outputPath("imported-row.png"), animations: "disabled" });

  await openFromList(page, "Kyoto weekend");
  await openTripMenu(page);
  const line = page.getByText(importedLine("Mina"), { exact: true });
  await expect(line).toBeVisible();
  const rename = page.getByRole("button", { name: "Rename trip", exact: true });
  const [lineBox, renameBox] = [await line.boundingBox(), await rename.boundingBox()];
  if (!lineBox || !renameBox) throw new Error("not on screen");
  expect(lineBox.y, "the first line of the menu").toBeLessThan(renameBox.y);
  await line.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
});

test("says Imported from a file alone for a shared file naming no one", async ({ page }) => {
  await seed(page, { lisbon });
  const partial = { ...kyotoJson, schemaVersion: 2, partial: true, logs: kyotoJson.logs.slice(0, 1), photos: kyotoJson.photos.slice(0, 1) };
  await importFromList(page, writeTripZip("kyoto-partial.zip", partial, kyotoPhotos));
  await confirmPreview(page);
  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();

  await backToTrips(page).click();

  await expect(row(page, "Kyoto weekend")).toContainText(importedLine());
  await expect(row(page, "Kyoto weekend")).not.toContainText(`${importedLine()} ·`);
});

// "A full archive never sets it."
test("a backup from Export first imports with no Imported from a file line", async ({ page, browser }) => {
  await seed(page, { kyoto: { json: kyotoJson, photos: kyotoPhotos }, lisbon });
  await openFromList(page, "Kyoto weekend");
  const download = page.waitForEvent("download");
  await (await askToDelete(page)).getByRole("button", { name: "Export first" }).click();
  const path = test.info().outputPath("backup.zip");
  await (await download).saveAs(path);

  const other = await freshPage(browser);
  await other.goto("/");
  await pickOnForm(other, path);
  await expect(preview(other)).not.toContainText("Shared by");
  await confirmPreview(other);
  await expect(tripHeading(other, "Kyoto weekend")).toBeVisible();

  await openTripMenu(other);
  await expect(other.getByText("Imported from a file")).toHaveCount(0);
  await other.goto("/");
  await expect(listHeading(other)).toBeVisible();
  await expect(other.getByText("Imported from a file")).toHaveCount(0);
  await other.context().close();
});

// ---- A trip the device already holds.

test("offers Replace, Keep both, Merge and Cancel for a trip the device holds, saying who shared the file", async ({ page }) => {
  await seed(page, { kyoto: { json: kyotoJson, photos: kyotoPhotos }, lisbon });

  await importFromList(page, minaFile());

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Shared by Mina");
  for (const name of ["Replace", "Keep both", "Merge", "Cancel"]) await expect(button(page, name)).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath("merge-choice.png"), animations: "disabled" });
});

const T1 = "2026-10-26T00:00:00Z";
const T2 = "2026-10-27T00:00:00Z";
const T3 = "2026-10-28T00:00:00Z";
const at = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });

/** The device's Kyoto: gold, tea, and two logs the file also has, bridge (same change time) and shrine (changed later here). */
const deviceKyoto = {
  ...kyotoJson,
  logs: [
    { ...kyotoJson.logs[0], description: "Gold, ours", changedAt: T1 },
    { id: "bridge", time: at("2026-10-21T03:00:00Z"), createdAt: "2026-10-21T03:00:00Z", description: "Bridge, ours", changedAt: T1 },
    { id: "shrine", time: at("2026-10-23T03:00:00Z"), createdAt: "2026-10-23T03:00:00Z", description: "Shrine, ours", changedAt: T3 },
    { ...kyotoJson.logs[1], description: "Tea, ours", changedAt: T2 },
  ],
};

/** Mina's later file of it: gold changed after the device, a new log garden with its photo, no tea, and tea recorded as deleted. */
const minaLater = {
  ...kyotoJson,
  schemaVersion: 2,
  sharedBy: "Mina",
  logs: [
    { ...kyotoJson.logs[0], description: "Gold, from Mina", changedAt: T3 },
    { id: "bridge", time: at("2026-10-21T03:00:00Z"), createdAt: "2026-10-21T03:00:00Z", description: "Bridge, from Mina", changedAt: T1 },
    { id: "shrine", time: at("2026-10-23T03:00:00Z"), createdAt: "2026-10-23T03:00:00Z", description: "Shrine, from Mina", changedAt: T1 },
    { id: "garden", time: at("2026-10-22T03:00:00Z"), createdAt: "2026-10-22T03:00:00Z", description: "Garden, from Mina", changedAt: T3 },
  ],
  photos: [
    kyotoJson.photos[0],
    { id: "p3", logId: "garden", contentHash: "d".repeat(64), time: at("2026-10-22T03:00:00Z"), timeSource: "metadata", coords: { kind: "absent" } },
  ],
  removed: [{ kind: "log", id: "tea", at: T3 }],
};
const minaLaterPhotos = { "2026-10-20_12-00-00_3f9a1c2e04d7.jpg": "gps-and-zone.jpg", "2026-10-22_12-00-00_dddddddddddd.jpg": "visit-a-fourth.jpg" };

// "what the file adds is added, and of an item both hold, the later change wins; at the same change
// time the device's is kept. Merge never deletes ... It removes nothing, so it asks no confirm, and
// it opens the trip." trip-format.md: "a merge leaves [importedFrom] as it was".
test("Merge adds what the file adds, takes its later changes, keeps the device's otherwise, deletes nothing, and opens the trip", async ({ page }) => {
  await seed(page, { kyoto: { json: deviceKyoto, photos: kyotoPhotos }, lisbon });
  const before = await filesUnder(page, "kyoto");
  await importFromList(page, writeTripZip("kyoto-later.zip", minaLater, minaLaterPhotos));

  await button(page, "Merge").click();

  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('[data-log-id="garden"]')).toBeVisible();
  await expect(page.locator('[data-log-id="tea"]')).toBeVisible();
  const json = (await storedJson(page, "kyoto")) as unknown as { logs: { id: string; description?: string }[]; photos: { id: string }[]; trip: Record<string, unknown> };
  const description = (id: string) => json.logs.find((l) => l.id === id)?.description;
  expect(json.logs.map((l) => l.id).sort()).toEqual(["bridge", "garden", "gold", "shrine", "tea"]);
  expect(description("gold")).toBe("Gold, from Mina");
  expect(description("bridge")).toBe("Bridge, ours");
  expect(description("shrine")).toBe("Shrine, ours");
  expect(description("tea")).toBe("Tea, ours");
  expect(description("garden")).toBe("Garden, from Mina");
  expect(json.photos.map((p) => p.id).sort()).toEqual(["p1", "p2", "p3"]);
  expect(json.trip).not.toHaveProperty("importedFrom");
  // The file's new photo is written; none of the device's is removed.
  const after = await filesUnder(page, "kyoto");
  for (const [path, bytes] of Object.entries(before)) if (path.includes("/photos/")) expect(after[path], path).toBe(bytes);
  expect(Object.keys(after)).toContain("kyoto/photos/2026-10-22_12-00-00_dddddddddddd.jpg");

  await backToTrips(page).click();
  await expect(row(page, "Kyoto weekend")).not.toContainText("Imported from a file");
});

const binned = (): Record<string, string> => ({ "kyoto/deleted.json": deletedFile(new Date(Date.now() - 2 * 3_600_000).toISOString()) });
const merges: [string, Record<string, StoredTrip>, Record<string, string>, { replace: boolean }][] = [
  ["in Recently deleted", { kyoto: { json: kyotoJson, photos: kyotoPhotos }, lisbon }, binned(), { replace: true }],
  ["broken on the device", { kyoto: { json: "{ half a file" }, lisbon }, {}, { replace: true }],
  ["saved by a newer version", { kyoto: { json: { ...kyotoJson, schemaVersion: 3 } }, lisbon }, {}, { replace: false }],
];
for (const [what, trips, files, { replace }] of merges) {
  test(`offers no Merge for a trip ${what}, and Keep both stays`, async ({ page }) => {
    await seed(page, trips, files);

    await importFromList(page, minaFile());

    await expect(choice(page)).toBeVisible();
    await expect(button(page, "Merge")).toHaveCount(0);
    await expect(button(page, "Keep both")).toBeEnabled();
    await expect(button(page, "Replace")).toHaveCount(replace ? 1 : 0);
  });
}

// ---- Replacing with a partial file, or one with places shown as area only.

const kinkakuji = { id: "kinkakuji", ...exact.kinkakuji, name: "Kinkaku-ji", source: "search" };
/** The device's Kyoto, both logs at Kinkaku-ji, held exactly. */
const deviceAtKinkakuji = { ...kyotoJson, places: [kinkakuji], logs: kyotoJson.logs.map((l) => ({ ...l, placeId: "kinkakuji" })) };
/** Kinkaku-ji as a file shows it as area only. */
const roughKinkakuji = { ...kinkakuji, lat: 35.035, lng: 135.7268, approximate: true };
const fileOf = (more: Record<string, unknown>, logs = deviceAtKinkakuji.logs, photos = kyotoJson.photos) => ({ ...deviceAtKinkakuji, schemaVersion: 2, sharedBy: "Mina", logs, photos, ...more });

test("warns before Replace with a partial file how many logs and photos go, and which places become approximate", async ({ page }) => {
  await seed(page, { kyoto: { json: deviceAtKinkakuji, photos: kyotoPhotos }, lisbon });
  const partial = fileOf({ partial: true, places: [roughKinkakuji] }, deviceAtKinkakuji.logs.slice(0, 1), kyotoJson.photos.slice(0, 1));
  await importFromList(page, writeTripZip("kyoto-partial.zip", partial, kyotoPhotos));

  await button(page, "Replace").click();

  const confirm = replaceConfirm(page);
  await expect(confirm).toContainText("This file was shared with some things left out.");
  await expect(confirm).toContainText("Replacing removes 1 log and 1 photo of this device's version that the file doesn't have");
  await expect(confirm).toContainText(/1 place becomes an approximate area/);
  await page.screenshot({ path: test.info().outputPath("partial-replace.png"), animations: "disabled" });
  await confirm.getByRole("button", { name: "Replace", exact: true }).click();
  await expect.poll(async () => ((await storedJson(page, "kyoto")) as unknown as { logs: unknown[] }).logs).toHaveLength(1);
});

// "A part whose count is 0 is not said."
test("says only that places become approximate when the file left nothing out", async ({ page }) => {
  await seed(page, { kyoto: { json: deviceAtKinkakuji, photos: kyotoPhotos }, lisbon });
  await importFromList(page, writeTripZip("kyoto-area.zip", fileOf({ places: [roughKinkakuji] }), kyotoPhotos));

  await button(page, "Replace").click();

  const confirm = replaceConfirm(page);
  await expect(confirm).toContainText(/1 place becomes an approximate area/);
  await expect(confirm).not.toContainText("Replacing removes");
});

test("adds nothing to Replace's confirm for a file that left nothing out and holds every place exactly", async ({ page }) => {
  await seed(page, { kyoto: { json: deviceAtKinkakuji, photos: kyotoPhotos }, lisbon });
  await importFromList(page, writeTripZip("kyoto-whole.zip", fileOf({}), kyotoPhotos));

  await button(page, "Replace").click();

  const confirm = replaceConfirm(page);
  await expect(confirm).toBeVisible();
  await expect(confirm).not.toContainText("left out");
  await expect(confirm).not.toContainText("approximate");
});

// "A place shown as area only keeps its pin, and its card and rows say 'Approximate area'."
test("shows Approximate area on the logs at a place the file shows as area only", async ({ page }) => {
  await seed(page, { lisbon });
  await importFromList(page, writeTripZip("kyoto-area.zip", fileOf({ places: [roughKinkakuji] }), kyotoPhotos));
  await confirmPreview(page);

  await expect(tripHeading(page, "Kyoto weekend")).toBeVisible();
  await expect(page.locator('[data-log-id="gold"]')).toContainText("Approximate area");
  await expect(page.locator('[data-log-id="tea"]')).toContainText("Approximate area");
  await page.locator('[data-log-id="gold"]').evaluate((el) => { el.scrollIntoView({ block: "center" }); });
  await page.screenshot({ path: test.info().outputPath("approximate-area.png"), animations: "disabled" });

  // "wherever its name is shown", the pin's card too.
  await mapArea(page).getByRole("button", { name: /^Kinkaku-ji/ }).click();
  await expect(pinCard(page, "Kinkaku-ji")).toContainText("Approximate area");
});

// ---- Files that cannot be imported.

const writeRaw = (file: string, bytes: Uint8Array | string) => {
  const path = test.info().outputPath(file);
  writeFileSync(path, bytes);
  return path;
};
const whole = zipSync({ "kyoto/trip.json": strToU8(JSON.stringify(fromMina, null, 2)) }, { level: 0 });
const notTrip = "This isn't a TravelKept trip file.";
const damaged = "This trip file is damaged or incomplete.";
const newer = "This trip file was made by a newer version of TravelKept. Update the app to import it.";

// [what, the file, the headline, the cause shown on the second line, the screenshot]
const refused: [string, () => string, string, RegExp | undefined, string | undefined][] = [
  ["a file that is not a zip", () => writeRaw("notes.zip", "just some text"), notTrip, undefined, "error-not-trip.png"],
  ["a zip cut short", () => writeRaw("cut.zip", whole.subarray(0, Math.floor(whole.length / 2))), damaged, /^.*The zip can't be opened\./m, "error-damaged.png"],
  ["a trip.json that is not JSON", () => writeRaw("broken.zip", zipSync({ "kyoto/trip.json": strToU8("{ half a file") }, { level: 0 })), damaged, undefined, undefined],
  ["a trip.json at the top of the zip", () => writeRaw("rootless.zip", zipSync({ "trip.json": strToU8(JSON.stringify(fromMina)) }, { level: 0 })), damaged, /trip\.json/, undefined],
  ["two folders", () => writeRaw("two.zip", zipSync({ "kyoto/trip.json": strToU8(JSON.stringify(fromMina)), "lisbon/trip.json": strToU8(JSON.stringify(lisbon.json)) }, { level: 0 })), damaged, /folder/i, undefined],
  ["a folder renamed", () => writeTripZip("renamed.zip", fromMina, {}, "kyoto-weekend"), damaged, /folder/i, undefined],
  ["a file made by a newer version", () => writeTripZip("newer.zip", { ...fromMina, schemaVersion: 3 }), newer, undefined, "error-newer.png"],
];

for (const [what, make, headline, cause, shot] of refused) {
  test(`says plainly why ${what} cannot be imported, leaving the list as it was`, async ({ page }) => {
    await seed(page, { kyoto: { json: kyotoJson, photos: kyotoPhotos }, lisbon });
    const before = await filesUnder(page, "kyoto");

    await importFromList(page, make());

    const notice = page.getByRole("alert");
    await expect(notice).toContainText(headline);
    if (cause) await expect(notice).toContainText(cause);
    await expect(notice.getByRole("button", { name: "View details" })).toBeVisible();
    await expect(preview(page)).toHaveCount(0);
    await expect(choice(page)).toHaveCount(0);
    await expect(listHeading(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
    expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
    expect(await filesUnder(page, "kyoto")).toEqual(before);
    if (shot) await page.screenshot({ path: test.info().outputPath(shot), animations: "disabled" });
  });
}

// ---- A trip removed for good (sync.md, "Deleting a trip"): its archive comes back as a copy.

test("previews the file of a trip removed for good here, then imports it as a copy", async ({ page }) => {
  await page.addInitScript(() => {
    // What this device remembers of a trip it removed for good that its Drive has not heard of yet.
    localStorage.setItem("travelkept.sync", JSON.stringify({ accounts: {}, trips: {}, removals: [{ id: "kyoto", at: Date.parse("2026-12-01T00:00:00Z"), account: "ana@example.com" }] }));
  });
  await seed(page, { lisbon });

  await importFromList(page, minaFile());

  await expect(preview(page)).toContainText("Kyoto weekend");
  await expect(preview(page)).toContainText("Shared by Mina");
  await confirmPreview(page);
  await expect(tripHeading(page, "Kyoto weekend (copy)")).toBeVisible();
  expect(await storedTripIds(page)).not.toContain("kyoto");
});
