import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { dragEvent, dragOver, dropOverlay, filesToDrop } from "./drop-helpers";
import { backToTrip, descriptionField, noPlace, openEdit, saveButton, todoButton, openTodo } from "./edit-helpers";
import { expectAddingWaits } from "./import-helpers";
import { mapArea, pin } from "./map-helpers";
import {
  allCheckboxes,
  bar,
  barCancel,
  cards,
  checkbox,
  choose,
  chooseOneWithPlace,
  chooseTwoOrMore,
  expectMenuItemOffered,
  expectMenuItemWaits,
  expectNotChoosing,
  installSaveControl,
  isDimmed,
  menuItem,
  mergeButton,
  mergeMenuItem,
  mergeTrip,
  mergeWith,
  oneMergeable,
  onPhone,
  openConfirm,
  openMergeTrip,
  photoFiles,
  placeChoices,
  placeGroup,
  timeChoice,
  timeChoices,
  placelessOnly,
  reason,
  saveOrCancelFirst,
  saved,
  savedLog,
  shot,
  startHeldExport,
  startMerging,
  tick,
  tripMenu,
} from "./merge-helpers";

// Merging logs by hand: spec/features/timeline.md, "Merging logs" (starting, choosing, what can be
// merged, confirming, the merged log), "Layout" (the back button's layers; the phone's "+" hidden
// while choosing), "Read-only view"; spec/concepts.md, "Invariants". The trip and what the screens
// offer are in merge-helpers.ts. The rule's many cases are in src/domain/merge.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const mergeable = ["y10", "y11", "y12", "tea", "y14", "y15", "y2", "lost", "lost2"];
const tripName = mergeTrip.trip.name;
const tripHeading = (page: Page) => page.getByRole("heading", { name: tripName, exact: true });
const listHeading = (page: Page) => page.getByRole("heading", { name: "Trips", exact: true });

/** Nothing was saved: the trip on the device is the one written. */
async function expectUnchanged(page: Page): Promise<void> {
  const trip = await saved(page);
  expect(trip.logs.map((l) => l.id).sort()).toEqual(mergeTrip.logs.map((l) => l.id).sort());
  expect(trip.photos.map((p) => `${p.id}:${p.logId}`).sort()).toEqual(mergeTrip.photos.map((p) => `${p.id}:${p.logId}`).sort());
}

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

/** Writes the trip and opens it from the trip list, so back from the trip returns to the list. */
async function openFromList(page: Page): Promise<void> {
  await openMergeTrip(page);
  await page.goto("/");
  await expect(listHeading(page)).toBeVisible();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByText(tripName, { exact: true }).click();
  await expect(tripHeading(page)).toBeVisible();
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

// ---- Starting.

// "Choosing": "every log gets a checkbox".
test("'Merge logs…' gives every log a checkbox named for its title and time, none ticked", async ({ page }) => {
  await openMergeTrip(page);
  await expect(allCheckboxes(page)).toHaveCount(0);
  await startMerging(page);

  await expect(allCheckboxes(page)).toHaveCount(mergeTrip.logs.length);
  for (const { id } of mergeTrip.logs) await expect(checkbox(page, id)).not.toBeChecked();
  await expect(checkbox(page, "y10")).toHaveAccessibleName(/Yu Garden.*10:00/s);
  await expect(checkbox(page, "tea")).toHaveAccessibleName(/Teahouse.*13:00/s);
});

// "Choosing": a log written by hand and a log with a place to find get a checkbox too, as any
// log can be deleted; they are not dimmed.
test("a log written by hand and a place to find have a checkbox and can be ticked", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);

  for (const id of ["note", "find"]) {
    await tick(page, id);
    expect(await isDimmed(logById(page, id)), `${id} is not dimmed`).toBe(false);
  }
});

// "What can be merged": "a chosen log that cannot be merged: '<title> at 15:10 has no photos' for
// one written by hand, '<title> at 15:10 has no place' for one without a place (a place to find
// included)", after "fewer than two chosen" and before "another log between them".
test("with a log written by hand chosen, 'Merge N logs' waits and says it has no photos", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  await tick(page, "note");
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();

  // The place to find lies between them too, but the log that cannot be merged is named first.
  await tick(page, "y10");
  await expect(reason(page, "The Bund at 08:00 has no photos")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
  await expect(page.getByText(/between them/)).toHaveCount(0);
});

