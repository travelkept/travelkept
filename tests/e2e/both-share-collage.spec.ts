import { expect, test } from "@playwright/test";
import { chinaCities, cityFromStart, logBox, next, openChina, openShare, settledModel, shareShot, tilesCover, type ShareModel } from "./share-helpers";

// The collage, filled, at phone and desktop sizes (spec/features/sharing.md, "Step 2", "Options", as
// the PR 7 plan, item 4, changes it): 3 to 9 photos, the first 9 ticked in time order, no count to
// choose, no margins or empty cells, caption and mark over the photos. The tiling at every count and
// shape is in src/domain/share-collage.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test.beforeEach(async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  await openChina(page);
});

async function collageOf(page: Parameters<typeof openShare>[0], titles: string[] | "all"): Promise<ShareModel> {
  const one = await openShare(page);
  if (titles === "all") await one.getByRole("button", { name: "Select all", exact: true }).click();
  else for (const title of titles) await logBox(one, title).click();
  const two = await next(page);
  await two.getByRole("radio", { name: "Collage", exact: true }).click();
  await expect(two.getByRole("radio", { name: "Collage", exact: true })).toBeChecked();
  // No count to choose.
  for (const name of ["4", "6", "9"]) await expect(two.getByRole("radio", { name, exact: true })).toHaveCount(0);
  await expect.poll(async () => (await settledModel(page)).photos.length).toBeGreaterThan(0);
  return settledModel(page);
}

test("fills the image with 3 photos", async ({ page }) => {
  const model = await collageOf(page, ["Tiananmen Square", "Jingshan Park", "Temple of Heaven"]);
  expect(model.photos.map((p) => p.id)).toEqual(["tam-1", "jingshan-1", "heaven-1"]);
  expect(tilesCover(model)).toBe(true);
  await shareShot(page, "share-collage-3.png");
});

test("fills the image with 5 photos", async ({ page }) => {
  const model = await collageOf(page, ["Tiananmen Square", "Jingshan Park", "Temple of Heaven", "Lama Temple", "Nanluoguxiang"]);
  expect(model.photos).toHaveLength(5);
  expect(tilesCover(model)).toBe(true);
});

test("fills the image with the first 9 photos of many, and a caption over them", async ({ page }) => {
  const model = await collageOf(page, "all");
  expect(model.photos.map((p) => p.id)).toEqual(["tam-1", "fc1-1", "fc2-1", "fc3-1", "fc3-2", "fc4-1", "fc5-1", "fc6-1", "fc7-1"]);
  expect(tilesCover(model)).toBe(true);
  await page.getByRole("dialog").getByRole("textbox", { name: "Caption" }).fill("故宫 in winter");
  await expect.poll(async () => (await settledModel(page)).texts.map((t) => t.text)).toContain("故宫 in winter");
  expect(tilesCover(await settledModel(page))).toBe(true);
  await shareShot(page, "share-collage-9.png");
});
