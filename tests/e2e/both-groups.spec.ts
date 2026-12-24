import { expect, test, type Page } from "@playwright/test";
import { answerSearches, openAddPlace, panel, pasteIntoField, addButton } from "./add-place-helpers";
import { logById, shownImage } from "./card-helpers";
import { gestureHere, press, startChoosingAt } from "./delete-helpers";
import { onPhone } from "./edit-helpers";
import {
  beijingTrip, confirmGroup, dec5, dec6, dec7, forbiddenCity, groupButton, groupCard, groupCards, groupDialog, groupNote, groupsShape, hideStops, holdsFocus, moreButton, fromGroupMenu,
  nameChoice, nameChoices, nameField, openGroupTrip, palaceGroup, pinAt, ptA, removeFromGroup, renameDialog, renameGroup, savedGroupTrip, savedGroups, showStops, titles, undoIn, ungroupButton, zoomToStops,
  at, type GroupPlace, type GroupTrip,
} from "./group-helpers";
import { mapArea, pin } from "./map-helpers";
import { allCheckboxes, bar, barCancel, checkbox, expectNotChoosing, installSaveControl, reason, shot, startMerging, tick } from "./merge-helpers";
import { expectAsks, poiAsks, poiFromStart } from "./poi-helpers";

// Groups of logs in the timeline (spec/features/timeline.md, "Groups": "Making a group", "A group
// in the timeline", "When stops change"; "Choosing logs"; "Layout", the back button's layers: a
// group's dialog or its Rename, then choosing; spec/concepts.md, "Group"). The trip is
// group-helpers.ts's beijingTrip, a day at the Forbidden City with several logs in a row at
// unnamed points; what the screens offer is in group-helpers.ts. The photos are in
// both-group-open.spec.ts, the to-do list in both-group-todo.spec.ts, the read-only view in
// both-group-demo.spec.ts. The map's part (spec/features/map.md, "Groups on the map") is not here.
// The rules with many cases are in src/domain/groups.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const palace = (page: Page) => groupCard(page, "Forbidden City");

/** The card is in view; on a phone in the middle of the row. */
async function expectInMiddle(page: Page, card: ReturnType<typeof palace>): Promise<void> {
  await expect(card).toBeInViewport();
  if (onPhone()) {
    const box = await card.boundingBox();
    if (!box) throw new Error("the card is not on screen");
    const width = page.viewportSize()?.width ?? 0;
    expect(Math.abs(box.x + box.width / 2 - width / 2), "in the middle of the row").toBeLessThan(box.width / 2);
  }
}

/** Opens the palace trip with its group and expands the group. */
async function openExpanded(page: Page, trip: GroupTrip = beijingTrip([palaceGroup])): Promise<void> {
  await openGroupTrip(page, trip);
  await showStops(palace(page)).click();
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
}

// ---- Making a group

