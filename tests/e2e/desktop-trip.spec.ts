import { expect, test } from "@playwright/test";

// Layout D on a desktop with the demo trip (tests/demo-trip.ts), which development builds show at
// "/?demo"; spec/features/timeline.md, "Layout".

const list = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Logs by day" });

test("shows the trip as a list grouped by day beside the map", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 2", "Day 3", "Day 4", "Day 6"]);
  const listBox = await list(page).boundingBox();
  const mapBox = await page.getByLabel("Map", { exact: true }).boundingBox();
  if (!listBox || !mapBox) throw new Error("list or map is not rendered");
  expect(listBox.x + listBox.width).toBeLessThanOrEqual(mapBox.x + 1);
  // Logs stack down the list rather than across it.
  const nara = await page.locator('[data-log-id="nara"]').boundingBox();
  const kasuga = await page.locator('[data-log-id="kasuga"]').boundingBox();
  expect(kasuga?.y ?? 0).toBeGreaterThan(nara?.y ?? 0);
  await expect(page.locator('[data-log-id="arrive"]')).toContainText("Wed 21 Oct · -1");
  await page.screenshot({ path: test.info().outputPath("desktop-trip.png"), animations: "disabled" });
});

test("keeps the day heading in view while its day scrolls", async ({ page }) => {
  await page.goto("/?demo");
  // Scroll until Day 2's first log sits just under the top, past the start of its section.
  await list(page).evaluate((el) => {
    const uji = el.querySelector('[data-log-id="uji"]');
    if (uji) el.scrollTop += uji.getBoundingClientRect().top - el.getBoundingClientRect().top - 20;
  });
  const top = (await list(page).boundingBox())?.y ?? 0;
  const heading = await page.locator(".day-head").filter({ hasText: "Day 2" }).boundingBox();
  expect(Math.abs((heading?.y ?? 0) - top)).toBeLessThan(2);
  // The current log follows the top of the list.
  await expect(page.getByRole("button", { name: "Uji", exact: true })).toHaveAttribute("aria-current", "location");
});

test("opens a log beside a narrowed list, and restores the list on close", async ({ page }) => {
  await page.goto("/?demo");
  const before = (await list(page).boundingBox())?.width ?? 0;
  await page.locator('[data-log-id="arrive"]').click();
  const sheet = page.getByRole("dialog", { name: "Honolulu Airport" });
  await expect(sheet).toContainText("-1 day");

  const listBox = await list(page).boundingBox();
  const sheetBox = await sheet.boundingBox();
  const mapBox = await page.getByLabel("Map", { exact: true }).boundingBox();
  if (!listBox || !sheetBox || !mapBox) throw new Error("list, log or map is not rendered");
  expect(listBox.width).toBeLessThan(before);
  // The narrowed list drops photo counts but keeps every time, including on a log without photos.
  await expect(page.locator('[data-log-id="haneda"]')).toContainText("10:00");
  await expect(page.locator('[data-log-id="nara"] .photo-count')).toBeHidden();
  // List, then the opened log right beside it, then the map.
  expect(Math.abs(listBox.x + listBox.width - sheetBox.x)).toBeLessThan(2);
  expect(sheetBox.x + sheetBox.width).toBeLessThanOrEqual(mapBox.x + 1);
  await expect(page.getByRole("button", { name: "Honolulu Airport", exact: true })).toHaveAttribute("aria-current", "location");
  await page.screenshot({ path: test.info().outputPath("desktop-open.png"), animations: "disabled" });

  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  expect((await list(page).boundingBox())?.width).toBe(before);
});

test("keeps the map's proportions when the list narrows, refitting all places", async ({ page }) => {
  await page.goto("/?demo");
  const centre = async (name: string) => {
    const b = await page.getByRole("button", { name, exact: true }).boundingBox();
    if (!b) throw new Error(`${name} pin is not rendered`);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const bearing = async () => {
    const [a, b] = [await centre("Nara Park"), await centre("Waimea Bay")];
    return Math.atan2(b.y - a.y, b.x - a.x);
  };
  const before = await bearing();
  await page.locator('[data-log-id="arrive"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.poll(bearing).toBeCloseTo(before, 2);

  // Every place is still inside the smaller map.
  const map = await page.getByLabel("Map", { exact: true }).boundingBox();
  if (!map) throw new Error("map is not rendered");
  for (const name of ["Nara Park", "Haneda Airport", "Waimea Bay"]) {
    const p = await centre(name);
    expect(p.x).toBeGreaterThan(map.x);
    expect(p.x).toBeLessThan(map.x + map.width);
  }
});

test("selecting a place on the map scrolls the list to it", async ({ page }) => {
  await page.goto("/?demo");
  await page.getByRole("button", { name: "Waimea Bay", exact: true }).click();
  await expect(page.locator('[data-log-id="waimea"]')).toBeInViewport();
});
