import { expect, test } from "@playwright/test";
import { apart, expectInView, kyotoDay, openStoredTrip, pin, settledCentre } from "./map-helpers";

// spec/features/timeline.md, "Layout": opening a log narrows the list and shows the log beside it;
// the map moves over and keeps the log's place in view. spec/features/map.md, "Map and timeline
// together": when the map's space changes, the current log's place stays in view.

test("keeps the current place in view when opening its log narrows the map", async ({ page }) => {
  await page.goto("/?demo");
  // Nara Park is current from the start, at the west edge of a map fitted to the whole trip, so a
  // map that only shrank from the left would hide it under the opened log.
  await expectInView(page, "Nara Park");

  await page.locator('[data-log-id="nara"]').click();
  await expect(page.getByRole("dialog", { name: "Nara Park" })).toBeVisible();

  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Nara Park");
  await page.screenshot({ path: test.info().outputPath("map-open-log.png"), animations: "disabled" });
});

test("keeps a place selected on the map in view when its log is opened", async ({ page }) => {
  await page.goto("/?demo");
  await pin(page, "Waimea Bay").click();
  await expectInView(page, "Waimea Bay");

  await page.locator('[data-log-id="waimea"]').click();
  await expect(page.getByRole("dialog", { name: "Waimea Bay" })).toBeVisible();

  await expectInView(page, "Waimea Bay");
});

// spec/features/map.md, "Map and timeline together": selecting a marker leaves the map where it
// is, also when it moves the open log to that place.
test("selecting a pin with a log open opens that place's log without zooming the map", async ({ page }) => {
  await page.goto("/?demo");
  await page.locator('[data-log-id="nara"]').click();
  await expect(page.getByRole("dialog", { name: "Nara Park" })).toBeVisible();
  await settledCentre(pin(page, "Waimea Bay"));
  const spread = await apart(page, "Waimea Bay", "Nara Park");

  await pin(page, "Waimea Bay").click();
  await expect(page.getByRole("dialog", { name: "Waimea Bay" })).toBeVisible();
  await page.waitForTimeout(1500);
  await settledCentre(pin(page, "Waimea Bay"));

  expect((await apart(page, "Waimea Bay", "Nara Park")) / spread).toBeCloseTo(1, 2);
});

// "While the map still shows every place (nothing flown to, nothing moved by hand), it refits every
// place; otherwise it stays where it is."
test("refits every place when opening a log without a place narrows a map that shows them all", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  for (const p of kyotoDay.places) await expectInView(page, p.name);

  await page.locator('[data-log-id="note"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();

  for (const p of kyotoDay.places) await expectInView(page, p.name);
});

test("keeps the zoom it flew to when the map widens while a log without a place is current", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  // Opening a log from the list flies the map to its place.
  await page.locator('[data-log-id="garden"]').click();
  await expect(pin(page, "Garden")).toHaveAttribute("aria-current", "location");
  await settledCentre(pin(page, "Garden"));
  const flown = await apart(page, "Garden", "Temple");

  // The note has no place; closing it widens the map with no place current.
  await page.locator('[data-log-id="note"]').click();
  await expect(page.locator('[aria-current="location"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(1000);
  await settledCentre(pin(page, "Garden"));

  // A refit to the whole day would draw the two places far closer together.
  expect((await apart(page, "Garden", "Temple")) / flown).toBeCloseTo(1, 2);
});
