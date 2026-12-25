import { expect, test, type CDPSession } from "@playwright/test";
import { logById } from "./card-helpers";
import { groupCard } from "./group-helpers";
import { apart, centre, settledCentre } from "./map-helpers";
import {
  drawAround, drawHint, expectDrawing, expectTicked, hint, keptLoop, loopAround, loopOnDay, openLassoTrip, placePin, places, quietSpot, site, siteRun, startChoosing, startDrawing, timelineRegion, viewDay,
  type LassoGroup, type Point,
} from "./lasso-helpers";
import { pinch, swipe } from "./touch-helpers";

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

// "it stays current, though not in the middle, until the row is scrolled by hand".
test("after a loop a scroll of the row by hand makes the middle card's log current again", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
  await expect(logById(page, "gate")).toHaveClass(/\bcurrent\b/);
  const row = await timelineRegion(page).boundingBox();
  if (!row) throw new Error("no row");
  const y = row.y + row.height / 2;
  await swipe(page, { x: row.x + row.width - 30, y }, { x: row.x + 30, y }, { steps: 20, ms: 600 });
  const middle = () =>
    timelineRegion(page).evaluate((el) => {
      const mid = el.getBoundingClientRect().left + el.clientWidth / 2;
      const off = (card: Element) => Math.abs(card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2 - mid);
      const [nearest] = [...el.querySelectorAll<HTMLElement>("[data-log-id]")].sort((a, b) => off(a) - off(b));
      return { id: nearest?.dataset.logId, current: el.querySelector<HTMLElement>("[data-log-id].current")?.dataset.logId };
    });
  await expect.poll(async () => { const m = await middle(); return m.id !== "gate" && m.id === m.current; }, { message: "the card now in the middle is current" }).toBe(true);
});

// "on a phone the day of the card that was in the middle of the row when drawing started": also when
// that card is a collapsed group's.
test("with a collapsed group's card in the middle a loop takes that group's day", async ({ page }) => {
  const lastDay: LassoGroup = { id: "grp-last", name: "Last morning", logs: ["h3", "beihai"] };
  await openLassoTrip(page, [lastDay]);
  await startChoosing(page);
  await groupCard(page, lastDay.name).evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  await page.waitForTimeout(400);
  await startDrawing(page);
  await drawAround(page, [places.hotel, places.beihai]);
  await expectTicked(page, ["h3", "beihai"]);
});

// The map keeps its places clear of the bar while choosing, but pressing "Draw" changes that bar
// and must not move the map under the loop about to be drawn (spec/features/map.md, "Map and
// timeline together").
test("pressing Draw leaves the map where it is", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  const gate = placePin(page, places.gate);
  const before = await settledCentre(gate);
  await startDrawing(page);
  await page.waitForTimeout(800);
  const after = await centre(gate);
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});
