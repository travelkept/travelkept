import { expect, test } from "@playwright/test";
import { editTrip, openEditTrip, renameStep, renameTo, saved, shot } from "./edit-helpers";
import { pin } from "./map-helpers";
import { card, renameOnCard } from "./pin-rename-shared";

// Renaming a place from the map's pin card: spec/features/map.md, "Editing a place" ("Rename",
// saved at once; says how many logs; an empty name leaves the place unnamed; not in the read-only
// view or the demo, nor while the trip has work running); spec/features/sync.md, "Conflicts"
// (renaming a place changes the place, not the logs at it). The trip is edit-helpers.ts's editTrip.
test.use({ timezoneId: "Asia/Taipei" });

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
