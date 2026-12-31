import { expect, test } from "@playwright/test";
import { chinaCities, cityFromStart, groupBox, logBox, next, openChina, openShare, photoBox, photoChoice, photoRow, settledModel, shareModel, shareShot, stepOne, textsOfRole } from "./share-helpers";

// The postcard's photo, at phone and desktop sizes (spec/features/sharing.md, "Step 2", as the PR 7
// plan, item 2, and its revisions 1 and 3 change it): with more than one photo ticked, a "Photo" row
// of the ticked photos; the one tapped is the postcard's. At first the first ticked log's cover;
// made only from a group's stops, the group's cover (chosen for it, else its first stop's). A chosen
// photo unticked falls back. The place and date follow the chosen photo's log. The rules are in
// src/domain/share-postcard.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test.beforeEach(async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  await openChina(page);
});

const photoIds = async (page: Parameters<typeof settledModel>[0]) => (await shareModel(page))?.photos.map((p) => p.id);

test("chooses the postcard's photo from the ticked ones, starting on the log's cover", async ({ page }) => {
  const one = await openShare(page);
  await logBox(one, "Peking duck").click();
  const two = await next(page);
  await expect(two.getByRole("radio", { name: "Postcard", exact: true })).toBeChecked();

  // The cover is the second photo: the first has no coordinates of its own.
  await expect(photoRow(two).getByRole("button")).toHaveCount(3);
  await expect(photoChoice(two, 2, "Peking duck")).toHaveAttribute("aria-pressed", "true");
  await expect(photoChoice(two, 1, "Peking duck")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => photoIds(page)).toEqual(["duck-2"]);

  await photoChoice(two, 3, "Peking duck").click();
  await expect(photoChoice(two, 3, "Peking duck")).toHaveAttribute("aria-pressed", "true");
  await expect(photoChoice(two, 2, "Peking duck")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => photoIds(page)).toEqual(["duck-3"]);
  expect((await settledModel(page)).photos).toHaveLength(1);
  await shareShot(page, "share-postcard-chooser.png");

  // Unticked in step 1, the chosen photo gives way to the cover.
  await two.getByRole("button", { name: "Back", exact: true }).click();
  await photoBox(stepOne(page), 3, "Peking duck").click();
  const again = await next(page);
  await expect(photoRow(again).getByRole("button")).toHaveCount(2);
  await expect(photoChoice(again, 2, "Peking duck")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => photoIds(page)).toEqual(["duck-2"]);
});

test("offers no Photo row for a single photo", async ({ page }) => {
  const one = await openShare(page);
  await logBox(one, "Lama Temple").click();
  const two = await next(page);
  await expect(two.getByRole("radio", { name: "Postcard", exact: true })).toBeChecked();
  await expect.poll(() => photoIds(page)).toEqual(["lama-1"]);
  await expect(photoRow(two)).toHaveCount(0);
});

test("writes the chosen photo's place and date over the postcard", async ({ page }) => {
  const one = await openShare(page);
  await logBox(one, "Jingshan Park").click();
  await logBox(one, "Peking duck").click();
  const two = await next(page);
  await two.getByRole("radio", { name: "Postcard", exact: true }).click();
  await two.getByRole("radio", { name: "Exact name", exact: true }).click();
  // At first the first ticked log's cover, Jingshan Park's.
  await expect.poll(() => photoIds(page)).toEqual(["jingshan-1"]);
  await expect.poll(() => textsOfRole(page, "place")).toEqual(["Jingshan Park"]);
  expect((await textsOfRole(page, "date")).join(" ")).toContain("5 Dec");

  await photoChoice(two, 1, "Peking duck").click();
  await expect.poll(() => textsOfRole(page, "place")).toEqual(["Peking duck"]);
  expect((await textsOfRole(page, "date")).join(" ")).toContain("6 Dec");
  expect(await photoIds(page)).toEqual(["duck-1"]);
});

// Revision 3: made only from a group's stops, the group's cover; none chosen, its first stop's.
test("starts a postcard of a group's stops on the group's cover", async ({ page }) => {
  const one = await openShare(page);
  await groupBox(one, "故宫博物院").click();
  const two = await next(page);
  await two.getByRole("radio", { name: "Postcard", exact: true }).click();
  await expect.poll(() => photoIds(page)).toEqual(["fc1-1"]);
  await expect(photoChoice(two, 1, "Meridian Gate")).toHaveAttribute("aria-pressed", "true");
});
