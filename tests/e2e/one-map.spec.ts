import { expect, test } from "@playwright/test";
import { kyotoDay, makeCurrent, mapArea, openStoredTrip, pin } from "./map-helpers";
import { demoPlaces } from "./map-shared";

// spec/features/map.md, "Overview"; "The current log's marker stands out: a thicker ring and a
// stronger halo in its day's color."
test("gives every place a round pin with its cover, ringed in its day's color, the current one standing out", async ({ page }) => {
  await page.goto("/?demo");
  for (const name of demoPlaces) await expect(pin(page, name)).toBeVisible();

  await expect(pin(page, "Nara Park")).toHaveCSS("background-image", /url\(/);
  await expect(pin(page, "Haneda Airport")).toHaveCSS("background-image", "none");
  await expect(pin(page, "Haneda Airport")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(pin(page, "Nara Park")).toHaveCSS("border-top-color", "rgb(37, 99, 235)"); // Day 1
  await expect(pin(page, "Waimea Bay")).toHaveCSS("border-top-color", "rgb(202, 138, 4)"); // Day 6

  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  await expect(page.locator('[aria-current="location"]')).toHaveCount(1);
  // Kasuga-taisha is on the same day, so the same color, and not current.
  await expect(pin(page, "Nara Park")).toHaveCSS("box-shadow", /rgba\(37, 99, 235, 0\.5\)/);
  await expect(pin(page, "Kasuga-taisha")).not.toHaveCSS("box-shadow", /37, 99, 235/);
  const ring = async (name: string) => parseFloat(await pin(page, name).evaluate((el) => getComputedStyle(el).borderTopWidth));
  expect(await ring("Nara Park")).toBeGreaterThan(await ring("Kasuga-taisha"));
});

// "On arriving, the place's marker pulses once."
test("pulses the marker once the map arrives at the current place", async ({ page }) => {
  await page.goto("/?demo");
  await makeCurrent(page, "uji");
  await expect.poll(() => pin(page, "Uji").evaluate((el) => getComputedStyle(el).animationName)).toBe("pin-pulse");
  expect(await pin(page, "Uji").evaluate((el) => getComputedStyle(el).animationIterationCount)).toBe("1");
  expect(await pin(page, "Kasuga-taisha").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});

// "Selecting a marker ... shows a small card above the marker: the day and date of that log and
// the place's name. The card closes when the marker is selected again, another is selected, or the
// map is tapped."
test.describe("the card a selected pin shows", () => {
  test("moves to another pin when it is selected", async ({ page }) => {
    // A day in Kyoto, its places a few kilometres apart: each a pin of its own to tap.
    await openStoredTrip(page, kyotoDay);
    const named = (name: string) => mapArea(page).getByText(name, { exact: true });
    await pin(page, "Temple").click();
    await expect(named("Temple")).toBeVisible();
    await expect(mapArea(page).getByText(/^Day \d+ · /)).toHaveCount(1);

    await pin(page, "Garden").click();
    await expect(named("Garden")).toBeVisible();
    await expect(named("Temple")).toHaveCount(0);
    await expect(mapArea(page).getByText(/^Day \d+ · /)).toHaveCount(1);
  });
});
