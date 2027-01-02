import { expect, type Page } from "@playwright/test";
import type { StoredTripJson } from "./card-helpers";
import { fixtureBytes } from "./import-helpers";
import { closeSettings, expectLookupIn, lookupChoice, lookupRow, setLookupIn, type LookupChoice, type Where } from "./settings-helpers";

// Steps shared by both-name-lookup-setting.spec.ts and one-name-lookup-setting.spec.ts: the row of
// Settings that turns off the place names the app looks up on its own (spec/features/timeline.md,
// "Looking up names automatically"; spec/features/trips.md, "Settings"; spec/features/photo-import.md,
// "Name places", "Looking up names", "When it looks", "One status line", "Look up again";
// spec/features/location-history.md, "The result"; spec/features/map.md, "What is sent").
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the Settings sheet ("Settings…" in the trip menu of a stored trip or in the list's ⋯ menu;
//   settings-helpers.ts) holds one row, a group named "Look up names automatically" with a visible
//   label of the same words and two buttons "On" and "Off"; the one in use has aria-pressed="true",
//   the other "false"; the group is described by "When off, the app doesn't look up place names by
//   itself, but it still does when you ask.". It comes after "Language" and, at phone size, "Card size".
//   A tap leaves the sheet open and never waits for work running. The demo's sheet has no such row;
// - a choice that could not be kept shows an alert "Couldn't keep this setting on this device:
//   names will be looked up automatically again next time the app opens." with "View details"
//   revealing the error; the choice still holds until the app is opened again;
// - while it is Off, an import's summary and a location history import's result say "Place names
//   weren't looked up: turned off in Settings."; a row of "Name places" without candidates
//   says "No suggested names", owed a lookup or not, and the group offers "Look up again" even
//   while places are owed a lookup; no status line shows unless the user's own "Look up again" is
//   running or has just ended: busy or not answering it says so with no countdown and no "Look
//   again now", offline "No network", each with "Look up again" again.
//
// Where the app keeps the choice (the plan's localStorage key "travelkept.nameLookup") is its own:
// these tests read it back only by reloading and by opening another trip.

export const rowLabel = "Look up names automatically";
export const offLine = "Place names weren't looked up: turned off in Settings.";
export const notKept = "Couldn't keep this setting on this device: names will be looked up automatically again next time the app opens.";

export type Choice = LookupChoice;

export { lookupChoice, lookupRow };

/** Closes the open Settings sheet with its Close button. */
export async function closeSheet(page: Page): Promise<void> {
  await closeSettings(page);
  await expect(lookupRow(page)).toHaveCount(0);
}

/** Opens Settings from the trip menu (or the list's), chooses On or Off, checks it is marked, and closes the sheet. */
export async function setLookup(page: Page, choice: Choice, where: Where = "trip"): Promise<void> {
  await setLookupIn(page, choice, where);
}

/** Opens Settings from the trip menu (or the list's), checks which choice it marks as in use, and closes it. */
export async function expectLookup(page: Page, choice: Choice, where: Where = "trip"): Promise<void> {
  await expectLookupIn(page, choice, where);
}

/**
 * Writes `tripJson` straight into the browser's file storage, as card-helpers' storeTrip does,
 * each photo's copy made from gps-and-zone.jpg, without opening it. The page must be at the app.
 */
export async function keepTrip(page: Page, tripJson: StoredTripJson): Promise<void> {
  const jpeg = fixtureBytes("gps-and-zone.jpg").toString("base64");
  const files = tripJson.photos.map((p) => {
    const local = new Date(Date.parse(p.time.instant) + 8 * 3600_000).toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
    return { name: `${local}_${p.contentHash.slice(0, 12)}.jpg`, jpeg };
  });
  await page.evaluate(
    async ({ id, text, files }) => {
      const trip = await (await navigator.storage.getDirectory()).getDirectoryHandle(id, { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(trip, "trip.json", new Blob([text]));
      const photos = await trip.getDirectoryHandle("photos", { create: true });
      for (const f of files) await write(photos, f.name, new Blob([Uint8Array.from(atob(f.jpeg), (c) => c.charCodeAt(0))]));
    },
    { id: tripJson.trip.id, text: JSON.stringify(tripJson), files },
  );
}

/** A trip with one named place and one log there, holding nothing to look up: where the row is set. */
export const settingsTrip: StoredTripJson = {
  schemaVersion: 1,
  trip: { id: "settings-trip", name: "Settings trip", homeZone: "Asia/Shanghai" },
  places: [{ id: "temple", lat: 31.2253, lng: 121.4425, name: "Jing'an Temple", source: "search" }],
  logs: [{ id: "temple-log", time: { instant: "2026-12-02T02:00:00Z", zone: "+08:00", zoneSource: "metadata" }, createdAt: "2026-12-05T01:00:00.000Z", placeId: "temple" }],
  photos: [{ id: "temple-photo", logId: "temple-log", contentHash: "9".repeat(12).padEnd(64, "c"), time: { instant: "2026-12-02T02:00:00Z", zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present", lat: 31.2253, lng: 121.4425 } }],
};

const backToTrips = (page: Page) => page.getByRole("button", { name: "Back to trips" }).or(page.getByRole("link", { name: "Back to trips" }));

/** Opens a trip from the trip list, in the same session. */
async function openFromList(page: Page, name: string): Promise<void> {
  await page.getByRole("listitem").filter({ hasText: name }).getByText(name, { exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

/** Goes back to the trip list and opens `name` from it, in the same session. */
export async function reopen(page: Page, name: string): Promise<void> {
  await backToTrips(page).click();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await openFromList(page, name);
}

/**
 * Keeps `trip` on the device beside the settings trip, turns looking up names automatically Off from
 * the list's Settings (timeline.md: "offered from the list"), and only then opens `trip` from the
 * trip list: so `trip` is never open while it is On.
 */
export async function openWhileOff(page: Page, trip: StoredTripJson): Promise<void> {
  await page.goto("/");
  await keepTrip(page, settingsTrip);
  await keepTrip(page, trip);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await setLookup(page, "Off", "list");
  await openFromList(page, trip.trip.name);
}

/**
 * Starts recording whether the import's progress ever says "Naming places…", since it may be
 * shown for too short a time for a test to look for it.
 */
export async function watchNaming(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen = { naming: false };
    Object.assign(window, { namingSeen: seen });
    const look = () => {
      if (document.body.innerText.includes("Naming places…")) seen.naming = true;
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
}

/** Whether "Naming places…" was shown since `watchNaming`. */
export const namingWasSeen = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as { namingSeen: { naming: boolean } }).namingSeen.naming);
