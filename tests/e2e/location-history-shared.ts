import { expect, type Locator, type Page } from "@playwright/test";
import { utc } from "./edit-helpers";
import { spots } from "./import-helpers";

// Steps shared by both-location-history.spec.ts and one-location-history.spec.ts.

// ---- Made-up places and times ----

/** Where the history says the user was during the 15:00 burst: between spots A and B, far from both. */
export const spotE = { lat: 25.05, lng: 121.52 };

/** Where the history says the user stayed at 20:00, when gps-zeroed.jpg was taken. */
export const spotF = { lat: 25.08, lng: 121.54 };

/** A point the history holds that places no photo; it must not end up in the trip. */
export const unusedPoint = { lat: 25.0123, lng: 121.4567 };

/** "2026-10-01T07:00:00Z" for 15:00 on 1 October 2026 at +08:00. */
export const iso = (hhmm: string, date = "2026-10-01") => utc(hhmm, date);

interface TrackPoint {
  at: string;
  spot: { lat: number; lng: number };
  date?: string;
}

/** A GPX 1.1 track of `points`, times in UTC. */
export function gpx(points: TrackPoint[]): string {
  const pts = points.map((p) => `      <trkpt lat="${String(p.spot.lat)}" lon="${String(p.spot.lng)}"><time>${iso(p.at, p.date)}</time></trkpt>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Taipei day</name><trkseg>
${pts}
  </trkseg></trk>
</gpx>
`;
}

/**
 * The GPX of the main flow: the unused point at noon, then moving through spot E around the
 * 15:00 burst, then spot B at 16:30, and nothing after, so the 20:00 photo has positions on one
 * side only and stays without a place.
 */
const taipeiTrack = gpx([
  { at: "12:00", spot: unusedPoint },
  { at: "14:50", spot: spotE },
  { at: "15:10", spot: spotE },
  { at: "16:30", spot: spots.B },
]);

// ---- The screens ----

export const importSummary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const result = (page: Page) => page.getByRole("dialog", { name: "Location history", exact: true });

export const historyButton = (where: Locator | Page) => where.getByRole("button", { name: "Import location history", exact: true });

export const menuItem = (page: Page) => page.getByText(/^Import location history(…|\.\.\.)$/);

export const openTripMenu = (page: Page) => page.getByRole("button", { name: "Trip menu" }).click();

export const openListButton = (dialog: Locator) => dialog.getByRole("button", { name: /^Open to-do list \(\d+\)$/ });

export interface FileToChoose {
  name: string;
  text: string;
}

export const gpxFile = (text = taipeiTrack): FileToChoose => ({ name: "taipei-day.gpx", text });

/**
 * Clicks `opener`, which should open the device's file picker, checks the picker shows every
 * file and takes one, and chooses `file` in it.
 */
export async function chooseHistory(page: Page, opener: () => Promise<void>, file: FileToChoose): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await opener();
  const picker = await chooser;
  // "The picker shows every file, since a phone's picker hides GPX files when asked for them by type."
  expect(await picker.element().getAttribute("accept"), "the picker asks for no type").toBeNull();
  expect(picker.isMultiple()).toBe(false);
  await picker.setFiles({ name: file.name, mimeType: file.name.endsWith(".gpx") ? "application/gpx+xml" : "application/json", buffer: Buffer.from(file.text) });
}

/** Imports `file` from the trip menu and waits for what it ends with. */
export async function importFromMenu(page: Page, file: FileToChoose): Promise<void> {
  await chooseHistory(
    page,
    async () => {
      await openTripMenu(page);
      await menuItem(page).click();
    },
    file,
  );
}

export interface FakePointsOfInterest {
  calls: { points: { lat: number; lng: number }[]; options: { names?: string } }[];
  answer(candidates: { name: string; tag: string; distanceMeters: number; providerId: string }[], afterMs?: number): void;
  fail(error: Error | undefined): void;
}

export type FakeWindow = Window & { pointsOfInterest?: FakePointsOfInterest };
