import exifr from "exifr";
import { expect, test, type Page } from "@playwright/test";
import { holdReads, installReadGate, releaseReads } from "./import-helpers";
import { askToDelete, backToTrips, filesUnder, kyoto as plainKyoto, lisbon, menuItem, openFromList, openRowMenu, openTripMenu, seed, type StoredTrip } from "./trip-list-shared";
import {
  areaOnly,
  areaOnlyGroup,
  buildFile,
  closeSheetButton,
  estimate,
  exact,
  exportSheet,
  fallbackNote,
  holdsWords,
  leaveOutPrivate,
  metresBetween,
  openExportSheet,
  positionsNote,
  progressLine,
  saveFromSheet,
  shareCalls,
  shareCopyName,
  sharedFiles,
  shareFileName,
  sharePhotos,
  shareTripJson,
  sheetButton,
  stubWebShare,
  yourName,
  zipEntries,
  zipTripJson,
} from "./share-helpers";

// Sharing a trip as a file, the owner's side: spec/features/trips.md, "Exporting a trip" and
// "Deleting a trip" ("Export first"); spec/trip-format.md, "Where the folders live" (the share
// export, area only); spec/features/photo-import.md, "Keeping originals" (originals are never
// shared). The rounding rule and what is left out, input by input, are in src/domain/share.test.ts;
// here is what a user meets and what the file holds.
//
// What the screens are expected to offer, by role and name (share-helpers.ts says it in full):
// - "Export trip" in the trip menu and in a row's menu opens a dialog whose name starts with
//   "Export": "Trip data and reduced photos. No originals."; "N photos · about X MB"; a switch
//   "Leave out private", on, with "1 log and 2 photos are private" or "Nothing is marked
//   private"; a group "Show as area only" with a checkbox per place (an unnamed one named by its
//   rounded coordinates); the positions note; a text field "Your name (optional)"; "Export" and
//   "Cancel";
// - after Export, "Preparing… N of M photos", and "Cancel" or "Close", which stops it; then "Share"
//   (only where the browser can share the file) and "Save", or Save alone with "This browser can't
//   share this file. Save it, then send it from your files.";
// - "Export first" in the Delete trip confirm saves the whole trip at once, with no sheet.
test.use({ timezoneId: "Asia/Taipei" });

const shareTrip: StoredTrip = { json: shareTripJson, photos: sharePhotos };

/** Writes the trip to share (and any others) and opens it. */
async function openShareTrip(page: Page, others: Record<string, StoredTrip> = {}, query = "") {
  await seed(page, { kyoto: shareTrip, ...others });
  await page.goto(`/?${query}trip=kyoto`);
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();
}

/** Saves the built file from the open sheet and gives its path. */
async function savedPath(page: Page): Promise<string> {
  const download = await saveFromSheet(page);
  expect(download.suggestedFilename()).toBe(shareFileName);
  const path = test.info().outputPath(`saved-${download.suggestedFilename()}`);
  await download.saveAs(path);
  return path;
}

/** The device's copy of a photo, as base64, read straight from its file storage. */
async function deviceCopy(page: Page, id: string): Promise<string> {
  const files = await filesUnder(page, "kyoto");
  const base64 = files[`kyoto/photos/${shareCopyName(id)}`];
  if (base64 === undefined) throw new Error(`no copy of ${id} on the device`);
  return base64;
}

const zipCopy = (entries: Record<string, Uint8Array>, id: string) => entries[`kyoto/photos/${shareCopyName(id)}`];

/** Counts every browser download the page starts from now on. */
function countDownloads(page: Page): () => number {
  let downloads = 0;
  page.on("download", () => {
    downloads++;
  });
  return () => downloads;
}

const reloadButton = (page: Page) => page.getByRole("button", { name: "Reload", exact: true });

// ---- The sheet.

