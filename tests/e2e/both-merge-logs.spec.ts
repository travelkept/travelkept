import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { backToTrip, noPlace, openEdit, saveButton, todoButton, openTodo } from "./edit-helpers";
import { expectAddingWaits } from "./import-helpers";
import { pin, zoomOutToSee } from "./map-helpers";
import { bar, barCancel, cards, checkbox, choose, chooseOneWithPlace, chooseTwoOrMore, expectMenuItemOffered, expectMenuItemWaits, expectNotChoosing, installSaveControl, menuItem, mergeButton, selectLogsItem, mergeTrip, mergeWith, oneMergeable, onPhone, openConfirm, openMergeTrip, photoFiles, placeChoices, placeGroup, timeChoice, timeChoices, placelessOnly, reason, saved, shot, startHeldExport, startMerging, tick } from "./merge-helpers";
import { mergeable, tripHeading, expectUnchanged, openFromList } from "./merge-logs-shared";

// Merging logs by hand: spec/features/timeline.md, "Merging logs" (starting, choosing, what can be
// merged, confirming, the merged log), "Layout" (the back button's layers; the phone's "+" hidden
// while choosing), "Read-only view"; spec/concepts.md, "Invariants". The trip and what the screens
// offer are in merge-helpers.ts. The rule's many cases are in src/domain/merge.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

/** The log is current and its card in view: on a phone in the middle of the row. */
async function expectCurrentInView(page: Page, logId: string, pinName: string): Promise<void> {
  const card = logById(page, logId);
  await expect(pin(page, pinName)).toHaveAttribute("aria-current", "location");
  if (!onPhone()) await expect(card).toHaveAttribute("aria-current", "true");
  await expect(card).toBeInViewport();
  if (onPhone()) {
    const shown = await card.boundingBox();
    if (!shown) throw new Error("the card is not on screen");
    const width = page.viewportSize()?.width ?? 0;
    expect(Math.abs(shown.x + shown.width / 2 - width / 2), "in the middle of the row").toBeLessThan(shown.width / 2);
  }
}

// ---- The whole flow, with the screenshots.

test("merges three logs at one place into one, after showing what it will make", async ({ page }) => {
  await openMergeTrip(page);
  const filesBefore = await photoFiles(page);
  await startMerging(page);
  await tick(page, "y10");
  await tick(page, "y11");
  await expect(mergeButton(page)).toHaveText("Merge 2 logs");
  await expect(mergeButton(page)).toBeEnabled();
  await shot(page, "merge-choose.png");

  // A log at the same place and one at another are in the way: the first is named, "and 1 more".
  await tick(page, "y14");
  await expect(reason(page, "Yu Garden at 12:00 and 1 more are between them")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
  await shot(page, "merge-blocked.png");

  await checkbox(page, "y14").click();
  await expect(checkbox(page, "y14")).not.toBeChecked();
  await tick(page, "y12");
  const dialog = await openConfirm(page, 3);
  await expect(dialog).toContainText("Yu Garden");
  await expect(dialog).toContainText("Thu 1 Oct");
  await expect(dialog).toContainText("10:00");
  await expect(dialog).not.toContainText("set by you");
  await expect(dialog).toContainText("5 photos");
  await expect(dialog).toContainText("1 estimated");
  await expect(dialog).toContainText(/Zigzag bridge\s*Lunch nearby/);
  // One place: no place to choose and nothing to warn of. The logs' times differ, so the time is
  // asked on its own, starting on the first photo's (the rest is in both-merge-time.spec.ts).
  await expect(placeGroup(dialog)).toHaveCount(0);
  await expect(placeChoices(dialog)).toHaveCount(0);
  await expect(timeChoices(dialog)).toHaveCount(3);
  await expect(timeChoice(dialog, "10:00 · first photo")).toBeChecked();
  await expect(dialog.getByText(/^These places are .* apart$/)).toHaveCount(0);
  await shot(page, "merge-confirm.png");

  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expectNotChoosing(page);
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length - 2);
  await expect(logById(page, "y11")).toHaveCount(0);
  await expect(logById(page, "y12")).toHaveCount(0);
  await expect(logById(page, "y10")).toContainText("Yu Garden");
  await expect(logById(page, "y10")).toContainText("10:00 – 12:00");
  await expect(logById(page, "y10")).toContainText("5 photos");
  // "Choosing ends, and the merged log is current and in view, on a phone in the middle of the row."
  await expectCurrentInView(page, "y10", "Yu Garden, 4 visits");
  await shot(page, "merge-result.png");

  // One save: the earliest chosen log is kept with every photo; the others are gone.
  await expect.poll(async () => (await saved(page)).logs.length).toBe(mergeTrip.logs.length - 2);
  const trip = await saved(page);
  expect(trip.logs.map((l) => l.id).sort()).toEqual(["find", "lost", "lost2", "note", "tea", "y10", "y14", "y15", "y2"]);
  const merged = trip.logs.find((l) => l.id === "y10");
  expect(merged).toMatchObject({ placeId: "yu", description: "Zigzag bridge\n\nLunch nearby", photosSetByUser: true });
  expect(merged?.time.instant).toBe(mergeTrip.logs.find((l) => l.id === "y10")?.time.instant);
  expect(merged?.timeSetByUser).toBeFalsy();
  expect(trip.photos.filter((p) => p.logId === "y10").map((p) => p.id).sort()).toEqual(["a1", "a2", "b1", "b2", "c1"]);
  // Marks follow the photos.
  expect(trip.photos.find((p) => p.id === "b2")?.estimated).toBe("neighbours");
  // "Photo files keep their names."
  expect(await photoFiles(page)).toEqual(filesBefore);
});

