import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { startChoosingAt } from "./delete-helpers";
import { openTodo, backToTrip } from "./edit-helpers";
import { at, beijingTrip, confirmGroup, dec5, dec6, dec7, forbiddenCity, fromGroupMenu, groupButton, groupCard, groupDialog, groupNote, groupsShape, hideStops, nameChoice, nameField, openGroupTrip, palaceGroup, removeFromGroup, renameDialog, savedGroupTrip, savedGroups, showStops, undoIn, type GroupPlace, type GroupTrip } from "./group-helpers";
import { goOffline } from "./map-helpers";
import { installSaveControl, startHeldExport, tick } from "./merge-helpers";
import { brokenFailure, busyFailure, poiAsks, poiFromStart, setPoi } from "./poi-helpers";
import { palace, parkGroup, park, openExpanded } from "./group-more-shared";

// More of groups of logs (spec/features/timeline.md, "Groups": "Making a group", "A group in the
// timeline", "The note and Undo"; spec/features/photo-import.md, "Name places", "Stops of a
// group"), the cases both-groups.spec.ts and its neighbours leave out. The trip is
// group-helpers.ts's beijingTrip: the palace group "Forbidden City" runs from a (11:18) to d
// (12:40), six stops (a, hall, c, tea, shop, d) and nine photos, with gate (Tiananmen, 10:30)
// before it and jingshan (15:00) after.
test.use({ timezoneId: "Asia/Shanghai" });

const holdSaving = (page: Page) => page.evaluate(() => Object.assign(window, { holdSaving: true }));
/** Lets the held save go on. Polls from the test, so it works with the page's clock installed. */
async function releaseSaving(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function")).toBe(true);
  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
}

test("'Remove from group' waits while the trip has work running", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "c");
  await expect(removeFromGroup(page)).toBeEnabled();
  await startHeldExport(page);
  await expect(removeFromGroup(page)).toBeDisabled();
});

// "Undo waits while the trip has work running, and the note stays meanwhile: its few seconds count
// from when the work ends."
test("Undo waits while the trip saves another change, and the note stays until a few seconds after it is saved", async ({ page }) => {
  await installSaveControl(page);
  await page.clock.install();
  await openGroupTrip(page, beijingTrip([palaceGroup, parkGroup]));
  await fromGroupMenu(palace(page), "Ungroup");
  const note = groupNote(page, "Ungrouped Forbidden City");
  await expect(note).toBeVisible();
  await expect.poll(async () => (await savedGroups(page)).map((g) => g.name)).toEqual(["Park and temple"]);

  // Another change, its save held: renaming the other group.
  await holdSaving(page);
  await fromGroupMenu(park(page), "Rename");
  const dialog = renameDialog(page);
  await nameField(dialog).fill("Afternoon and morning");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(undoIn(note)).toBeDisabled();
  await page.clock.fastForward(15_000);
  await expect(note, "stays while the work runs").toBeVisible();
  await expect(undoIn(note)).toBeDisabled();

  await releaseSaving(page);
  await expect(groupCard(page, "Afternoon and morning")).toHaveCount(1);
  await expect(undoIn(note)).toBeEnabled();
  await page.clock.fastForward(2_000);
  await expect(note, "its seconds count from when the work ended").toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(note).toHaveCount(0);
});

// ---- The note and Undo

// "a newer note of any kind replaces it, and only the latest can be undone".
test("a second Ungroup's note replaces the first, and only the latest is undone", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup, parkGroup]));
  await fromGroupMenu(palace(page), "Ungroup");
  await expect(groupNote(page, "Ungrouped Forbidden City")).toBeVisible();
  await fromGroupMenu(park(page), "Ungroup");
  await expect(groupNote(page, "Ungrouped Park and temple")).toBeVisible();
  await expect(groupNote(page, "Ungrouped Forbidden City")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(1);

  await undoIn(groupNote(page, "Ungrouped Park and temple")).click();
  await expect(park(page)).toHaveCount(1);
  await expect(palace(page)).toHaveCount(0);
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Park and temple", logs: ["heaven", "jingshan"] }]);
});

