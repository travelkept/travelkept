import { expect, test, type Locator } from "@playwright/test";
import { chinaCities, cityFromStart, closeStops, groupBlock, groupBox, logBox, next, openChina, openShare, openStops, photoBox, settledModel, shareShot, textsOfRole } from "./share-helpers";

// Groups in step 1 of sharing a trip as an image, at phone and desktop sizes (spec/features/
// sharing.md, "Step 1", as the PR 7 plan and its revisions 1 and 2 change it; spec/concepts.md,
// "Group"): a group is one block in its first stop's day, with the timeline's mosaic, its name and
// stops, a checkbox for all its stops ("−" when some are ticked) and a chevron, closed at first,
// that opens it to its stops as the usual log rows. The rules with many cases are in
// src/domain/share-groups.test.ts; the same at either size, in one-share-groups.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test.beforeEach(async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  await openChina(page);
});

test("shows a group as one closed block in its day, with its mosaic, name and stops", async ({ page }) => {
  const dialog = await openShare(page);
  const block = groupBlock(dialog, "palace");
  await expect(block).toBeVisible();
  await expect(block).toContainText("故宫博物院 · 11");
  // The timeline's mosaic: four covers, the group having 11 stops with photos.
  await expect(block.locator("img")).toHaveCount(4);
  await expect(groupBox(dialog, "故宫博物院")).not.toBeChecked();
  await expect(openStops(block)).toHaveAccessibleName("Show 11 stops");
  // Closed: its stops are not rows of their own.
  await expect(logBox(dialog, "Meridian Gate")).not.toBeVisible();
  await expect(logBox(dialog, "Gate of Divine Prowess")).not.toBeVisible();
  // In its first stop's day, after the log before it and before the one after it.
  await expect(dialog.getByRole("heading", { name: "Day 1 Sat 5 Dec" })).toBeVisible();
  const top = async (l: Locator) => (await l.boundingBox())?.y ?? NaN;
  const [tiananmen, palace, day2] = [await top(logBox(dialog, "Tiananmen Square")), await top(block), await top(dialog.getByRole("heading", { name: "Day 2 Sun 6 Dec" }))];
  expect(tiananmen).toBeLessThan(palace);
  expect(palace).toBeLessThan(day2);
});

test("ticks a group whole with its checkbox, and unticks it again", async ({ page }) => {
  const dialog = await openShare(page);
  const box = groupBox(dialog, "故宫博物院");
  await box.click();
  await expect(box).toBeChecked();
  await expect(dialog.getByText("11 logs · 12 photos")).toBeVisible();

  // Opened, every stop and its photos are ticked.
  const block = groupBlock(dialog, "palace");
  await openStops(block).click();
  await expect(logBox(dialog, "Meridian Gate")).toBeChecked();
  await expect(logBox(dialog, "Gate of Divine Prowess")).toBeChecked();
  await expect(photoBox(dialog, 2, "Hall of Supreme Harmony")).toBeChecked();

  await box.click();
  await expect(box).not.toBeChecked();
  await expect(logBox(dialog, "Meridian Gate")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
});

test("opens a group to its stops, ticks one, shows −, and ticks all from −", async ({ page }) => {
  const dialog = await openShare(page);
  const block = groupBlock(dialog, "palace");
  await openStops(block).click();

  // Opening ticks nothing.
  await expect(closeStops(block)).toBeVisible();
  await expect(logBox(dialog, "Meridian Gate")).toBeVisible();
  await expect(logBox(dialog, "Meridian Gate")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeDisabled();

  await logBox(dialog, "Hall of Supreme Harmony").click();
  await logBox(dialog, "Imperial Garden").click();
  await expect(groupBox(dialog, "故宫博物院")).toBeChecked({ indeterminate: true });
  await expect(dialog.getByText("2 logs · 3 photos")).toBeVisible();
  // The group's own row in the picture, its mosaic, stops and "−", with its stops under it.
  await block.evaluate((el) => { el.scrollIntoView({ block: "start" }); });
  await expect(groupBox(dialog, "故宫博物院")).toBeInViewport({ ratio: 1 });
  await expect(block.locator("img").first()).toBeInViewport({ ratio: 1 });
  await expect(logBox(dialog, "Meridian Gate")).toBeInViewport();
  await shareShot(page, "share-group.png");

  // A tap on − ticks every stop.
  await groupBox(dialog, "故宫博物院").click();
  await expect(groupBox(dialog, "故宫博物院")).toBeChecked();
  await expect(logBox(dialog, "Gate of Divine Prowess")).toBeChecked();
  await expect(dialog.getByText("11 logs · 12 photos")).toBeVisible();

  // Closing it again keeps what is ticked.
  await closeStops(block).click();
  await expect(logBox(dialog, "Meridian Gate")).not.toBeVisible();
  await expect(groupBox(dialog, "故宫博物院")).toBeChecked();
});

test("shares a group picked whole as one point named by the group, past the cap", async ({ page }) => {
  const dialog = await openShare(page);
  await dialog.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(groupBox(dialog, "故宫博物院")).toBeChecked();
  const two = await next(page);
  await expect(two.getByRole("radio", { name: "Trip route", exact: true })).toBeChecked();
  // 26 logs: the group becomes one point, and 16 are drawn.
  await expect.poll(async () => (await settledModel(page)).route?.tiles.length).toBe(16);
  expect(await textsOfRole(page, "tile-label")).toContain("故宫博物院");
  expect((await textsOfRole(page, "summary")).join(" ")).toMatch(/26 stops$/);
});

test("shares a group picked partly as its separate stops", async ({ page }) => {
  const dialog = await openShare(page);
  await openStops(groupBlock(dialog, "palace")).click();
  for (const title of ["Meridian Gate", "Hall of Supreme Harmony", "Imperial Garden"]) await logBox(dialog, title).click();
  await expect(groupBox(dialog, "故宫博物院")).toBeChecked({ indeterminate: true });
  await next(page);
  await expect.poll(async () => (await settledModel(page)).route?.tiles.length).toBe(3);
  expect(await textsOfRole(page, "tile-label")).toEqual(["Meridian Gate", "Hall of Supreme Harmony", "Imperial Garden"]);
});
