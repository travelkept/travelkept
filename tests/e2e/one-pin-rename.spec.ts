import { expect, test } from "@playwright/test";
import { openEditTrip, renameStep, renameTo, saved, withLogs } from "./edit-helpers";
import { chooseImport, fixturePaths, holdReads, installReadGate, releaseReads } from "./import-helpers";
import { makeCurrent, mapArea, pin } from "./map-helpers";
import { card, renameOnCard } from "./pin-rename-shared";

// Renaming a place from the map's pin card: spec/features/map.md, "Editing a place" ("Rename",
// saved at once; says how many logs; an empty name leaves the place unnamed; not in the read-only
// view or the demo, nor while the trip has work running); spec/features/sync.md, "Conflicts"
// (renaming a place changes the place, not the logs at it). The trip is edit-helpers.ts's editTrip.
test.use({ timezoneId: "Asia/Taipei" });

test("says 1 log for a place with one log", async ({ page }) => {
  await openEditTrip(page, withLogs({ filetime: { placeId: "temple" } }));
  await pin(page, "Garden").click();
  await renameOnCard(page).click();
  await expect(renameStep(page)).toContainText("Renames it in 1 log.");
});

test("an empty name leaves the place unnamed, shown by its coordinates", async ({ page }) => {
  await openEditTrip(page);
  await pin(page, "Garden, 2 visits").click();
  await renameOnCard(page).click();
  await renameTo(page, "");

  await expect(card(page, "lunch")).toContainText("25.067, 121.500");
  await expect(card(page, "filetime")).toContainText("25.067, 121.500");
  await expect.poll(async () => (await saved(page)).places.find((p) => p.id === "garden")).toEqual({ id: "garden", lat: 25.0667, lng: 121.5, source: "search" });
});

test("Rename is not on the pin card in the demo", async ({ page }) => {
  await page.goto("/?demo");
  // Waimea Bay's pin, made current: from the whole trip, Nara's pins lie under Tōdai-ji's marker,
  // which is drawn above place pins, while Hawaii's stand apart.
  await makeCurrent(page, "waimea");
  const current = mapArea(page).locator('button[aria-current="location"]');
  await expect(current).toHaveAttribute("aria-label", /^Waimea Bay/);
  const name = ((await current.getAttribute("aria-label")) ?? "").replace(/, \d+ visits$/, "");
  await current.click();
  await expect(mapArea(page).getByText(name, { exact: true })).toBeVisible();
  await expect(renameOnCard(page)).toHaveCount(0);
});

test("Rename waits while an import runs on the trip", async ({ page }) => {
  await installReadGate(page);
  await openEditTrip(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));
  await pin(page, "Temple, 2 visits").click();
  await expect(renameOnCard(page)).toBeDisabled();
  await releaseReads(page);
});