test("groups a run of logs: Group waits for two, the dialog lists the log between and waits for a name, and the card shows the group collapsed", async ({ page }) => {
  await poiFromStart(page, { otherwise: [forbiddenCity] });
  await openGroupTrip(page, beijingTrip());
  await startChoosingAt(page, "a");
  // "It waits while fewer than two logs are chosen".
  await expect(groupButton(page)).toBeDisabled();
  await tick(page, "c");
  await expect(groupButton(page)).toBeEnabled();
  await shot(page, "group-choose.png");

  await groupButton(page).click();
  // "Group N logs", counting the logs between; "Also takes in 3 logs between them", then each by its title and time.
  const dialog = groupDialog(page, 3);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Also takes in 1 log between them", { exact: true })).toBeVisible();
  await expect(dialog).toContainText(titles.hall);
  await expect(dialog).toContainText("11:42");
  // "A group needs a name: 'Group' waits while the field is empty or spaces."
  await expect(nameField(dialog)).toHaveValue("");
  await expect(confirmGroup(dialog)).toBeDisabled();
  await nameField(dialog).fill("   ");
  await expect(confirmGroup(dialog)).toBeDisabled();
  await nameField(dialog).fill("");
  // The stops' places' candidates, then what the lookup found around them.
  await expect(nameChoice(dialog, forbiddenCity.name)).toBeVisible();
  await expect(nameChoice(dialog, "Meridian Gate")).toBeVisible();
  await expect(nameChoice(dialog, "太和殿")).toBeVisible();
  expect((await nameChoices(dialog)).at(-1), "what the lookup finds comes after the stops' names").toBe(forbiddenCity.name);
  await shot(page, "group-dialog.png");

  // "Picking a name fills the field".
  await nameChoice(dialog, forbiddenCity.name).click();
  await expect(nameField(dialog)).toHaveValue("Forbidden City");
  await expect(confirmGroup(dialog)).toBeEnabled();
  // The log current just before: a stop of the group stays current, anything else gives way to a.
  const currentPin = mapArea(page).locator('[aria-current="location"]');
  const currentBefore = await currentPin.getAttribute("aria-label");
  const stopPins = [ptA, { lat: 39.915, lng: 116.397 }, { lat: 39.917, lng: 116.397 }].map((p) => `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`);
  const expectedCurrent = currentBefore !== null && stopPins.includes(currentBefore) ? currentBefore : (stopPins[0] ?? "");
  await confirmGroup(dialog).click();

  // "choosing ends, the group's card is in view, collapsed, on a phone in the middle of the row,
  // its first stop is current ..., and focus is on the card".
  await expect(dialog).toHaveCount(0);
  await expectNotChoosing(page);
  const card = palace(page);
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Forbidden City");
  await expect(card).toContainText("11:18–12:10");
  await expect(card).toContainText("3 stops · 6 photos");
  await expect(showStops(card)).toHaveText("Show 3 stops");
  for (const id of ["a", "hall", "c"]) await expect(logById(page, id)).toBeHidden();
  await expect(logById(page, "gate")).toBeAttached();
  await expectInMiddle(page, card);
  // "its first stop is current unless a stop of it already was": on a desktop the trip's first log
  // was, so a becomes current; on a phone the long press may have brought a stop to the middle.
  if (!onPhone()) expect(currentBefore).toBe("Tiananmen");
  await expect(card).toHaveAttribute("aria-current", "true");
  expect(await holdsFocus(card), "focus is on the group's card").toBe(true);
  await shot(page, "group-card.png");
  await zoomToStops(page);
  await expect(currentPin).toHaveAttribute("aria-label", expectedCurrent);

  // "'Group' saves the group in one save": the chosen logs and the one between, recorded.
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "c", "hall"] }]);
});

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

// "Layout": back closes "a group's dialog" back to choosing; "Cancel, Escape and back go back to choosing".
for (const how of ["Escape", "back", "Cancel"] as const) {
  test(`${how} closes the group's dialog back to choosing, with nothing saved`, async ({ page }) => {
    await poiFromStart(page, { otherwise: [] });
    await openGroupTrip(page, beijingTrip());
    await startChoosingAt(page, "a");
    await tick(page, "c");
    await groupButton(page).click();
    const dialog = groupDialog(page, 3);
    await nameField(dialog).fill("Forbidden City");

    if (how === "Escape") await page.keyboard.press("Escape");
    else if (how === "back") await page.goBack();
    else await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(checkbox(page, "a")).toBeChecked();
    await expect(checkbox(page, "c")).toBeChecked();
    await expect(groupButton(page)).toBeEnabled();
    await expect(groupCards(page)).toHaveCount(0);
    expect(await savedGroups(page)).toEqual([]);
    // Back once more ends choosing.
    await page.goBack();
    await expectNotChoosing(page);
  });
}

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

// "It waits ... while a chosen log, or one between them, is already a stop of a group ... a second
// line under the bar's line says why ..., naming the first such log in the timeline".
test("Group waits when a chosen log is already in a group, saying which", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  // A long press on the group's card starts choosing with none ticked and expands the group.
  await press(page, palace(page), gestureHere());
  await expect(hideStops(page)).toBeVisible();
  await tick(page, "hall");
  await tick(page, "jingshan");
  await expect(groupButton(page)).toBeDisabled();
  await expect(reason(page, `${titles.hall} at 11:42 is in Forbidden City already`)).toBeVisible();
  await shot(page, "group-waits.png");
});

test("Group waits when a log between the chosen ones is in a group, naming the first of them", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await startChoosingAt(page, "gate");
  await tick(page, "jingshan");
  await expect(groupButton(page)).toBeDisabled();
  await expect(reason(page, `${titles.a} at 11:18 is in Forbidden City already`)).toBeVisible();
});

// ---- The card, expanding and choosing

