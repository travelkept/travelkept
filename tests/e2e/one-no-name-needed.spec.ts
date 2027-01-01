import { expect, test, type Locator, type Page } from "@playwright/test";
import { type StoredTripJson } from "./card-helpers";
import { backToTrip, cancelButton, choice, chooser, formPlace, nameInBox, openTodo, renameButton, renameInForm, renameTo, placeButton, saveButton, timeMayBeWrong, todoButton, todoHeading } from "./edit-helpers";
import { mapArea, pinCard } from "./map-helpers";
import { busyFailure, busyLine, carried, expectAsks, foundNote, lookAgainNow, lookUpAgain, namePlaces, placeRows, poiAsks, poiFromStart, releasePoiAnswers, setPoi, statusLine, type Candidate } from "./poi-helpers";
import { at, dec3, dec4, stamp, noNameNeeded, lane, corner, alley, bund, photo, shanghaiTrip, openTrip, savedPlace, undo, removedNote, namePlacesHeading, leftLine, rowAt, laneRow, cornerRow, alleyRow, openInMaps, chips, card, laneCoords, openForm, todoBox, seeAll, expectMarkedBox } from "./no-name-needed-shared";

// "No name needed" on the to-do list's "Name places" rows and in a log's edit form:
// - spec/features/photo-import.md, "Dealing with the to-do list", "Name places", "No name needed":
//   every row, with candidates or without, offers a third, quiet text-style button "No name
//   needed", after "Open in maps" and "Type a name", on a line of its own when it does not fit
//   beside them; tapping it saves at once, the row leaves the list for every log at the place,
//   its photos leave the to-do counts, and a short note on the trip page says "Removed from to
//   do", with "Undo", for a few seconds; Undo puts the place back as it was (row, candidates,
//   counts, any lookup it was owed, which the app then makes); a later one replaces the note;
//   Undo waits while the trip has work running and the note stays meanwhile, its seconds counting
//   from when the work ends. The place stays unnamed, its cards and pin card showing coordinates
//   with no "to do" mark; the choice is saved, survives a reload, an export and an import; it
//   drops any owed lookup, and the place is never looked up again, on its own or with "Look up
//   again"; naming the place ends the choice and a name cleared later puts it back on the list;
//   not in the read-only view or the demo; waits while the trip has work running;
// - "Looking up names" (the mark clears when the user says it needs none; a place owed a lookup
//   while one runs, as the note's Undo can make one, is asked about in the same lookup), "When it
//   looks" (when the note's Undo puts back a place that was owed one), "One status line";
// - spec/features/timeline.md, "Editing a log", "To do": the box's "No name needed" saves at once,
//   apart from Save and Cancel, and leaves the box saying "No name needed" with "Undo" and
//   nothing else but "See all to do (N)", with no note on the trip page; the box's Undo puts the
//   place back on the list with its candidates, owed no lookup; neither is among the form's changes;
// - spec/trip-format.md, "trip.json": `noNameNeeded: true` on the place.
// The rules with many cases are in src/domain/place-names.test.ts ("No name needed"),
// src/domain/edit.test.ts, src/storage/trip-file.test.ts and tests/run-import.test.ts.
//
// What the screens are expected to offer, by role and name: on each "Name places" row a button "No
// name needed"; on the trip page an element with role "status" holding "Removed from to do" and a
// button "Undo"; in the edit form's "To do" box (a region or group labelled "To do") a button "No
// name needed", and, for a place marked so, the words "No name needed", a button "Undo" and "See
// all to do (N)".
test.use({ timezoneId: "Asia/Shanghai" });
const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };

/**
 * The lane alone to name: its two visits (14:20 with two photos, and 15:00 on day 2 with one, whose
 * time came from the file) and a visit to The Bund. "Name places · 1"; the to-do count is 3.
 */
