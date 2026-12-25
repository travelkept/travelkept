import { expect, test } from "@playwright/test";
import { logById, shownImage } from "./card-helpers";
import { startChoosingAt } from "./delete-helpers";
import { beijingTrip, confirmGroup, dec5, dec6, dec7, forbiddenCity, groupButton, groupCard, groupCards, groupDialog, groupNote, groupsShape, hideStops, fromGroupMenu, nameChoice, nameChoices, nameField, openGroupTrip, palaceGroup, removeFromGroup, savedGroups, showStops, titles, at, type GroupPlace, type GroupTrip } from "./group-helpers";
import { bar, checkbox, installSaveControl, reason, startMerging, tick } from "./merge-helpers";
import { expectAsks, poiAsks, poiFromStart } from "./poi-helpers";
import { palace, openExpanded } from "./groups-shared";

// Groups of logs in the timeline (spec/features/timeline.md, "Groups": "Making a group", "A group
// in the timeline", "When stops change"; "Choosing logs"; "Layout", the back button's layers: a
// group's dialog or its Rename, then choosing; spec/concepts.md, "Group"). The trip is
// group-helpers.ts's beijingTrip, a day at the Forbidden City with several logs in a row at
// unnamed points; what the screens offer is in group-helpers.ts. The photos are in
// both-group-open.spec.ts, the to-do list in both-group-todo.spec.ts, the read-only view in
// both-group-demo.spec.ts. The map's part (spec/features/map.md, "Groups on the map") is not here.
// The rules with many cases are in src/domain/groups.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test("a name can be typed in place of one picked", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openGroupTrip(page, beijingTrip());
  await startChoosingAt(page, "gate");
  await tick(page, "a");
  await groupButton(page).click();
  const dialog = groupDialog(page, 2);
  await nameChoice(dialog, "Meridian Gate").click();
  await nameField(dialog).fill("Front of the palace");
  await confirmGroup(dialog).click();
  await expect(groupCard(page, "Front of the palace")).toContainText("2 stops · 3 photos");
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Front of the palace", logs: ["a", "gate"] }]);
});

// "The dialog": the stops' places' names and candidates, "the ones named or offered for the most
// stops first", each once; then what the lookup finds; the lookup made once, when the dialog opens.
test("offers each name once, the one offered for the most stops first, then what the lookup finds, looked up once", async ({ page }) => {
  await poiFromStart(page, { otherwise: [forbiddenCity] });
  await openGroupTrip(page, beijingTrip());
  expect(await poiAsks(page)).toEqual([]);
  await startChoosingAt(page, "a");
  await tick(page, "d");
  await groupButton(page).click();
  const dialog = groupDialog(page, 6);
  await expect(dialog.getByText("Also takes in 4 logs between them", { exact: true })).toBeVisible();
  for (const t of [titles.hall, titles.c, titles.tea, titles.shop, "11:42", "12:10", "12:25", "12:30"]) await expect(dialog).toContainText(t);
  await expect(nameChoice(dialog, forbiddenCity.name)).toBeVisible();
  // Meridian Gate is offered at a's and d's points, 太和殿 at the hall's only.
  expect(await nameChoices(dialog)).toEqual(["Meridian Gate", "太和殿", "Forbidden City"]);
  await expectAsks(page, 1, "the lookup is made once, when the dialog opens");
});

test("with no stop at a place, the dialog looks nothing up", async ({ page }) => {
  await poiFromStart(page, { otherwise: [forbiddenCity] });
  await openGroupTrip(page, beijingTrip());
  await startChoosingAt(page, "tea");
  await tick(page, "shop");
  await groupButton(page).click();
  const dialog = groupDialog(page, 2);
  await expect(nameField(dialog)).toBeVisible();
  await page.waitForTimeout(800);
  expect(await poiAsks(page)).toEqual([]);
  expect(await nameChoices(dialog)).toEqual([]);
  // "Any logs can be grouped": a log written by hand and a place to find.
  await nameField(dialog).fill("Break");
  await confirmGroup(dialog).click();
  await expect(groupCard(page, "Break")).toContainText("2 stops · 1 photo");
});

test("a save that fails shows the error and leaves the trip and the choice as they were", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [] });
  await openGroupTrip(page, beijingTrip());
  await startChoosingAt(page, "a");
  await tick(page, "c");
  await groupButton(page).click();
  const dialog = groupDialog(page, 3);
  await nameField(dialog).fill("Forbidden City");
  await page.evaluate(() => { (window as unknown as { failSaving: boolean }).failSaving = true; });
  await confirmGroup(dialog).click();

  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(groupCards(page)).toHaveCount(0);
  await expect(logById(page, "hall")).toBeVisible();
  await expect(checkbox(page, "a")).toBeChecked();
  await expect(checkbox(page, "c")).toBeChecked();
  expect(await savedGroups(page)).toEqual([]);
});

test("Group waits when a log between the chosen ones is in a group, naming the first of them", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await startChoosingAt(page, "gate");
  await tick(page, "jingshan");
  await expect(groupButton(page)).toBeDisabled();
  await expect(reason(page, `${titles.a} at 11:18 is in Forbidden City already`)).toBeVisible();
});