test("the group's card shows its name, time and counts, expands to its stops in order, and collapses", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const card = palace(page);
  await expect(card).toContainText("Forbidden City");
  await expect(card).toContainText("11:18–13:27");
  await expect(card).toContainText("6 stops · 9 photos");
  await expect(card).toContainText("Forbidden City · 11:18–13:27");
  // On a phone its picture is a mosaic of covers; on a desktop it shows the group's photos.
  expect(await shownImage(card), "the card shows a picture").not.toBe("");
  // No row of buttons: Rename and Ungroup are in the "⋯" menu, and there is no "All photos".
  await expect(moreButton(card)).toHaveAccessibleName("More for Forbidden City");
  await expect(renameGroup(page)).toHaveCount(0);
  await expect(ungroupButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "All photos", exact: true })).toHaveCount(0);
  for (const id of ["a", "hall", "c", "tea", "shop", "d"]) await expect(logById(page, id)).toBeHidden();
  await expect(logById(page, "jingshan")).toBeAttached();
  await shot(page, "group-collapsed.png");

  await showStops(card).click();
  await expect(hideStops(page)).toBeVisible();
  // "its stops follow the card in time order, as their own cards".
  const order = await page.locator("[data-group-id], [data-log-id]").evaluateAll((els) =>
    els.filter((e) => getComputedStyle(e).display !== "none").map((e) => e.getAttribute("data-log-id") ?? `group:${e.getAttribute("data-group-id") ?? ""}`));
  expect(order).toEqual(["gate", `group:${palaceGroup.id}`, "a", "hall", "c", "tea", "shop", "d", "jingshan", "heaven"]);
  // A stop with no photos and a stop with a place to find are stops like any other.
  await expect(logById(page, "tea")).toContainText(titles.tea);
  await expect(logById(page, "shop")).toContainText("No point on the map");
  await moreButton(card).click();
  await expect(renameGroup(page)).toBeVisible();
  await expect(ungroupButton(page)).toBeVisible();
  await shot(page, "group-expanded.png");
  await page.keyboard.press("Escape");
  await expect(renameGroup(page)).toHaveCount(0);

  await hideStops(page).click();
  await expect(showStops(card)).toHaveText("Show 6 stops");
  await expect(logById(page, "hall")).toBeHidden();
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

// "A long press, or on a desktop a right click, starts choosing logs with none ticked and expands
// the group, so its stops can be chosen; while choosing, the card has no checkbox".
test("a long press on the group's card starts choosing with none ticked and expands the group", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(allCheckboxes(page)).toHaveCount(0);
  await press(page, palace(page), gestureHere());
  await expect(barCancel(page)).toBeVisible();
  await expect(hideStops(page)).toBeVisible();
  await expect(checkbox(page, "hall")).toBeVisible();
  await expect(allCheckboxes(page)).toHaveCount(beijingTrip().logs.length);
  for (const l of beijingTrip().logs) await expect(checkbox(page, l.id)).not.toBeChecked();
  await expect(palace(page).getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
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

// "On a phone, when it is the card nearest the middle of the row, its first stop becomes current".
test("on a phone, the group's card in the middle of the row makes its first stop current", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(pin(page, "Tiananmen")).toHaveAttribute("aria-current", "location");
  await palace(page).evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  await zoomToStops(page);
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await expect(palace(page)).toHaveAttribute("aria-current", "true");
  // Still collapsed: the strip does nothing more than the row's scrolling does.
  await expect(logById(page, "a")).toBeHidden();
});

// ---- Rename

test("Rename, from the card's menu, renames the group, waiting while the name is empty, with focus back on the menu button", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openExpanded(page);
  await fromGroupMenu(palace(page), "Rename");
  const dialog = renameDialog(page);
  await expect(dialog).toBeVisible();
  await expect(nameChoice(dialog, "Meridian Gate")).toBeVisible();
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await nameField(dialog).fill("");
  await expect(save).toBeDisabled();
  await nameField(dialog).fill("   ");
  await expect(save).toBeDisabled();
  await nameField(dialog).fill("Palace Museum");
  await shot(page, "group-rename.png");
  await save.click();

  await expect(dialog).toHaveCount(0);
  await expect(groupCard(page, "Palace Museum")).toHaveCount(1);
  await expect(palace(page)).toHaveCount(0);
  await expect(moreButton(groupCard(page, "Palace Museum"))).toBeFocused();
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Palace Museum", logs: ["a", "d"] }]);
});

