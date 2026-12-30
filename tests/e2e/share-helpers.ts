import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { fixtureBytes } from "./import-helpers";

// Sharing a trip as a file: spec/features/trips.md, "Exporting a trip" (the sheet, Share or Save)
// and "Import a trip" (the preview); spec/trip-format.md, "Where the folders live" (the share
// export). Used by both-share-export, both-share-import, one-share-merge and every spec that
// exports or imports a trip.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - "Export trip" (trip menu, row menu) opens the export sheet: a dialog whose name starts with
//   "Export" (a bottom sheet on a phone, a dialog on a desktop). It holds, in order, the text "Trip
//   data and reduced photos. No originals."; the estimate "N photos · about X MB" (or GB, or
//   "N photos · under 1 MB") as one text; a switch (role switch, or a checkbox) "Leave out private" with the text "1 log and 2
//   photos are private" or "Nothing is marked private"; a group "Show as area only" (a fieldset
//   with that legend, or role group so labelled) holding one checkbox per place, named by the
//   place's name, or for an unnamed place by its rounded coordinates; the note "Positions already
//   placed on photos travel with them, unless the place is area only. Your location history is
//   never in the file."; a text field "Your name (optional)"; buttons "Export" and "Cancel".
// - After Export: the text "Preparing… N of M photos" while the file is built, with a button
//   "Cancel" (or "Close") that closes the sheet and stops it. When the file is ready: buttons
//   "Share" (only where the browser can share it, and never in the Android app) and "Save"; where
//   it cannot share, Save alone with the note "This browser can't share this file. Save it, then
//   send it from your files."; a button "Close" (or "Cancel") closes the sheet.
// - After picking a file in "Import a trip", for a trip the device does not hold, a preview: a
//   dialog holding the trip's name, the span of its logs, "N logs · N photos", "Shared by <name>"
//   when the file names someone, and buttons "Import" and "Cancel". For a trip the device holds,
//   the same-trip choice is the preview (trip-list-shared.ts, `choice`).

// ---- The export sheet.

export const exportSheet = (page: Page) => page.getByRole("dialog", { name: /^Export/ });
export const sheetButton = (page: Page, name: "Export" | "Share" | "Save") => exportSheet(page).getByRole("button", { name, exact: true });
/** The button that closes the sheet, at any step: Cancel before Export, Cancel or Close after. */
export const closeSheetButton = (page: Page) => exportSheet(page).getByRole("button", { name: /^(Cancel|Close)$/ }).first();
export const leaveOutPrivate = (page: Page) =>
  exportSheet(page).getByRole("switch", { name: "Leave out private" }).or(exportSheet(page).getByRole("checkbox", { name: "Leave out private" }));
export const areaOnlyGroup = (page: Page) => exportSheet(page).getByRole("group", { name: "Show as area only" });
export const areaOnly = (page: Page, place: string | RegExp) => areaOnlyGroup(page).getByRole("checkbox", { name: place });
export const yourName = (page: Page) => exportSheet(page).getByRole("textbox", { name: "Your name (optional)" });
export const estimate = (page: Page, photos: number) => exportSheet(page).getByText(new RegExp(`^${String(photos)} photos? · (about \\d[\\d.,]* (MB|GB)|under 1 MB)$`));
export const progressLine = (page: Page) => exportSheet(page).getByText(/^Preparing… \d+ of \d+ photos?$/);
export const holdsWords = "Trip data and reduced photos. No originals.";
export const positionsNote = "Positions already placed on photos travel with them, unless the place is area only. Your location history is never in the file.";
export const fallbackNote = "This browser can't share this file. Save it, then send it from your files.";

/** Opens the trip menu beside the title and its "Export trip": the sheet opens. */
export async function openExportSheet(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText("Export trip", { exact: true }).click();
  await expect(exportSheet(page)).toBeVisible();
  return exportSheet(page);
}

/** In the open sheet: Export, then waits for the file to be ready (Save offered). */
export async function buildFile(page: Page): Promise<void> {
  await sheetButton(page, "Export").click();
  await expect(sheetButton(page, "Save")).toBeVisible({ timeout: 30_000 });
}

