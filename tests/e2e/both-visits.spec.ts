import { expect, test, type Locator } from "@playwright/test";
import { mainPhoto } from "./card-helpers";
import { createTrip, expectCardMeta, expectedLogs, fixtureBytes, importFiles, logCard, logOf, spots } from "./import-helpers";
import { isPhone, pin } from "./map-helpers";
import { summary, closeSummary, unnamed, pathsOf, cards, importAll } from "./visits-shared";
import { tripDates } from "./trip-header-helpers";

// One log per visit, as a user meets it: spec/features/photo-import.md, "Placing photos" ("Visits",
// "One log per visit", "No coordinates", "Photos that cannot be placed", "A photo whose time came
// from the file", "Later imports fill in") and "After import" ("Marks in the timeline");
// spec/features/timeline.md, "Layout"; spec/features/map.md, "Overview".
test.use({ timezoneId: "Asia/Taipei" });

test("shows each visit as one card with all its photos, its time running from the first photo to the last", async ({ page }) => {
  await importAll(page);

  const logs = expectedLogs();
  await expect(cards(page)).toHaveCount(logs.length);
  for (const log of logs) await expectCardMeta(logCard(page, log), log);
  // Spot A: four photos with coordinates and the one estimated between them.
  await expect(logCard(page, logOf("gps-and-zone.jpg"))).toContainText("10:00 – 10:40");
  await expect(logCard(page, logOf("gps-and-zone.jpg")).locator(".photo-count")).toHaveText("5 photos");
  await page.screenshot({ path: test.info().outputPath("visit-cards.png"), animations: "disabled" });
});

// "Marks in the timeline": estimated photos are marked on their thumbnails, and the one shown
// carries an "Estimated" tag that explains, when tapped, why it was placed there; on a phone in the
// opened log, on a desktop in the card itself. timeline.md, "Layout": the photo shown large has
// its own time beside its position.
test("shows a visit with every photo, marking the estimated one and explaining it on request", async ({ page }) => {
  await importAll(page);
  const card = logCard(page, logOf("no-gps.jpg"));
  let where: Locator = card;
  if (isPhone()) {
    await card.click();
    where = page.getByRole("dialog", { name: unnamed(spots.A) });
    await expect(where).toBeVisible();
  } else {
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  const thumbs = where.getByRole("button", { name: /^Show photo \d+, \d\d:\d\d/ });
  await expect(thumbs).toHaveCount(5);
  const estimated = where.getByRole("button", { name: /^Show photo \d+, \d\d:\d\d, estimated$/ });
  await expect(estimated).toHaveCount(1);
  await expect(estimated).toHaveAccessibleName(/^Show photo \d+, 10:20, estimated$/);
  for (const time of ["10:00", "10:10", "10:30", "10:40"]) {
    await expect(where.getByRole("button", { name: new RegExp(`^Show photo \\d+, ${time}$`) })).toHaveCount(1);
  }

  // It starts on the cover, placed from its own coordinates: no tag.
  await expect(where).toContainText(/10:00 · \d \/ 5/);
  await expect(where.getByRole("button", { name: "Estimated", exact: true })).toHaveCount(0);

  await estimated.click();
  await expect(where).toContainText(/10:20 · \d \/ 5/);
  if (!isPhone()) await expect(mainPhoto(card)).toHaveAccessibleName(/^Photo \d of 5, 10:20/);
  const tag = where.getByRole("button", { name: "Estimated", exact: true });
  await expect(tag).toBeVisible();
  const why = where.getByText(/^This photo had no location\./);
  await expect(why).toHaveCount(0);
  await tag.click();
  await expect(why).toBeVisible();
  // On a desktop the tag belongs to the card: explaining does not open the photo viewer.
  await expect(page.getByRole("dialog")).toHaveCount(isPhone() ? 1 : 0);
  await page.screenshot({ path: test.info().outputPath("visit-open-estimated.png"), animations: "disabled" });
  await tag.click();
  await expect(why).toHaveCount(0);

  // Another photo of the visit, placed from its own coordinates, carries no tag.
  await where.getByRole("button", { name: /^Show photo \d+, 10:30$/ }).click();
  await expect(where).toContainText(/10:30 · \d \/ 5/);
  await expect(where.getByRole("button", { name: "Estimated", exact: true })).toHaveCount(0);
});

// "One log per visit": two bursts a minute apart at one place, a little more than one step of a
// visit apart, are one visit's log even in one import. visit-a-burst.jpg is 56 m from
// gps-and-zone.jpg and outside the whole set (scripts/make-photo-fixtures.mjs).
test("shows two bursts a minute apart at one place, imported together, as one card", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, pathsOf("gps-and-zone.jpg", "visit-a-burst.jpg"));
  await expect(summary(page)).toHaveAccessibleName("2 photos imported");
  await closeSummary(page);

  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("10:00 – 10:01");
  await expect(cards(page).locator(".photo-count")).toHaveText("2 photos");
  await expect(pin(page, unnamed(spots.A))).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("visit-two-bursts.png"), animations: "disabled" });
});

// timeline.md, "Layout": an end on the next date is marked "+1", and the log stays in its first
// photo's day. A trip written straight into storage, as an import past midnight would leave it.
test("keeps a visit past midnight in its first photo's day, marking its end +1", async ({ page }) => {
  const photo = (id: string, hashChar: string, instant: string) => ({
    id,
    logId: "late",
    contentHash: hashChar.repeat(64),
    time: { instant, zone: "+08:00", zoneSource: "metadata" },
    timeSource: "metadata",
    coords: { kind: "present", lat: spots.A.lat, lng: spots.A.lng },
  });
  const tripJson = {
    schemaVersion: 1,
    trip: { id: "night", name: "Night market", homeZone: "Asia/Taipei" },
    places: [{ id: "market", lat: spots.A.lat, lng: spots.A.lng, name: "Night market", source: "inferred" }],
    logs: [{ id: "late", time: { instant: "2026-10-01T15:40:00Z", zone: "+08:00", zoneSource: "metadata" }, createdAt: "2026-10-01T15:40:00Z", placeId: "market" }],
    // 23:40 on 1 Oct and 00:20 on 2 Oct, at +08:00.
    photos: [photo("p1", "a", "2026-10-01T15:40:00Z"), photo("p2", "b", "2026-10-01T16:20:00Z")],
  };
  const jpeg = fixtureBytes("gps-and-zone.jpg").toString("base64");
  await page.goto("/");
  await page.evaluate(
    async ({ text, jpeg }) => {
      const trip = await (await navigator.storage.getDirectory()).getDirectoryHandle("night", { create: true });
      const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob) => {
        const stream = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await stream.write(data);
        await stream.close();
      };
      await write(trip, "trip.json", new Blob([text]));
      const photos = await trip.getDirectoryHandle("photos", { create: true });
      const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      await write(photos, "2026-10-01_23-40-00_aaaaaaaaaaaa.jpg", new Blob([bytes]));
      await write(photos, "2026-10-02_00-20-00_bbbbbbbbbbbb.jpg", new Blob([bytes]));
    },
    { text: JSON.stringify(tripJson), jpeg },
  );
  await page.goto("/?trip=night");

  const late = page.locator('[data-log-id="late"]');
  await expect(late).toContainText("23:40 – 00:20 +1");
  await expect(late.locator(".photo-count")).toHaveText("2 photos");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1"]);
  // One log reads as one, not "1 logs".
  await expect(tripDates(page)).toHaveText(/ · 1 log$/, { useInnerText: true });
  await page.screenshot({ path: test.info().outputPath("visit-past-midnight.png"), animations: "disabled" });
});
