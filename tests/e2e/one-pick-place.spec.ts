import { expect, test } from "@playwright/test";
import { addButton, answerSearches, kiyomizu, openAddPlace, panel, placeField, preview, suggestion } from "./add-place-helpers";
import { bareMapPoint, centre, goOffline, pin } from "./map-helpers";
import { answerWhatIsAt, arashiyamaUdon, nameInput, pickButton, startPicking, tapAt, whatIsAtCalls } from "./pick-helpers";
import { openTrip, saved, addedPlace, expectUncovered, nearUdon } from "./pick-place-shared";

// Picking a place on the map: spec/features/map.md, "Adding a place on the map" (the map's menu,
// "Pick on the map", "What is there", where picking is offered) and "Moving the preview";
// "Map provider" ("What is sent"); spec/features/trips.md, "Menus"; spec/platform.md, "Working
// offline"; spec/concepts.md, "Place" (a picked place is hand-placed). The map is MapLibre drawing
// the plain base style the e2e mode selects, which counts as the drawn base map. Search and
// reverse geocoding are the fakes the e2e mode selects (add-place-helpers.ts and pick-helpers.ts
// say how they are reached); the recorded Photon answers are checked in
// src/providers/reverse-geocoder.test.ts, and the fallback that turns picking off in
// src/ui/map-drawing.test.ts.
//
// As in both-add-place.spec.ts, the device's clock is in Los Angeles and the trip in Japan; the
// clock stands still at 14:30 on 22 October 2026 in Japan (Day 1), and timers still run.
test.use({ timezoneId: "America/Los_Angeles" });

// ---- "Pick on the map", in the field step "whatever the search found".

test("offers Pick on the map in the field step, whatever the search found", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await expect(pickButton(page)).toBeVisible();

  await answerSearches(page, [kiyomizu]);
  await placeField(page).fill("清水寺");
  await expect(suggestion(page, "京都市")).toBeVisible();
  await expect(pickButton(page)).toBeVisible();

  await answerSearches(page, []);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/nothing found/i);
  await expect(pickButton(page)).toBeVisible();
});

// spec/platform.md, "Working offline": "a place added from ... a point picked on the map needs none
// beyond the base map it was picked on."
test("offline, picks the point on the map with the typed name", async ({ page, context }) => {
  await openTrip(page);
  await goOffline(page, context);
  await openAddPlace(page);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/network/i);

  await startPicking(page);
  await tapAt(page, await bareMapPoint(page));

  await expect(nameInput(page)).toHaveValue("Ozuru udon");
  await addButton(page).click();
  await expect(pin(page, "Ozuru udon")).toBeVisible();
  expect(await addedPlace(page)).toMatchObject({ name: "Ozuru udon", source: "manual" });
});

// "A tap on a marker picks that place, adding another visit to it, with no offer of a new place";
// "When the point uses a place the trip already has, what is there is not asked: that place's name is shown."
test("a tap on a marker while picking uses that place, with no offer of a new one", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon);
  await openAddPlace(page);
  await startPicking(page);

  // Tokyo Tower stands alone at both sizes; the Kyoto pins overlap on a phone.
  await expectUncovered(page, "Tokyo Tower");
  await tapAt(page, await centre(pin(page, "Tokyo Tower")));

  await expect(panel(page)).toContainText("Tokyo Tower");
  await expect(nameInput(page)).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Add as a new place" })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await whatIsAtCalls(page)).toEqual([]);
  await expect(panel(page)).not.toContainText("Near");
  await addButton(page).click();

  await expect.poll(async () => (await saved(page)).logs.length).toBe(5);
  const trip = await saved(page);
  expect(trip.places).toHaveLength(4);
  expect(trip.logs.filter((l) => l.placeId === "tower")).toHaveLength(2);
});

test("leaves a name read from the field as it is when what is near answers", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon, 500);
  await openAddPlace(page);
  await answerSearches(page, []);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/nothing found/i);
  await startPicking(page);

  await tapAt(page, await bareMapPoint(page));

  await expect(panel(page)).toContainText(nearUdon);
  await expect(nameInput(page)).toHaveValue("Ozuru udon");
});

// "Cancel or Escape stops picking and returns to the field as it was. Whatever was typed or pasted is kept."
test("Back after a point picked from the panel returns to the field with what was typed", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, []);
  await placeField(page).fill("Ozuru udon");
  await expect(panel(page)).toContainText(/nothing found/i);
  await startPicking(page);
  await tapAt(page, await bareMapPoint(page));
  await expect(nameInput(page)).toHaveValue("Ozuru udon");

  await panel(page).getByRole("button", { name: "Back" }).click();

  await expect(placeField(page)).toHaveValue("Ozuru udon");
  await expect(preview(page)).toHaveCount(0);
});
