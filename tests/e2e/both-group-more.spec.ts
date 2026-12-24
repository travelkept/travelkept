import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { confirmDelete, deleteButton, openDelete, startChoosingAt } from "./delete-helpers";
import { descriptionField, onPhone, openEdit, openTodo, saveButton, savedLog, backToTrip } from "./edit-helpers";
import {
  at, beijingTrip, confirmGroup, dec5, dec6, dec7, forbiddenCity, fromGroupMenu, groupButton, groupCard, groupCards, groupDialog, groupNote, groupsShape, hideStops, holdsFocus,
  moreButton, nameChoice, nameField, openGroup, openGroupTrip, palaceGroup, pinAt, ptA, removeFromGroup, renameDialog, renameGroup, savedGroupTrip, savedGroups, showStops, titles, undoIn, zoomToStops,
  ungroupButton, type GroupPlace, type GroupTrip,
} from "./group-helpers";
import { boxesNow } from "./layout-helpers";
import { goOffline, makeCurrent, mapArea, pin, settledCentre } from "./map-helpers";
import { barCancel, expectNotChoosing, installSaveControl, mergeButton, openConfirm, startHeldExport, tick } from "./merge-helpers";
import { brokenFailure, busyFailure, poiAsks, poiFromStart, setPoi } from "./poi-helpers";

// More of groups of logs (spec/features/timeline.md, "Groups": "Making a group", "A group in the
// timeline", "The note and Undo"; spec/features/photo-import.md, "Name places", "Stops of a
// group"), the cases both-groups.spec.ts and its neighbours leave out. The trip is
// group-helpers.ts's beijingTrip: the palace group "Forbidden City" runs from a (11:18) to d
// (12:40), six stops (a, hall, c, tea, shop, d) and nine photos, with gate (Tiananmen, 10:30)
// before it and jingshan (15:00) after.
test.use({ timezoneId: "Asia/Shanghai" });

const palace = (page: Page) => groupCard(page, "Forbidden City");
const ptB = { lat: 39.915, lng: 116.397 };
const ptC = { lat: 39.917, lng: 116.397 };

/** A second group, over Jingshan Park and the Temple of Heaven the next morning. */
const parkGroup = { id: "grp-park", name: "Park and temple", logs: ["jingshan", "heaven"] };
const park = (page: Page) => groupCard(page, "Park and temple");

/** Opens the palace trip with its group and expands the group. */
async function openExpanded(page: Page, trip: GroupTrip = beijingTrip([palaceGroup])): Promise<void> {
  await openGroupTrip(page, trip);
  await showStops(palace(page)).click();
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
}

/**
 * Checks that the card's "⋯" item waits: the "⋯" button is disabled, or its menu holds the item
 * disabled or not at all. Closes the menu.
 */
async function expectGroupItemWaits(card: Locator, item: (page: Page) => Locator): Promise<void> {
  const page = card.page();
  const more = moreButton(card);
  if ((await more.count()) === 0 || (await more.isDisabled())) return;
  await more.click();
  await expect.poll(async () => (await item(page).count()) === 0 || (await item(page).first().isDisabled()), { message: "the menu item waits" }).toBe(true);
  await page.keyboard.press("Escape");
}

/** The log whose card is nearest the middle of the phone's row: the current one there. */
const middleOfRow = (page: Page) =>
  page.getByRole("region", { name: "Logs by day" }).evaluate((row) => {
    const box = row.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    let nearest = "";
    let best = Infinity;
    for (const card of row.querySelectorAll("[data-log-id]")) {
      const b = card.getBoundingClientRect();
      const d = Math.abs(b.left + b.width / 2 - middle);
      if (d < best) [best, nearest] = [d, card.getAttribute("data-log-id") ?? ""];
    }
    return nearest;
  });

/** The log is current: on a desktop its card is marked so; on a phone its card is the row's middle one. */
async function expectCurrent(page: Page, logId: string): Promise<void> {
  if (onPhone()) await expect.poll(() => middleOfRow(page), { message: `${logId} is current`, timeout: 10_000 }).toBe(logId);
  else await expect(logById(page, logId)).toHaveAttribute("aria-current", "true");
}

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

// ---- Waiting while work runs (last bullet of "The note and Undo")

test("Rename and Ungroup wait while the trip has work running", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await moreButton(palace(page)).click();
  await expect(renameGroup(page)).toBeEnabled();
  await expect(ungroupButton(page)).toBeEnabled();
  await page.keyboard.press("Escape");

  await startHeldExport(page);
  await expectGroupItemWaits(palace(page), renameGroup);
  await expectGroupItemWaits(palace(page), ungroupButton);
  expect(await groupCards(page).count()).toBe(1);
});