for (const how of ["back", "Escape", "Cancel"] as const) {
  test(`${how} closes the group's Rename with nothing changed`, async ({ page }) => {
    await openExpanded(page);
    await fromGroupMenu(palace(page), "Rename");
    const dialog = renameDialog(page);
    await nameField(dialog).fill("Something else");
    if (how === "Escape") await page.keyboard.press("Escape");
    else if (how === "back") await page.goBack();
    else await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(palace(page)).toHaveCount(1);
    await expect(hideStops(page)).toBeVisible();
    await expect(moreButton(palace(page))).toBeFocused();
    expect(await groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
  });
}

// ---- Ungroup

test("Ungroup, from the card's menu, removes the group at once, leaving its stops in view, and Undo puts it back expanded", async ({ page }) => {
  await openExpanded(page);
  await fromGroupMenu(palace(page), "Ungroup");

  await expect(groupCards(page)).toHaveCount(0);
  for (const id of ["a", "hall", "c", "tea", "shop", "d"]) await expect(logById(page, id)).toBeVisible();
  expect(await holdsFocus(logById(page, "a")), "focus is on the first stop's card").toBe(true);
  const note = groupNote(page, "Ungrouped Forbidden City");
  await expect(note).toBeVisible();
  await shot(page, "group-ungrouped.png");
  await expect.poll(() => savedGroups(page)).toEqual([]);
  // "Grouping changes no log, place or photo, and ungrouping changes none back."
  const after = await savedGroupTrip(page);
  expect(after.logs).toEqual(beijingTrip().logs);
  expect(after.places).toEqual(beijingTrip().places);
  expect(after.photos.map((p) => [p.id, p.logId])).toEqual(beijingTrip().photos.map((p) => [p.id, p.logId]));

  await undoIn(note).click();
  await expect(palace(page)).toHaveCount(1);
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
});

// ---- Removing stops

test("removing a stop from the middle leaves two groups of the same name, and Undo puts the one back", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "c");
  // "when every chosen log is a stop of one group, the bar offers 'Remove from group' in Group's place".
  await expect(removeFromGroup(page)).toBeEnabled();
  await expect(groupButton(page)).toHaveCount(0);
  await shot(page, "group-remove-choose.png");
  await removeFromGroup(page).click();

  await expectNotChoosing(page);
  const note = groupNote(page, "Removed 1 stop from Forbidden City");
  await expect(note).toBeVisible();
  await expect(palace(page)).toHaveCount(2);
  await expect(palace(page).nth(0)).toContainText("2 stops · 5 photos");
  await expect(palace(page).nth(1)).toContainText("3 stops · 3 photos");
  // "Groups left from an expanded group stay expanded."
  await expect(hideStops(page)).toHaveCount(2);
  await expect(logById(page, "c")).toBeVisible();
  expect(await holdsFocus(logById(page, "c")), "focus is on the removed stop's card").toBe(true);
  await shot(page, "group-removed.png");
  // "Each part records the stops it holds then."
  await expect.poll(() => groupsShape(page)).toEqual([
    { name: "Forbidden City", logs: ["a", "hall"] },
    { name: "Forbidden City", logs: ["d", "shop", "tea"] },
  ]);

  await undoIn(note).click();
  await expect(palace(page)).toHaveCount(1);
  await expect(palace(page)).toContainText("6 stops · 9 photos");
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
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

// ---- When stops change

// "A log that comes to lie inside the span joins: ... a log added by hand"; "A log joining is not recorded".
test("a place added by hand at a time inside the group joins it", async ({ page }) => {
  await openExpanded(page);
  await openAddPlace(page);
  await answerSearches(page, []);
  await pasteIntoField(page, "39.9160, 116.3971");
  await panel(page).getByLabel("Date", { exact: true }).fill(dec5);
  await panel(page).getByLabel("Time", { exact: true }).fill("12:15");
  await addButton(page).click();
  await expect(panel(page)).toHaveCount(0);

  await expect(palace(page)).toContainText("7 stops · 9 photos");
  // It stands among the stops, between c and the tea break.
  const added = page.locator("[data-log-id]").filter({ hasText: "39.916, 116.397" });
  await expect(added).toBeVisible();
  const order = await page.locator("[data-log-id]").evaluateAll((els) => els.map((e) => e.textContent.includes("39.916, 116.397") ? "added" : (e.getAttribute("data-log-id") ?? "")));
  expect(order.indexOf("added")).toBe(order.indexOf("c") + 1);
  await hideStops(page).click();
  await expect(added).toBeHidden();
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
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