// "Groups are collapsed when the trip opens ...; it is not saved."
test("an expanded group is collapsed again when the trip is opened again", async ({ page }) => {
  await openExpanded(page);
  await page.reload();
  await expect(showStops(palace(page))).toHaveText("Show 6 stops");
  await expect(logById(page, "hall")).toBeHidden();
  expect(await groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
});

test("a group of logs without photos shows '2 stops', with no picture", async ({ page }) => {
  const wangfujing: GroupPlace = { id: "wfj", lat: 39.914, lng: 116.411, name: "Wangfujing", source: "search" };
  const trip = beijingTrip([{ id: "grp-evening", name: "Evening", logs: ["walk", "dinner"] }], {
    places: [wangfujing],
    logs: [
      { id: "walk", time: at(dec5, "16:00"), createdAt: at(dec5, "16:00").instant, title: "Walk east" },
      { id: "dinner", time: at(dec5, "18:00"), createdAt: at(dec5, "18:00").instant, placeId: "wfj", description: "Duck" },
    ],
  });
  await openGroupTrip(page, trip);
  const card = groupCard(page, "Evening");
  await expect(card).toContainText("2 stops");
  await expect(card).not.toContainText("photo");
  expect(await shownImage(card), "no picture").toBe("");
  await showStops(card).click();
  await expect(logById(page, "dinner")).toBeVisible();
});

test("while choosing, a tap on a collapsed group's card expands it and ticks nothing", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await startMerging(page);
  await expect(showStops(palace(page))).toBeVisible();
  await expect(palace(page).getByRole("checkbox")).toHaveCount(0);
  await palace(page).getByText("Forbidden City").first().click();
  await expect(hideStops(page)).toBeVisible();
  await expect(checkbox(page, "a")).not.toBeChecked();
  await expect(bar(page)).toBeVisible();
});

test("removing two stops says so, and a side left with one stop leaves it ungrouped", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([{ ...palaceGroup, logs: ["a", "c"] }]));
  await showStops(palace(page)).click();
  await startChoosingAt(page, "hall");
  await tick(page, "c");
  await removeFromGroup(page).click();
  await expect(groupNote(page, "Removed 2 stops from Forbidden City")).toBeVisible();
  await expect(groupCards(page)).toHaveCount(0);
  await expect.poll(() => savedGroups(page)).toEqual([]);
});

// "It goes when choosing logs starts, so a stop cannot be grouped again before Undo."
test("the note goes when choosing starts", async ({ page }) => {
  await openExpanded(page);
  await fromGroupMenu(palace(page), "Ungroup");
  await expect(groupNote(page, "Ungrouped Forbidden City")).toBeVisible();
  await startChoosingAt(page, "jingshan");
  await expect(groupNote(page, "Ungrouped Forbidden City")).toHaveCount(0);
});

// "Across midnight": the group sits in its first stop's day, its time marked "+1"; a day whose
// only logs are stops of a group in an earlier day shows no heading, and is counted.
test("a group across midnight sits in its first day with '+1', and the next day shows no heading", async ({ page }) => {
  const stall: GroupPlace = { id: "stall", lat: 39.9137, lng: 116.4116, source: "inferred" };
  const lane: GroupPlace = { id: "lane", lat: 39.9142, lng: 116.4125, source: "inferred" };
  const trip: GroupTrip = {
    schemaVersion: 1,
    trip: { id: "beijing-night", name: "Beijing night", homeZone: "Asia/Shanghai" },
    places: [stall, lane, { id: "heaven", lat: 39.8822, lng: 116.4066, name: "Temple of Heaven", source: "search" }],
    logs: [
      { id: "eve", time: at(dec5, "21:00"), createdAt: at(dec5, "21:00").instant, placeId: "heaven" },
      { id: "stall", time: at(dec5, "23:30"), createdAt: at(dec5, "23:30").instant, placeId: "stall" },
      { id: "lane", time: at(dec6, "00:40"), createdAt: at(dec6, "00:40").instant, placeId: "lane" },
      { id: "morning", time: at(dec7, "09:00"), createdAt: at(dec7, "09:00").instant, placeId: "heaven" },
    ],
    photos: [],
    groups: [{ id: "grp-night", name: "Night market", logs: ["stall", "lane"] }],
  };
  await openGroupTrip(page, trip);
  const card = groupCard(page, "Night market");
  await expect(card).toContainText("23:30");
  await expect(card).toContainText("+1");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 3"]);
  await showStops(card).click();
  await expect(logById(page, "lane")).toBeVisible();
  await expect(logById(page, "lane")).toContainText("+1");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 3"]);
});

// "Group, Rename, Ungroup and 'Remove from group' wait while the trip has work running."
test("Group waits while the trip has work running", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await startChoosingAt(page, "a");
  await tick(page, "c");
  await expect(groupButton(page)).toBeEnabled();
  await page.evaluate(() => { FileSystemFileHandle.prototype.getFile = () => new Promise<File>(() => undefined); });
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByText("Export trip", { exact: true }).click();
  await expect(groupButton(page)).toBeDisabled();
});
