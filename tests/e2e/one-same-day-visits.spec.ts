import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { openEditTrip, utc, type EditTrip } from "./edit-helpers";
import { spots } from "./import-helpers";

// Visits at one place on one day are one log, and a card's time range (December 2026, from a trip
// to Shanghai): spec/features/photo-import.md, "Placing photos", "One log per visit";
// spec/features/timeline.md, "Logs in the timeline" (a card's time) and "Layout".
test.use({ timezoneId: "Asia/Taipei" });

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
