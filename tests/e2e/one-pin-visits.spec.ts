import { expect, test } from "@playwright/test";
import { mapArea, marketSixTimes, openStoredTrip, pierTwice, pin } from "./map-helpers";
import { pier, pierPin, visits, firstPierVisit, markedCurrent, expectCurrent } from "./pin-visits-shared";

test.describe("the count on a pin", () => {
  test("shows the number of visits on a place visited twice, and says it in the pin's name", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await expect(pierPin(page)).toBeVisible();
    await expect(pierPin(page).getByText("2", { exact: true })).toBeVisible();
    await expect(pin(page, pier)).toHaveCount(0);
  });

  test("shows no count on a place visited once and keeps its plain name", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    for (const name of ["Fish Market", "Station"]) {
      await expect(pin(page, name)).toBeVisible();
      await expect(pin(page, name)).toHaveText("");
      expect(await pin(page, name).evaluate((el) => el.children.length), name).toBe(0);
    }
  });
});

test.describe("the card of a place visited more than once", () => {

  // "The card closes when ... another is selected": the other pin's own card shows instead.
  test("closes when another pin is selected, and that pin's card shows", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(2);

    await pin(page, "Station").click();

    await expect(visits(page, pier)).toHaveCount(0);
    await expect(mapArea(page).getByText(pier, { exact: true })).toHaveCount(0);
    await expect(mapArea(page).getByText("Station", { exact: true })).toBeVisible();
    await expect(mapArea(page).getByText(/^Day 2 · Thu 22 Oct/)).toBeVisible();
    await expect(pin(page, "Station")).toHaveAttribute("aria-current", "location");
  });

  test("closes when another pin is selected, and that pin's own list of visits shows", async ({ page }) => {
    await openStoredTrip(page, marketSixTimes);
    await pin(page, "Night Market, 6 visits").click();
    await expect(visits(page, "Night Market")).toHaveCount(6);

    await pin(page, "Hotel, 6 visits").click();

    await expect(visits(page, "Night Market")).toHaveCount(0);
    await expect(visits(page, "Hotel")).toHaveCount(6);
    await expect(visits(page, "Hotel").first()).toHaveText("Day 1 · Thu 22 Oct · 09:00");
  });

  // "Selecting the marker while one of its visits is already current keeps that visit current
  // rather than going back to the first."
  test("closes when the pin is selected again, keeping the chosen visit current", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(2);
    await visits(page, pier).nth(1).click();
    await expectCurrent(page, "pier-2");

    await pierPin(page).click();
    await expect(visits(page, pier)).toHaveCount(0);
    await page.waitForTimeout(1000);
    await expectCurrent(page, "pier-2");

    // Opened once more, it still marks the chosen visit.
    await pierPin(page).click();
    await expect(visits(page, pier).nth(1)).toHaveAttribute("aria-current", markedCurrent);
    await expectCurrent(page, "pier-2");
  });
});

// spec/features/map.md, "Map provider": the plain drawing has no marker's card, but the count is
// still on the marker.
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      // No WebGL of any version, as on a browser or device without it.
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("shows the count on the pin and no card when it is selected", async ({ page }) => {
    await openStoredTrip(page, pierTwice);
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    await expect(pierPin(page).getByText("2", { exact: true })).toBeVisible();

    await pierPin(page).click();
    await expect(pierPin(page)).toHaveAttribute("aria-current", "location");
    await expect(visits(page, pier)).toHaveCount(0);
    await expect(mapArea(page).getByText(firstPierVisit, { exact: true })).toHaveCount(0);
    await expect(mapArea(page).getByText("Day 1 · Thu 22 Oct", { exact: true })).toHaveCount(0);
  });
});
