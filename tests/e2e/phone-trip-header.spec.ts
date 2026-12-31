import { expect, test, type Locator } from "@playwright/test";
import { openTaiwan, taiwanTrip } from "./share-helpers";
import { tripDates } from "./trip-header-helpers";

// spec/features/timeline.md, the phone's trip header: the trip's name and its dates and log count
// sit in one pill between the back button and the Share and menu buttons, and stay inside it.

type Box = { x: number; y: number; width: number; height: number };
const box = async (l: Locator): Promise<Box> => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not shown");
  return b;
};
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5;
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5;

for (const width of [412, 360]) test(`keeps a long name and its dates inside the header's pill, clear of the buttons, ${String(width)} wide`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  const trip = taiwanTrip();
  trip.trip.name = "202612 大阪・京都・奈良・神戸 家族旅行 with grandparents";
  await openTaiwan(page, trip);

  const name = page.getByRole("heading", { level: 1, name: /^202612/ });
  await expect(name).toBeVisible();
  const pill = name.locator("..");
  const dates = tripDates(page);
  const pillBox = await box(pill);
  await page.screenshot({ path: test.info().outputPath(`trip-header-long-${String(width)}.png`), clip: { x: 0, y: 0, width, height: 120 } });

  // The name ends in an ellipsis, and so does the line under it when it does not fit.
  for (const text of [name, dates]) {
    expect(inside(await box(text), pillBox), "the text stays inside the pill").toBe(true);
    const clipped = await text.evaluate((el) => el.scrollWidth > el.clientWidth);
    if (clipped) expect(await text.evaluate((el) => getComputedStyle(el).textOverflow)).toBe("ellipsis");
  }
  // Without weekdays, so the dates fit even on a narrow phone.
  expect(await dates.evaluate((el) => (el as HTMLElement).innerText)).toBe("22 – 23 Oct · 6 logs");
  // The dates are whole; only the log count after them may give way to the ellipsis.
  const span = await box(dates.locator(".span-short"));
  const line = await box(dates);
  expect(span.x + span.width <= line.x + line.width + 0.5, "the dates are not cut").toBe(true);

  for (const button of [
    page.getByRole("button", { name: "Back to trips", exact: true }),
    page.getByRole("button", { name: "Share", exact: true }),
    page.getByRole("button", { name: "Trip menu", exact: true }),
  ]) {
    expect(apart(pillBox, await box(button)), "the pill does not reach under a button").toBe(true);
  }
});
