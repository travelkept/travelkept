import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { openEditTrip, savedLog, utc, type EditTrip } from "./edit-helpers";
import { importFiles, fixturePaths, sha256, spots } from "./import-helpers";

// A time the user set is kept when a later import adds photos (spec/features/timeline.md,
// "Editing a log"; spec/features/photo-import.md, "One log per visit": "A log's time follows its
// earliest photo; a time the user set is kept instead"). The trip holds one log at the fixtures'
// spot A with visit-a-second.jpg (10:10); importing gps-and-zone.jpg (10:00, at spot A) adds it
// to that log.
test.use({ timezoneId: "Asia/Taipei" });

function spotTrip(log: Partial<EditTrip["logs"][number]>): EditTrip {
  return {
    schemaVersion: 1,
    trip: { id: "spot-a", name: "Spot A", homeZone: "Asia/Taipei" },
    places: [{ id: "spot-a", lat: spots.A.lat, lng: spots.A.lng, name: "Spot A", source: "manual" }],
    logs: [{ id: "visit", time: { instant: utc("10:10"), zone: "+08:00", zoneSource: "metadata" }, createdAt: utc("10:10"), placeId: "spot-a", ...log }],
    photos: [
      {
        id: "second",
        logId: "visit",
        contentHash: sha256("visit-a-second.jpg"),
        time: { instant: utc("10:10"), zone: "+08:00", zoneSource: "metadata" },
        timeSource: "metadata",
        coords: { kind: "present", lat: spots.A.lat, lng: spots.A.lng },
      },
    ],
  };
}
const gpsAndZone = () => fixturePaths().filter((p) => p.endsWith("/gps-and-zone.jpg"));

test("keeps a time the user set when an import adds an earlier photo to the log", async ({ page }) => {
  await openEditTrip(page, spotTrip({ time: { instant: utc("10:05"), zone: "+08:00", zoneSource: "user" }, timeSetByUser: true }));
  await expect(logById(page, "visit")).toContainText("set by you");
  await importFiles(page, gpsAndZone());
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();

  await expect(page.locator("[data-log-id]")).toHaveCount(1);
  await expect(logById(page, "visit")).toContainText("10:05 – 10:10");
  await expect(logById(page, "visit")).toContainText("2 photos");
  await expect(logById(page, "visit")).toContainText("set by you");
  expect(await savedLog(page, "visit")).toMatchObject({ time: { instant: utc("10:05") }, timeSetByUser: true });
});

test("moves a log's time to an earlier photo an import adds when the user did not set it", async ({ page }) => {
  await openEditTrip(page, spotTrip({}));
  await importFiles(page, gpsAndZone());
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();

  await expect(page.locator("[data-log-id]")).toHaveCount(1);
  await expect(logById(page, "visit")).toContainText("10:00 – 10:10");
  await expect(logById(page, "visit")).not.toContainText("set by you");
});