test("'Remove from group' waits while the trip has work running", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "c");
  await expect(removeFromGroup(page)).toBeEnabled();
  await startHeldExport(page);
  await expect(removeFromGroup(page)).toBeDisabled();
});

// "Rename and Ungroup also wait while logs are being chosen".
test("Rename and Ungroup wait while logs are being chosen", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "jingshan");
  await expectGroupItemWaits(palace(page), renameGroup);
  await expectGroupItemWaits(palace(page), ungroupButton);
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

// "Undo puts the groups back as they were before, ... expanded or collapsed as they were."
test("Ungroup from a collapsed card leaves the stops in view with focus on the first, and Undo puts the group back collapsed", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(showStops(palace(page))).toBeVisible();
  await fromGroupMenu(palace(page), "Ungroup");

  // "removes the group at once, leaving its stops as they were and in view, with focus on the first stop's card".
  await expect(groupCards(page)).toHaveCount(0);
  for (const id of ["a", "hall", "c", "tea", "shop", "d"]) await expect(logById(page, id)).toBeVisible();
  await expect(logById(page, "a")).toBeInViewport();
  expect(await holdsFocus(logById(page, "a")), "focus is on the first stop's card").toBe(true);

  await undoIn(groupNote(page, "Ungrouped Forbidden City")).click();
  await expect(palace(page)).toHaveCount(1);
  await expect(showStops(palace(page))).toHaveText("Show 6 stops");
  await expect(hideStops(page)).toHaveCount(0);
  await expect(logById(page, "hall")).toBeHidden();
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

// ---- Anything that shows a stop of a collapsed group expands it first ("The current log")

test("a visit chosen on a pin's card that is a stop of a collapsed group expands it", async ({ page }) => {
  // A second visit to Tiananmen, inside the palace's span: a stop.
  const trip = beijingTrip([palaceGroup], { logs: [{ id: "back", time: at(dec5, "12:20"), createdAt: at(dec5, "12:20").instant, placeId: "tiananmen", title: "Back at the gate" }] });
  await openGroupTrip(page, trip);
  await expect(showStops(palace(page))).toHaveText("Show 7 stops");
  await pin(page, "Tiananmen, 2 visits").click();
  const visits = mapArea(page).getByRole("list", { name: "Tiananmen", exact: true }).getByRole("button");
  await expect(visits).toHaveCount(2);
  await visits.nth(1).click();

  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "back")).toBeInViewport();
  await expectCurrent(page, "back");
});

test("a marker selected on the map at a stop of a collapsed group expands it", async ({ page }) => {
  // A stop at a place of its own, away from the palace's crowded pins, inside the group's span.
  const garden: GroupPlace = { id: "garden", lat: 39.9, lng: 116.37, name: "Side garden", source: "search" };
  await openGroupTrip(page, beijingTrip([palaceGroup], { places: [garden], logs: [{ id: "garden", time: at(dec5, "12:15"), createdAt: at(dec5, "12:15").instant, placeId: "garden" }] }));
  await expect(showStops(palace(page))).toHaveText("Show 7 stops");
  await pin(page, "Side garden").click();
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "garden")).toBeInViewport();
  await expect(pin(page, "Side garden")).toHaveAttribute("aria-current", "location");
  await expectCurrent(page, "garden");
});

test("a delete leaving a stop of a collapsed group current expands it", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(pin(page, "Tiananmen")).toHaveAttribute("aria-current", "location");
  await startChoosingAt(page, "gate");
  const dialog = await openDelete(page, "Delete 1 log and 1 photo?");
  await confirmDelete(dialog).click();
  // "the first log after it that is left becomes current": a, the palace's first stop.
  await expect(logById(page, "gate")).toHaveCount(0);
  await zoomToStops(page);
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "a")).toBeInViewport();
});

test("a merge leaving a stop of a collapsed group current expands it", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await startChoosingAt(page, "gate");
  await showStops(palace(page)).click();
  await tick(page, "a");
  // Collapsed again before merging.
  await hideStops(page).click();
  await expect(showStops(palace(page))).toBeVisible();
  const dialog = await openConfirm(page, 2);
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  // "merging across a group's edge ... grows the group to the merged log", which is current.
  await expectNotChoosing(page);
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "gate")).toBeInViewport();
  await expect(palace(page)).toContainText("10:30–13:27");
  await expectCurrent(page, "gate");
});

// ---- Expanding