// "tapping its card ticks or unticks it, instead of opening it on a phone or making it current on a desktop".
test("tapping a card's title ticks it, and tapping again unticks it, opening nothing", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  const card = logById(page, "y12");
  const target = onPhone() ? card : card.getByText("Yu Garden", { exact: true }).first();

  await target.click();
  await expect(checkbox(page, "y12")).toBeChecked();
  await expect(page.getByRole("dialog", { name: "Yu Garden", exact: true })).toHaveCount(0);
  if (!onPhone()) await expect(card).not.toHaveAttribute("aria-current", "true");
  await target.click();
  await expect(checkbox(page, "y12")).not.toBeChecked();
});

/** The trip page's to-do count, "To do · 5". */
async function todoCount(page: Page): Promise<number> {
  await expect(todoButton(page)).toBeVisible();
  return Number(/(\d+)$/.exec((await todoButton(page).textContent()) ?? "")?.[1]);
}

// "The merged log": "One log at the place kept, holding every photo"; "A photo whose log had no
// place joins the place kept without an estimated mark"; "except 'no place' ... a log without one
// that was on the to-do list for it leaves the list"; set by the user, "any chosen log had no place".
test("merges a log with no place into the named log just before it, at that place, and it leaves the to-do list", async ({ page }) => {
  await openMergeTrip(page);
  const before = await todoCount(page);
  await openTodo(page);
  await expect(noPlace(page).getByRole("listitem")).toHaveCount(2);
  await expect(noPlace(page)).toContainText("09:30");
  await backToTrip(page);

  await startMerging(page);
  await tick(page, "y2");
  await tick(page, "lost");
  await expect(mergeButton(page)).toHaveText("Merge 2 logs");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(reason(page, chooseOneWithPlace)).toHaveCount(0);
  await shot(page, "merge-no-place-choose.png");

  const dialog = await openConfirm(page, 2);
  await expect(dialog).toContainText("Yu Garden");
  await expect(dialog).toContainText("09:00");
  await expect(dialog).toContainText("3 photos");
  // One place: a log without a place is at none, so there is no place to choose.
  await expect(placeGroup(dialog)).toHaveCount(0);
  await expect(placeChoices(dialog)).toHaveCount(0);
  await shot(page, "merge-no-place-confirm.png");
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expectNotChoosing(page);
  await expect(logById(page, "lost")).toHaveCount(0);
  await expect(logById(page, "y2")).toContainText("Yu Garden");
  await expect(logById(page, "y2")).toContainText("3 photos");
  await expect(todoButton(page)).toHaveText(`To do · ${String(before - 2)}`);

  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "lost")).toBe(false);
  const trip = await saved(page);
  const merged = trip.logs.find((l) => l.id === "y2");
  expect(merged).toMatchObject({ placeId: "yu", placeSetByUser: true, photosSetByUser: true });
  expect(merged?.todo ?? []).not.toContain("no-place");
  expect(trip.photos.filter((p) => p.logId === "y2").map((p) => p.id).sort()).toEqual(["g1", "m1", "m2"]);
  for (const id of ["m1", "m2"]) expect(trip.photos.find((p) => p.id === id)?.estimated).toBeUndefined();

  // Its row on the to-do list's "No place" is gone; the other log without a place stays.
  await openTodo(page);
  await expect(noPlace(page).getByRole("listitem")).toHaveCount(1);
  await expect(noPlace(page)).toContainText("10:30");
  await expect(noPlace(page)).not.toContainText("09:30");
});

