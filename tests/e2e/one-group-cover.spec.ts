import { expect, test, type Page } from "@playwright/test";
import { anotherDevice, aTitle, chooseCoverFor, closeLog, coverTrip, expectScene, exportZip, group, groupMarker, hall, openCoverTrip, openLogViewer, palaceCard, savedCovers } from "./cover-shared";
import { startChoosingAt } from "./delete-helpers";
import { importTrip } from "./export-shared";
import { fromGroupMenu, groupNote, hideStops, palaceGroup, removeFromGroup, savedGroups, showStops, titles, undoIn } from "./group-helpers";
import { groupBlock, logBox, next, openShare, openStops, settledModel } from "./share-helpers";

// A group's own cover, the behaviour the same at either size: spec/features/timeline.md, "A group's
// own cover" (otherwise its first stop's cover, chosen or by the rule; "When the photo leaves the
// group"; "When a group divides"; one naming a photo not in its stops is ignored and dropped at the
// next save), "A group in the timeline" ("Ungroup": its chosen cover goes with it; "The note and
// Undo": Undo puts back the groups' chosen covers); spec/features/sharing.md, "Step 2" (the postcard
// of a group's photos); spec/trip-format.md (`cover` in groups). The look at each size is in
// both-group-cover.spec.ts; the rules with many cases in src/domain/cover.test.ts and
// src/domain/groups.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const groupCovers = async (page: Page) => (await savedCovers(page)).groups;

async function expand(page: Page): Promise<void> {
  await showStops(palaceCard(page)).click();
  await expect(hideStops(page)).toBeVisible();
}

// "otherwise it is its first stop's cover, chosen or by the rule".
test("the first stop's chosen cover is the group's cover while the group has none of its own", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup], { a: "a2" }));
  await expectScene(groupMarker(page), "mountain");
  await expectScene(palaceCard(page), "mountain");
});

// "A group's cover naming a photo not in its stops is ignored and dropped at the next save".
test("a group's cover in the file naming a photo outside its stops shows the first stop's cover, and the next save drops it", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup], { [`group:${palaceGroup.id}`]: "j1" }));
  await expectScene(groupMarker(page), "skyline");
  await expand(page);
  await openLogViewer(page, "a", aTitle, 2);
  await chooseCoverFor(page, aTitle);
  await expect.poll(async () => await savedCovers(page)).toEqual({ logs: { a: "a2" }, groups: {} });
  await expectScene(groupMarker(page), "mountain");
});

// "When the photo leaves the group the group's cover follows the rule again: ... its log ...
// removed from the group".
test("taking the stop holding the group's cover out of the group returns the group to the rule", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup], { [`group:${palaceGroup.id}`]: "h3" }));
  await expectScene(groupMarker(page), "hill");
  await expand(page);
  await startChoosingAt(page, "hall");
  await removeFromGroup(page).click();
  // a, alone before the hall, is left ungrouped; the group runs from c, whose cover is c1.
  await expect.poll(async () => (await savedGroups(page)).map((g) => [...g.logs].sort())).toEqual([["c", "d", "shop", "tea"]]);
  await expect.poll(() => groupCovers(page)).toEqual({});
  await expectScene(groupMarker(page), "gate");
});

// "Ungroup removes the group with its cover"; "Undo puts the groups back as they were before, their
// names, their stops and their chosen covers".
test("Ungroup takes the group's cover with it, and Undo brings it back", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup], { [`group:${palaceGroup.id}`]: "h3" }));
  await fromGroupMenu(palaceCard(page), "Ungroup");
  const note = groupNote(page, `Ungrouped ${group}`);
  await expect(note).toBeVisible();
  await expect.poll(() => savedGroups(page)).toEqual([]);
  await undoIn(note).click();
  await expect.poll(() => groupCovers(page)).toEqual({ [palaceGroup.id]: "h3" });
  await expectScene(groupMarker(page), "hill");
});

// "When a group divides, as removing stops from its middle does, the part whose stops hold the cover
// photo keeps it, and the other part's cover follows the rule".
test("dividing the group leaves its cover with the part holding the photo", async ({ page }) => {
  // The cover is d2, in d, which the later part holds.
  await openCoverTrip(page, coverTrip([palaceGroup], { [`group:${palaceGroup.id}`]: "d2" }));
  await expand(page);
  await startChoosingAt(page, "c");
  await removeFromGroup(page).click();
  await expect.poll(async () => (await savedGroups(page)).length).toBe(2);
  const parts = await savedGroups(page);
  expect(parts.find((g) => g.logs.includes("d"))?.cover).toBe("d2");
  expect(parts.find((g) => g.logs.includes("hall"))).not.toHaveProperty("cover");
});

// sharing.md, "Step 2": "When every ticked photo is in the stops of one group, the group's chosen
// cover comes before that".
test("a postcard of only the group's photos shows the group's cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup], { [`group:${palaceGroup.id}`]: "h3", a: "a2" }));
  const one = await openShare(page);
  // A group's stops are inside its block, closed at first.
  await openStops(groupBlock(one, palaceGroup.id)).click();
  for (const title of [aTitle, hall, titles.c, titles.shop, titles.d]) await logBox(one, title).click();
  const two = await next(page);
  await two.getByRole("radio", { name: "Postcard", exact: true }).click();
  await expect.poll(async () => (await settledModel(page)).photos.map((p) => p.id)).toEqual(["h3"]);
});

// trip-format.md: a group's `cover`, "written only when set".
test("a group's cover chosen is written to the trip file, and comes with the trip exported and imported on another device", async ({ page, browser }) => {
  await openCoverTrip(page, coverTrip([palaceGroup]));
  await expand(page);
  await openLogViewer(page, "hall", hall, 3);
  await chooseCoverFor(page, group);
  await expect.poll(() => groupCovers(page)).toEqual({ [palaceGroup.id]: "h3" });
  // The viewer covers the trip's menu; it stays open after a cover is chosen.
  await closeLog(page);

  const zip = await exportZip(page);
  const other = await anotherDevice(browser);
  await other.goto("/");
  await importTrip(other, zip);
  await expect(other.getByRole("heading", { name: "Beijing walk" })).toBeVisible();
  await expectScene(groupMarker(other), "hill");
  expect((await savedCovers(other)).groups).toEqual({ [palaceGroup.id]: "h3" });
  await other.context().close();
});
