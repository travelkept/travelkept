import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { editTrip, saved, type EditTrip } from "./edit-helpers";
import { menuItem, tripMenu } from "./merge-helpers";

// Steps shared by both-rename-trip.spec.ts and one-rename-trip.spec.ts.

export const oldName = editTrip.trip.name;

export const newName = "Taipei in autumn";

export const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

export const renameItem = (page: Page) => menuItem(page, "Rename trip");

export const dialog = (page: Page) => page.getByRole("dialog", { name: "Rename trip", exact: true });

export const nameField = (page: Page) => dialog(page).getByLabel("Name", { exact: true });

export const saveButton = (page: Page) => dialog(page).getByRole("button", { name: "Save", exact: true });

/** Opens "Rename trip" from the trip menu and gives its dialog. */
export async function openRename(page: Page): Promise<Locator> {
  await tripMenu(page).click();
  await renameItem(page).click();
  await expect(dialog(page)).toBeVisible();
  return dialog(page);
}

/** Nothing was saved: the trip on the device is the one written. */
export async function expectUnchanged(page: Page, trip: EditTrip = editTrip): Promise<void> {
  expect(await saved(page)).toEqual(trip);
}

// ---- On the trip list.

const at = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });

const emptyTrip = (id: string, name: string): StoredTripJson => ({ schemaVersion: 1, trip: { id, name, homeZone: "Europe/Lisbon" }, places: [], logs: [], photos: [] });

export const lisbon = emptyTrip("lisbon", "Lisbon");

export const porto = emptyTrip("porto", "Porto");

export const kyoto: StoredTripJson = {
  schemaVersion: 1,
  trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" },
  places: [],
  logs: [{ id: "gold", time: at("2026-10-20T03:00:00Z"), createdAt: "2026-10-20T03:00:00Z" }],
  photos: [],
};

export const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

export const rows = (page: Page) => page.getByRole("listitem");

export const row = (page: Page, name: string) => rows(page).filter({ hasText: name });

export const rowMenu = (page: Page, name: string) => page.getByRole("button", { name: `Menu for ${name}`, exact: true });

/** Writes the trips into the browser's file storage and opens the list. */
export async function seedList(page: Page, trips: StoredTripJson[]): Promise<void> {
  for (const trip of trips) await storeTrip(page, trip, {});
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
}

export async function openRowMenu(page: Page, name: string): Promise<void> {
  await rowMenu(page, name).click();
  await expect(rowMenu(page, name)).toHaveAttribute("aria-expanded", "true");
}

/** A trip's trip.json, parsed, read straight from the browser's file storage. */
export function storedJson(page: Page, id: string): Promise<unknown> {
  return page.evaluate(async (id) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(id);
    for (let attempt = 0; ; attempt++) {
      try {
        return JSON.parse(await (await (await dir.getFileHandle("trip.json")).getFile()).text()) as unknown;
      } catch (e) {
        if (attempt >= 20) throw e;
        await new Promise((r) => setTimeout(r, 25));
      }
    }
  }, id);
}