// "which are open is kept while the trip stays open, also when the width crosses between the arrangements".
test("an expanded group stays expanded when the width crosses between phone and desktop", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup, parkGroup]));
  await showStops(palace(page)).click();
  await expect(hideStops(page)).toHaveCount(1);
  const other = onPhone() ? { width: 1280, height: 800 } : { width: 412, height: 839 };
  const back = page.viewportSize() ?? { width: 1280, height: 800 };

  await page.setViewportSize(other);
  await expect(hideStops(palace(page))).toBeVisible();
  await expect(showStops(park(page))).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
  await expect(logById(page, "heaven")).toBeHidden();

  await page.setViewportSize(back);
  await expect(hideStops(palace(page))).toBeVisible();
  await expect(showStops(park(page))).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
});

/**
 * Which way the chevron points as drawn on screen: a glyph ("▸", "◂", "▾") in its words, or else
 * the drawn stroke of its icon, from the middle of its two ends towards its middle point.
 */
const pointing = (button: Locator) =>
  button.evaluate((el) => {
    const glyphs: [string, string][] = [["▸", "right"], ["▶", "right"], ["◂", "left"], ["◀", "left"], ["▾", "down"], ["▼", "down"], ["▴", "up"], ["▲", "up"]];
    const words = el.textContent;
    for (const [g, way] of glyphs) if (words.includes(g)) return way;
    const path = el.querySelector("path, polyline");
    if (!(path instanceof SVGGeometryElement)) return "none";
    const m = path.getScreenCTM();
    if (!m) return "none";
    const onScreen = (t: number) => path.getPointAtLength(t).matrixTransform(m);
    const total = path.getTotalLength();
    const [start, mid, end] = [onScreen(0), onScreen(total / 2), onScreen(total)];
    const dx = mid.x - (start.x + end.x) / 2;
    const dy = mid.y - (start.y + end.y) / 2;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
    return dy > 0 ? "down" : "up";
  });

// "On a phone ... it points right ('▸'): its stops slide out to the right of the card in the same
// row ..., and the chevron, now '◂', pulls them back. On a desktop it points down ('▾') on the
// card's title row, and up ('▴') while expanded, with the stops indented under the card". Where the
// group's name sits is in both-group-heading.spec.ts.
test("the chevron and where the stops show: to the right in the phone's row, indented below on a desktop", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const card = palace(page);
  const collapsed = onPhone() ? "right" : "down";
  await expect.poll(() => pointing(showStops(card))).toBe(collapsed);
  await showStops(card).click();
  await expect.poll(() => pointing(hideStops(card))).toBe(onPhone() ? "left" : "up");

  const stops = ["a", "hall", "c", "tea", "shop", "d"];
  const [cardBox, gateBox, ...stopBoxes] = await boxesNow(card, logById(page, "gate"), ...stops.map((id) => logById(page, id)));
  if (!cardBox || !gateBox) throw new Error("the card is not on screen");
  let previous = cardBox;
  for (const [i, box] of stopBoxes.entries()) {
    const id = stops[i] ?? "";
    if (onPhone()) {
      expect(box.x, `${id} is to the right of what comes before it`).toBeGreaterThanOrEqual(previous.x + previous.width - 1);
      expect(Math.abs(box.y + box.height / 2 - (cardBox.y + cardBox.height / 2)), `${id} is in the card's row`).toBeLessThan(cardBox.height / 2);
    } else {
      expect(box.y, `${id} is below what comes before it`).toBeGreaterThanOrEqual(previous.y + previous.height - 1);
      expect(box.x, `${id} is indented`).toBeGreaterThan(gateBox.x + 4);
    }
    previous = box;
  }
  await hideStops(card).click();
  await expect.poll(() => pointing(showStops(card))).toBe(collapsed);
});

// "Stops behave as any log's card does: on a phone tapping one opens its sheet, ... and each can be
// edited, chosen, merged and deleted."
test("on a phone, tapping a stop opens its sheet", async ({ page }) => {
  test.skip(!onPhone(), "the sheet is a phone's");
  await openExpanded(page);
  await logById(page, "hall").click();
  await expect(page.getByRole("dialog", { name: titles.hall, exact: true })).toBeVisible();
});

test("on a desktop, clicking a stop makes it current", async ({ page }) => {
  test.skip(onPhone(), "a desktop's click");
  await openExpanded(page);
  await makeCurrent(page, "hall");
  await expect(logById(page, "hall")).toHaveAttribute("aria-current", "true");
  await zoomToStops(page);
  await expect(pinAt(page, ptB)).toHaveAttribute("aria-current", "location");
  await expect(palace(page)).toHaveAttribute("aria-current", "true");
});

test("a stop of an expanded group can be edited", async ({ page }) => {
  await openExpanded(page);
  const where = await openEdit(page, "hall", titles.hall);
  await descriptionField(where).fill("The dragon throne");
  await saveButton(where).click();
  await expect(saveButton(where)).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "hall"))?.description).toBe("The dragon throne");
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
});

