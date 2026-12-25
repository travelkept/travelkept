import { expect, type Locator, type Page } from "@playwright/test";
import { utc } from "./edit-helpers";
import { createTrip, fixturePaths, importFiles, spots } from "./import-helpers";

// Steps shared by both-kept-history.spec.ts and one-kept-history.spec.ts.

/** Where the track says the user was during the 15:00 burst: between spots A and B, far from both. */
export const spotE = { lat: 25.05, lng: 121.52 };

/** A point of the track on another day, outside the trip's days and the day either side. */
export const farPoint = { lat: 25.0123, lng: 121.4567 };

export const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;

/** A GPX 1.1 track: moving through spot E around 15:00, at spot B at 16:30, and once a week later. */
export const track = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Taipei day</name><trkseg>
      <trkpt lat="${String(spotE.lat)}" lon="${String(spotE.lng)}"><time>${utc("14:50")}</time></trkpt>
      <trkpt lat="${String(spotE.lat)}" lon="${String(spotE.lng)}"><time>${utc("15:10")}</time></trkpt>
      <trkpt lat="${String(spots.B.lat)}" lon="${String(spots.B.lng)}"><time>${utc("16:30")}</time></trkpt>
      <trkpt lat="${String(farPoint.lat)}" lon="${String(farPoint.lng)}"><time>${utc("12:00", "2026-10-08")}</time></trkpt>
  </trkseg></trk>
</gpx>
`;

export const keptLine = "Location history kept on this device for 1 Oct";

// ---- The screens ----

export const importSummary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const historyDialog = (page: Page) => page.getByRole("dialog", { name: "Location history", exact: true });

const tripMenu = (page: Page) => page.getByRole("button", { name: "Trip menu" });

export const importHistoryItem = (page: Page) => page.getByRole("button", { name: /^Import location history(…|\.\.\.)$/ });

export const keptItem = (page: Page) => page.getByRole("button", { name: /^Location history: 1 Oct(…|\.\.\.)$/ });

export const anyKeptItem = (page: Page) => page.getByRole("button", { name: /^Location history: / });

export const button = (where: Locator, name: string) => where.getByRole("button", { name, exact: true });

export const card = (page: Page, time: string) => page.locator("[data-log-id]").filter({ hasText: time });

export async function openTripMenu(page: Page): Promise<void> {
  await tripMenu(page).click();
  await expect(tripMenu(page)).toHaveAttribute("aria-expanded", "true");
}

export async function closeTripMenu(page: Page): Promise<void> {
  if ((await tripMenu(page).getAttribute("aria-expanded")) === "true") await tripMenu(page).click();
}

/** Imports the track from the trip menu and gives the result. */
export async function importTrack(page: Page, text = track): Promise<Locator> {
  const chooser = page.waitForEvent("filechooser");
  await openTripMenu(page);
  await importHistoryItem(page).click();
  await (await chooser).setFiles({ name: "taipei-day.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(text) });
  const result = historyDialog(page);
  await expect(result).toBeVisible({ timeout: 30_000 });
  return result;
}

/** Creates the trip of four photos with coordinates and closes the import's summary. */
export async function photoTrip(page: Page): Promise<void> {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg", "large.jpg", "rotated.jpg"]));
  await button(importSummary(page), "Close").click();
  await expect(importSummary(page)).toHaveCount(0);
}

/** The trip of four photos, the track imported into it and its result closed: a part is kept. */
export async function keptTrip(page: Page): Promise<void> {
  await photoTrip(page);
  const result = await importTrack(page);
  await expect(result).toContainText(keptLine);
  await button(result, "Close").click();
  await expect(result).toHaveCount(0);
}

/** Imports the 15:00 burst without coordinates and gives the summary. */
export async function importBurst(page: Page): Promise<Locator> {
  await importFiles(page, fixturePaths(["no-gps-moved.jpg", "no-gps-burst.jpg"]));
  return importSummary(page);
}

/** The files in `.history` at the top of the app's storage, by name, read straight from the browser. */
export function keptFiles(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const top = await navigator.storage.getDirectory();
    const dir = await top.getDirectoryHandle(".history").catch(() => undefined);
    const files: Record<string, string> = {};
    if (!dir) return files;
    for await (const [name, handle] of (dir as Dir).entries()) {
      if (handle instanceof FileSystemFileHandle) files[name] = await (await handle.getFile()).text();
    }
    return files;
  });
}

/** Opens the trip menu's kept item and gives its dialog. */
export async function openKeptDialog(page: Page, item: (page: Page) => Locator = keptItem): Promise<Locator> {
  await openTripMenu(page);
  await item(page).click();
  const dialog = historyDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Makes the browser's storage refuse to remove files once `window.failRemoves` is set, as a broken disk would. */
export async function refuseRemoves(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const proto = FileSystemDirectoryHandle.prototype as unknown as Record<string, (...args: unknown[]) => Promise<void>>;
    const original = proto.removeEntry;
    if (typeof original !== "function") return;
    proto.removeEntry = function (this: FileSystemDirectoryHandle, ...args: unknown[]) {
      if ((window as unknown as { failRemoves?: boolean }).failRemoves) return Promise.reject(new DOMException("The file could not be removed (test)", "InvalidStateError"));
      return original.apply(this, args);
    };
  });
}