// "no chosen log has a place: 'Choose at least one log with a place'", after "fewer than two".
test("choosing only logs without a place says to choose one with a place, and Merge waits", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "lost");
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();
  await expect(reason(page, chooseOneWithPlace)).toHaveCount(0);

  await tick(page, "lost2");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, chooseOneWithPlace)).toBeVisible();
  await expect(reason(page, chooseTwoOrMore)).toHaveCount(0);
  await shot(page, "merge-no-place-waits.png");

  await tick(page, "y2");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(mergeButton(page)).toHaveText("Merge 3 logs");
  await expect(reason(page, chooseOneWithPlace)).toHaveCount(0);
});

test("'Merge with…' is offered for a log without a place and starts with it chosen", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "lost", "Note");
  await expect(mergeWith(form)).toBeEnabled();
  await mergeWith(form).scrollIntoViewIfNeeded();
  await shot(page, "merge-no-place-merge-with.png");
  await mergeWith(form).click();

  await expect(saveButton(page.locator("body"))).toHaveCount(0);
  await expect(checkbox(page, "lost")).toBeChecked();
  for (const id of mergeable.filter((x) => x !== "lost")) await expect(checkbox(page, id)).not.toBeChecked();
  await tick(page, "y2");
  await expect(mergeButton(page)).toBeEnabled();
});

// "'Merge with…' is offered only for a log that can be merged, while the trip has two or more logs
// that can be, at least one of them with a place"; "'Select logs…' ... is offered whenever the trip
// has a log".
test("'Merge with…' is not offered while no log that can be merged has a place, though 'Select logs…' is", async ({ page }) => {
  await openMergeTrip(page, placelessOnly);
  await expectMenuItemOffered(page, selectLogsItem(page));
  const form = await openEdit(page, "lost", "Note");
  await expect(saveButton(form)).toBeVisible();
  await expect(mergeWith(form)).toHaveCount(0);
});

for (const way of ["Escape", "back"] as const) {
  test(`${way} in the confirmation goes back to choosing, and ${way} again ends choosing`, async ({ page }) => {
    await openFromList(page);
    await choose(page, "y10", "y11");
    const dialog = await openConfirm(page, 2);

    if (way === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(tripHeading(page)).toBeVisible();
    await expect(checkbox(page, "y10")).toBeChecked();
    await expect(checkbox(page, "y11")).toBeChecked();

    if (way === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();
    await expect(tripHeading(page)).toBeVisible();
    await expectNotChoosing(page);
    await expectUnchanged(page);
  });
}

// "Cancel, Escape and back go back to choosing, and do nothing while the save runs."
test("while the merge saves, the confirmation stays and Cancel, Escape and back do nothing", async ({ page }) => {
  await installSaveControl(page);
  await openFromList(page);
  await choose(page, "y10", "y11");
  const dialog = await openConfirm(page, 2);
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");

  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await page.goBack();
  await page.waitForTimeout(300);
  await expect(tripHeading(page)).toBeVisible();
  await expect(dialog).toBeVisible();

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(dialog).toHaveCount(0);
  await expectNotChoosing(page);
  await expect(logById(page, "y11")).toHaveCount(0);
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "y11")).toBe(false);
});

// ---- Ending choosing.

