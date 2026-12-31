import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { confirmDelete, deleteButton, openDelete, startChoosingAt } from "./delete-helpers";
import { descriptionField, onPhone, openEdit, saveButton, savedLog } from "./edit-helpers";
import { at, beijingTrip, confirmGroup, dec5, fromGroupMenu, groupButton, groupCard, groupCards, groupDialog, groupNote, groupsShape, hideStops, holdsFocus, moreButton, nameField, openGroup, openGroupTrip, palaceGroup, pinAt, ptA, removeFromGroup, renameGroup, savedGroupTrip, showStops, titles, undoIn, zoomToStops, ungroupButton, type GroupPlace } from "./group-helpers";
import { boxesNow } from "./layout-helpers";
import { makeCurrent, mapArea, pin, settledCentre } from "./map-helpers";
import { barCancel, expectNotChoosing, mergeButton, openConfirm, startHeldExport, tick } from "./merge-helpers";
import { palace, parkGroup, park, openExpanded } from "./group-more-shared";

// More of groups of logs (spec/features/timeline.md, "Groups": "Making a group", "A group in the
// timeline", "The note and Undo"; spec/features/photo-import.md, "Name places", "Stops of a
// group"), the cases both-groups.spec.ts and its neighbours leave out. The trip is
// group-helpers.ts's beijingTrip: the palace group "Forbidden City" runs from a (11:18) to d
// (12:40), six stops (a, hall, c, tea, shop, d) and nine photos, with gate (Tiananmen, 10:30)
// before it and jingshan (15:00) after.
test.use({ timezoneId: "Asia/Shanghai" });
const ptB = { lat: 39.915, lng: 116.397 };
const ptC = { lat: 39.917, lng: 116.397 };

/**
 * Checks that the card's "⋯" item waits: the "⋯" button is disabled, or its menu holds the item
 * disabled or not at all. Closes the menu.
 */
async function expectGroupItemWaits(card: Locator, item: (page: Page) => Locator, { behind = false }: { behind?: boolean } = {}): Promise<void> {
  const page = card.page();
  const more = moreButton(card);
  if ((await more.count()) === 0 || (await more.isDisabled())) return;
  // Under the export sheet of a held export, the menu is opened and closed by events.
  if (behind) await more.dispatchEvent("click");
  else await more.click();
  await expect.poll(async () => (await item(page).count()) === 0 || (await item(page).first().isDisabled()), { message: "the menu item waits" }).toBe(true);
  if (behind) await more.dispatchEvent("click");
  else await page.keyboard.press("Escape");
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

// ---- Waiting while work runs (last bullet of "The note and Undo")

test("Rename and Ungroup wait while the trip has work running", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await moreButton(palace(page)).click();
  await expect(renameGroup(page)).toBeEnabled();
  await expect(ungroupButton(page)).toBeEnabled();
  await page.keyboard.press("Escape");

  await startHeldExport(page);
  await expectGroupItemWaits(palace(page), renameGroup, { behind: true });
  await expectGroupItemWaits(palace(page), ungroupButton, { behind: true });
  expect(await groupCards(page).count()).toBe(1);
});

// "Rename and Ungroup also wait while logs are being chosen".
test("Rename and Ungroup wait while logs are being chosen", async ({ page }) => {
  await openExpanded(page);
  await startChoosingAt(page, "jingshan");
  await expectGroupItemWaits(palace(page), renameGroup);
  await expectGroupItemWaits(palace(page), ungroupButton);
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
