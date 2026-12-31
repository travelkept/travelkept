import { expect, test } from "@playwright/test";
import { coverTrip, openCoverTrip } from "./cover-shared";
import { palaceGroup } from "./group-helpers";
import { chinaCities, chinaTrip, cityFromStart, groupBlock, groupBox, logBox, next, openChina, openShare, openStops, photoRow, settledModel, stepTwo } from "./share-helpers";

// Covers the user chose, on the shared image (spec/features/sharing.md, "Step 2", "Covers"): a log's
// on its route tile and as the postcard's photo at first, a group's on the tile of a group drawn as
// one point, on its block in step 1 and on a postcard of its stops. The same at either size, so
// once, at phone size; the rules with many cases are in src/domain/share-*.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const photos = async (page: Parameters<typeof settledModel>[0]) => (await settledModel(page)).photos.map((p) => p.id);

test("uses a log's chosen cover on its route tile and for its postcard", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3" }));
  const one = await openShare(page);
  await one.getByRole("button", { name: "Select all", exact: true }).click();
  await next(page);
  await expect(stepTwo(page).getByRole("radio", { name: "Trip route", exact: true })).toBeChecked();
  await expect.poll(() => photos(page)).toContain("h3");
  expect(await photos(page)).not.toContain("h1");

  await stepTwo(page).getByRole("button", { name: "Back", exact: true }).click();
  await one.getByRole("button", { name: "Clear", exact: true }).click();
  await logBox(one, "Hall of Supreme Harmony").click();
  await next(page);
  await expect.poll(() => photos(page)).toEqual(["h3"]);
  await expect(photoRow(stepTwo(page)).getByRole("button", { name: "Photo 3 of Hall of Supreme Harmony" })).toHaveAttribute("aria-pressed", "true");
});

test("starts a postcard of a group's stops on the cover chosen for the group", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup], { [`group:${palaceGroup.id}`]: "h3" }));
  const one = await openShare(page);
  await groupBox(one, "Forbidden City").click();
  await next(page);
  await stepTwo(page).getByRole("radio", { name: "Postcard", exact: true }).click();
  await expect.poll(() => photos(page)).toEqual(["h3"]);

  // Its block shows it first, as its card does.
  await stepTwo(page).getByRole("button", { name: "Back", exact: true }).click();
  await openStops(groupBlock(one, palaceGroup.id)).click();
  await expect(groupBlock(one, palaceGroup.id).locator("img").first()).toHaveJSProperty("src", await one.getByRole("checkbox", { name: "Photo 3 of Hall of Supreme Harmony" }).locator("..").locator("img").getAttribute("src"));
});

// More logs than the route's cap, so the whole-ticked group is drawn as one point.
test("shows a group's chosen cover on the one tile of the group on a long trip route", async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  const trip = chinaTrip();
  await openChina(page, { ...trip, groups: trip.groups.map((g) => ({ ...g, cover: "fc3-1" })) } as ReturnType<typeof chinaTrip>);
  const one = await openShare(page);
  await one.getByRole("button", { name: "Select all", exact: true }).click();
  await next(page);
  await expect.poll(async () => (await settledModel(page)).route?.tiles.find((t) => t.label === "故宫博物院")?.photo).toBe("fc3-1");
});
