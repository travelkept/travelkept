import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { gestureHere, press } from "./delete-helpers";
import { mergeButton, shot } from "./merge-helpers";
import { addRefused, barLine, drawnLine, expectDrawing, expectRinged, expectTicked, hint, inBetweenTag, keptLoop, loopAround, loopOnDay, onPhone, openLassoTrip, places, scrollTimelineBy, site, siteRun, startChoosing, startDrawing, stroke, tapCard, unTickRefused } from "./lasso-helpers";
import { loopTheSite } from "./lasso-run-shared";

// After a loop (spec/features/timeline.md, "Drawing around places": "Ticking by hand after a
// loop", "The bar's lines", "Clear", Group acting as always, "A collapsed group any of whose stops
// a loop ticks expands", "Letting go": a line not let go is dropped, "While drawing": the width
// crossing, drawing as a layer for the back button; "Layout", the back button's layers). The trip
// and what the screens offer are in lasso-helpers.ts; the loop itself in both-lasso.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- Ticking by hand after a loop

test("after a loop only the run's ends change, and a tap elsewhere says why it did nothing", async ({ page }) => {
  await loopTheSite(page);

  // The last and then the first ticked card untick; the ring goes with the place's caught log.
  await tapCard(page, "north");
  await expectTicked(page, ["gate", "hall", "tea", "lunch", "garden"]);
  await expect(barLine(page, "5 logs · +2 in between")).toBeVisible();
  await expectRinged(page, [places.gate, places.hall, places.garden], [places.north]);
  await tapCard(page, "gate");
  await tapCard(page, "hall");
  await expectTicked(page, ["tea", "lunch", "garden"]);
  // A tagged log keeps its tag, and "+N" counts the tagged logs still ticked.
  await expect(inBetweenTag(page, "tea")).toBeVisible();
  await expect(barLine(page, "3 logs · +2 in between")).toBeVisible();
  await expectRinged(page, [places.garden], [places.gate, places.hall]);

  // A ticked card in the middle does not untick.
  await tapCard(page, "lunch");
  await expect(barLine(page, unTickRefused)).toBeVisible();
  await expectTicked(page, ["tea", "lunch", "garden"]);
  // The line stays while the timeline scrolls.
  await scrollTimelineBy(page, 120);
  await expect(barLine(page, unTickRefused)).toBeVisible();
  await shot(page, "lasso-refused.png");

  // A card away from the run does not tick; the line says so in place of the last.
  await tapCard(page, "dinner");
  await expect(barLine(page, addRefused)).toBeVisible();
  await expect(barLine(page, unTickRefused)).toHaveCount(0);
  await expectTicked(page, ["tea", "lunch", "garden"]);

  // The card just before the first and the one just after the last tick, without a tag; the line counts again.
  await tapCard(page, "hall");
  await expect(barLine(page, addRefused)).toHaveCount(0);
  await expectTicked(page, ["hall", "tea", "lunch", "garden"]);
  await expect(barLine(page, "4 logs · +2 in between")).toBeVisible();
  await tapCard(page, "north");
  await expectTicked(page, ["hall", "tea", "lunch", "garden", "north"]);
  await expect(inBetweenTag(page, "hall")).toHaveCount(0);
  await expect(inBetweenTag(page, "north")).toHaveCount(0);
  await expect(barLine(page, "5 logs · +2 in between")).toBeVisible();
  await tapCard(page, "jingshan");
  await expectTicked(page, ["hall", "tea", "lunch", "garden", "north", "jingshan"]);
  await expect(inBetweenTag(page, "jingshan")).toHaveCount(0);
});

// "A long press and a right click do as a tap."
test("after a loop a long press or a right click does as a tap", async ({ page }) => {
  await loopTheSite(page);
  await press(page, logById(page, "north"), gestureHere());
  await expectTicked(page, ["gate", "hall", "tea", "lunch", "garden"]);
  await press(page, logById(page, "dinner"), gestureHere());
  await expect(barLine(page, addRefused)).toBeVisible();
  await expectTicked(page, ["gate", "hall", "tea", "lunch", "garden"]);
  await press(page, logById(page, "north"), gestureHere());
  await expectTicked(page, siteRun);
});

// ---- Drawing stopping with a line not let go: "A line not yet let go when drawing stops (Escape,
// back, the width crossing) is dropped"; "When the window's width crosses between the
// arrangements, drawing stops."

for (const way of ["Escape", "back", "the width crossing"] as const) {
  test(`${way} while a line is being drawn stops drawing and drops the line, keeping what is ticked`, async ({ page }) => {
    await openLassoTrip(page);
    await startChoosing(page);
    await tapCard(page, "h2");
    await loopOnDay(page, 2, site);
    await expectTicked(page, siteRun);
    const earlier = await keptLoop(page).boundingBox();
    await startDrawing(page);
    const loop = await loopAround(page, [places.snacks, places.quanjude]);
    const letGo = await stroke(page, loop.slice(0, Math.ceil(loop.length * 0.75)), { release: false });
    await expect(drawnLine(page)).toHaveCount(1);

    if (way === "Escape") await page.keyboard.press("Escape");
    else if (way === "back") await page.goBack();
    else if (onPhone()) await page.setViewportSize({ width: 1280, height: 800 });
    else await page.setViewportSize({ width: 412, height: 839 });

    await expect(drawnLine(page)).toHaveCount(0);
    await expect(hint(page)).toHaveCount(0);
    await expectDrawing(page, false);
    await letGo();
    await page.waitForTimeout(400);
    await expectTicked(page, siteRun);
    await expect(keptLoop(page)).toHaveCount(1);
    if (way !== "the width crossing") expect(await keptLoop(page).boundingBox()).toEqual(earlier);
    await expect(mergeButton(page)).toBeVisible();
  });
}
