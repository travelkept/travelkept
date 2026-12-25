import { expect, test } from "@playwright/test";
import { storeTrip } from "./card-helpers";
import { pinCard } from "./map-helpers";
import { barCancel, chooseTwoOrMore, mergeButton, reason } from "./merge-helpers";
import { barLine, drawAround, drawButton, expectDrawing, expectFirstInView, expectRinged, expectTicked, inBetweenTag, keptLoop, lassoTrip, loopOnDay, openLassoTrip, placePin, places, site, siteRun, startChoosing, startDrawing, tapCard } from "./lasso-helpers";

// Drawing around places while choosing logs (spec/features/timeline.md, "Choosing logs",
// "Drawing around places": "Draw", "While drawing", "Letting go", "What the loop catches", "The
// logs between", "After a loop catches logs", "A loop that catches one log", "A loop that catches
// nothing"; "Following the map", the loop's bullet; spec/features/map.md, "Map and timeline
// together", its first paragraph and the pin card closing for drawing). The trip is
// lasso-helpers.ts's: three days in Beijing, Day 2 at the Forbidden City with a lunch away to the
// east and a tea break without a place between the site's logs, and a hotel with a log every day.
// What the screens offer is in lasso-helpers.ts. Ticking by hand after a loop, Clear, the bar's
// lines, the back button and groups are in both-lasso-run.spec.ts; what only a desktop or a phone
// does in desktop-lasso.spec.ts and phone-lasso.spec.ts; the rules in src/domain/lasso.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- "Draw"

test("offers Draw on the map only while choosing logs, not pressed", async ({ page }) => {
  await openLassoTrip(page);
  await expect(drawButton(page)).toHaveCount(0);
  await startChoosing(page);
  await expect(drawButton(page)).toBeVisible();
  await expectDrawing(page, false);
  await barCancel(page).click();
  await expect(drawButton(page)).toHaveCount(0);
});

// "It is not offered on the plain drawing shown without WebGL."
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("does not offer Draw on the plain drawing", async ({ page }) => {
    const trip = lassoTrip();
    await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    await startChoosing(page);
    await expect(mergeButton(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Draw", exact: true })).toHaveCount(0);
  });
});

// "Pressing it starts drawing and closes an open pin's card" (map.md: "anything else that opens
// over the trip (choosing logs, drawing around places, ...) closes it as it opens").
test("pressing Draw closes an open pin's card", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await placePin(page, places.snacks).click();
  await expect(pinCard(page, places.snacks)).toBeVisible();
  await drawButton(page).click();
  await expectDrawing(page, true);
  await expect(pinCard(page, places.snacks)).toHaveCount(0);
});

// "Logs of other days at the same places, such as the hotel, are not caught."
test("a loop takes in the hotel's log of the day being viewed, not those of other days", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, [places.hotel, ...site]);
  await expectTicked(page, ["h2", ...siteRun]);
  await expect(barLine(page, "7 logs · +2 in between")).toBeVisible();
  await expect(inBetweenTag(page, "h2")).toHaveCount(0);
  await expectRinged(page, [places.hotel, ...site]);
  await expectFirstInView(page, "h2", 2);
});

// "The day being viewed is taken when the finger or the mouse goes down: on a phone the day of the
// card that was in the middle of the row when drawing started, and on a desktop the day of the
// heading at the top of the list."
test("a loop catches only the logs of the day being viewed", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  // Day 1 in view: of everything inside, only the hotel's evening of Day 1.
  await loopOnDay(page, 1, [places.hotel, ...site]);
  await expectTicked(page, ["h1"]);
  await expect(barLine(page, "1 log · Choose two or more")).toBeVisible();

  // The same loop with Day 2 in view.
  await loopOnDay(page, 2, [places.hotel, ...site]);
  await expectTicked(page, ["h2", ...siteRun]);
});

test("a loop that catches one log ticks only it, in place of what was ticked, and says to choose more", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await tapCard(page, "h2");
  await tapCard(page, "tea");
  await loopOnDay(page, 2, [places.snacks]);
  await expectTicked(page, ["lunch"]);
  await expectDrawing(page, false);
  await expect(barLine(page, "1 log · Choose two or more")).toBeVisible();
  // "Merge's line for fewer than two logs is not shown while the loop's line says 'Choose two or more'."
  await expect(reason(page, chooseTwoOrMore)).toHaveCount(0);
  await expect(inBetweenTag(page, "lunch")).toHaveCount(0);
  await expectRinged(page, [places.snacks]);
});

test("a first loop replaces what was ticked by hand", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await tapCard(page, "h1");
  await tapCard(page, "beihai");
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
});

test("a new loop replaces the ticks, the tags, the rings and the loop of the one before", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
  const firstLoop = await keptLoop(page).boundingBox();

  await startDrawing(page);
  await drawAround(page, [places.snacks, places.quanjude]);
  await expectTicked(page, ["lunch", "garden", "north", "jingshan", "dinner"]);
  await expect(barLine(page, "5 logs · +3 in between")).toBeVisible();
  for (const id of ["garden", "north", "jingshan"]) await expect(inBetweenTag(page, id)).toBeVisible();
  for (const id of ["lunch", "dinner", "tea"]) await expect(inBetweenTag(page, id)).toHaveCount(0);
  await expectRinged(page, [places.snacks, places.quanjude], [places.gate, places.hall, places.garden, places.north]);
  await expect(keptLoop(page)).toHaveCount(1);
  expect(await keptLoop(page).boundingBox()).not.toEqual(firstLoop);
});
