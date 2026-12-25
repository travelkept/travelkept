import { expect, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { noPlace, onPhone, openTodo, todoHeading, utc } from "./edit-helpers";
import { mapArea, pin, untilStill } from "./map-helpers";
import { placeRows } from "./poi-helpers";

// Steps shared by both-todo-show-log.spec.ts and one-todo-show-log.spec.ts.

// ---- The trip: a day in Taipei, Thursday 1 October 2026, with a row in every group and a list
// long enough to scroll at both sizes.

const temple = { id: "temple", lat: 25.0333, lng: 121.5, name: "Temple", source: "search" };

export const garden = { id: "garden", lat: 25.0667, lng: 121.5, name: "Garden", source: "search" };

const harbour = { id: "harbour", lat: 25.13, lng: 121.74, name: "Harbour", source: "search" };

export const lane = { id: "lane", lat: 25.04, lng: 121.51, source: "inferred" };

export const laneName = "25.040, 121.510";

const at = (hhmm: string) => ({ instant: utc(hhmm), zone: "+08:00", zoneSource: "metadata" });

const present = (p: { lat: number; lng: number }) => ({ kind: "present", lat: p.lat, lng: p.lng });

const absent = { kind: "absent" };

let hashes = 0;

const photo = (id: string, logId: string, hhmm: string, coords: object, fields: object = {}) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "5").padEnd(64, "c"), time: at(hhmm), timeSource: "metadata", coords, ...fields };
};

const log = (id: string, hhmm: string, fields: object = {}) => ({ id, time: at(hhmm), createdAt: utc("07:00"), ...fields });

const noPlaceTimes = ["14:00", "14:10", "14:20", "14:30", "14:40", "14:50", "15:00", "15:10"];

/**
 * - first, Temple, 08:00: the trip's first log, one photo estimated ("Estimated place");
 * - lane-1 09:00 and lane-2 13:00 at an unnamed point ("Name places", two visits);
 * - noon, Garden, 12:00: nothing to do;
 * - np-1 … np-8, 14:00 – 15:10, no place ("No place");
 * - both, 16:00, no place and a time from the file: on the list for two reasons;
 * - newer, Garden, 17:00, a reason a newer app wrote (the plain "To do" group);
 * - dumplings-1 18:00 and dumplings-2 18:30, "Dumpling shop" to find ("Places to find");
 * - last, Harbour, 20:00, about 25 km north-east, a time from the file ("Time may be wrong"):
 *   the trip's last log.
 */
export const showTrip: StoredTripJson = {
  schemaVersion: 1,
  trip: { id: "taipei-show", name: "Taipei rows", homeZone: "Asia/Taipei" },
  places: [temple, garden, harbour, lane],
  logs: [
    log("first", "08:00", { placeId: "temple" }),
    log("lane-1", "09:00", { placeId: "lane" }),
    log("noon", "12:00", { placeId: "garden" }),
    log("lane-2", "13:00", { placeId: "lane" }),
    ...noPlaceTimes.map((t, i) => log(`np-${String(i + 1)}`, t, { todo: ["no-place"] })),
    log("both", "16:00", { todo: ["no-place", "time-from-file"] }),
    log("newer", "17:00", { placeId: "garden", todo: ["checked-by-a-newer-app"] }),
    log("dumplings-1", "18:00", { toFind: { name: "Dumpling shop" } }),
    log("dumplings-2", "18:30", { toFind: { name: "Dumpling shop" } }),
    log("last", "20:00", { placeId: "harbour", todo: ["time-from-file"] }),
  ],
  photos: [
    photo("f1", "first", "08:00", present(temple)),
    photo("f2", "first", "08:05", absent, { estimated: "neighbours" }),
    photo("a1", "lane-1", "09:00", present(lane)),
    photo("g1", "noon", "12:00", present(garden)),
    photo("a2", "lane-2", "13:00", present(lane)),
    ...noPlaceTimes.map((t, i) => photo(`n${String(i + 1)}`, `np-${String(i + 1)}`, t, absent)),
    photo("b1", "both", "16:00", absent, { timeSource: "file" }),
    photo("w1", "newer", "17:00", present(garden)),
    photo("d1", "dumplings-1", "18:00", absent),
    photo("h1", "last", "20:00", present(harbour), { timeSource: "file" }),
  ],
};

export const tripHeading = (page: Page, trip: StoredTripJson = showTrip) => page.getByRole("heading", { name: trip.trip.name, exact: true });

