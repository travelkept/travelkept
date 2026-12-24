import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { at, beijingTrip, dayHeading, dec6, groupCard, headingChevron, hideStops, openGroupTrip, palaceGroup, showStops, type GroupLog } from "./group-helpers";
import { boxesNow } from "./layout-helpers";
import { shot } from "./merge-helpers";

// The phone's day heading stays at the row's left edge while its day's cards scroll by, and the
// next day's heading takes its place when that day starts (spec/features/timeline.md, "Layout",
// the phone's divider; "Days", first bullet: "the heading of the day in view stays in view"). It
// does so whether or not it names an expanded group, and it does not jump when a group is expanded
// or collapsed ("Layout"; "A group in the timeline", "The expanded group's name").
//
// The trip is group-helpers.ts's beijingTrip: Day 1, Sat 5 Dec, a long day of eight logs (gate,
// a, hall, c, tea, shop, d, jingshan); Day 2, Sun 6 Dec, heaven, here followed by three written
// logs so that the row can scroll well into Day 2.
test.use({ timezoneId: "Asia/Shanghai" });

const row = (page: Page) => page.getByRole("region", { name: "Logs by day" });
const palace = (page: Page) => groupCard(page, "Forbidden City");

const day2Extra: GroupLog[] = [
  { id: "lunch", time: at(dec6, "12:00"), createdAt: "2026-12-06T01:00:00Z", title: "Lunch" },
  { id: "lake", time: at(dec6, "14:00"), createdAt: "2026-12-06T01:00:00Z", title: "Houhai lake" },
  { id: "dinner", time: at(dec6, "19:00"), createdAt: "2026-12-06T01:00:00Z", title: "Dinner" },
];
const longDayTrip = (groups = [] as Parameters<typeof beijingTrip>[0]) => beijingTrip(groups, { logs: day2Extra });

/** Scrolls the row so the card is in its middle. */
async function cardToMiddle(page: Page, card: Locator): Promise<void> {
  await card.evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  await page.waitForTimeout(400);
}

/** Where the day's heading is across the row, as the row's left edge and its own left and right. */
async function across(page: Page, day: number): Promise<{ rowLeft: number; left: number; right: number; visible: boolean }> {
  const heading = dayHeading(page, day);
  const [head, strip] = await boxesNow(heading, row(page));
  if (!head || !strip) throw new Error(`Day ${String(day)}'s heading or the row is not rendered`);
  return { rowLeft: strip.x, left: head.x, right: head.x + head.width, visible: head.width > 0 && head.height > 0 };
}

/** Whether the day's heading sits at the row's left edge: where it is with the row scrolled to its start, within its padding. */
async function atLeftEdge(page: Page, day: number): Promise<boolean> {
  const h = await across(page, day);
  return h.visible && h.left >= h.rowLeft - 1 && h.left < h.rowLeft + 40;
}

test("the day's heading stays at the row's left edge while its long day's cards scroll by", async ({ page }) => {
  await openGroupTrip(page, longDayTrip());
  await expect(dayHeading(page, 1)).toBeVisible();
  for (const id of ["hall", "tea", "shop", "jingshan"]) {
    await cardToMiddle(page, logById(page, id));
    await expect(logById(page, "gate"), `with ${id} in the middle, Day 1's first card has scrolled away`).not.toBeInViewport({ ratio: 0.5 });
    await expect.poll(() => atLeftEdge(page, 1), { message: `with ${id} in the middle, Day 1's heading is at the row's left edge` }).toBe(true);
    await expect(dayHeading(page, 1)).toBeInViewport();
    await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*$/);
  }
  await shot(page, "day-heading-sticky-phone.png");
});

test("when the next day starts, its heading takes the left edge and the first day's heading leaves it", async ({ page }) => {
  await openGroupTrip(page, longDayTrip());
  await cardToMiddle(page, logById(page, "shop"));
  await expect.poll(() => atLeftEdge(page, 1)).toBe(true);

  await cardToMiddle(page, logById(page, "lunch"));
  await expect(logById(page, "jingshan"), "Day 1's last card has scrolled away").not.toBeInViewport({ ratio: 0.5 });
  await expect.poll(() => atLeftEdge(page, 2), { message: "Day 2's heading is at the row's left edge" }).toBe(true);
  await expect.poll(() => atLeftEdge(page, 1), { message: "Day 1's heading is no longer at the row's left edge" }).toBe(false);
  const [one, two] = [await across(page, 1), await across(page, 2)];
  expect(one.right, "Day 1's heading does not sit over Day 2's").toBeLessThanOrEqual(two.left + 1);

  await cardToMiddle(page, logById(page, "lake"));
  await expect.poll(() => atLeftEdge(page, 2), { message: "Day 2's heading stays while its own cards scroll by" }).toBe(true);
  await shot(page, "day-heading-next-day-phone.png");
});

test("scrolling back into the first day brings its heading back to the left edge", async ({ page }) => {
  await openGroupTrip(page, longDayTrip());
  await cardToMiddle(page, logById(page, "lake"));
  await expect.poll(() => atLeftEdge(page, 2)).toBe(true);

  await cardToMiddle(page, logById(page, "tea"));
  await expect(logById(page, "gate")).not.toBeInViewport({ ratio: 0.5 });
  await expect.poll(() => atLeftEdge(page, 1), { message: "Day 1's heading is back at the row's left edge" }).toBe(true);
  await expect.poll(() => atLeftEdge(page, 2), { message: "Day 2's heading has left the left edge" }).toBe(false);
});

/** Where Day 1's words are on screen: they must not move when the group opens or closes. */
async function dayOneWords(page: Page): Promise<{ x: number; y: number }> {
  const [box] = await boxesNow(page.locator("[data-day]").filter({ hasText: /^Day 1$/ }));
  if (!box) throw new Error("Day 1's heading is not rendered");
  return { x: box.x, y: box.y };
}

// "the heading does not jump when a group is expanded" ("Layout"), nor when it is collapsed from
// the heading's own chevron ("The expanded group's name").
test("expanding and collapsing a group does not move the day's heading", async ({ page }) => {
  await openGroupTrip(page, longDayTrip([palaceGroup]));
  await cardToMiddle(page, palace(page));
  await expect.poll(() => atLeftEdge(page, 1), { message: "Day 1's heading is at the left edge before expanding" }).toBe(true);
  const before = await dayOneWords(page);

  await showStops(palace(page)).click();
  await expect(hideStops(palace(page))).toBeVisible();
  await expect(headingChevron(page).filter({ visible: true })).toHaveCount(1);
  await page.waitForTimeout(400);
  const expanded = await dayOneWords(page);
  expect(Math.abs(expanded.x - before.x), "expanding does not move the heading across").toBeLessThanOrEqual(1);
  expect(Math.abs(expanded.y - before.y), "expanding does not move the heading up or down").toBeLessThanOrEqual(1);

  await headingChevron(page).filter({ visible: true }).click();
  await expect(showStops(palace(page))).toBeVisible();
  await page.waitForTimeout(400);
  const collapsed = await dayOneWords(page);
  expect(Math.abs(collapsed.x - before.x), "collapsing does not move the heading across").toBeLessThanOrEqual(1);
  expect(Math.abs(collapsed.y - before.y), "collapsing does not move the heading up or down").toBeLessThanOrEqual(1);
  expect(await atLeftEdge(page, 1), "Day 1's heading is still at the left edge").toBe(true);
});
