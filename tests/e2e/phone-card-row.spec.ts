import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { longPress } from "./delete-helpers";
import { openLongTrip } from "./long-trip-helpers";
import { mapArea } from "./map-helpers";
import { checkbox, shot, startMerging } from "./merge-helpers";

// The phone's row of cards on a long trip (spec/features/timeline.md, "Layout", "On a phone";
// "Choosing logs"): choosing logs leaves the row where it is, nothing in it moving, and the row
// scrolls without making the map redraw itself at a new size at every card it passes.
test.use({ timezoneId: "Asia/Shanghai" });

const row = (page: Page) => page.getByRole("region", { name: "Logs by day" });

/** Scrolls the row so the card is in its middle, and waits for it to settle. */
async function toMiddle(page: Page, id: string): Promise<void> {
  await logById(page, id).evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" }); });
  await page.waitForTimeout(600);
}

/** Where each card in view is across the screen, by log. */
const lefts = (page: Page) => row(page).evaluate((r) => Object.fromEntries([...r.querySelectorAll<HTMLElement>("[data-log-id]")]
  .map((el) => [el.dataset.logId ?? "", Math.round(el.getBoundingClientRect().left)] as const)
  .filter(([, left]) => left > -300 && left < window.innerWidth)));

async function expectStill(page: Page, was: Record<string, number>): Promise<void> {
  await page.waitForTimeout(500);
  const now = await lefts(page);
  for (const [id, left] of Object.entries(was)) expect(Math.abs((now[id] ?? Number.NaN) - left), `card ${id} moved`).toBeLessThanOrEqual(1);
}

test("starting to choose with a long press and ticking cards leave every card where it was", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l30");
  const was = await lefts(page);

  await longPress(page, logById(page, "l30"));
  await expect(checkbox(page, "l30")).toBeChecked();
  await expectStill(page, was);

  await logById(page, "l31").tap({ position: { x: 60, y: 100 } });
  await expect(checkbox(page, "l31")).toBeChecked();
  await expectStill(page, was);
  await shot(page, "choosing-long-trip.png");

  await logById(page, "l30").tap({ position: { x: 110, y: 120 } });
  await expect(checkbox(page, "l30")).not.toBeChecked();
  await expectStill(page, was);
});

test("starting to choose from the trip menu and ticking a card leave every card where it was", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l25");
  const was = await lefts(page);

  await startMerging(page);
  await expectStill(page, was);

  await logById(page, "l25").tap({ position: { x: 110, y: 120 } });
  await expect(checkbox(page, "l25")).toBeChecked();
  await expectStill(page, was);
});

test("scrolling the row across many cards follows them on the map without redrawing it at a new size", async ({ page }) => {
  await openLongTrip(page);
  const canvas = mapArea(page).locator(".maplibregl-canvas");
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1000);
  // Each time the map's canvas is given a size, even its own, it is cleared and drawn afresh.
  await canvas.evaluate((el) => {
    const counter = window as unknown as { canvasSized: number };
    counter.canvasSized = 0;
    new MutationObserver((changes) => { counter.canvasSized += changes.length; }).observe(el, { attributes: true, attributeFilter: ["width", "height"] });
  });

  // A slow sweep from the first card to the last, a frame at a time, as a finger moves it.
  await row(page).evaluate(async (r) => {
    const end = r.scrollWidth - r.clientWidth;
    for (let x = 0; x <= end; x += 40) {
      r.scrollLeft = x;
      await new Promise((done) => requestAnimationFrame(done));
    }
  });
  await page.waitForTimeout(500);

  // The map followed: the last log is current.
  await expect(logById(page, "l39")).toHaveClass(/\bcurrent\b/);
  expect(await page.evaluate(() => (window as unknown as { canvasSized: number }).canvasSized)).toBe(0);
});

// A small card at an end of the row must still reach its middle, or its neighbour stays nearer.
test("scrolling the row back to its start makes the first log current", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l20");
  await expect(logById(page, "l20")).toHaveClass(/\bcurrent\b/);

  await row(page).hover();
  await page.mouse.wheel(-100_000, 0);

  await expect(logById(page, "l0")).toHaveClass(/\bcurrent\b/);
});
