import { expect, test } from "@playwright/test";
import { chinaCities, cityFromStart, closeStops, groupBlock, logBox, next, openChina, openShare, openStops, preview, settledModel, shareLogs, shareModel, shareShot, stepTwo, textsOfRole } from "./share-helpers";

// The trip route, variant a, at phone and desktop sizes (spec/features/sharing.md, "Step 2",
// "Reading it on a phone", as the PR 7 plan, item 3, and its revisions 1 to 3 change it): one
// numbered tile per ticked log, with its photo and label, joined to its dot by a leader line; two
// logs in one city fit; at most 16 tiles, merging the nearest neighbours past that ("+N"); places
// far apart in parts of their own; the header "<dates> · <cities> · N stops". The rules with many
// cases and the geometry are in src/domain/share-route.test.ts; the same at either size in
// one-share-route.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test.beforeEach(async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  await openChina(page);
});

/** Ticks the logs titled, in step 1. */
async function tick(page: Parameters<typeof openShare>[0], ...titles: string[]) {
  const dialog = await openShare(page);
  for (const title of titles) await logBox(dialog, title).click();
  return dialog;
}

test("draws two logs in one city as a trip route, chosen at first, with exact names", async ({ page }) => {
  await tick(page, "Lama Temple", "Nanluoguxiang");
  const two = await next(page);
  await expect(two.getByRole("radio", { name: "Trip route", exact: true })).toBeChecked();
  await expect(two.getByRole("radio", { name: "Exact name", exact: true })).toBeChecked();
  await expect.poll(async () => (await settledModel(page)).route?.tiles.map((t) => t.number)).toEqual([1, 2]);
  const model = await settledModel(page);
  expect(model.route?.dots.map((d) => d.number)).toEqual([1, 2]);
  expect(model.route?.parts).toHaveLength(1);
  expect(await textsOfRole(page, "tile-label")).toEqual(["Lama Temple", "Nanluoguxiang"]);
  await expect.poll(async () => (await textsOfRole(page, "summary")).join(" ")).toMatch(/6 Dec · 北京市 · 2 stops$/);
  // No Map toggle: the drawing is the route.
  await expect(two.getByRole("checkbox", { name: "Map", exact: true })).toHaveCount(0);
});

test("draws eight logs in Beijing and Shanghai as two parts, a tile and a dot each", async ({ page }) => {
  await tick(page, "Temple of Heaven", "Lama Temple", "Nanluoguxiang", "Peking duck", "Mutianyu Great Wall", "Summer Palace", "The Bund", "Yu Garden");
  await next(page);
  await expect.poll(async () => (await settledModel(page)).route?.tiles.length).toBe(8);
  const route = (await settledModel(page)).route;
  expect(route?.tiles.map((t) => t.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(route?.dots).toHaveLength(8);
  expect(route?.leaders).toHaveLength(8);
  expect(route?.parts).toHaveLength(2);
  expect(route?.tiles.every((t) => t.photo !== undefined)).toBe(true);
  await expect.poll(async () => (await textsOfRole(page, "summary")).join(" ")).toMatch(/ · 北京市 · 上海市 · 8 stops$/);
  expect(await textsOfRole(page, "title")).toEqual(["China"]);
  await shareShot(page, "share-route-8.png");
});

test("draws twenty logs as at most 16 tiles, merging the nearest into '+N'", async ({ page }) => {
  const dialog = await openShare(page);
  await dialog.getByRole("button", { name: "Select all", exact: true }).click();
  // The group partly ticked, so it is not one point: its stops merge instead.
  const block = groupBlock(dialog, "palace");
  await openStops(block).click();
  for (const title of ["Imperial Garden", "Gate of Divine Prowess"]) await logBox(dialog, title).click();
  await closeStops(block).click();
  for (const title of ["Nanjing Road", "Tianzifang", "Jing'an Temple", "Zhujiajiao"]) await logBox(dialog, title).click();
  await expect(dialog.getByText(/^20 logs · /)).toBeVisible();
  await next(page);

  await expect.poll(async () => (await settledModel(page)).route?.tiles.length).toBe(16);
  const labels = await textsOfRole(page, "tile-label");
  expect(labels.some((l) => / \+\d+$/.test(l))).toBe(true);
  expect(labels).not.toContain("故宫博物院");
  expect((await textsOfRole(page, "summary")).join(" ")).toMatch(/ · 20 stops$/);
  await shareShot(page, "share-route-20.png");
});

test("labels each tile by its city in City only", async ({ page }) => {
  await tick(page, "Lama Temple", "The Bund");
  const two = await next(page);
  await two.getByRole("radio", { name: "City only", exact: true }).click();
  await expect.poll(async () => (await shareModel(page))?.route?.tiles.map((t) => t.label)).toEqual(["北京市", "上海市"]);
});

// The route-map plan, revision 1 item 10: in e2e mode the image's map is the stand-in the trip's
// map draws from (a plain background), so the route lies on a map here, and the same image is
// drawn again for the same choices. The real map's own tests are in both-share-route-map.spec.ts.
test("draws the same image again for the same choices, on the map, credited", async ({ page }) => {
  await shareLogs(page, "Temple of Heaven", "Lama Temple", "Nanluoguxiang", "Peking duck");
  await expect.poll(async () => (await settledModel(page)).route?.decoration).toBe(false);
  const model = await settledModel(page);
  expect(model.route?.parts.every((p) => p.map !== undefined)).toBe(true);
  expect(new Set(model.texts.map((t) => t.role))).toEqual(new Set(["title", "summary", "tile-label", "mark", "credit"]));
  await expect(stepTwo(page).getByRole("button", { name: /^(Share|Download)$/ }).first()).toBeEnabled();
  const first = await preview(stepTwo(page)).screenshot({ animations: "disabled" });

  await stepTwo(page).getByRole("button", { name: "Back", exact: true }).click();
  await next(page);
  await expect(stepTwo(page).getByRole("button", { name: /^(Share|Download)$/ }).first()).toBeEnabled();
  const again = await preview(stepTwo(page)).screenshot({ animations: "disabled" });
  expect(again.equals(first)).toBe(true);
});

// sharing.md, "Trip route": with the place hidden, the drawn background, a pale pattern labelled
// by no text and credited to no one, the same for the same image.
test("draws the made-up pattern with the place hidden, labelled by no text, the same again", async ({ page }) => {
  const two = await shareLogs(page, "Temple of Heaven", "Lama Temple", "Nanluoguxiang", "Peking duck");
  await two.getByRole("radio", { name: "Hidden", exact: true }).click();
  await expect.poll(async () => (await settledModel(page)).route?.decoration).toBe(true);
  const model = await settledModel(page);
  expect(model.route?.parts.every((p) => p.map === undefined)).toBe(true);
  expect(new Set(model.texts.map((t) => t.role))).toEqual(new Set(["title", "summary", "mark"]));
  await expect(two.getByText("Loading map…")).toHaveCount(0);
  await expect(two.getByRole("button", { name: /^(Share|Download)$/ }).first()).toBeEnabled();
  const first = await preview(two).screenshot({ animations: "disabled" });

  await two.getByRole("radio", { name: "1:1", exact: true }).click();
  await two.getByRole("radio", { name: "4:5", exact: true }).click();
  await expect(two.getByRole("button", { name: /^(Share|Download)$/ }).first()).toBeEnabled();
  const again = await preview(two).screenshot({ animations: "disabled" });
  expect(again.equals(first)).toBe(true);
});
