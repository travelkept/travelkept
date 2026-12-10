// Shared steps for adding a place (spec/features/map.md, "Adding a place"): open the panel from the
// add menu, type or paste into its one field, pick a suggestion, and tell the fake search what to
// answer and what it was asked. Everything else is read from the screen or the saved trip.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the add menu ("Add to this trip") has a button "Add a place";
// - it opens a dialog named "Add a place" with one field labelled "Name, link or coordinates". The
//   field keeps the line breaks of pasted text (what Amap shares is several lines), so it is a
//   text area or reads the pasted text itself: pasting into a plain text input joins the lines;
// - each suggestion is an option, showing the result's name and its line;
// - the confirm step has "Name" (a new place only), "Date" and "Time" inputs, the zone beside
//   them, and the buttons "Add" (or "Add anyway"), "Cancel" and, for a place matched by distance
//   only, "Add as a new place";
// - the preview marker on the map is an image named "Place being added".
//
// In the development server's e2e mode (src/main.tsx), the composition root uses
// `fakePlaceSearch()` from src/providers instead of Photon, as it does `plainMap()`, and puts it on
// `window.placeSearch` so these steps can tell it what to answer and read what it was asked.
import { expect, type Page } from "@playwright/test";
import { addControl, emptyAddPlace } from "./import-helpers";
import { mapArea, type StoredTrip } from "./map-helpers";

export interface FakeResult {
  id: string;
  name: string;
  line: string;
  lat: number;
  lng: number;
}

export interface SearchCall {
  text: string;
  options: { bias?: { lat: number; lng: number }; language: string };
}

interface FakePlaceSearch {
  calls: SearchCall[];
  answer(results: FakeResult[]): void;
  answerFor(text: string, results: FakeResult[], afterMs: number): void;
  fail(error: Error | undefined): void;
}

type FakeWindow = Window & { placeSearch?: FakePlaceSearch };
/** Said when the page has no fake search, naming where it should come from. */
const missing = "No fake search on window.placeSearch: src/main.tsx puts fakePlaceSearch() there in e2e mode";

/** Tells the fake search what every later search finds. */
export const answerSearches = (page: Page, results: FakeResult[]) =>
  page.evaluate(({ results, missing }) => {
    const fake = (window as FakeWindow).placeSearch;
    if (!fake) throw new Error(missing);
    fake.answer(results);
  }, { results, missing });

/** Tells the fake search what searches for exactly `text` find, answered `afterMs` later. */
export const answerSearchFor = (page: Page, text: string, results: FakeResult[], afterMs: number) =>
  page.evaluate(({ text, results, afterMs, missing }) => {
    const fake = (window as FakeWindow).placeSearch;
    if (!fake) throw new Error(missing);
    fake.answerFor(text, results, afterMs);
  }, { text, results, afterMs, missing });

/** Makes every later search fail with an error saying `message`, as a service that is down would. */
export const failSearches = (page: Page, message: string) =>
  page.evaluate(({ message, missing }) => {
    const fake = (window as FakeWindow).placeSearch;
    if (!fake) throw new Error(missing);
    fake.fail(new Error(message));
  }, { message, missing });

/** Every search the fake was asked for, in order. */
export const searchCalls = (page: Page): Promise<SearchCall[]> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).placeSearch;
    if (!fake) throw new Error(missing);
    return JSON.parse(JSON.stringify(fake.calls)) as SearchCall[];
  }, missing);

export const panel = (page: Page) => page.getByRole("dialog", { name: "Add a place" });
export const placeField = (page: Page) => panel(page).getByLabel("Name, link or coordinates");
/** A suggestion, told apart from others of the same name by its line. */
export const suggestion = (page: Page, line: string) => panel(page).getByRole("option").filter({ hasText: line });
export const preview = (page: Page) => mapArea(page).getByRole("img", { name: "Place being added" });
export const addButton = (page: Page) => panel(page).getByRole("button", { name: "Add", exact: true });

/**
 * Opens "Add a place" from the add menu, or from the empty trip's "Add a place by hand"
 * (spec/features/timeline.md, "Adding to a trip").
 */