test("with a place to find chosen, 'Merge N logs' waits and says it has no point on the map", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "find", "y10");
  await expect(reason(page, "Dumpling shop at 08:30 has no point on the map")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();

  await checkbox(page, "find").click();
  await tick(page, "y11");
  await expect(mergeButton(page)).toBeEnabled();
});

// "naming the first such log ... (with its day, 'on Day 3 at 15:10', when the chosen logs are not
// all on one day), and adding 'and 2 more can't be merged' when there are more".
test("names the first log that cannot be merged with its day, and counts the rest", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y2", "find", "note");
  await expect(reason(page, "The Bund on Day 1 at 08:00 has no photos and 1 more can't be merged")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
});

test("with fewer than two chosen, 'Merge N logs' waits and says to choose two or more", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();

  await tick(page, "y10");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();

  await tick(page, "y11");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(reason(page, chooseTwoOrMore)).toHaveCount(0);
});

test("ticking a log again unticks it", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y11");
  await checkbox(page, "y11").click();
  await expect(checkbox(page, "y11")).not.toBeChecked();
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();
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

// ---- Logs without a place: "A log can be merged when it has at least one photo and does not have
// a place to find: one with a place, or one without a place, such as a log the to-do list holds
// for photos with no place".

// Every log gets a checkbox ("Choosing"); a note and a place to find can be ticked to delete them,
// and Merge then says why it waits ("What can be merged").
test("a log with photos and no place gets a checkbox and is not dimmed, as do a note and a place to find", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);

  for (const id of ["lost", "lost2"]) {
    await expect(checkbox(page, id)).toHaveCount(1);
    await expect(checkbox(page, id)).not.toBeChecked();
    expect(await isDimmed(logById(page, id)), `${id} is not dimmed`).toBe(false);
  }
  await expect(checkbox(page, "lost")).toHaveAccessibleName(/Note.*09:30/s);
  for (const id of ["note", "find"]) {
    await expect(checkbox(page, id)).toHaveCount(1);
    expect(await isDimmed(logById(page, id)), `${id} is not dimmed`).toBe(false);
  }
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

// "Either is offered only while the trip has two or more logs that can be merged, at least one of
// them with a place."
test("neither 'Merge logs…' nor 'Merge with…' is offered while no log that can be merged has a place", async ({ page }) => {
  await openMergeTrip(page, placelessOnly);
  await expectMenuItemWaits(page, mergeMenuItem(page));
  const form = await openEdit(page, "lost", "Note");
  await expect(saveButton(form)).toBeVisible();
  await expect(mergeWith(form)).toHaveCount(0);
});

// ---- What can be merged: the line that says why "Merge N logs" waits.

// "Their places may differ": logs one after another at different places can be merged. The
// choice of place is in both-merge-places.spec.ts.
test("logs at different places one after another can be merged, with no line saying why not", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y12", "tea");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(page.getByText(/are between them|is between them|different places/)).toHaveCount(0);
});

// "A log between them blocks whatever its place."
test("logs at different places with others between them name the first log in the way", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "tea");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, "Yu Garden at 11:00 and 1 more are between them")).toBeVisible();
});

test("a log at another place between them names it by title and time", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y12", "y14");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(reason(page, "Teahouse at 13:00 is between them")).toBeVisible();
});

// "A log between them blocks whatever its place, until it is chosen"; "and 2 more".
test("several logs in the way name the first and count the rest, a log at the same place included", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y14");
  await expect(reason(page, "Yu Garden at 11:00 and 2 more are between them")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
});

test("a log at the same place between them blocks until it is chosen", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y12");
  await expect(reason(page, "Yu Garden at 11:00 is between them")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
  await tick(page, "y11");
  await expect(mergeButton(page)).toBeEnabled();
  await expect(mergeButton(page)).toHaveText("Merge 3 logs");
});

// "with its day, 'on Day 3 at 15:10', when the chosen logs are not all on one day".
test("a log in the way is named with its day when the chosen logs are on different days", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y12", "y2");
  await expect(reason(page, "Teahouse on Day 1 at 13:00 and 2 more are between them")).toBeVisible();
  await expect(mergeButton(page)).toBeDisabled();
});