test("Ungroup's note replaces the to-do list's 'Removed from to do', whose Undo is then gone", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup, parkGroup]));
  await openTodo(page);
  await page.getByRole("button", { name: "Fine as is", exact: true }).click();
  await expect(groupNote(page, "Removed from to do")).toHaveCount(1);
  await expect.poll(async () => (await savedGroupTrip(page)).places.filter((p) => p.noNameNeeded === true).length).toBe(3);
  await backToTrip(page);

  await fromGroupMenu(park(page), "Ungroup");
  await expect(groupNote(page, "Ungrouped Park and temple")).toBeVisible();
  await expect(groupNote(page, "Removed from to do")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(1);
  await undoIn(groupNote(page, "Ungrouped Park and temple")).click();
  await expect(park(page)).toHaveCount(1);
  // The older note's change stays.
  await expect.poll(async () => (await savedGroupTrip(page)).places.filter((p) => p.noNameNeeded === true).length).toBe(3);
});

test("the to-do list's 'Removed from to do' replaces Ungroup's note, whose Undo is then gone", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup, parkGroup]));
  await fromGroupMenu(park(page), "Ungroup");
  await expect(groupNote(page, "Ungrouped Park and temple")).toBeVisible();
  await openTodo(page);
  await page.getByRole("button", { name: "Fine as is", exact: true }).click();
  await expect(groupNote(page, "Removed from to do")).toHaveCount(1);
  await expect(groupNote(page, "Ungrouped Park and temple")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(1);
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
});

test("Undo of a removal from an expanded group puts the group back expanded", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "c");
  await removeFromGroup(page).click();
  const note = groupNote(page, "Removed 1 stop from Forbidden City");
  await expect(note).toBeVisible();
  await undoIn(note).click();
  await expect(palace(page)).toHaveCount(1);
  await expect(hideStops(page)).toHaveCount(1);
  await expect(logById(page, "hall")).toBeVisible();
});

// "There is no row of buttons on the card"; "Choosing otherwise starts as it always does".
test("groups bring no button to start choosing", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const timeline = page.getByRole("region", { name: "Logs by day" });
  const choose = timeline.getByRole("button", { name: /^(Choose|Select)\b/ });
  await expect(choose).toHaveCount(0);
  await showStops(palace(page)).click();
  await expect(hideStops(page)).toBeVisible();
  await expect(choose).toHaveCount(0);
});

// "Any logs can be grouped: ... logs on more than one day."
test("logs on either side of midnight are grouped through the dialog", async ({ page }) => {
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
  };
  await poiFromStart(page, { otherwise: [] });
  await openGroupTrip(page, trip);
  await startChoosingAt(page, "stall");
  await tick(page, "lane");
  await expect(groupButton(page)).toBeEnabled();
  await groupButton(page).click();
  const dialog = groupDialog(page, 2);
  await nameField(dialog).fill("Night market");
  await confirmGroup(dialog).click();

  const card = groupCard(page, "Night market");
  await expect(card).toContainText("23:30");
  await expect(card).toContainText("+1");
  await expect(card).toContainText("2 stops");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 3"]);
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Night market", logs: ["lane", "stall"] }]);
});

// ---- The dialog's lookup ("The dialog": "its lines while it waits, offline, busy or failed are
// those of 'Help with the name'"; timeline.md, "Editing a log", "Help with the name").

const looking = "Looking up nearby places";
const busyLine = "Couldn't look up nearby places: the map service is busy.";
const noAnswerLine = "Couldn't look up nearby places: the map service didn't answer.";
const failedLine = "Couldn't look up nearby places: something went wrong with the map service.";
const offlineLine = "No network, so nearby places can't be looked up.";
const viewDetails = (where: Locator) => where.getByRole("button", { name: "View details", exact: true });

/** Chooses a, hall and c and opens the group's dialog. */
async function openDialog(page: Page): Promise<Locator> {
  await startChoosingAt(page, "a");
  await tick(page, "c");
  await groupButton(page).click();
  const dialog = groupDialog(page, 3);
  await expect(dialog).toBeVisible();
  return dialog;
}

