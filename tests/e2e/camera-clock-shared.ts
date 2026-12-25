import { expect, type Locator, type Page } from "@playwright/test";
import { openEditTrip, openTodo, type EditTrip } from "./edit-helpers";
import { createTrip, fixturePaths, importFiles, savedTrip, spots } from "./import-helpers";

// Steps shared by both-camera-clock.spec.ts and one-camera-clock.spec.ts.

export const camera = "SONY ILCE-6000";

export const phone = "Google Pixel 8";

export const phoneFiles = ["c-0945", "c-1005", "c-1029", "c-1045", "d-1100", "d-1114", "d-1120", "d-1135"].map((f) => `clock-phone-${f}.jpg`);

export const sonyFiles = ["1011", "1014", "1017", "1020", "1023"].map((f) => `clock-sony-${f}.jpg`);

const temple = { id: "temple", lat: spots.C.lat, lng: spots.C.lng, name: "Longshan Temple", source: "search" };

const garden = { id: "garden", lat: spots.D.lat, lng: spots.D.lng, name: "Botanical Garden", source: "search" };

/** A trip with spot C and spot D named and nothing in it yet. */
export const clockTrip: EditTrip = { schemaVersion: 1, trip: { id: "taipei-clocks", name: "Taipei clocks", homeZone: "Asia/Taipei" }, places: [temple, garden], logs: [], photos: [] };

export const rowSentence = "Its photos sit about 1 hour before the phone's photos at the same places, so 5 of them are in Longshan Temple instead of Botanical Garden.";

export const warning = "At this amount its photos still don't line up with the phone's photos at the same places.";

export interface SavedPhoto {
  id: string;
  logId: string;
  contentHash: string;
  time: { instant: string; zone: string; zoneSource: string };
  timeSource: string;
  camera?: string;
  estimated?: string;
}

export interface SavedClockTrip {
  trip: { cameraClocks?: { camera: string; offsetMinutes: number }[] };
  places: { id: string; name?: string }[];
  logs: { id: string; placeId?: string; time: { instant: string } }[];
  photos: SavedPhoto[];
}

export const savedClocks = async (page: Page): Promise<SavedClockTrip> => (await savedTrip(page)).tripJson as unknown as SavedClockTrip;

export const cameraPhotos = (t: SavedClockTrip, name: string) => t.photos.filter((p) => p.camera === name).sort((a, b) => a.time.instant.localeCompare(b.time.instant));

/** "2026-10-03T03:11:00Z" for 11:11 on 3 October 2026 at +08:00. */
export const utc3 = (hhmm: string) => new Date(Date.parse(`2026-10-03T${hhmm}:00+08:00`)).toISOString().replace(".000Z", "Z");

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const closeSummary = (page: Page) => summary(page).getByRole("button", { name: "Close" }).click();

export const cameraGroup = (page: Page) => page.getByRole("heading", { name: /^Camera clock may be wrong( · \d+)?$/ }).locator("xpath=ancestor::*[.//li][1]");

export const cameraRow = (page: Page, name = camera) => cameraGroup(page).getByRole("listitem").filter({ hasText: name });

export const correctButton = (where: Locator) => where.getByRole("button", { name: /^Correct clock(…|\.\.\.)$/ });

export const rightButton = (where: Locator) => where.getByRole("button", { name: "Clock is right", exact: true });

export const correction = (page: Page) => page.getByRole("dialog", { name: "Correct a camera's clock", exact: true });

export const amount = (dialog: Locator) => dialog.getByLabel("Amount", { exact: true });

export const stepper = (dialog: Locator, name: "Fewer hours" | "More hours" | "Fewer minutes" | "More minutes") => dialog.getByRole("button", { name, exact: true });

export const direction = (dialog: Locator, name: "Behind" | "Ahead") => dialog.getByRole("radio", { name, exact: true }).or(dialog.getByRole("button", { name, exact: true }));

export const moveButton = (dialog: Locator) => dialog.getByRole("button", { name: /^Move \d+ photos?$/ });

/** Whether a radio or toggle button is the chosen one. */
export const isOn = (el: Locator) =>
  el.evaluate((e) => (e instanceof HTMLInputElement && e.checked) || e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-pressed") === "true");

export const clocksList = (page: Page) => page.getByRole("dialog", { name: "Camera clocks", exact: true });

export const cameraChoice = (page: Page, name: string) => clocksList(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });

export const tripMenuItem = (page: Page) => page.getByText(/^Camera clocks(…|\.\.\.)$/);

export async function openCameraClocks(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Trip menu" }).click();
  await tripMenuItem(page).click();
  await expect(clocksList(page)).toBeVisible();
}

/** Opens the trip with spots C and D named, imports `files` into it, and closes the summary unless told not to. */
export async function importClockFixtures(page: Page, files: string[], { close = true } = {}): Promise<void> {
  await openEditTrip(page, clockTrip);
  await importFiles(page, fixturePaths(files));
  if (close) await closeSummary(page);
}

/** Imports the phone's and the camera's photos, opens the to-do list and the camera's correction. */
export async function openCorrectionFromRow(page: Page): Promise<Locator> {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  await openTodo(page);
  await correctButton(cameraRow(page)).click();
  const dialog = correction(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** A trip of the camera's first three photos alone: no phone, so no reference clock and no suggestion. */
export async function cameraOnlyTrip(page: Page): Promise<void> {
  await createTrip(page);
  await importFiles(page, fixturePaths(sonyFiles.slice(0, 3)));
  await closeSummary(page);
}

// ---- Cases the coverage audit found untested.

/** Opens "Camera clocks…" unless choosing a camera left it open. */
export async function showCameraClocks(page: Page): Promise<void> {
  await expect(correction(page)).toHaveCount(0);
  if (!(await clocksList(page).isVisible())) await openCameraClocks(page);
}

/** Opens a camera's correction from "Camera clocks…". */
export async function openCorrectionFromList(page: Page, name: string): Promise<Locator> {
  await showCameraClocks(page);
  await cameraChoice(page, name).click();
  const dialog = correction(page);
  await expect(dialog).toBeVisible();
  return dialog;
}