// "Logs on different days can be merged."
test("merges logs on different days with nothing between them", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y15", "y2");
  await expect(mergeButton(page)).toBeEnabled();
  const dialog = await openConfirm(page, 2);
  await expect(dialog).toContainText("15:00");
  await expect(dialog).toContainText("2 photos");
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  await expect(logById(page, "y2")).toHaveCount(0);
  await expect(logById(page, "y15")).toContainText("2 photos");
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === "y2")).toBe(false);
  const trip = await saved(page);
  expect(trip.photos.find((p) => p.id === "g1")?.logId).toBe("y15");
  expect(trip.logs.find((l) => l.id === "y15")).toMatchObject({ timeSetByUser: true, photosSetByUser: true });
});

// ---- The merged log's time.

// "When any chosen log has a time the user set, the earliest of those is kept instead and is the user's."
test("keeps a later log's time the user set, shown 'set by you' before and after merging", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y14", "y15");
  const dialog = await openConfirm(page, 2);
  await expect(dialog).toContainText("15:00");
  await expect(dialog).toContainText("set by you");
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  await expect(logById(page, "y15")).toHaveCount(0);
  await expect(logById(page, "y14")).toContainText("15:00");
  await expect(logById(page, "y14")).toContainText("set by you");
  await expect(logById(page, "y14")).toContainText("2 photos");
  await expect.poll(async () => (await savedLog(page, "y14"))?.timeSetByUser).toBe(true);
  const kept = await savedLog(page, "y14");
  expect(kept?.time.instant).toBe(mergeTrip.logs.find((l) => l.id === "y15")?.time.instant);
  expect(kept?.photosSetByUser).toBe(true);
});

// ---- Confirming.

test("Cancel in the confirmation goes back to choosing with the choice kept", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y11");
  const dialog = await openConfirm(page, 2);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(mergeButton(page)).toBeEnabled();
  await expectUnchanged(page);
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

// "A save that fails shows the error and leaves the trip and the choice as they were."
test("a failed save shows the error and leaves the trip and the choice as they were", async ({ page }) => {
  await installSaveControl(page);
  await openMergeTrip(page);
  await choose(page, "y10", "y11", "y12");
  const dialog = await openConfirm(page, 3);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length);
  for (const id of ["y10", "y11", "y12"]) await expect(checkbox(page, id)).toBeChecked();
  await expect(logById(page, "y10")).toContainText("2 photos");
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await expectUnchanged(page);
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

// "Layout": choosing is a layer of its own; back closes it, then leaves the trip.
test("back ends choosing, then leaves the trip", async ({ page }) => {
  await openFromList(page);
  await startMerging(page);
  await page.goBack();
  await expectNotChoosing(page);
  await expect(tripHeading(page)).toBeVisible();
  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

test("after Cancel ends choosing, one back leaves the trip", async ({ page }) => {
  await openFromList(page);
  await choose(page, "y10");
  await barCancel(page).click();
  await expectNotChoosing(page);
  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

// ---- "Merge with…" from the edit form.

test("'Merge with…' closes the form and starts choosing with that log chosen", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "y11", "Yu Garden");
  await mergeWith(form).click();

  await expect(saveButton(page.locator("body"))).toHaveCount(0);
  await expect(mergeButton(page)).toBeVisible();
  await expect(checkbox(page, "y11")).toBeChecked();
  for (const id of mergeable.filter((x) => x !== "y11")) await expect(checkbox(page, id)).not.toBeChecked();
  await expect(reason(page, chooseTwoOrMore)).toBeVisible();
  await tick(page, "y12");
  await expect(mergeButton(page)).toBeEnabled();
});

test("'Merge with…' waits while the form has changes, saying to save or cancel first", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "y11", "Yu Garden");
  await expect(mergeWith(form)).toBeEnabled();
  await expect(form.getByText(saveOrCancelFirst)).toHaveCount(0);

  await descriptionField(form).fill("Changed");
  await expect(mergeWith(form)).toBeDisabled();
  await expect(form.getByText(saveOrCancelFirst)).toBeVisible();
});

test("'Merge with…' is not offered for a log that cannot be merged", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, mergeMenuItem(page));
  const form = await openEdit(page, "note", "The Bund");
  await expect(saveButton(form)).toBeVisible();
  await expect(mergeWith(form)).toHaveCount(0);
});