test("Export trip opens a sheet saying what the file holds, its size, what is private, places to show as area only, and a name", async ({ page }) => {
  await openShareTrip(page);

  const sheet = await openExportSheet(page);

  await expect(sheet.getByText(holdsWords)).toBeVisible();
  // "counting only the photos the file will hold": p3 and p4 are private and left out.
  await expect(estimate(page, 3)).toBeVisible();
  await expect(leaveOutPrivate(page)).toBeChecked();
  await expect(sheet.getByText("1 log and 2 photos are private")).toBeVisible();
  await expect(areaOnlyGroup(page).getByRole("checkbox")).toHaveCount(4);
  for (const place of ["Kinkaku-ji", "Ryoan-ji", "Ginkaku-ji"]) await expect(areaOnly(page, place)).not.toBeChecked();
  await expect(sheet.getByText(positionsNote)).toBeVisible();
  await expect(yourName(page)).toHaveValue("");
  await expect(sheetButton(page, "Export")).toBeEnabled();
  await expect(sheet.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  // "which shows, in order".
  const text = await sheet.innerText();
  const order = [holdsWords, "3 photos · ", "Leave out private", "1 log and 2 photos are private", "Show as area only", "Kinkaku-ji", positionsNote, "Your name (optional)"].map((t) => text.indexOf(t));
  expect(order.every((i) => i >= 0), `every part is in the sheet: ${JSON.stringify(order)}`).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await page.screenshot({ path: test.info().outputPath("export-sheet.png"), animations: "disabled" });

  await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(exportSheet(page)).toHaveCount(0);
});

test("the estimate follows the choices: private photos count once they are kept, area only changes nothing", async ({ page }) => {
  await openShareTrip(page);
  await openExportSheet(page);
  await expect(estimate(page, 3)).toBeVisible();

  await leaveOutPrivate(page).click();
  await expect(estimate(page, 5)).toBeVisible();
  await expect(estimate(page, 3)).toHaveCount(0);

  await areaOnly(page, "Kinkaku-ji").check();
  await expect(estimate(page, 5)).toBeVisible();

  await leaveOutPrivate(page).click();
  await expect(estimate(page, 3)).toBeVisible();
});

test("says Nothing is marked private for a trip with nothing marked", async ({ page }) => {
  await seed(page, { kyoto: plainKyoto });
  await page.goto("/?trip=kyoto");
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();

  const sheet = await openExportSheet(page);

  await expect(sheet.getByText("Nothing is marked private")).toBeVisible();
  await expect(sheet.getByText(/are private|is private/)).toHaveCount(0);
  await expect(estimate(page, 2)).toBeVisible();
});

// "an unnamed one shown by its rounded coordinates", so it can be chosen.
test("lists an unnamed place by its rounded coordinates, never its exact ones", async ({ page }) => {
  await openShareTrip(page);
  await openExportSheet(page);

  const unnamed = areaOnlyGroup(page).getByRole("checkbox", { name: /35\.0\d*\D+135\.7\d*/ });
  await expect(unnamed).toHaveCount(1);
  for (const n of [exact.bench.lat, exact.bench.lng]) await expect(areaOnlyGroup(page).getByRole("checkbox", { name: String(n) })).toHaveCount(0);
  await unnamed.check();
  await expect(unnamed).toBeChecked();
});

test("the row menu's Export trip opens the same sheet", async ({ page }) => {
  await seed(page, { kyoto: shareTrip, lisbon });
  await openRowMenu(page, "Kyoto weekend");

  await menuItem(page, "Export trip").click();

  const sheet = exportSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(holdsWords)).toBeVisible();
  await expect(estimate(page, 3)).toBeVisible();
  await expect(leaveOutPrivate(page)).toBeChecked();
  await expect(areaOnlyGroup(page).getByRole("checkbox")).toHaveCount(4);
  await expect(yourName(page)).toBeVisible();
  expect((await saveFromSheet(page)).suggestedFilename()).toBe(shareFileName);
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
});

// ---- Building, then Share or Save.

test("shows its progress while it builds the file, then Share first and Save", async ({ page }) => {
  await installReadGate(page);
  await stubWebShare(page, { canShare: "yes", share: "resolve" });
  await openShareTrip(page);
  await openExportSheet(page);

  await holdReads(page);
  await sheetButton(page, "Export").click();

  await expect(progressLine(page)).toBeVisible();
  await expect(progressLine(page)).toHaveText(/^Preparing… \d of 3 photos$/);
  await expect(sheetButton(page, "Share")).toHaveCount(0);
  await releaseReads(page);

  await expect(sheetButton(page, "Share")).toBeVisible({ timeout: 30_000 });
  await expect(sheetButton(page, "Save")).toBeVisible();
  await expect(progressLine(page)).toHaveCount(0);
  await expect(exportSheet(page).getByText(fallbackNote)).toHaveCount(0);
  const [share, save] = [await sheetButton(page, "Share").boundingBox(), await sheetButton(page, "Save").boundingBox()];
  if (!share || !save) throw new Error("not on screen");
  expect(share.y < save.y || (share.y === save.y && share.x < save.x), "Share comes first").toBe(true);
  await page.screenshot({ path: test.info().outputPath("share-step.png"), animations: "disabled" });
});