test("a stop of an expanded group can be deleted, leaving the group with the rest", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "c");
  const dialog = await openDelete(page, "Delete 1 log and 1 photo?");
  await confirmDelete(dialog).click();
  await expect(logById(page, "c")).toHaveCount(0);
  await expect(palace(page)).toContainText("5 stops · 8 photos");
  await expect.poll(async () => (await savedGroupTrip(page)).logs.some((l) => l.id === "c")).toBe(false);
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Forbidden City", logs: ["a", "d"] }]);
});

test("two stops of an expanded group can be merged, the merged log staying a stop", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "hall");
  await tick(page, "c");
  const dialog = await openConfirm(page, 2);
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expectNotChoosing(page);
  await expect(logById(page, "c")).toHaveCount(0);
  await expect(palace(page)).toContainText("5 stops · 9 photos");
});

// "Choosing" ("Choosing logs"): the bar shows Cancel, Delete, "Group" or "Remove from group", and Merge.
test("a long press on a stop starts choosing with Merge, Delete and 'Remove from group', and no Group", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "hall");
  await expect(mergeButton(page)).toBeVisible();
  await expect(deleteButton(page)).toBeEnabled();
  await expect(removeFromGroup(page)).toBeEnabled();
  await expect(groupButton(page)).toHaveCount(0);
  await expect(barCancel(page)).toBeVisible();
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

// ---- Opening a group

test("opening a group none of whose stops has a place leaves the map where it is", async ({ page }) => {
  // The tea break (written by hand, no place) and the gift shop (a place to find).
  await openGroupTrip(page, beijingTrip([{ id: "grp-break", name: "Break", logs: ["tea", "shop"] }]));
  const where = async () => ({ gate: await settledCentre(pin(page, "Tiananmen")), park: await settledCentre(pin(page, "Jingshan Park")) });
  const span = (p: Awaited<ReturnType<typeof where>>) => Math.hypot(p.gate.x - p.park.x, p.gate.y - p.park.y);
  const before = await where();
  const sheet = await openGroup(page, groupCard(page, "Break"), "Break", /^Break · 12:25/);
  const after = await where();
  if (!onPhone()) {
    // On a desktop nothing changes the map's size, so nothing moves at all.
    expect(Math.abs(span(after) - span(before)), "not zoomed").toBeLessThan(2);
    expect(Math.abs(after.gate.x - before.gate.x) + Math.abs(after.gate.y - before.gate.y), "not panned").toBeLessThan(2);
    return;
  }
  // On a phone the sheet makes the map a strip, as any log's sheet does: the map does what opening
  // the sheet of a log without a place does, and nothing more.
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await showStops(groupCard(page, "Break")).click();
  await logById(page, "tea").click();
  await expect(page.getByRole("dialog", { name: titles.tea, exact: true })).toBeVisible();
  const asLog = await where();
  expect(Math.abs(span(after) - span(asLog)), "zoomed as a log without a place").toBeLessThan(2);
  expect(Math.abs(after.gate.x - asLog.gate.x) + Math.abs(after.gate.y - asLog.gate.y), "panned as a log without a place").toBeLessThan(4);
});

// ---- Making a group

// "its first stop is current unless a stop of it already was".
test("on a desktop, a stop that was current stays current when its logs are grouped", async ({ page }) => {
  test.skip(onPhone(), "a desktop's click makes a log current");
  await openGroupTrip(page, beijingTrip());
  await makeCurrent(page, "c");
  await expect(pinAt(page, ptC)).toHaveAttribute("aria-current", "location");
  await startChoosingAt(page, "a");
  await tick(page, "c");
  await groupButton(page).click();
  const dialog = groupDialog(page, 3);
  await nameField(dialog).fill("Palace");
  await confirmGroup(dialog).click();
  await expect(groupCard(page, "Palace")).toBeFocused();
  await zoomToStops(page, "Palace");
  await expect(pinAt(page, ptC)).toHaveAttribute("aria-current", "location");
  await expect(groupCard(page, "Palace")).toHaveAttribute("aria-current", "true");
});

// "The current log": "when it is the card nearest the middle of the row, its first stop becomes
// current, unless a stop of it already is".
test("on a phone, the collapsed card reaching the middle with a stop current keeps that stop current", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openExpanded(page);
  await makeCurrent(page, "hall");
  await zoomToStops(page);
  await expect(pinAt(page, ptB)).toHaveAttribute("aria-current", "location");
  await hideStops(page).click();
  await expect(showStops(palace(page))).toBeVisible();
  await palace(page).evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  await page.waitForTimeout(500);
  await expect(pinAt(page, ptB)).toHaveAttribute("aria-current", "location");
  await expect(palace(page)).toHaveAttribute("aria-current", "true");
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
