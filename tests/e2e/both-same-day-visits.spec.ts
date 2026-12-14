import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { dateField, onPhone, openEdit, openEditTrip, save, savedLog, shot, surface, timeField, utc, type EditTrip } from "./edit-helpers";
import { createTrip, fixturePaths, importFiles, spots } from "./import-helpers";
import { pin } from "./map-helpers";

// Visits at one place on one day are one log, and a card's time range (December 2026, from a trip
// to Shanghai): spec/features/photo-import.md, "Placing photos", "One log per visit";
// spec/features/timeline.md, "Logs in the timeline" (a card's time) and "Layout".
test.use({ timezoneId: "Asia/Taipei" });

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const cards = (page: Page) => page.locator("[data-log-id]");
const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;

// large.jpg (16:00) and rotated.jpg (16:10) are one visit at spot B; large-rotated.jpg is there
// again at 17:00, 50 minutes later, more than a visit's gap, with nothing elsewhere photographed
// in between (scripts/make-photo-fixtures.mjs).
test("shows photos at one place on one day, an hour apart with nothing elsewhere between, as one card whose time is a range", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["large.jpg", "rotated.jpg", "large-rotated.jpg"]));
  await expect(summary(page)).toHaveAccessibleName("3 photos imported");
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("16:00 – 17:00");
  await expect(cards(page).locator(".photo-count")).toHaveText("3 photos");
  await expect(pin(page, unnamed(spots.B))).toHaveCount(1);
  await shot(page, "same-day-one-card.png");
});

// "Logs in the timeline": a photo whose time came from the file never stretches the range, and a
// time the user set is shown alone, "21:30 · set by you". The log's only photo had no capture
// time, so its time is the file's, 11:04 two days later, when it was copied.
const copiedLate: EditTrip = {
  schemaVersion: 1,
  trip: { id: "bar-night", name: "Bar night", homeZone: "Asia/Taipei" },
  places: [{ id: "bar", lat: spots.A.lat, lng: spots.A.lng, name: "Bar", source: "search" }],
  logs: [{ id: "bar", time: { instant: utc("11:04", "2026-10-03"), zone: "Asia/Taipei", zoneSource: "trip" }, createdAt: utc("11:05", "2026-10-03"), placeId: "bar", todo: ["time-from-file"] }],
  photos: [
    {
      id: "copied",
      logId: "bar",
      contentHash: "c".repeat(64),
      time: { instant: utc("11:04", "2026-10-03"), zone: "Asia/Taipei", zoneSource: "trip" },
      timeSource: "file",
      coords: { kind: "present", lat: spots.A.lat, lng: spots.A.lng },
    },
  ],
};

test("shows a time the user set alone on a log whose only photo has a later time from the file", async ({ page }) => {
  await openEditTrip(page, copiedLate);
  const form = await openEdit(page, "bar", "Bar");
  await dateField(form).fill("2026-10-01");
  await timeField(form).fill("21:30");
  await save(form);
  await expect.poll(async () => (await savedLog(page, "bar"))?.timeSetByUser).toBe(true);

  const meta = logById(page, "bar").locator(".card-meta");
  await expect(meta).toContainText("21:30");
  await expect(meta).toContainText("set by you");
  await expect(meta).not.toContainText("–");
  await expect(meta).not.toContainText("11:04");
  await expect(meta).not.toContainText("+2");
  // The sheet, or the desktop card, says the same: no range to the file's time.
  if (onPhone() && !(await surface(page, "bar", "Bar").isVisible())) await logById(page, "bar").click();
  const where = surface(page, "bar", "Bar");
  await expect(where).toContainText("set by you");
  await expect(where).not.toContainText(/21:30 – /);
  await expect(where).not.toContainText(/\+2\b/);
  if (onPhone()) await expect(where).toBeVisible();
  await shot(page, "set-time-alone.png");
});

// "Logs in the timeline": a photo whose time came from the file never stretches the range, even in
// a log whose time follows its photos. One was moved into this lunch log by hand.
const movedIn: EditTrip = {
  schemaVersion: 1,
  trip: { id: "lunch-day", name: "Lunch day", homeZone: "Asia/Taipei" },
  places: [{ id: "noodles", lat: spots.A.lat, lng: spots.A.lng, name: "Noodles", source: "search" }],
  logs: [{ id: "lunch", time: { instant: utc("10:00"), zone: "Asia/Taipei", zoneSource: "metadata" }, createdAt: utc("10:30"), placeId: "noodles", photosSetByUser: true }],
  photos: [
    { id: "bowl", logId: "lunch", contentHash: "a".repeat(64), time: { instant: utc("10:00"), zone: "Asia/Taipei", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present", lat: spots.A.lat, lng: spots.A.lng } },
    { id: "table", logId: "lunch", contentHash: "b".repeat(64), time: { instant: utc("10:20"), zone: "Asia/Taipei", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present", lat: spots.A.lat, lng: spots.A.lng } },
    { id: "copied", logId: "lunch", contentHash: "c".repeat(64), time: { instant: utc("11:04", "2026-10-03"), zone: "Asia/Taipei", zoneSource: "trip" }, timeSource: "file", coords: { kind: "absent" } },
  ],
};

test("runs a card's time to its last photo with a time from the photo, never to one from the file", async ({ page }) => {
  await openEditTrip(page, movedIn);
  const meta = logById(page, "lunch").locator(".card-meta");
  await expect(meta).toContainText("10:00 – 10:20");
  await expect(meta).not.toContainText("11:04");
  await expect(meta).not.toContainText("+2");
});
