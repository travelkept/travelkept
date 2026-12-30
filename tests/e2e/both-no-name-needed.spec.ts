import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { backToTrip, expectButtonsOnOwnLine, onPhone, openTodo, saveButton, shot, todoButton } from "./edit-helpers";
import { poiFromStart, typeAName } from "./poi-helpers";
import { boxesNow } from "./layout-helpers";
import { type SavedPlace, noNameNeeded, lane, openTrip, savedPlace, undo, removedNote, namePlacesHeading, leftLine, rowAt, laneRow, cornerRow, alleyRow, openInMaps, card, openForm, todoBox, expectMarkedBox } from "./no-name-needed-shared";
import { unstamped } from "../unstamped";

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
const farRow = (page: Page) => rowAt(page, "17:00");

// ---- On the list's rows

// "Every row, with candidates or without, offers a third, quiet text-style button, "No name
// needed", after "Open in maps" and "Type a name"".
test("every 'Name places' row, with candidates or without, offers 'No name needed' after 'Open in maps' and 'Type a name'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await openTodo(page);
  await expect(namePlacesHeading(page, 4)).toBeVisible();

  for (const row of [laneRow(page), cornerRow(page), farRow(page), alleyRow(page)]) {
    await expect(noNameNeeded(row)).toBeVisible();
    await expect(noNameNeeded(row)).toBeEnabled();
    const [type, open, mine] = await boxesNow(typeAName(row), openInMaps(row), noNameNeeded(row));
    if (!type || !open || !mine) throw new Error("a row's buttons are not on screen");
    const below = mine.y >= Math.max(type.y + type.height, open.y + open.height) - 1;
    const beside = Math.abs(mine.y - type.y) < 4 && mine.x >= type.x + type.width;
    expect(below || beside, "after 'Open in maps' and 'Type a name'").toBe(true);
  }
  // The buttons stay under the row's words, each on one line.
  await expectButtonsOnOwnLine(laneRow(page), ["Open in maps", "Type a name", "No name needed"]);
  await noNameNeeded(laneRow(page)).scrollIntoViewIfNeeded();
  await shot(page, "no-name-needed-list.png");
});

// "on a line of its own when it does not fit beside them": a 390 px phone has no room for three.
test("at 390 px, 'No name needed' sits on a line of its own under 'Open in maps' and 'Type a name', its words on one line", async ({ page }) => {
  test.skip(!onPhone(), "a phone's width");
  await page.setViewportSize({ width: 390, height: 844 });
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await openTodo(page);

  for (const row of [laneRow(page), cornerRow(page), alleyRow(page)]) {
    await expectButtonsOnOwnLine(row, ["Open in maps", "Type a name", "No name needed"]);
    const [type, open, mine] = await boxesNow(typeAName(row), openInMaps(row), noNameNeeded(row));
    if (!type || !open || !mine) throw new Error("a row's buttons are not on screen");
    expect(mine.y, "under 'Type a name'").toBeGreaterThanOrEqual(type.y + type.height - 1);
    expect(mine.y, "under 'Open in maps'").toBeGreaterThanOrEqual(open.y + open.height - 1);
    expect(mine.x, "a line of its own, from the left").toBeLessThan(type.x);
  }
  await shot(page, "no-name-needed-list-390.png");
});

// "Tapping it saves at once: the row leaves the list, for every log at the place, its photos leave
// the to-do counts (the list's heading and the trip page's "To do"), and a short note on the trip
// page says "Removed from to do", with "Undo" ... Undo puts the place back as it was, its row, ...
// its counts"; spec/trip-format.md: `noNameNeeded: true`.
test("tapping it takes the place off the list for all its visits, drops the counts and says 'Removed from to do'; Undo puts it back", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 6");
  await openTodo(page);
  await expect(leftLine(page)).toHaveText("6 photos left · Shanghai walk");

  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expect(namePlacesHeading(page, 3)).toBeVisible();
  await expect(leftLine(page)).toHaveText("3 photos left · Shanghai walk");
  await expect(removedNote(page)).toBeVisible();
  await expect(undo(removedNote(page))).toBeEnabled();
  // Its words on one line, beside Undo, at phone width too.
  const [words, undoBox] = await boxesNow(removedNote(page).getByText("Removed from to do"), undo(removedNote(page)));
  expect(words && undoBox && words.height < 1.6 * 14 * 1.3, "the note's words on one line").toBeTruthy();
  expect(words && undoBox && undoBox.x >= words.x + words.width, "Undo beside the words").toBeTruthy();
  await expect.poll(async () => savedPlace(page, "lane"), "saved at once").toEqual({ ...lane, noNameNeeded: true });
  await shot(page, "no-name-needed-note.png");

  await undo(removedNote(page)).click();
  await expect(laneRow(page)).toBeVisible();
  await expect(namePlacesHeading(page, 4)).toBeVisible();
  await expect(leftLine(page)).toHaveText("6 photos left · Shanghai walk");
  await expect(removedNote(page)).toHaveCount(0);
  await expect.poll(async () => savedPlace(page, "lane"), "put back as it was").toEqual(lane);
  await backToTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 6");
});

// ---- Kept

