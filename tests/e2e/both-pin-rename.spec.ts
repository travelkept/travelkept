import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { editTrip, openEditTrip, renameStep, renameTo, saved, shot, withLogs } from "./edit-helpers";
import { chooseImport, fixturePaths, holdReads, installReadGate, releaseReads } from "./import-helpers";
import { mapArea, pin } from "./map-helpers";

// Renaming a place from the map's pin card: spec/features/map.md, "Editing a place" ("Rename",
// saved at once; says how many logs; an empty name leaves the place unnamed; not in the read-only
// view or the demo, nor while the trip has work running); spec/features/sync.md, "Conflicts"
// (renaming a place changes the place, not the logs at it). The trip is edit-helpers.ts's editTrip.
test.use({ timezoneId: "Asia/Taipei" });

const card = logById;
const renameOnCard = (page: Page) => mapArea(page).getByRole("button", { name: "Rename", exact: true });

test("Rename on a pin's card renames the place on every log there, at once", async ({ page }) => {
  await openEditTrip(page);
  await pin(page, "Temple, 2 visits").click();
  await renameOnCard(page).click();
  await expect(renameStep(page)).toContainText("Renames it in 2 logs.");
  await shot(page, "pin-rename.png");
  await renameTo(page, "Longshan Temple");

  await expect(pin(page, "Longshan Temple, 2 visits")).toBeVisible();
  await expect(card(page, "morning")).toContainText("Longshan Temple");
  await expect(card(page, "note")).toContainText("Longshan Temple");
  await expect.poll(async () => (await saved(page)).places.find((p) => p.id === "temple")?.name).toBe("Longshan Temple");
  const trip = await saved(page);
  expect(trip.places.find((p) => p.id === "temple")).toEqual({ ...editTrip.places[0], name: "Longshan Temple" });
  // Only the place changed.
  expect(trip.logs).toEqual(editTrip.logs);
  expect(trip.photos).toEqual(editTrip.photos);

  await page.reload();
  await expect(card(page, "morning")).toContainText("Longshan Temple");
});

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
  // The current log's pin, which the map shows.
  const current = mapArea(page).locator('button[aria-current="location"]');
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