// "Either is offered only while the trip has two or more logs that can be merged."
test("neither 'Merge logs…' nor 'Merge with…' is offered while only one log can be merged", async ({ page }) => {
  await openMergeTrip(page, oneMergeable);
  await expectMenuItemWaits(page, mergeMenuItem(page));
  const form = await openEdit(page, "y10", "Yu Garden");
  await expect(saveButton(form)).toBeVisible();
  await expect(mergeWith(form)).toHaveCount(0);
});

// "Layout": "Merge with…" closes the form (a layer) and starts choosing (another), leaving no step behind.
test("after 'Merge with…', back ends choosing and back again leaves the trip", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "y11", "Yu Garden");
  await mergeWith(form).click();
  await expect(checkbox(page, "y11")).toBeChecked();

  await page.goBack();
  await expectNotChoosing(page);
  await expect(tripHeading(page)).toBeVisible();
  await expect(page.locator(".sheet")).toHaveCount(0);
  await page.goBack();
  await expect(listHeading(page)).toBeVisible();
});

// ---- When "Merge logs…" waits.

test("'Merge logs…' waits while a form is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, mergeMenuItem(page));
  await openEdit(page, "y10", "Yu Garden");
  await expectMenuItemWaits(page, mergeMenuItem(page));
});

test("'Merge logs…' waits while the to-do list is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, mergeMenuItem(page));
  await openTodo(page);
  // A phone's to-do list lies over the trip page, menu included.
  await expectMenuItemWaits(page, mergeMenuItem(page), { covered: onPhone() });
});

// "Read-only view": no merging logs.
test("is not offered in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(cards(page).first()).toBeVisible();
  await tripMenu(page).click();
  await expect(menuItem(page, "Camera clocks").first()).toBeVisible();
  await expect(mergeMenuItem(page)).toHaveCount(0);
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

test("while choosing, no log can be edited and a log's sheet does not open", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  await expect(page.locator("button:enabled").filter({ hasText: /^Edit$/ }).filter({ visible: true })).toHaveCount(0);
  // A card that cannot be merged opens nothing either: it is ticked, as any card is.
  await logById(page, "note").click();
  await page.waitForTimeout(300);
  await expect(page.getByRole("dialog", { name: "The Bund", exact: true })).toHaveCount(0);
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(checkbox(page, "y10")).toBeChecked();
});

test("while choosing, dropped photos are not taken", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  const transfer = await filesToDrop(page, ["gps-and-zone.jpg"]);
  await dragOver(mapArea(page), transfer);
  await expect(dropOverlay(page)).toHaveCount(0);
  await dragEvent(mapArea(page), "drop", transfer);
  await page.waitForTimeout(1000);
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toHaveCount(0);
  await expect(cards(page)).toHaveCount(mergeTrip.logs.length);
  expect((await saved(page)).photos).toHaveLength(mergeTrip.photos.length);
});

// "The map works as usual: a marker scrolls to its log and makes it current, and ticks nothing."
test("a marker tapped while choosing makes its log current and ticks nothing", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  await pin(page, "Teahouse").click();

  await expect(pin(page, "Teahouse")).toHaveAttribute("aria-current", "location");
  if (!onPhone()) await expect(logById(page, "tea")).toHaveAttribute("aria-current", "true");
  await expect(logById(page, "tea")).toBeInViewport();
  await expect(checkbox(page, "tea")).not.toBeChecked();
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(mergeButton(page)).toHaveText(/^Merge 1 logs?$/);
});

test("while choosing, the pin card offers no Rename", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10");
  await pin(page, "Yu Garden, 6 visits").click();
  await expect(mapArea(page).getByRole("list", { name: "Yu Garden", exact: true })).toBeVisible();
  await expect(mapArea(page).getByRole("button", { name: "Rename", exact: true })).toHaveCount(0);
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

// "'Merge logs…' waits while the trip has work running".
test("'Merge logs…' waits while an export runs", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, mergeMenuItem(page));
  await startHeldExport(page);
  await expectMenuItemWaits(page, mergeMenuItem(page));
});

// "Confirming": "'Merge N logs' and the dialog's Merge wait while the trip has work running".
test("'Merge N logs' waits while an export runs", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y10", "y11");
  await expect(mergeButton(page)).toBeEnabled();
  await startHeldExport(page);
  await expect(mergeButton(page)).toBeDisabled();
  await expect(checkbox(page, "y10")).toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
});