// "The choice is saved with the place ..., so it survives a reload, an export and an import of the archive."
test("the choice survives a reload, and an export and import of the trip on another device", async ({ page, browser }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  await openTodo(page);
  await noNameNeeded(laneRow(page)).click();
  await expect(laneRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.noNameNeeded).toBe(true);

  await page.reload();
  await expect(card(page, "lane-1")).toBeVisible();
  await expect(todoButton(page)).toHaveText("To do · 3");
  await expect(card(page, "lane-1")).not.toContainText("To do");
  await openTodo(page);
  await expect(namePlacesHeading(page, 3)).toBeVisible();
  await expect(laneRow(page)).toHaveCount(0);
  await backToTrip(page);

  const exported = await exportTrip(page);
  const other = await freshPage(browser);
  await other.goto("/");
  await importTrip(other, exported);
  await expect(other.getByRole("heading", { name: "Shanghai walk" })).toBeVisible();
  await expect(todoButton(other)).toHaveText("To do · 3");
  await expect(card(other, "lane-1")).not.toContainText("To do");
  await openTodo(other);
  await expect(namePlacesHeading(other, 3)).toBeVisible();
  await expect(laneRow(other)).toHaveCount(0);
  expect(exportedTripJson(exported).places.find((p) => p.id === "lane")).toEqual({ ...lane, noNameNeeded: true });
  await other.context().close();
});

/** Opens the trip menu and saves the export; gives the file's path. */
async function exportTrip(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Trip menu" }).click();
  const download = page.waitForEvent("download");
  await page.getByText("Export trip", { exact: true }).click();
  const saved = await download;
  const path = test.info().outputPath(saved.suggestedFilename());
  await saved.saveAs(path);
  return path;
}

/** The trip.json inside an exported zip, as written. */
function exportedTripJson(zipPath: string): { places: SavedPlace[] } {
  const entries = unzipSync(new Uint8Array(readFileSync(zipPath)));
  const entry = Object.entries(entries).find(([name]) => name.endsWith("/trip.json"));
  if (!entry) throw new Error("no trip.json in the export");
  return unstamped(JSON.parse(strFromU8(entry[1])) as { places: SavedPlace[] });
}

/** A page in a context of its own, at this project's size: another device, with no trip. */
async function freshPage(browser: Browser): Promise<Page> {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL } = test.info().project.use;
  const options = Object.fromEntries(
    Object.entries({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, baseURL: baseURL ?? "http://localhost:5174", timezoneId: "Asia/Shanghai" }).filter(([, v]) => v !== undefined),
  ) as BrowserContextOptions;
  return (await browser.newContext(options)).newPage();
}

/** Picks `path` through "Import a trip" on the new-trip form. */
async function importTrip(page: Page, path: string): Promise<void> {
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
}

// ---- In the edit form's "To do" box

// timeline.md, "To do": ""No name needed", as on the row, which saves at once, apart from the form's
// Save and Cancel, and leaves the box in its next state, below, with no note on the trip page";
// "the box says "No name needed" with "Undo" and holds nothing else but "See all to do (N)"".
test("the To do box's 'No name needed' saves at once; the box then says so with 'Undo' and 'See all to do', and no note shows", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page);
  const form = await openForm(page, "lane-1");
  const box = todoBox(form);
  await expect(box).toContainText("No nearby place found");
  await expect(noNameNeeded(box)).toBeVisible();
  // In the box's row of smaller buttons, after "Open in maps", below "Type a name".
  // Measured in one frame, as a desktop card may still be scrolling into view.
  const at = await box.evaluate((el) => {
    const rect = (e: Element | undefined) => e?.getBoundingClientRect();
    const buttons = [...el.querySelectorAll("button, a")];
    return {
      maps: rect(buttons.find((b) => b.textContent === "Open in maps")),
      mark: rect(buttons.find((b) => b.textContent === "No name needed")),
      input: rect(el.querySelector('input[aria-label="Type a name"]') ?? undefined),
    };
  });
  const { maps, mark, input } = at;
  // After "Open in maps": beside it, or on the next line where the row does not fit the width.
  const sameLine = maps && mark && Math.abs((mark.y + mark.height / 2) - (maps.y + maps.height / 2)) < 6;
  expect(maps && mark && (sameLine ? mark.x > maps.x : mark.y >= maps.y + maps.height - 1), "after Open in maps").toBeTruthy();
  expect(input && mark && mark.y > input.y + input.height, "below Type a name").toBeTruthy();
  await box.scrollIntoViewIfNeeded();
  await shot(page, "no-name-needed-box.png");

  await noNameNeeded(box).click();
  await expectMarkedBox(box, 3);
  // The marked state keeps "Type a name", so the place can still be named from the box.
  await expect(box.getByRole("textbox", { name: "Type a name", exact: true })).toBeVisible();
  await box.scrollIntoViewIfNeeded();
  await shot(page, "no-name-needed-marked.png");
  await expect(saveButton(form), "the form stays open").toBeVisible();
  // A note that came late would be caught here.
  await page.waitForTimeout(500);
  await expect(removedNote(page)).toHaveCount(0);
  await expect.poll(async () => savedPlace(page, "lane"), "saved at once").toEqual({ ...lane, noNameNeeded: true });
  await box.scrollIntoViewIfNeeded();
  await shot(page, "no-name-needed-box-marked.png");
});
