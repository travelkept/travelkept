import { expect, test, type Page } from "@playwright/test";
import {
  chinaCities,
  cityFromStart,
  closeStops,
  groupBlock,
  logBox,
  next,
  openChina,
  openShare,
  openStops,
  openTaiwan,
  settledModel,
  shareLogs,
  stepTwo,
  storedTripJson,
} from "./share-helpers";

// Step 2 after the PR 7 plan (spec/features/sharing.md, "Step 2", "Options"; the plan's items 2 to
// 4 and revisions 1 to 3), what does not depend on the screen's size, so once, at phone size: the
// place option's default per layout, the trip route's cap at 1:1 and its reason, the collage's need,
// the route's decoration (its sameness, in both-share-route.spec.ts). The screens at both sizes are in
// both-share-route.spec.ts, both-share-postcard.spec.ts and both-share-collage.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const placeRadio = (page: Page, name: string) => stepTwo(page).getByRole("radio", { name, exact: true });
const layoutRadio = placeRadio;

test.describe("the place option", () => {
  test.beforeEach(async ({ page }) => {
    await cityFromStart(page, { split: chinaCities });
    await openChina(page);
  });

  test("starts at Exact name for the trip route and City only for the postcard and collage", async ({ page }) => {
    await shareLogs(page, "Lama Temple", "Nanluoguxiang");
    await expect(layoutRadio(page, "Trip route")).toBeChecked();
    await expect(placeRadio(page, "Exact name")).toBeChecked();

    await layoutRadio(page, "Postcard").click();
    await expect(placeRadio(page, "City only")).toBeChecked();
    await layoutRadio(page, "Trip route").click();
    await expect(placeRadio(page, "Exact name")).toBeChecked();
  });

  test("stays as the user picked it, whatever layout follows", async ({ page }) => {
    await shareLogs(page, "Lama Temple", "Nanluoguxiang");
    await placeRadio(page, "Hidden").click();
    await layoutRadio(page, "Postcard").click();
    await expect(placeRadio(page, "Hidden")).toBeChecked();
    await layoutRadio(page, "Trip route").click();
    await expect(placeRadio(page, "Hidden")).toBeChecked();
    await expect.poll(async () => (await settledModel(page)).route?.tiles.every((t) => t.label === undefined)).toBe(true);
  });

  test("starts at City only for a postcard chosen at first", async ({ page }) => {
    await shareLogs(page, "Lama Temple");
    await expect(layoutRadio(page, "Postcard")).toBeChecked();
    await expect(placeRadio(page, "City only")).toBeChecked();
  });
});

test.describe("the trip route", () => {
  test.beforeEach(async ({ page }) => {
    await cityFromStart(page, { split: chinaCities });
    await openChina(page);
  });

  test("draws at most 12 tiles at 1:1, 16 at the other shapes", async ({ page }) => {
    const dialog = await openShare(page);
    await dialog.getByRole("button", { name: "Select all", exact: true }).click();
    const block = groupBlock(dialog, "palace");
    await openStops(block).click();
    await logBox(dialog, "Gate of Divine Prowess").click();
    await closeStops(block).click();
    await next(page);
    await expect.poll(async () => (await settledModel(page)).route?.tiles.length).toBe(16);
    await placeRadio(page, "1:1").click();
    await expect.poll(async () => (await settledModel(page)).route?.tiles.length).toBe(12);
    await placeRadio(page, "9:16").click();
    await expect.poll(async () => (await settledModel(page)).route?.tiles.length).toBe(16);
  });
});

// A rebuild greys Share and Copy image while the file is made again, so cities that change nothing
// drawn must cause none.
test("leaves a collage as it is while the cities of its logs arrive", async ({ page }) => {
  await cityFromStart(page, { split: chinaCities, afterMs: 1500 });
  await openChina(page);
  await shareLogs(page, "Temple of Heaven", "Lama Temple", "Nanluoguxiang");
  await layoutRadio(page, "Collage").click();
  await expect.poll(async () => (await settledModel(page)).photos.length).toBe(3);
  await page.evaluate(() => { const w = window as unknown as { shareModel: unknown; drawn: unknown }; w.drawn = w.shareModel; });

  await expect.poll(async () => (await storedTripJson(page, "china")).places.filter((p) => p.city !== undefined).length).toBe(3);
  await expect(stepTwo(page).getByRole("button", { name: /^(Share|Download)$/ })).toBeEnabled();
  expect(await page.evaluate(() => { const w = window as unknown as { shareModel: unknown; drawn: unknown }; return w.drawn === w.shareModel; })).toBe(true);
});

test.describe("what fits", () => {
  test.beforeEach(async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
  });

  test("says the trip route needs 2 logs with a place when only one ticked log has one", async ({ page }) => {
    // Taipei 101 has a place; the note has none.
    const two = await shareLogs(page, "Taipei 101", "Note");
    await expect(layoutRadio(page, "Trip route")).toBeDisabled();
    await expect(two.getByText("Needs 2 logs with a place")).toBeVisible();
    await expect(layoutRadio(page, "Postcard")).toBeChecked();
  });

  test("fits a trip route over two logs in one city, close together", async ({ page }) => {
    // Taipei 101 and Beitou, both in 臺北市: the route fits whatever the cities.
    await shareLogs(page, "Taipei 101", "Beitou Hot Spring");
    await expect(layoutRadio(page, "Trip route")).toBeChecked();
  });

  test("says the collage needs 3 photos with 2 ticked", async ({ page }) => {
    const two = await shareLogs(page, "Taipei 101");
    await expect(layoutRadio(page, "Collage")).toBeDisabled();
    await expect(two.getByText(/3 photos/)).toBeVisible();
  });

  test("fits a collage with 3 photos ticked", async ({ page }) => {
    await shareLogs(page, "Taipei 101", "Beitou Hot Spring");
    await expect(layoutRadio(page, "Collage")).toBeEnabled();
    await layoutRadio(page, "Collage").click();
    await expect.poll(async () => (await settledModel(page)).photos.map((p) => p.id)).toEqual(["a1", "a2", "b1"]);
  });
});