/** In the open sheet: Export, then Save, giving the browser's download. */
export async function saveFromSheet(page: Page): Promise<Download> {
  await buildFile(page);
  const download = page.waitForEvent("download");
  await sheetButton(page, "Save").click();
  return download;
}

/** Closes the export sheet if it is still open (after Save it may be), and waits for it to go. */
export async function closeSheetIfOpen(page: Page): Promise<void> {
  if ((await exportSheet(page).count()) > 0) await closeSheetButton(page).click();
  await expect(exportSheet(page)).toHaveCount(0);
}

/** Exports from the trip menu through the sheet with its choices as they are, and saves the file; gives its name and path. */
export async function exportAndSave(page: Page): Promise<{ name: string; path: string }> {
  await openExportSheet(page);
  const saved = await saveFromSheet(page);
  const path = test.info().outputPath(`${String(Date.now())}-${saved.suggestedFilename()}`);
  await saved.saveAs(path);
  return { name: saved.suggestedFilename(), path };
}

/**
 * Starts an export from the trip menu that never finishes: the sheet opens, then from now on
 * reading a stored file waits forever, and Export starts building, so the trip has work running
 * until the test ends with the sheet open over it. Read nothing saved after this. With `dispatch`,
 * the menu and the sheet are reached by events, as from under a dialog already open.
 */
export async function startHeldShareExport(page: Page, { dispatch = false }: { dispatch?: boolean } = {}): Promise<void> {
  const tap = (target: Locator) => (dispatch ? target.dispatchEvent("click") : target.click());
  await tap(page.getByRole("button", { name: "Trip menu" }));
  await tap(page.getByText("Export trip", { exact: true }));
  await expect(sheetButton(page, "Export")).toBeVisible();
  await page.evaluate(() => {
    FileSystemFileHandle.prototype.getFile = () => new Promise<File>(() => undefined);
  });
  await tap(sheetButton(page, "Export"));
  await expect(progressLine(page)).toBeVisible();
}

// ---- Web Share, stood in for (spec/features/trips.md, "Share or save").

export interface ShareStub {
  /** What `navigator.canShare({ files })` answers, or "missing" for a browser without it. */
  canShare: "yes" | "no" | "missing";
  /** How `navigator.share` ends: shared, the user closing the share sheet, or refused. */
  share: "resolve" | "abort" | "not-allowed";
}

interface SharedFile {
  name: string;
  type: string;
  base64: string;
}

/**
 * Stands in for the browser's Web Share before any of the page's code runs, recording each call
 * and the files shared. As a real browser, it refuses a share without a fresh tap.
 */
export async function stubWebShare(page: Page, stub: ShareStub): Promise<void> {
  await page.addInitScript((stub) => {
    const record = { calls: 0, files: [] as { name: string; type: string; base64: string }[] };
    Object.assign(window, { webShare: record });
    for (const target of [Navigator.prototype, navigator] as object[]) {
      Reflect.deleteProperty(target, "canShare");
      Reflect.deleteProperty(target, "share");
    }
    if (stub.canShare === "missing") return;
    const canShare = (data?: { files?: File[] }) => stub.canShare === "yes" && (data?.files?.length ?? 0) > 0;
    const share = async (data?: { files?: File[] }) => {
      record.calls++;
      if (!navigator.userActivation.isActive) throw new DOMException("Must be handling a user gesture to perform a share request.", "NotAllowedError");
      if (stub.share === "abort") throw new DOMException("Share canceled", "AbortError");
      if (stub.share === "not-allowed") throw new DOMException("Permission denied", "NotAllowedError");
      for (const file of data?.files ?? []) {
        let binary = "";
        const bytes = new Uint8Array(await file.arrayBuffer());
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        record.files.push({ name: file.name, type: file.type, base64: btoa(binary) });
      }
    };
    Object.defineProperty(Navigator.prototype, "canShare", { value: canShare, configurable: true, writable: true });
    Object.defineProperty(Navigator.prototype, "share", { value: share, configurable: true, writable: true });
  }, stub);
}

/** How many times the page called `navigator.share`. */
export const shareCalls = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { webShare: { calls: number } }).webShare.calls);