test("Share hands the zip to the device's share sheet on a tap of its own, named by the trip and its first day", async ({ page }) => {
  await stubWebShare(page, { canShare: "yes", share: "resolve" });
  await openShareTrip(page);
  await openExportSheet(page);

  await buildFile(page);
  // "it needs a tap of its own": Export does not share.
  expect(await shareCalls(page)).toBe(0);
  await sheetButton(page, "Share").click();

  // The stand-in records the call before it has read the file, so wait for the file itself.
  await expect.poll(async () => (await sharedFiles(page)).length).toBe(1);
  expect(await shareCalls(page)).toBe(1);
  const files = await sharedFiles(page);
  expect(files.map((f) => f.name)).toEqual([shareFileName]);
  const [file] = files;
  if (!file) throw new Error("nothing shared");
  expect(zipTripJson(file.path).json.trip.id).toBe("kyoto");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// "Closing the share sheet is not an error and says nothing."
test("says nothing when the share sheet is closed, and Save still works", async ({ page }) => {
  await stubWebShare(page, { canShare: "yes", share: "abort" });
  await openShareTrip(page);
  await openExportSheet(page);
  await buildFile(page);

  await sheetButton(page, "Share").click();

  await expect.poll(() => shareCalls(page)).toBe(1);
  await page.waitForTimeout(300);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(exportSheet(page).getByText(fallbackNote)).toHaveCount(0);
  await expect(sheetButton(page, "Save")).toBeVisible();
  const download = page.waitForEvent("download");
  await sheetButton(page, "Save").click();
  expect((await download).suggestedFilename()).toBe(shareFileName);
});

// "sharing fails for any reason but the user closing the share sheet": Save alone, with the note.
test("falls back to Save with the note when sharing is refused", async ({ page }) => {
  await stubWebShare(page, { canShare: "yes", share: "not-allowed" });
  await openShareTrip(page);
  await openExportSheet(page);
  await buildFile(page);

  await sheetButton(page, "Share").click();

  await expect(exportSheet(page).getByText(fallbackNote)).toBeVisible();
  await expect(sheetButton(page, "Share")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await sheetButton(page, "Save").click();
  expect((await download).suggestedFilename()).toBe(shareFileName);
});

for (const canShare of ["no", "missing"] as const) {
  test(`offers Save alone with the note where the browser ${canShare === "no" ? "cannot share this file" : "has no sharing"}`, async ({ page }) => {
    await stubWebShare(page, { canShare, share: "resolve" });
    await openShareTrip(page);
    await openExportSheet(page);

    await sheetButton(page, "Export").click();

    await expect(sheetButton(page, "Save")).toBeVisible({ timeout: 30_000 });
    await expect(sheetButton(page, "Share")).toHaveCount(0);
    await expect(exportSheet(page).getByText(fallbackNote)).toBeVisible();
    if (canShare === "no") await page.screenshot({ path: test.info().outputPath("save-fallback.png"), animations: "disabled" });
    const download = page.waitForEvent("download");
    await sheetButton(page, "Save").click();
    expect((await download).suggestedFilename()).toBe(shareFileName);
    expect(await shareCalls(page)).toBe(0);
  });
}

// ---- What the file holds.

// "What is left out", and trip-format.md: no private marks, no importedFrom, no removed when partial.
test("leaves out private logs and photos and what only they need, and marks the file partial, shared by the name given", async ({ page }) => {
  await openShareTrip(page);
  await openExportSheet(page);
  await yourName(page).fill("Mina");

  const path = await savedPath(page);

  const { text, json } = zipTripJson(path);
  expect(json.logs.map((l) => l.id)).toEqual(["gold", "tea", "stone", "rest"]);
  expect(json.photos.map((p) => p.id)).toEqual(["p1", "p2", "p5"]);
  // Ginkaku-ji had only the private log; Ryoan-ji keeps stone, whose only photo was private.
  expect(json.places.map((p) => p.id).sort()).toEqual(["bench", "kinkakuji", "ryoanji"]);
  // "a group left with fewer than two stops is not in it".
  expect(json.groups ?? []).toEqual([]);
  expect(json.partial).toBe(true);
  expect(json.sharedBy).toBe("Mina");
  expect(json).not.toHaveProperty("removed");
  expect(json.trip).not.toHaveProperty("importedFrom");
  expect(text).not.toContain('"private"');
  expect(text).not.toContain("Ken");
  // A place not shown as area only keeps what it had, its unknown fields included.
  expect(json.places.find((p) => p.id === "kinkakuji")).toMatchObject({ ...exact.kinkakuji, providerId: "osm:W1001", visitNote: { seenAt: [exact.kinkakuji.lat, exact.kinkakuji.lng] } });
  const entries = zipEntries(path);
  expect(Object.keys(entries).filter((n) => n.includes("/photos/")).sort()).toEqual(["p1", "p2", "p5"].map((id) => `kyoto/photos/${shareCopyName(id)}`).sort());
  // "Every other copy is the device's, byte for byte."
  for (const id of ["p1", "p2", "p5"]) expect(Buffer.from(zipCopy(entries, id) ?? []).toString("base64"), id).toBe(await deviceCopy(page, id));
});

test("keeps every log and photo with Leave out private off, and the file is not partial", async ({ page }) => {
  await openShareTrip(page);
  await openExportSheet(page);
  await leaveOutPrivate(page).click();

  const path = await savedPath(page);

  const { text, json } = zipTripJson(path);
  expect(json.logs.map((l) => l.id)).toEqual(["gold", "tea", "stone", "silver", "rest"]);
  expect(json.photos.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  expect(json.groups?.map((g) => g.logs)).toEqual([["stone", "silver"]]);
  // trip-format.md, "trip.json": `partial` is in every shared file.
  expect(json).toHaveProperty("partial", false);
  expect(json).not.toHaveProperty("sharedBy");
  // "The file never holds the private marks themselves, nor where the trip was itself imported from".
  expect(text).not.toContain('"private"');
  expect(json.trip).not.toHaveProperty("importedFrom");
  expect(Object.keys(zipEntries(path)).filter((n) => n.includes("/photos/"))).toHaveLength(5);
});

// "Showing a place as area only leaves nothing out"; trip-format.md, "A place shown as area only".
test("shows a chosen place as area only: rounded to about 1 km with its name, its photos' positions rounded or gone, the exact numbers nowhere", async ({ page }) => {
  await openShareTrip(page);
  await openExportSheet(page);
  await leaveOutPrivate(page).click();
  await areaOnly(page, "Kinkaku-ji").check();

  const path = await savedPath(page);

  const { text, json } = zipTripJson(path);
  expect(json).toHaveProperty("partial", false);
  const place = json.places.find((p) => p.id === "kinkakuji");
  if (!place) throw new Error("no Kinkaku-ji in the file");
  expect(place.name).toBe("Kinkaku-ji");
  expect(place.approximate).toBe(true);
  expect(metresBetween(place, exact.kinkakuji)).toBeLessThan(1000);
  expect(metresBetween(place, exact.kinkakuji)).toBeGreaterThan(1);
  for (const gone of ["providerId", "candidates", "visitNote"]) expect(place, gone).not.toHaveProperty(gone);
  const gold = json.photos.find((p) => p.id === "p1");
  if (!gold) throw new Error("no p1 in the file");
  expect(gold.coords.kind).toBe("present");
  expect(gold.coords.approximate).toBe(true);
  expect(metresBetween({ lat: gold.coords.lat ?? 0, lng: gold.coords.lng ?? 0 }, exact.gold)).toBeLessThan(1000);
  expect(gold).not.toHaveProperty("cameraNote");
  expect(json.photos.find((p) => p.id === "p2")?.coords).toEqual({ kind: "absent" });
  for (const n of [exact.kinkakuji.lat, exact.kinkakuji.lng, exact.gold.lat, exact.gold.lng]) expect(text, `${String(n)} is not in trip.json`).not.toContain(String(n));
  // Places not chosen keep their exact point.
  expect(json.places.find((p) => p.id === "bench")).toMatchObject({ ...exact.bench });

  // The copies: p1's carries the rounded point, p2's (no coordinates in its record) none, others as on the device.
  const entries = zipEntries(path);
  const goldGps = (await exifr.gps(Buffer.from(zipCopy(entries, "p1") ?? []))) as { latitude: number; longitude: number } | undefined;
  if (!goldGps) throw new Error("p1's copy carries no position");
  const goldAt = { lat: goldGps.latitude, lng: goldGps.longitude };
  expect(metresBetween(goldAt, exact.gold)).toBeLessThan(1000);
  expect(metresBetween(goldAt, exact.gold)).toBeGreaterThan(1);
  expect(await exifr.gps(Buffer.from(zipCopy(entries, "p2") ?? []))).toBeUndefined();
  expect(Buffer.from(zipCopy(entries, "p5") ?? []).toString("base64")).toBe(await deviceCopy(page, "p5"));
  // The device keeps its own exact copy.
  const deviceGps = (await exifr.gps(Buffer.from(await deviceCopy(page, "p1"), "base64"))) as { latitude: number } | undefined;
  expect(deviceGps?.latitude).not.toBeCloseTo(goldAt.lat, 2);
});

// ---- Remembered choices.

test("remembers the choices for the trip, and the name for every trip", async ({ page }) => {
  await openShareTrip(page, { lisbon });
  await openExportSheet(page);
  await leaveOutPrivate(page).click();
  await areaOnly(page, "Kinkaku-ji").check();
  await yourName(page).fill("Mina");
  await buildFile(page);
  await closeSheetButton(page).click();
  await expect(exportSheet(page)).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();
  await openExportSheet(page);
  await expect(leaveOutPrivate(page)).not.toBeChecked();
  await expect(areaOnly(page, "Kinkaku-ji")).toBeChecked();
  await expect(areaOnly(page, "Ryoan-ji")).not.toBeChecked();
  await expect(yourName(page)).toHaveValue("Mina");
  await closeSheetButton(page).click();

  await backToTrips(page).click();
  await openFromList(page, "Lisbon");
  await openExportSheet(page);
  await expect(leaveOutPrivate(page)).toBeChecked();
  await expect(yourName(page)).toHaveValue("Mina");
});

// ---- Work (spec/platform.md, "Never cutting off work"; trips.md, "Export").

test("closing the sheet while it builds stops it, and the trip is free again", async ({ page }) => {
  await installReadGate(page);
  await openShareTrip(page);
  const downloads = countDownloads(page);
  await openExportSheet(page);

  await holdReads(page);
  await sheetButton(page, "Export").click();
  await expect(progressLine(page)).toBeVisible();
  await closeSheetButton(page).click();

  await expect(exportSheet(page)).toHaveCount(0);
  // Stopped: no longer work on the trip, though a read it started still waits.
  await openTripMenu(page);
  await expect(page.getByRole("button", { name: "Delete trip", exact: true })).toBeEnabled();
  await page.keyboard.press("Escape");
  await releaseReads(page);
  await page.waitForTimeout(500);
  await expect(exportSheet(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(downloads()).toBe(0);
});

test("building is work until the file is ready; a ready sheet holds none, so Reload and Delete are offered again", async ({ page }) => {
  await installReadGate(page);
  await openShareTrip(page, {}, "update-ready&");
  await expect(reloadButton(page)).toBeEnabled();
  await openExportSheet(page);

  await holdReads(page);
  await sheetButton(page, "Export").click();
  await expect(reloadButton(page)).toBeDisabled();
  await releaseReads(page);

  await expect(sheetButton(page, "Save")).toBeVisible({ timeout: 30_000 });
  await expect(reloadButton(page)).toBeEnabled();
  await closeSheetButton(page).click();
  await openTripMenu(page);
  await expect(page.getByRole("button", { name: "Delete trip", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Rename trip", exact: true })).toBeEnabled();
});

// ---- "Export first" (trips.md, "Deleting a trip"): a backup, not a share.

test("Export first still saves the whole trip at once, with no sheet, private marks and all", async ({ page }) => {
  await openShareTrip(page);
  const confirm = await askToDelete(page);

  const download = page.waitForEvent("download");
  await confirm.getByRole("button", { name: "Export first" }).click();
  const saved = await download;

  await expect(exportSheet(page)).toHaveCount(0);
  expect(saved.suggestedFilename()).toBe(shareFileName);
  const path = test.info().outputPath("backup.zip");
  await saved.saveAs(path);
  const { json } = zipTripJson(path);
  expect(json.logs.map((l) => l.id)).toEqual(["gold", "tea", "stone", "silver", "rest"]);
  expect(json.logs.find((l) => l.id === "silver")?.private).toBe(true);
  expect(json.photos.find((p) => p.id === "p3")?.private).toBe(true);
  expect(json.trip.importedFrom).toMatchObject({ sharedBy: "Ken" });
  expect(json.removed).toHaveLength(1);
  expect(json).not.toHaveProperty("sharedBy");
  expect(json).not.toHaveProperty("partial");
  expect(json.places.find((p) => p.id === "kinkakuji")).toMatchObject({ ...exact.kinkakuji, providerId: "osm:W1001" });
  const entries = zipEntries(path);
  for (const id of ["p1", "p2", "p3", "p4", "p5"]) expect(Buffer.from(zipCopy(entries, id) ?? []).toString("base64"), id).toBe(await deviceCopy(page, id));
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
});
