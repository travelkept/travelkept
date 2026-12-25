import { expect, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { onPhone, openEdit, saveButton, type EditLog, type EditTrip } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";

// Steps shared by both-log-title.spec.ts and one-log-title.spec.ts.

export const titleField = (where: Locator) => where.getByLabel("Title", { exact: true });

export const card = logById;

// ---- The trip: two days in Shanghai, December 2026

const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });

const dec3 = "2026-12-03";

export const dec4 = "2026-12-04";

const stamp = "2026-12-05T01:00:00Z";

const metro = { id: "metro", lat: 31.2304, lng: 121.4737, source: "inferred" };

const lane = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };

export const laneName = "31.208, 121.464";

const bund = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };

let hashes = 0;

const photo = (id: string, logId: string, date: string, hhmm: string, where: { lat: number; lng: number }) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "7").padEnd(64, "d"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};

/**
 * Shanghai titles, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: ride, at an unnamed point (31.230, 121.474), 09:10 – 09:20, two photos;
 *   lane-1, at an unnamed lane (31.208, 121.464), 14:20 – 14:25, two photos; bund-1, The Bund,
 *   18:30, one photo;
 * - Day 2, Fri 4 Dec: lane-2, back at the lane, 15:00 – 15:05, two photos.
 * Two places to name (metro and lane); the to-do count is their six photos.
 */
export const shanghai: EditTrip = {
  schemaVersion: 1,
  trip: { id: "shanghai-titles", name: "Shanghai titles", homeZone: "Asia/Shanghai" },
  places: [metro, lane, bund],
  logs: [
    { id: "ride", time: at(dec3, "09:10"), createdAt: stamp, placeId: "metro" },
    { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
    { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
    { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
  ],
  photos: [
    photo("r1", "ride", dec3, "09:10", metro),
    photo("r2", "ride", dec3, "09:20", metro),
    photo("l1", "lane-1", dec3, "14:20", lane),
    photo("l2", "lane-1", dec3, "14:25", lane),
    photo("b1", "bund-1", dec3, "18:30", bund),
    photo("l3", "lane-2", dec4, "15:00", lane),
    photo("l4", "lane-2", dec4, "15:05", lane),
  ],
};

export type TitledLog = EditLog & { title?: string };

export async function openShanghai(page: Page, trip: EditTrip = shanghai): Promise<void> {
  await storeTrip(page, trip as unknown as StoredTripJson, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

export const savedTitle = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.logs as TitledLog[]).find((l) => l.id === id);

/**
 * Where a log's open edit form is: on a phone the sheet holding Save (its name follows the title
 * typed), on a desktop the log's card.
 */
export const formOf = (page: Page, logId: string): Locator =>
  onPhone() ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) }) : card(page, logId);

/** Opens a log's edit form from its card (on a phone, its sheet named `title`). */
export async function openForm(page: Page, logId: string, title: string): Promise<Locator> {
  await openEdit(page, logId, title);
  const form = formOf(page, logId);
  await expect(saveButton(form)).toBeVisible();
  return form;
}