/** The files shared so far, each written to the test's output folder: name, type and path. */
export async function sharedFiles(page: Page): Promise<{ name: string; type: string; path: string }[]> {
  const files = await page.evaluate(() => (window as unknown as { webShare: { files: SharedFile[] } }).webShare.files);
  return files.map((f, i) => {
    const path = test.info().outputPath(`shared-${String(i)}-${f.name}`);
    writeFileSync(path, Buffer.from(f.base64, "base64"));
    return { name: f.name, type: f.type, path };
  });
}

// ---- Reading a file the app made.

/** The files of a zip by path, as bytes, without the folder entries some tools add. */
export function zipEntries(path: string): Record<string, Uint8Array> {
  return Object.fromEntries(Object.entries(unzipSync(new Uint8Array(readFileSync(path)))).filter(([name]) => !name.endsWith("/")));
}

/** The trip.json inside a zip: its text and parsed. */
export function zipTripJson(path: string): { text: string; json: SharedJson } {
  const entry = Object.entries(zipEntries(path)).find(([name]) => name.endsWith("/trip.json"));
  if (!entry) throw new Error("no trip.json in the file");
  const text = strFromU8(entry[1]);
  return { text, json: JSON.parse(text) as SharedJson };
}

export interface SharedJson {
  schemaVersion: number;
  trip: { id: string; name: string; importedFrom?: unknown } & Record<string, unknown>;
  places: ({ id: string; lat: number; lng: number; name?: string } & Record<string, unknown>)[];
  logs: ({ id: string } & Record<string, unknown>)[];
  photos: ({ id: string; logId: string; contentHash: string; coords: { kind: string; lat?: number; lng?: number; approximate?: boolean } } & Record<string, unknown>)[];
  groups?: { id: string; name: string; logs: string[] }[];
  removed?: unknown[];
  sharedBy?: string;
  partial?: boolean;
}

/** Metres between two points, on a sphere: enough to tell 1 km from a few metres. */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

// ---- A trip to share, written in the layout of spec/trip-format.md.

const at = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });
const hash = (c: string) => c.repeat(64);
/** The name a photo's copy has, by its time at +09:00 and its hash. */
const copyName = (instant: string, contentHash: string) =>
  `${new Date(Date.parse(instant) + 9 * 3_600_000).toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-")}_${contentHash.slice(0, 12)}.jpg`;

/** The exact points of the shared trip, which an area-only place's file must never hold. */
export const exact = {
  kinkakuji: { lat: 35.0394, lng: 135.7292 },
  gold: { lat: 35.03951, lng: 135.72933 },
  bench: { lat: 35.0116, lng: 135.7681 },
};

const photo = (id: string, logId: string, c: string, instant: string, coords: object, more: object = {}) => ({
  id,
  logId,
  contentHash: hash(c),
  time: at(instant),
  timeSource: "metadata",
  coords,
  ...more,
});

/**
 * Kyoto weekend, 22 Oct 2026 at +09:00, imported once from Ken's file:
 * - gold, 10:00, Kinkaku-ji: p1, at its own exact point; the place has a provider id and a field
 *   this app does not know holding its exact numbers, and so does p1;
 * - tea, 11:00, Kinkaku-ji: p2, no coordinates in its record, though its copy carries some;
 * - stone, 12:00, Ryoan-ji: p3, marked private on its own;
 * - silver, 13:00, Ginkaku-ji, a private log: p4. Ginkaku-ji has no other log;
 * - rest, 14:00, an unnamed bench with points of interest offered: p5;
 * - a group "Temples" of stone and silver, and a deleted log recorded in `removed`.
 * Private: 1 log and 2 photos (p3, p4). Left out with "Leave out private": silver, p3, p4, stone
 * (all its photos are private), Ginkaku-ji, Ryoan-ji and the group.
 */
