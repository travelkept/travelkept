import { expect, test } from "@playwright/test";
import { preview } from "./add-place-helpers";
import { descriptionField, editTrip, formPlace, openEdit, openEditTrip, pickPoint, pickingBar, placeButton, save, saved, savedLog, todoHeading, useThisPlace, useThisPoint, type EditTrip } from "./edit-helpers";
import { bareMapPoint, mapArea, pin, settledCentre } from "./map-helpers";
import { coordinates, tapAt } from "./pick-helpers";
import { garden, expectPinAt, pickForForm, pickForRow, expectNothingSaved, tripName, openFromList } from "./pick-point-shared";

// Picking a point: spec/features/map.md, "Picking a point" (the tapped point shows as the red pin
// before it is used), with "Adding a place on the map" ("From the panel", "From the map") and
// "Moving the preview"; spec/features/timeline.md, "Editing a log" (Place, Move: "the pin showing
// the tapped point until 'Use this point'"); spec/features/photo-import.md, "Dealing with the to-do
// list" ("Give it a place": using the picked point saves). edit-helpers.ts says what the picking
// bar offers, by role and name.
//
// The form and the to-do list use edit-helpers.ts's editTrip, a day in Taipei; "Add a place" uses
// add-place-helpers.ts's Kyoto and Tokyo trip, as both-pick-place.spec.ts does.
test.use({ timezoneId: "Asia/Taipei" });

// "The bar's words are read out as they change."
test("the bar's point is in a polite live region, so it is read out", async ({ page }) => {
  await openEditTrip(page);
  await pickForForm(page);
  await tapAt(page, await bareMapPoint(page));

  const live = pickingBar(page).locator('[aria-live="polite"], [role="status"]').or(pickingBar(page).and(page.locator('[aria-live="polite"], [role="status"]')));
  await expect(live.filter({ hasText: coordinates }).first()).toBeVisible();
});

// "... or 'At the place at <coordinates>' for one with no name, with 'Use this place'."
test("a marker of a place with no name says At the place at its coordinates", async ({ page }) => {
  const unnamedGarden: EditTrip = {
    ...editTrip,
    places: editTrip.places.map((p) => (p.id === "garden" ? { id: p.id, lat: p.lat, lng: p.lng, source: p.source } : p)),
  };
  await openEditTrip(page, unnamedGarden);
  const form = await pickForForm(page);
  const gardenPin = mapArea(page).getByRole("button", { name: /^25\.06\d*, 121\.5/ });

  await tapAt(page, await settledCentre(gardenPin));

  await expect(pickingBar(page)).toContainText(new RegExp(`At the place at ${coordinates.source}`));
  await useThisPlace(page).click();
  await save(form);
  await expect.poll(async () => (await savedLog(page, "burst"))?.placeId).toBe("garden");
});

test("back after a tap stops picking, leaving no pin and the form as it was", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Kept through back");
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await tapAt(page, await bareMapPoint(page));
  await expect(useThisPoint(page)).toBeVisible();

  await page.goBack();

  await expect(pickingBar(page)).toHaveCount(0);
  await expect(preview(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Temple");
  await expect(descriptionField(form)).toHaveValue("Kept through back");
  await expect(page.getByRole("heading", { name: tripName, exact: true })).toBeVisible();
  await expectNothingSaved(page);
});

test("on the to-do list a marker tapped saves nothing until Use this place", async ({ page }) => {
  await openEditTrip(page);
  await pickForRow(page);
  const at = await settledCentre(pin(page, garden));

  await tapAt(page, at);

  await expectPinAt(page, at, "the red pin is on the garden");
  await expect(pickingBar(page)).toContainText("At Garden");
  await expectNothingSaved(page);
  await useThisPlace(page).click();

  await expect(todoHeading(page)).toBeVisible();
  await expect.poll(async () => (await savedLog(page, "late"))?.placeId).toBe("garden");
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
});
