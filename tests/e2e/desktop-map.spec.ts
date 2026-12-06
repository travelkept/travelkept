import { expect, test } from "@playwright/test";
import { logById, titleButton } from "./card-helpers";
import { apart, expectInView, kyotoDay, openStoredTrip, pin, settledCentre, zoomInAt } from "./map-helpers";

// spec/features/timeline.md, "Layout": on a desktop every log is a card shown in full beside the
// map, and clicking one makes it current. spec/features/map.md, "Map and timeline together": when
// the map's space changes (the window is resized), the current log's place stays in view.

test("keeps the current place in view when the window is resized", async ({ page }) => {
  await page.goto("/?demo");
  // Nara Park is current from the start, at the west edge of a map fitted to the whole trip, so a
  // map that only shrank from the left would hide it under the list.
  await expectInView(page, "Nara Park");

  await page.setViewportSize({ width: 1000, height: 800 });

  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Nara Park");
});

test("keeps a place selected on the map in view when its card is clicked", async ({ page }) => {
  await page.goto("/?demo");
  await pin(page, "Waimea Bay").click();
  await expectInView(page, "Waimea Bay");

  await titleButton(logById(page, "waimea"), "Waimea Bay").click();
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");

  await expectInView(page, "Waimea Bay");
});

// spec/features/map.md, "Map and timeline together": selecting a marker leaves the map where it
// is; on a desktop it makes that place's card current.
test("selecting a pin makes that place's card current without zooming the map", async ({ page }) => {
  await page.goto("/?demo");
  await titleButton(logById(page, "nara"), "Nara Park").click();
  await settledCentre(pin(page, "Waimea Bay"));
  const spread = await apart(page, "Waimea Bay", "Nara Park");

  await pin(page, "Waimea Bay").click();
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");
  await expect(logById(page, "nara")).not.toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(1500);
  await settledCentre(pin(page, "Waimea Bay"));

  expect((await apart(page, "Waimea Bay", "Nara Park")) / spread).toBeCloseTo(1, 2);
});

// "While the map still shows every place (nothing flown to, nothing moved by hand), it refits every
// place; otherwise it stays where it is."
test("refits every place when the window is resized while a log without a place is current", async ({ page }) => {
  await openStoredTrip(page, kyotoDay);
  for (const p of kyotoDay.places) await expectInView(page, p.name);

  await titleButton(logById(page, "note"), "Note").click();
  await expect(page.locator('[aria-current="location"]')).toHaveCount(0);
  await page.setViewportSize({ width: 1000, height: 700 });

  for (const p of kyotoDay.places) await expectInView(page, p.name);
});

test("keeps a zoom chosen by hand when the window widens while a log without a place is current", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await openStoredTrip(page, kyotoDay);
  await titleButton(logById(page, "note"), "Note").click();
  await expect(page.locator('[aria-current="location"]')).toHaveCount(0);
  await expectInView(page, "Garden");
  await zoomInAt(page, "Garden", 1);
  const flown = await apart(page, "Garden", "Temple");

  // A wider window widens the map, still with no place current.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(1000);
  await settledCentre(pin(page, "Garden"));

  // A refit to the whole day would draw the two places far closer together.
  expect((await apart(page, "Garden", "Temple")) / flown).toBeCloseTo(1, 2);
});