export const shareTripJson = {
  schemaVersion: 2,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo", importedFrom: { sharedBy: "Ken", at: "2026-10-25T00:00:00Z" } },
  places: [
    { id: "kinkakuji", ...exact.kinkakuji, name: "Kinkaku-ji", source: "search", providerId: "osm:W1001", visitNote: { seenAt: [exact.kinkakuji.lat, exact.kinkakuji.lng] } },
    { id: "ryoanji", lat: 35.0345, lng: 135.7182, name: "Ryoan-ji", source: "search" },
    { id: "ginkakuji", lat: 35.027, lng: 135.7983, name: "Ginkaku-ji", source: "search" },
    { id: "bench", ...exact.bench, source: "inferred", candidates: [{ name: "Kamo riverside", tag: "leisure=park", distanceMeters: 40, providerId: "osm:W1002" }] },
  ],
  logs: [
    { id: "gold", time: at("2026-10-22T01:00:00Z"), createdAt: "2026-10-22T01:00:00Z", placeId: "kinkakuji" },
    { id: "tea", time: at("2026-10-22T02:00:00Z"), createdAt: "2026-10-22T02:00:00Z", placeId: "kinkakuji" },
    { id: "stone", time: at("2026-10-22T03:00:00Z"), createdAt: "2026-10-22T03:00:00Z", placeId: "ryoanji" },
    { id: "silver", time: at("2026-10-22T04:00:00Z"), createdAt: "2026-10-22T04:00:00Z", placeId: "ginkakuji", private: true },
    { id: "rest", time: at("2026-10-22T05:00:00Z"), createdAt: "2026-10-22T05:00:00Z", placeId: "bench" },
  ],
  groups: [{ id: "temples", name: "Temples", logs: ["stone", "silver"] }],
  photos: [
    photo("p1", "gold", "1", "2026-10-22T01:00:00Z", { kind: "present", ...exact.gold }, { cameraNote: `${String(exact.gold.lat)},${String(exact.gold.lng)}` }),
    photo("p2", "tea", "2", "2026-10-22T02:00:00Z", { kind: "absent" }),
    photo("p3", "stone", "3", "2026-10-22T03:00:00Z", { kind: "present", lat: 35.0345, lng: 135.7182 }, { private: true }),
    photo("p4", "silver", "4", "2026-10-22T04:00:00Z", { kind: "present", lat: 35.027, lng: 135.7983 }),
    photo("p5", "rest", "5", "2026-10-22T05:00:00Z", { kind: "present", ...exact.bench }),
  ],
  removed: [{ kind: "log", id: "lunch", at: "2026-10-23T00:00:00Z" }],
};

/** Each photo's copy: file name in photos/ to fixture. Every one carries GPS in its EXIF. */
export const sharePhotos: Record<string, string> = Object.fromEntries(
  shareTripJson.photos.map((p) => [copyName(p.time.instant, p.contentHash), p.id === "p1" ? "gps-and-zone.jpg" : p.id === "p2" ? "gps-no-zone.jpg" : "visit-a-second.jpg"]),
);

/** The copy's file name of a photo of the shared trip. */
export function shareCopyName(id: string): string {
  const p = shareTripJson.photos.find((ph) => ph.id === id);
  if (!p) throw new Error(`no photo ${id}`);
  return copyName(p.time.instant, p.contentHash);
}

export const shareFileName = "Kyoto weekend 2026-10-22.zip";

/** Writes a zip holding one trip folder: its trip.json and photo copies (file name to fixture). */
export function writeTripZip(file: string, json: unknown, photos: Record<string, string> = {}, folder?: string): string {
  const id = folder ?? (json as { trip: { id: string } }).trip.id;
  const entries: Record<string, Uint8Array> = { [`${id}/trip.json`]: strToU8(JSON.stringify(json, null, 2)) };
  for (const [name, fixture] of Object.entries(photos)) entries[`${id}/photos/${name}`] = new Uint8Array(fixtureBytes(fixture));
  const path = test.info().outputPath(file);
  writeFileSync(path, zipSync(entries, { level: 0 }));
  return path;
}

// ---- Importing a file (spec/features/trips.md, "Import a trip").

/** The preview of a picked file for a trip the device does not hold. */
export const preview = (page: Page) => page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Import", exact: true }) });

/** Imports the previewed file. */
export async function confirmPreview(page: Page): Promise<void> {
  await preview(page).getByRole("button", { name: "Import", exact: true }).click();
  await expect(preview(page)).toHaveCount(0);
}

/** The quiet line a trip imported from a shared file carries. */
export const importedLine = (sharedBy?: string) => (sharedBy === undefined ? "Imported from a file" : `Imported from a file · ${sharedBy}`);