export async function openAddPlace(page: Page): Promise<void> {
  const add = addControl(page);
  await expect(add.or(emptyAddPlace(page)).filter({ visible: true }).first(), "the trip offers adding a place").toBeVisible();
  if (await emptyAddPlace(page).isVisible()) {
    await emptyAddPlace(page).click();
  } else {
    await add.click();
    const item = page.getByRole("button", { name: "Add a place" });
    await expect(item, "the add menu offers Add a place").toBeVisible();
    await item.click();
  }
  await expect(panel(page)).toBeVisible();
}

/** Pastes `text` into the field from the clipboard, as a user would, replacing what it held. */
export async function pasteIntoField(page: Page, text: string): Promise<void> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await placeField(page).fill("");
  await placeField(page).focus();
  await page.keyboard.press("ControlOrMeta+V");
}

/** Types `text` into the field and picks the suggestion whose line is `line`. */
export async function searchAndPick(page: Page, text: string, line: string): Promise<void> {
  await placeField(page).fill(text);
  await suggestion(page, line).click();
}

// ---- The trip the specs start from: two days, in Kyoto and then in Tokyo, at +09:00.

export type StoredPlace = StoredTrip["places"][number] & { providerId?: string };
export type Stored = Omit<StoredTrip, "places"> & { places: StoredPlace[] };

const storedLog = (id: string, instant: string, placeId: string) => ({
  id,
  time: { instant, zone: "+09:00", zoneSource: "metadata" },
  createdAt: instant,
  placeId,
});

/** Day 1, 22 October 2026: Temple 09:00, Garden 10:00, Shrine 12:00. Day 2, 23 October: Tokyo Tower 10:00. */
export const kyotoAndTokyo: Stored = {
  trip: { id: "kansai", name: "Kyoto and Tokyo", homeZone: "Asia/Tokyo" },
  places: [
    { id: "temple", lat: 35.0, lng: 135.7, name: "Temple", source: "manual" },
    { id: "garden", lat: 35.1, lng: 135.8, name: "Garden", source: "manual" },
    { id: "shrine", lat: 35.05, lng: 135.9, name: "Shrine", source: "manual" },
    { id: "tower", lat: 35.6586, lng: 139.7454, name: "Tokyo Tower", source: "manual" },
  ],
  logs: [
    storedLog("temple", "2026-10-22T00:00:00Z", "temple"),
    storedLog("garden", "2026-10-22T01:00:00Z", "garden"),
    storedLog("shrine", "2026-10-22T03:00:00Z", "shrine"),
    storedLog("tower", "2026-10-23T01:00:00Z", "tower"),
  ],
};

/** The trip with one more place, and a log there at 11:00 on Day 1. */
export function withPlace(place: StoredPlace): Stored {
  return {
    ...kyotoAndTokyo,
    places: [...kyotoAndTokyo.places, place],
    logs: [...kyotoAndTokyo.logs, storedLog(place.id, "2026-10-22T02:00:00Z", place.id)],
  };
}

/** Photon's 清水寺 in Kyoto, and another of the same name in Osaka. */
export const kiyomizu: FakeResult = { id: "osm:W336641107", name: "清水寺", line: "音羽道, 京都市, 日本", lat: 34.994303, lng: 135.7844389 };
export const osakaKiyomizu: FakeResult = { id: "osm:W741754884", name: "清水寺", line: "清水坂筋線, 大阪市, 日本", lat: 34.655433, lng: 135.5115461 };

/**
 * Holds every write of a file until released, as a slow disk would. It stands in for the browser's
 * file storage, not for any of the app's code.
 */
export async function installWriteGate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let held = false;
    let waiters: (() => void)[] = [];
    Object.assign(window, {
      holdWrites: () => {
        held = true;
      },
      releaseWrites: () => {
        held = false;
        for (const resolve of waiters) resolve();
        waiters = [];
      },
    });
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      const wait = held ? new Promise<void>((resolve) => waiters.push(resolve)) : Promise.resolve();
      return wait.then(() => create.call(this, options));
    };
  });
}

export const holdWrites = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { holdWrites: () => void }).holdWrites();
  });
export const releaseWrites = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { releaseWrites: () => void }).releaseWrites();
  });
