import { expect, test } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { hash, tripJson, jpeg, storeKyoto, unreadRow } from "./stored-trip-shared";

test("shows a trip the app wrote to the device's file storage", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(
    async ({ jpeg, hash }) => {
      const { TripStore, deviceFolder } = (await import(["/src/storage", "index.ts"].join("/"))) as typeof import("../../src/storage");
      const store = new TripStore(deviceFolder(await navigator.storage.getDirectory()));
      const time = { instant: Date.UTC(2026, 9, 23, 1, 0), zone: { kind: "iana", name: "Asia/Tokyo" }, zoneSource: "metadata" } as const;
      const contents = {
        trip: { id: "osaka", name: "Osaka day trip", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
        places: [{ id: "dotonbori", tripId: "osaka", lat: 34.6687, lng: 135.5013, name: "Dotonbori", source: "search" }],
        logs: [{ id: "lunch", tripId: "osaka", time, createdAt: 0, placeId: "dotonbori" }],
        photos: [{ id: "p1", tripId: "osaka", logId: "lunch", contentHash: hash, time, timeSource: "metadata", coords: { kind: "absent" } }],
      } as unknown as Parameters<typeof store.save>[0]["contents"];
      await store.save({ contents, unknown: new Map() }, undefined);
      const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      await store.savePhoto(contents.photos[0] as Parameters<typeof store.savePhoto>[0], new Blob([bytes]));
    },
    { jpeg, hash },
  );
  await page.goto("/?trip=osaka");

  await expect(page.getByRole("heading", { name: "Osaka day trip" })).toBeVisible();
  await expect(page.locator('[data-log-id="lunch"]')).toContainText("Dotonbori");
  await expect.poll(() => shownImage(page.locator('[data-log-id="lunch"]'))).toMatch(/^blob:/);
  await page.screenshot({ path: test.info().outputPath("stored-trip.png"), animations: "disabled" });
});

test("shows a broken trip file as a row whose error names the field, not as no trips", async ({ page }) => {
  await storeKyoto(page, { ...tripJson, logs: [{ ...tripJson.logs[0], placeId: "nowhere" }] }, "/");

  const row = unreadRow(page);
  await expect(row).toBeVisible();
  await expect(page.getByRole("heading", { name: "New trip" })).toHaveCount(0);
  await row.getByRole("button", { name: "View details" }).click();
  await expect(page.getByText(/logs\[0\]\.placeId: no place "nowhere"/).first()).toBeVisible();
  await expect(page.getByText(/Browser:/).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("broken-trip.png"), animations: "disabled" });
});

test("refuses a trip saved by a newer app version, saying to update", async ({ page }) => {
  await storeKyoto(page, { ...tripJson, schemaVersion: 2 }, "/");

  await unreadRow(page).getByRole("button", { name: "View details" }).click();
  // Text people read has no semicolons: two short sentences.
  await expect(page.getByText(/was saved by a newer version of the app\. To open it, update the app/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("newer-version.png"), animations: "disabled" });
});

// spec/features/photo-import.md, "After import", and spec/trip-format.md, "Changing the format": a
// reason a newer app wrote on a log, or an estimate on a photo, shows as a plain "to do" or
// "estimated"; timeline.md, "Reviewing imported logs": a log written by hand is never marked.
test("shows marks a newer app wrote as plain ones, and never marks a log written by hand", async ({ page }) => {
  const time = (instant: string) => ({ instant, zone: "+09:00", zoneSource: "metadata" });
  await storeKyoto(page, {
    ...tripJson,
    photos: [{ ...tripJson.photos[0], estimated: "from-a-newer-app" }],
    logs: [
      tripJson.logs[0],
      { id: "later", time: time("2026-10-22T06:00:00Z"), createdAt: "2026-10-22T06:00:00Z", todo: ["choose-between-candidates"] },
      { id: "note", time: time("2026-10-22T08:00:00Z"), createdAt: "2026-10-22T08:00:00Z", description: "Tea at the station" },
    ],
  });

  await expect(page.locator('[data-log-id="gold"]')).toContainText("1 of 1 estimated");
  await expect(page.locator('[data-log-id="later"]')).toContainText("To do");
  await expect(page.locator('[data-log-id="note"]')).not.toContainText("To do");
  await expect(page.locator('[data-log-id="note"]')).not.toContainText(/estimated/i);

  // The newer app's to-do log has no photos; it still counts, so the list stays reachable.
  // The log with an unknown reason, and the photo with an unknown estimate, still marked.
  await page.getByRole("button", { name: "To do · 2" }).click();
  const group = page.getByRole("heading", { name: "To do · 1", exact: true }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem");
  await expect(group).toHaveCount(1);
  await expect(group).toContainText("15:00");
  await expect(group).toContainText("Day 1 · Thu 22 Oct");
  await expect(page.getByRole("heading", { name: /^No place/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("todo-unknown-reason.png"), animations: "disabled" });
});