export const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

export const sheet = (page: Page) => page.locator(".sheet");

const copiesOf = (trip: StoredTripJson) => Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"]));

export async function openShowTrip(page: Page, trip: StoredTripJson = showTrip): Promise<void> {
  await storeTrip(page, trip, copiesOf(trip));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
export async function openFromList(page: Page, trip: StoredTripJson = showTrip): Promise<void> {
  await openShowTrip(page, trip);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: trip.trip.name }).getByText(trip.trip.name, { exact: true }).click();
  await expect(tripHeading(page, trip)).toBeVisible();
}

// ---- The list and its rows

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The button over a row's words: "Show Temple on the map", "Show Note in the trip". */
export const showButton = (row: Locator) => row.getByRole("button", { name: /^Show .+ (on the map|in the trip)$/ });

/** The row is on the list, then the button over its words. */
export async function wordsOf(row: Locator): Promise<Locator> {
  await expect(row, "the row is on the list").toHaveCount(1);
  return showButton(row);
}

export const groupOf = (page: Page, heading: RegExp) => page.getByRole("heading", { name: heading }).locator("xpath=ancestor::*[.//li][1]");

const plainTodo = (page: Page) => groupOf(page, /^To do · \d+$/);

export const rowIn = (group: Locator, text: string) => group.getByRole("listitem").filter({ hasText: text });

export const noPlaceRow = (page: Page, hhmm: string) => rowIn(noPlace(page), hhmm);

export const newerRow = (page: Page) => rowIn(plainTodo(page), "17:00");

export const laneRow = (page: Page) => placeRows(page).filter({ hasText: laneName });

export const anyViewer = (page: Page) => page.getByRole("dialog").and(page.locator(".viewer"));

/** The list is showing, with nothing open in front of it. */
export async function expectList(page: Page): Promise<void> {
  await expect(todoHeading(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await expect(anyViewer(page)).toHaveCount(0);
}

// ---- The log shown

export const pinNamed = (page: Page, name: string | RegExp) => (typeof name === "string" ? pin(page, name) : mapArea(page).getByRole("button", { name }));

/** Whether the card is current as a phone shows it: the middle card of the row, or at its end as near as it gets. */
async function offMiddle(page: Page, card: Locator): Promise<number> {
  const row = page.getByRole("region", { name: "Logs by day" });
  const [c, r] = [await card.boundingBox(), await row.boundingBox()];
  if (!c || !r) return Infinity;
  const offCentre = Math.abs(c.x + c.width / 2 - (r.x + r.width / 2));
  const end = await row.evaluate((el) => el.scrollLeft <= 1 || el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  return end && c.x >= r.x && c.x + c.width <= r.x + r.width ? 0 : offCentre / c.width;
}

/**
 * The list has closed and the log is current as a card chosen in the timeline would be
 * (spec/features/timeline.md, "Following the map"): its pin holds the halo (none for a log with
 * no point), its card is in view, on a desktop marked current, on a phone the middle card of the
 * row as far as it scrolls, with focus on it, and no sheet open. It still holds once the row has
 * stopped scrolling.
 */
export async function expectShown(page: Page, logId: string, pinName: string | RegExp | null): Promise<void> {
  const card = logById(page, logId);
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(card).toBeInViewport();
  for (let pass = 0; pass < 2; pass++) {
    if (pinName === null) await expect(page.locator('[aria-current="location"]')).toHaveCount(0);
    else await expect(pinNamed(page, pinName)).toHaveAttribute("aria-current", "location");
    if (onPhone()) await expect.poll(() => offMiddle(page, card), { message: `${logId}'s card is the middle one` }).toBeLessThan(0.5);
    else await expect(card).toHaveAttribute("aria-current", "true");
    // Once the row's smooth scroll has ended, and long enough after for any late scroll event.
    if (pass === 0) await untilStill(page, 1000);
  }
  await expect(sheet(page)).toHaveCount(0);
  await expect.poll(() => card.evaluate((el) => el.contains(document.activeElement)), { message: "focus is on the log's card" }).toBe(true);
}

// ---- More of the list's step (timeline.md, "Layout")

/** The list, shown from a row's words: "newer", the plain To do row, its log shown. */
export async function showNewer(page: Page): Promise<void> {
  await openTodo(page);
  await (await wordsOf(newerRow(page))).click();
  await expectShown(page, "newer", "Garden, 2 visits");
}
