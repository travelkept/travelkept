import { expect, test, type Page } from "@playwright/test";
import { openTodo, todoHeading } from "./edit-helpers";
import { beijingTrip, groupNote, openGroupTrip, palaceGroup, savedGroupTrip, undoIn, fromGroupMenu } from "./group-helpers";
import { namePlaces, placeRows, typeAName } from "./poi-helpers";
import { palace, groupRow, fineAsIs, nameThem, namePlacesHeading } from "./group-todo-shared";

// The to-do list with groups (spec/features/photo-import.md, "Name places", "Stops of a group"):
// rows whose place's counting logs are all stops of one group, when there are two or more such
// rows, show as one row where the first of them would be, "<group>: N unnamed stops", its tiles
// holding all their photos in time order , its words
// showing the first of them; "Fine as is" says "No name needed" for every place at once, with one
// note whose Undo puts them all back; "Name them" shows the usual rows while the list is open;
// the heading still counts places; ungrouping brings the rows back. And spec/features/timeline.md,
// "A group in the timeline", "The current log": a to-do row's words showing a stop of a collapsed
// group expand it. The trip is group-helpers.ts's beijingTrip: the points of a (11:18), c (12:10)
// and d (12:40) are to be named, all stops of the palace group; the hall is titled, so its point
// has no row.
test.use({ timezoneId: "Asia/Shanghai" });
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const removedNote = (page: Page) => groupNote(page, "Removed from to do");

test("'Fine as is' says no name is needed for every place of the row at once, and Undo puts them all back", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openTodo(page);
  await fineAsIs(groupRow(page)).click();
  await expect(removedNote(page)).toHaveCount(1);
  await expect(groupRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedGroupTrip(page)).places.filter((p) => p.noNameNeeded === true).map((p) => p.id).sort()).toEqual(["pt-a", "pt-c", "pt-d"]);

  await undoIn(removedNote(page)).click();
  await expect.poll(async () => (await savedGroupTrip(page)).places.filter((p) => p.noNameNeeded === true).length).toBe(0);
  if ((await todoHeading(page).count()) === 0) await openTodo(page);
  await expect(groupRow(page)).toHaveCount(1);
});

test("'Name them' shows the usual rows in its place, each with its own buttons", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openTodo(page);
  await nameThem(groupRow(page)).click();
  await expect(groupRow(page)).toHaveCount(0);
  await expect(placeRows(page)).toHaveCount(3);
  for (const hhmm of ["11:18", "12:10", "12:40"]) {
    await expect(rowAt(page, hhmm)).toHaveCount(1);
    await expect(typeAName(rowAt(page, hhmm))).toBeVisible();
  }
  await expect(namePlacesHeading(page, 3)).toBeVisible();
});

test("a single row of a group's stops stays as it is", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([{ id: "grp-front", name: "Front gate", logs: ["gate", "a"] }]));
  await openTodo(page);
  await expect(placeRows(page)).toHaveCount(3);
  await expect(namePlaces(page)).not.toContainText("unnamed stop");
  await expect(rowAt(page, "11:18")).toHaveCount(1);
});

test("ungrouping brings the usual rows back", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await fromGroupMenu(palace(page), "Ungroup");
  await expect(palace(page)).toHaveCount(0);
  await openTodo(page);
  await expect(placeRows(page)).toHaveCount(3);
  await expect(namePlaces(page)).not.toContainText("unnamed stops");
});