for (const way of ["Cancel", "Escape", "back"] as const) {
  test(`${way} ends choosing with nothing changed`, async ({ page }) => {
    await openFromList(page);
    await choose(page, "y10", "y11");

    if (way === "Cancel") await barCancel(page).click();
    else if (way === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();

    await expectNotChoosing(page);
    await expect(tripHeading(page)).toBeVisible();
    await expect(cards(page)).toHaveCount(mergeTrip.logs.length);
    await expectUnchanged(page);
    // Choosing again starts with nothing chosen.
    await startMerging(page);
    await expect(checkbox(page, "y10")).not.toBeChecked();
  });
}

test("'Merge with…' is not offered for a log that cannot be merged", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, selectLogsItem(page));
  const form = await openEdit(page, "note", "The Bund");
  await expect(saveButton(form)).toBeVisible();
  await expect(mergeWith(form)).toHaveCount(0);
});

// "'Merge with…' is offered only ... while the trip has two or more logs that can be".
test("'Merge with…' is not offered while only one log can be merged, though 'Select logs…' is", async ({ page }) => {
  await openMergeTrip(page, oneMergeable);
  await expectMenuItemOffered(page, selectLogsItem(page));
  const form = await openEdit(page, "y10", "Yu Garden");
  await expect(saveButton(form)).toBeVisible();
  await expect(mergeWith(form)).toHaveCount(0);
});

// ---- When "Select logs…" waits.

test("'Select logs…' waits while a form is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, selectLogsItem(page));
  await openEdit(page, "y10", "Yu Garden");
  await expectMenuItemWaits(page, selectLogsItem(page));
});

test("'Select logs…' waits while the to-do list is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, selectLogsItem(page));
  await openTodo(page);
  // A phone's to-do list lies over the trip page, menu included.
  await expectMenuItemWaits(page, selectLogsItem(page), { covered: onPhone() });
});

// ---- While logs are chosen.

test("while choosing, adding to the trip waits, the phone's '+' is hidden, and the to-do list is not offered", async ({ page }) => {
  await openMergeTrip(page);
  await expect(todoButton(page)).toBeEnabled();
  await choose(page, "y10");

  await expectAddingWaits(page);
  await expect(page.locator("button:enabled").filter({ hasText: /^To do · / }).filter({ visible: true })).toHaveCount(0);
});

test("while choosing, the trip menu's items that change the trip wait", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  for (const label of ["Import location history", "Camera clocks", "Delete trip"]) await expectMenuItemWaits(page, menuItem(page, label));
  await expect(checkbox(page, "y10")).toBeChecked();
});

// "The map works as usual: a marker scrolls to its log and makes it current, and ticks nothing."
test("a marker tapped while choosing makes its log current and ticks nothing", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  await zoomOutToSee(page, "Teahouse");
  await pin(page, "Teahouse").click();

  await expect(pin(page, "Teahouse")).toHaveAttribute("aria-current", "location");
  if (!onPhone()) await expect(logById(page, "tea")).toHaveAttribute("aria-current", "true");
  await expect(logById(page, "tea")).toBeInViewport();
  await expect(checkbox(page, "tea")).not.toBeChecked();
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(mergeButton(page)).toHaveText(/^Merge 1 logs?$/);
});

// "When the window's width crosses between the arrangements, the choice is kept and the bar moves with the timeline."
test("keeps the choice and the bar when the width crosses", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y11");
  if (onPhone()) await page.setViewportSize({ width: 1280, height: 800 });
  else await page.setViewportSize({ width: 412, height: 839 });

  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(checkbox(page, "y12")).not.toBeChecked();
  await expect(mergeButton(page)).toBeVisible();
  await expect(mergeButton(page)).toHaveText("Merge 2 logs");
  await expect(bar(page)).toBeInViewport();
  const dialog = await openConfirm(page, 2);
  await expect(dialog).toContainText("4 photos");
});

// ---- While the trip has work running (an export held so it never ends).

// "'Select logs…' waits while the trip has work running".
test("'Select logs…' waits while an export runs", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, selectLogsItem(page));
  await startHeldExport(page);
  await expectMenuItemWaits(page, selectLogsItem(page));
});