test("while the dialog's lookup waits it says so, then offers what it found", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await setPoi(page, { otherwise: [forbiddenCity], afterMs: 1500 });
  const dialog = await openDialog(page);
  await expect(dialog.getByText(looking)).toBeVisible();
  // The stops' own names do not wait for it.
  await expect(nameChoice(dialog, "Meridian Gate")).toBeVisible();
  await expect(nameChoice(dialog, forbiddenCity.name)).toBeVisible({ timeout: 5000 });
  await expect(dialog.getByText(looking)).toHaveCount(0);
});

test("a busy service says so in the dialog, with no details, the stops' names still offered", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await setPoi(page, { fail: busyFailure });
  const dialog = await openDialog(page);
  await expect(dialog.getByText(busyLine, { exact: true })).toBeVisible();
  await expect(viewDetails(dialog)).toHaveCount(0);
  await expect(nameChoice(dialog, "Meridian Gate")).toBeVisible();
  await expect(nameChoice(dialog, forbiddenCity.name)).toHaveCount(0);
});

test("a service that does not answer is said so in the dialog", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await setPoi(page, { otherwise: [forbiddenCity], afterMs: 4500 });
  const dialog = await openDialog(page);
  await expect(dialog.getByText(noAnswerLine, { exact: true })).toBeVisible({ timeout: 8000 });
  await expect(viewDetails(dialog)).toHaveCount(0);
  await page.waitForTimeout(2000);
  await expect(nameChoice(dialog, forbiddenCity.name), "the late answer never shows").toHaveCount(0);
});

test("any other failure says something went wrong in the dialog, with the whole error a click away", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await setPoi(page, { fail: brokenFailure });
  const dialog = await openDialog(page);
  await expect(dialog.getByText(failedLine, { exact: true })).toBeVisible();
  await viewDetails(dialog).click();
  await expect(dialog).toContainText("Overpass answered 500");
  await expect(nameChoice(dialog, "Meridian Gate")).toBeVisible();
});

test("offline, the dialog asks nothing and says there is no network", async ({ page, context }) => {
  await openGroupTrip(page, beijingTrip());
  await setPoi(page, { otherwise: [forbiddenCity] });
  // Offline after the long press: the touch it sends through its own browser session brings the
  // network back on a phone.
  await startChoosingAt(page, "a");
  await tick(page, "c");
  const before = (await poiAsks(page)).length;
  await goOffline(page, context);
  await groupButton(page).click();
  const dialog = groupDialog(page, 3);
  await expect(dialog.getByText(offlineLine, { exact: true })).toBeVisible();
  await expect(nameChoice(dialog, "Meridian Gate")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await poiAsks(page)).toHaveLength(before);
  await expect(nameChoice(dialog, forbiddenCity.name)).toHaveCount(0);
  await context.setOffline(false);
});

// ---- The to-do list (photo-import.md, "Stops of a group")

// "'Name them' shows the usual rows in its place ...; they stay shown while the list is open."
test("the rows 'Name them' shows stay shown while the list is open, and the group's row is back when it opens again", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openTodo(page);
  const list = page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
  const rows = list.getByRole("listitem");
  await list.getByRole("listitem").filter({ hasText: "Forbidden City: 3 unnamed stops" }).getByRole("button", { name: "Name them", exact: true }).click();
  await expect(rows).toHaveCount(3);

  // Two rows of the group's stops are left, which would make a group's row if worked out afresh.
  await rows.filter({ hasText: "11:18" }).getByRole("button", { name: "No name needed", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "12:10" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "12:40" })).toHaveCount(1);
  await expect(list).not.toContainText("unnamed stops");
  await page.waitForTimeout(500);
  await expect(rows).toHaveCount(2);

  await backToTrip(page);
  await openTodo(page);
  await expect(rows.filter({ hasText: "Forbidden City: 2 unnamed stops" })).toHaveCount(1);
});
