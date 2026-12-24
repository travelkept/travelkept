import { expect, test, type CDPSession } from "@playwright/test";
import { apart } from "./map-helpers";
import {
  drawHint, expectDrawing, expectTicked, hint, keptLoop, loopAround, openLassoTrip, places, quietSpot, site, siteRun, startChoosing, startDrawing, viewDay, type Point,
} from "./lasso-helpers";
import { pinch } from "./touch-helpers";

// "While drawing ... one finger or the mouse held down draws a freehand line ...; a second finger
// does nothing" (spec/features/timeline.md, "Drawing around places"). Two fingers are a phone's;
// they are sent as the browser's own touch input. The trip and what the screens offer are in
// lasso-helpers.ts.
test.use({ timezoneId: "Asia/Shanghai" });

async function fingers(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", points: Point[]): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id, radiusX: 4, radiusY: 4, force: 1 })) });
}

test("a pinch while drawing neither zooms the map nor draws", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await viewDay(page, 2);
  await startDrawing(page);
  const spread = await apart(page, places.gate, places.north);
  await pinch(page, await quietSpot(page), 40, 200);
  await page.waitForTimeout(800);
  expect(await apart(page, places.gate, places.north), "the map did not zoom").toBeCloseTo(spread, 0);
  await expectDrawing(page, true);
  await expect(hint(page, drawHint)).toBeVisible();
  await expect(keptLoop(page)).toHaveCount(0);
  await expectTicked(page, []);
});

test("a second finger put down while the first draws changes nothing about the loop", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await viewDay(page, 2);
  await startDrawing(page);
  const spot = await quietSpot(page);
  const loop = await loopAround(page, site);
  const cdp = await page.context().newCDPSession(page);
  const [first, ...rest] = loop;
  if (!first) throw new Error("no loop");
  await fingers(cdp, "touchStart", [first]);
  const half = Math.floor(rest.length / 2);
  for (const p of rest.slice(0, half)) await fingers(cdp, "touchMove", [p]);
  // The second finger goes down and wanders while the first goes on round the loop.
  const last = rest[half - 1] ?? first;
  await fingers(cdp, "touchStart", [last, spot]);
  let i = 0;
  for (const p of [...rest.slice(half), first]) {
    i += 1;
    await fingers(cdp, "touchMove", [p, { x: spot.x + i * 3, y: spot.y - i * 2 }]);
  }
  await fingers(cdp, "touchEnd", []);
  await cdp.detach();
  await expectTicked(page, siteRun);
});