function laneOnlyTrip(): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id: "lane-only", name: "Lane walk", homeZone: "Asia/Shanghai" },
    places: [lane, bund],
    logs: [
      { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
      { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
      { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane", todo: ["time-from-file"] },
    ],
    photos: [
      photo("l1", "lane-1", dec3, "14:20", lane),
      photo("l2", "lane-1", dec3, "14:25", lane),
      photo("b1", "bund-1", dec3, "18:30", bund),
      photo("l3", "lane-2", dec4, "15:00", lane, "file"),
    ],
  };
}
const anyNamePlacesHeading = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ });
const chip = (where: Locator, name: string) => where.getByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · `) });
/** A place's pin, by the start of its name ("31.208, 121.464, 3 visits"). */
const pinStarting = (page: Page, start: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
const renameOnPin = (page: Page) => mapArea(page).getByRole("button", { name: "Rename", exact: true });

/** Closes the form with Cancel and, on a phone, its sheet. */
async function cancelForm(page: Page, form: Locator): Promise<void> {
  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
}
const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));

/** Checks the fake is not asked again within a moment, at the count it has now. */
async function expectNoMoreAsks(page: Page, n: number): Promise<void> {
  await page.waitForTimeout(500);
  expect((await poiAsks(page)).length, "no further ask").toBe(n);
}

/** Makes writing trip.json wait while the page has `holdSaving`, until `releaseSaving()`. */
async function installSaveControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    type Control = { holdSaving?: boolean; releaseSaving?: () => void };
    const control = window as unknown as Control;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && control.holdSaving === true) {
        await new Promise<void>((resolve) => { control.releaseSaving = resolve; });
      }
      return create.call(this, options);
    };
  });
}
const holdSaving = (page: Page) => page.evaluate(() => Object.assign(window, { holdSaving: true }));
/** Lets the held save go on. Polls from the test, not the page, so it works with the page's clock installed. */
async function releaseSaving(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function")).toBe(true);
  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
}

// "The place stays unnamed: its logs' cards and its pin card show its coordinates as before, with
// no title of their own and no "to do" mark."; the to-do count drops by every photo at it.
test("after 'No name needed', every log at the place shows its coordinates with no 'to do' mark, the trip page counts fewer, and its pin card shows coordinates", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await expect(card(page, "lane-1")).toContainText("To do");
  await expect(card(page, "lane-2")).toContainText("To do");
  await openTodo(page);
  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await backToTrip(page);

  await expect(todoButton(page)).toHaveText("To do · 3");
  for (const id of ["lane-1", "lane-2"]) {
    await expect(card(page, id)).toContainText(laneCoords);
    await expect(card(page, id)).not.toContainText("To do");
  }
  // The titled log there is as it was.
  await expect(card(page, "noodles")).toContainText("Noodles");

  await pinStarting(page, laneCoords).click();
  await expect(pinCard(page, laneCoords)).toBeVisible();
  await expect(pinCard(page, laneCoords)).not.toContainText("To do");
  // The pin card's "Open in maps" is for an unnamed place, on the list or not.
  await expect(openInMaps(mapArea(page))).toBeVisible();
});

// "the group goes when no rows are left" ("One status line"); Undo brings it back.
test("dismissing the group's last row takes the group away, leaving the rest of the list; Undo brings it back", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, laneOnlyTrip());
  await expect(todoButton(page)).toHaveText("To do · 3");
  await openTodo(page);
  await expect(namePlacesHeading(page, 1)).toBeVisible();

  await noNameNeeded(laneRow(page)).click();
  await expect(anyNamePlacesHeading(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Time may be wrong · 1", exact: true })).toBeVisible();
  await expect(leftLine(page)).toHaveText("1 photo left · Lane walk");

  await undo(removedNote(page)).click();
  await expect(namePlacesHeading(page, 1)).toBeVisible();
  await expect(leftLine(page)).toHaveText("3 photos left · Lane walk");
});

// "A log on the list for two reasons still shows in both groups, and dealing with one leaves the
// other"; each photo counts once "whatever other reasons the log is on the list for".
test("a log on the list for another reason too keeps that group, its photo in the count and its 'to do' mark", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ laneTwoFromFile: true }));
  await expect(todoButton(page)).toHaveText("To do · 6");
  await openTodo(page);
  await expect(timeMayBeWrong(page).getByRole("listitem")).toHaveCount(1);

  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expect(timeMayBeWrong(page).getByRole("listitem")).toHaveCount(1);
  await expect(leftLine(page)).toHaveText("4 photos left · Shanghai walk");
  await backToTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 4");
  await expect(card(page, "lane-1")).not.toContainText("To do");
  await expect(card(page, "lane-2")).toContainText("To do");
});

// "A later "No name needed" replaces the note, and only the latest can be undone from it"; "Undo
// puts the place back as it was, its row, its candidates".
test("a second 'No name needed' replaces the note, only the latest is undone, and a row with candidates comes back with them", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await openTodo(page);

  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await noNameNeeded(cornerRow(page)).click();
  await expect(cornerRow(page)).toHaveCount(0);
  await expect(namePlacesHeading(page, 2)).toBeVisible();
  await expect(removedNote(page)).toHaveCount(1);
  await expect(undo(page.getByRole("status"))).toHaveCount(1);

  await undo(removedNote(page)).click();
  await expect(cornerRow(page)).toBeVisible();
  await expect(cornerRow(page)).toContainText("Several places nearby");
  await expect(chips(cornerRow(page))).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect(laneRow(page)).toHaveCount(0);
  await expect(namePlacesHeading(page, 3)).toBeVisible();
  await expect(removedNote(page)).toHaveCount(0);
  await expect.poll(async () => savedPlace(page, "corner")).toEqual(corner);
  expect(await savedPlace(page, "lane")).toEqual({ ...lane, noNameNeeded: true });
});

// "a short note on the trip page says "Removed from to do", with "Undo", for a few seconds".
test("the note goes by itself after a few seconds, and the place stays off the list", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await openTodo(page);

  await noNameNeeded(laneRow(page)).click();
  await expect(removedNote(page)).toBeVisible();
  await page.clock.fastForward(2_000);
  await expect(removedNote(page), "still there after 2 seconds").toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(removedNote(page)).toHaveCount(0);
  await expect(laneRow(page)).toHaveCount(0);
  await expect(namePlacesHeading(page, 3)).toBeVisible();
});

// "Undo waits while the trip has work running, as every action does, and the note stays meanwhile:
// its few seconds count from when the work ends."
test("Undo waits while the trip saves another change, and the note stays until a few seconds after it is saved", async ({ page }) => {
  await installSaveControl(page);
  await page.clock.install();
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await openTodo(page);
  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.noNameNeeded).toBe(true);

  await holdSaving(page);
  await chip(cornerRow(page), "Jing'an Corner Café").click();
  await expect(undo(removedNote(page))).toBeDisabled();
  await page.clock.fastForward(15_000);
  await expect(removedNote(page), "stays while the work runs").toBeVisible();
  await expect(undo(removedNote(page))).toBeDisabled();

  await releaseSaving(page);
  await expect(cornerRow(page)).toHaveCount(0);
  await expect(undo(removedNote(page))).toBeEnabled();
  await page.clock.fastForward(2_000);
  await expect(removedNote(page), "its seconds count from when the work ended").toBeVisible();
  await page.clock.fastForward(10_000);
  await expect(removedNote(page)).toHaveCount(0);
});

// "it waits while the trip has work running, as the row's other buttons do."
test("while the trip saves another change, 'No name needed' waits, disabled, until it is saved", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await openTodo(page);
  await expect(noNameNeeded(laneRow(page))).toBeEnabled();

  await holdSaving(page);
  await chip(cornerRow(page), "Jing'an Corner Café").click();
  await expect(noNameNeeded(laneRow(page))).toBeDisabled();
  await page.waitForTimeout(500);
  await expect(noNameNeeded(laneRow(page)), "still waiting while the save is held").toBeDisabled();

  await releaseSaving(page);
  await expect(cornerRow(page)).toHaveCount(0);
  await expect(noNameNeeded(laneRow(page))).toBeEnabled();
});

// ---- Looking up names

// "It drops any lookup the place was owed"; "Looking up names": the mark "clears once ... the user
// says it needs none"; only places on the list are looked up.
test("a place owed a lookup, once dismissed, is owed none and is not asked about again", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, shanghaiTrip({ places: { lane: { lookUp: true }, alley: { lookUp: true } } }));
  const [first] = await expectAsks(page, 1);
  expect(carried(first, [lane, alley])).toBe(true);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(laneRow(page)).toContainText("Waiting");

  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expect.poll(async () => savedPlace(page, "lane")).toEqual({ ...lane, noNameNeeded: true });

  await setPoi(page, { otherwise: [] });
  await lookAgainNow(page).click();
  const asks = await expectAsks(page, 2);
  expect(carried(asks[1], [alley]), "only the alley is asked about").toBe(true);
  await expectNoMoreAsks(page, 2);
});

// "When it looks": while places to look up are left after a busy lookup, again after 1 minute,
// "until none is left"; "When a lookup ends with nothing left to look up, the bar goes".
test("dismissing the last place owed a lookup while the service is busy takes the line away, and nothing is asked when the minute is up", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, shanghaiTrip({ places: { lane: { lookUp: true } } }));
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expect(statusLine(page)).toHaveCount(0);
  // Nothing owed now: the alley, without candidates, can be looked up again by hand.
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();

  await page.clock.fastForward(61_000);
  await expectNoMoreAsks(page, 1);
});

// "Undo puts the place back as it was ... and any lookup it was owed, which the app then makes
// ("When it looks")"; "When it looks": "when the note's Undo puts back a place that was owed one".
test("the note's Undo puts back the lookup a place was owed, and the app asks about it at once", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, shanghaiTrip({ places: { lane: { lookUp: true } } }));
  await expectAsks(page, 1);
  await openTodo(page);
  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.lookUp).toBeUndefined();

  await undo(removedNote(page)).click();
  const asks = await expectAsks(page, 2, "asked again once put back");
  expect(carried(asks[1], [lane])).toBe(true);
  // Still busy: the row waits, owed its lookup, as before.
  await expect(laneRow(page)).toContainText("Waiting");
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect.poll(async () => savedPlace(page, "lane")).toEqual({ ...lane, lookUp: true });
});

// "Looking up names": "A place that comes to be owed a lookup while one runs, as the note's Undo can
// make one, is asked about once that lookup's asks end, in the same lookup."
test("Undo while a lookup is out: the place put back is asked about in the same lookup and offered what was found", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, shanghaiTrip({ places: { lane: { lookUp: true }, alley: { lookUp: true } } }));
  await expectAsks(page, 1);
  await openTodo(page);
  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);

  await setPoi(page, { byPoint: [{ at: lane, found: [tianzifang] }, { at: alley, found: [] }], afterMs: 2500 });
  await lookAgainNow(page).click();
  await expect(statusLine(page)).toContainText("Looking up names for 1 place…");
  await undo(removedNote(page)).click();
  await expect(laneRow(page)).toBeVisible();

  const asks = await expectAsks(page, 3);
  expect(carried(asks[1], [alley]), "the lookup's own ask").toBe(true);
  expect(carried(asks[2], [lane]), "the lane, put back meanwhile, in the same lookup").toBe(true);
  await expect(laneRow(page).getByRole("button", { name: "Tianzifang · Attraction · 12 m", exact: true })).toBeVisible({ timeout: 10_000 });
  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang]);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
  expect((await savedPlace(page, "lane"))?.noNameNeeded).toBeUndefined();
});

// "One status line": looking, "Looking up names for 3 places…", "counting the places owed a lookup
// now"; "No name needed" drops the lookup the place was owed.
test("dismissing a row while a lookup is out makes the bar count one place fewer", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, shanghaiTrip({ places: { lane: { lookUp: true }, alley: { lookUp: true }, far: { lookUp: true, candidates: [] } } }));
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  await setPoi(page, { otherwise: [], afterMs: 2500 });
  await lookAgainNow(page).click();
  await expect(statusLine(page)).toContainText("Looking up names for 3 places…");
  await noNameNeeded(alleyRow(page)).click();
  await expect(alleyRow(page)).toHaveCount(0);
  await expect(statusLine(page)).toContainText("Looking up names for 2 places…");
});

// "Undo puts the place back as it was ... and any lookup it was owed": a place owed none is put
// back owed none, and nothing is asked.
test("the note's Undo of a place that was owed no lookup asks nothing", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page);
  await expectNoMoreAsks(page, 0);
  await openTodo(page);
  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);

  await undo(removedNote(page)).click();
  await expect(laneRow(page)).toBeVisible();
  await expect.poll(async () => savedPlace(page, "lane")).toEqual(lane);
  await expectNoMoreAsks(page, 0);
  await expect(laneRow(page)).toContainText("No nearby place found");
  await expect(laneRow(page)).not.toContainText(/Waiting|Looking up/);
});

// "Looking up names": a lookup "is applied to the trip as it is when the answer comes, so the
// user's edits meanwhile stand".
test("a lookup that answers after the place was dismissed leaves it unnamed and off the list", async ({ page }) => {
  // The answer is held until the place is dismissed: a fixed delay could come first on a slow machine.
  await poiFromStart(page, { byPoint: [{ at: lane, found: [tianzifang] }], held: true });
  await openTrip(page, shanghaiTrip({ places: { lane: { lookUp: true } } }));
  await openTodo(page);
  await expect(laneRow(page)).toContainText("Looking up");

  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expectAsks(page, 1);
  await releasePoiAnswers(page);
  await expect(statusLine(page)).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(500);
  expect(await savedPlace(page, "lane")).toEqual({ ...lane, noNameNeeded: true });
  await expect(laneRow(page)).toHaveCount(0);
  await expect(foundNote(page)).toHaveCount(0);
});

// "the app never looks it up again, on its own or with "Look up again""; spec/trip-format.md:
// "such a place is not looked up, whatever else it carries".
test("a place marked in the file is not looked up as the trip opens, even carrying a lookup mark, nor by 'Look up again'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { lane: { lookUp: true, noNameNeeded: true } } }));
  await expectNoMoreAsks(page, 0);
  await openTodo(page);
  await expect(namePlacesHeading(page, 3)).toBeVisible();
  await expect(laneRow(page)).toHaveCount(0);
  await expect(statusLine(page)).toHaveCount(0);

  await lookUpAgain(namePlaces(page)).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [alley]), "only the alley, the row without candidates").toBe(true);
  await expect.poll(async () => (await savedPlace(page, "alley"))?.lookUp).toBeUndefined();
  expect((await savedPlace(page, "lane"))?.noNameNeeded).toBe(true);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
});

// "A candidate's name, "No name needed" and its "Undo" are not among the form's changes: Cancel
// keeps them and back does not ask about them."
test("Cancel keeps 'No name needed' from the box, and the place's other logs show the marked box", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  const form = await openForm(page, "lane-1");
  await noNameNeeded(todoBox(form)).click();
  await expectMarkedBox(todoBox(form), 3);

  await cancelForm(page, form);
  expect(await savedPlace(page, "lane"), "Cancel keeps it").toEqual({ ...lane, noNameNeeded: true });
  await expect(todoButton(page)).toHaveText("To do · 3");
  await expect(card(page, "lane-2")).not.toContainText("To do");
  // "for a log at a place the user marked "No name needed" ..., and otherwise shown as above".
  await expectMarkedBox(todoBox(await openForm(page, "lane-2")), 3);
});

test("after 'No name needed' in the box, back closes the form without asking", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  const form = await openForm(page, "lane-1");
  await noNameNeeded(todoBox(form)).click();
  await expectMarkedBox(todoBox(form), 3);

  await page.goBack();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  expect(await savedPlace(page, "lane")).toEqual({ ...lane, noNameNeeded: true });
});

// timeline.md, "To do": "Undo puts the place back on the list at once, with its candidates, and the
// box shows its state on the list again; unlike the note's Undo, a place put back this way is owed
// no lookup, as a place answered with nothing found is". Nothing else in this trip is owed one, so
// "Look up again" shows.
test("the box's Undo puts the place back on the list owed no lookup: the box shows its row's state and 'Look up again'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, shanghaiTrip({ places: { lane: { noNameNeeded: true } } }));
  await expectNoMoreAsks(page, 0);
  const form = await openForm(page, "lane-1");
  const box = todoBox(form);
  await expectMarkedBox(box, 3);

  await undo(box).click();
  await expect(box).toContainText("No nearby place found");
  await expect(box.getByRole("button", { name: "Look up again", exact: true })).toBeVisible();
  await expect(noNameNeeded(box)).toBeVisible();
  await expect(seeAll(box)).toHaveText("See all to do (6)");
  await expect.poll(async () => savedPlace(page, "lane"), "saved at once, owed nothing").toEqual(lane);
  await expectNoMoreAsks(page, 0);

  await cancelForm(page, form);
  expect(await savedPlace(page, "lane"), "Cancel keeps it").toEqual(lane);
  await expect(todoButton(page)).toHaveText("To do · 6");
  await openTodo(page);
  await expect(laneRow(page)).toContainText("No nearby place found");
  await expect(laneRow(page)).not.toContainText(/Waiting|Looking up/);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expectNoMoreAsks(page, 0);
});

test("a place with candidates marked and put back from the box offers its candidates again", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  const form = await openForm(page, "corner-1");
  const box = todoBox(form);
  await expect(chips(box)).toHaveCount(2);

  await noNameNeeded(box).click();
  await expectMarkedBox(box, 5);
  await undo(box).click();
  await expect(box).toContainText("Several places nearby");
  await expect(chips(box)).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect.poll(async () => savedPlace(page, "corner")).toEqual(corner);
});

// "A candidate's name, "No name needed" and its "Undo" are not among the form's changes: ... back
// does not ask about them."
test("after the box's Undo, back closes the form without asking", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { lane: { noNameNeeded: true } } }));
  const form = await openForm(page, "lane-1");
  await expectMarkedBox(todoBox(form), 3);
  await undo(todoBox(form)).click();
  await expect(todoBox(form)).toContainText("No nearby place found");
  await expect.poll(async () => savedPlace(page, "lane")).toEqual(lane);

  await page.goBack();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  expect(await savedPlace(page, "lane")).toEqual(lane);
});

// timeline.md, "To do": the box shows while "the form has neither changed the log's place nor
// renamed it"; for a marked place "otherwise shown as above".
test("the marked box goes when the form changes the log's place", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { lane: { noNameNeeded: true } } }));
  const form = await openForm(page, "lane-1");
  await expectMarkedBox(todoBox(form), 3);

  await placeButton(form).click();
  await choice(page, "The Bund").click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("The Bund");
  await expect(todoBox(form)).toHaveCount(0);
});

test("the marked box goes when a name is given in its 'Type a name', before Save", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { lane: { noNameNeeded: true } } }));
  const form = await openForm(page, "lane-1");
  await expectMarkedBox(todoBox(form), 3);

  await nameInBox(form, "Grandma's lane");
  await expect(saveButton(form)).toBeVisible();
  await expect(todoBox(form)).toHaveCount(0);
});

// photo-import.md, "No name needed": "it waits while the trip has work running, as the row's other
// buttons do"; timeline.md, "To do": the box's actions wait as its candidates do. The work here is
// a lookup's answer for the alley being saved, and held. The answer is held until the form is
// open, so the test's own steps set the order rather than a timer racing them.
test("while the trip saves other work, the box's 'No name needed' waits, disabled, until it is saved", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { byPoint: [{ at: alley, found: [] }], held: true });
  await openTrip(page, shanghaiTrip({ places: { alley: { lookUp: true } } }));
  const box = todoBox(await openForm(page, "corner-1"));
  await expect(noNameNeeded(box)).toBeVisible();
  await expect(noNameNeeded(box)).toBeEnabled();
  await holdSaving(page);
  await releasePoiAnswers(page);

  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function")).toBe(true);
  await expect(noNameNeeded(box)).toBeDisabled();
  await page.waitForTimeout(300);
  await expect(noNameNeeded(box), "still waiting while the save is held").toBeDisabled();

  await releaseSaving(page);
  await expect(noNameNeeded(box)).toBeEnabled();
});

test("while the trip saves other work, the box's 'Undo' waits, disabled, until it is saved", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { byPoint: [{ at: alley, found: [] }], held: true });
  await openTrip(page, shanghaiTrip({ places: { alley: { lookUp: true }, lane: { noNameNeeded: true } } }));
  const box = todoBox(await openForm(page, "lane-1"));
  await expectMarkedBox(box, 3);
  await expect(undo(box)).toBeEnabled();
  await holdSaving(page);
  await releasePoiAnswers(page);

  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function")).toBe(true);
  await expect(undo(box)).toBeDisabled();
  await page.waitForTimeout(300);
  await expect(undo(box), "still waiting while the save is held").toBeDisabled();

  await releaseSaving(page);
  await expect(undo(box)).toBeEnabled();
});

// timeline.md, "To do": the box is "shown while the log, as saved, has no title of its own and holds
// photos"; for a marked place "otherwise shown as above".
test("a titled log at a marked place shows no To do box", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { lane: { noNameNeeded: true } } }));
  const form = await openForm(page, "noodles");
  await expect(renameButton(form)).toBeVisible();
  await expect(todoBox(form)).toHaveCount(0);
});

// ---- Naming ends the choice

// "Naming the place, however it is named, ends the choice: Rename or "Type a name" in a log's edit form, Rename
// on the pin card ... A name cleared later puts the place back on the list, as any cleared name
// does, since naming dropped the choice."
test("naming a marked place in the form ends the choice, and clearing the name later puts it back on the list", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { lane: { noNameNeeded: true } } }));
  await expect(todoButton(page)).toHaveText("To do · 3");

  let form = await openForm(page, "lane-1");
  await nameInBox(form, "Grandma's lane");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => savedPlace(page, "lane")).toEqual({ ...lane, name: "Grandma's lane" });

  form = await openForm(page, "lane-1", "Grandma's lane");
  await renameInForm(form, "");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => savedPlace(page, "lane")).toEqual(lane);

  await expect(todoButton(page)).toHaveText("To do · 6");
  await expect(card(page, "lane-1")).toContainText("To do");
  await openTodo(page);
  await expect(laneRow(page)).toBeVisible();
  await expect(namePlacesHeading(page, 4)).toBeVisible();
});

test("renaming a marked place on its pin card ends the choice", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { lane: { noNameNeeded: true } } }));
  await pinStarting(page, laneCoords).click();
  await renameOnPin(page).click();
  await renameTo(page, "Tianzifang");

  await expect.poll(async () => savedPlace(page, "lane")).toEqual({ ...lane, name: "Tianzifang" });
  await expect(card(page, "lane-1")).toContainText("Tianzifang");
  await expect(todoButton(page)).toHaveText("To do · 3");
});

// spec/trip-format.md: `noNameNeeded` is "ignored once the place has a name, and dropped when the
// place is named or its name is cleared". A file can carry it on a named place.
test("clearing the name of a named place that carries a leftover mark puts it on the list", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, shanghaiTrip({ places: { bund: { noNameNeeded: true } } }));
  await expect(card(page, "bund-1")).toContainText("The Bund");
  await expect(todoButton(page)).toHaveText("To do · 6");

  await pinStarting(page, "The Bund").click();
  await renameOnPin(page).click();
  await renameTo(page, "");

  await expect(card(page, "bund-1")).toContainText("31.240, 121.490");
  await expect(card(page, "bund-1")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 7");
  await expect.poll(async () => savedPlace(page, "bund")).toEqual({ id: "bund", lat: bund.lat, lng: bund.lng, source: "search" });
  await openTodo(page);
  await expect(rowAt(page, "18:30")).toBeVisible();
});

// ---- The demo

// "The read-only view and the demo do not offer it." The demo trip (tests/demo-trip.ts) has an
// unnamed place with photos at it.
test("the demo offers no 'No name needed'", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);
  await expect(anyNamePlacesHeading(page)).toBeVisible();
  await expect(placeRows(page).first()).toBeVisible();
  await expect(noNameNeeded(namePlaces(page))).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
});
