import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { openTodo, todoHeading } from "./edit-helpers";
import {
  beijingTrip, groupCard, groupNote, hideStops, holdsFocus, openGroupTrip, palaceGroup, pinAt, ptA, savedGroupTrip, showStops, titles, undoIn, fromGroupMenu, anyViewer, viewerCount, zoomToStops,
} from "./group-helpers";
import { shot } from "./merge-helpers";
import { namePlaces, placeRows, typeAName } from "./poi-helpers";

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

const palace = (page: Page) => groupCard(page, "Forbidden City");
const groupRow = (page: Page) => namePlaces(page).getByRole("listitem").filter({ hasText: "Forbidden City: 3 unnamed stops" });
const fineAsIs = (row: Locator) => row.getByRole("button", { name: "Fine as is", exact: true });
const nameThem = (row: Locator) => row.getByRole("button", { name: "Name them", exact: true });
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const namePlacesHeading = (page: Page, n: number) => page.getByRole("heading", { name: `Name places · ${String(n)}`, exact: true });
const removedNote = (page: Page) => groupNote(page, "Removed from to do");

test("the stops' unnamed places show as one row naming the group, counting its stops", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openTodo(page);
  await expect(groupRow(page)).toHaveCount(1);
  // "The heading of 'Name places' still counts places".
  await expect(namePlacesHeading(page, 3)).toBeVisible();
  await expect(placeRows(page)).toHaveCount(1);
  await expect(fineAsIs(groupRow(page))).toBeVisible();
  await expect(nameThem(groupRow(page))).toBeVisible();
  await expect(groupRow(page).getByRole("button", { name: "Show the 5 photos", exact: true })).toBeVisible();
  // "The list's other reasons ... are not collapsed": the place to find keeps its row.
  await expect(page.getByRole("heading", { name: /^Places to find · \d+$/ })).toBeVisible();
  await shot(page, "group-todo-row.png");
});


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

// timeline.md, "The current log": "Anything that shows a stop of a collapsed group in the timeline
// expands the group first ...: ... a to-do row's words".
test("the group's row's words show its first stop, expanding the group", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openTodo(page);
  await groupRow(page).getByRole("button", { name: `Show ${titles.a} on the map`, exact: true }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "a")).toBeInViewport();
  await zoomToStops(page);
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  expect(await holdsFocus(logById(page, "a"))).toBe(true);
});

test("a place-to-find row's words showing a stop of a collapsed group expand it", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(showStops(palace(page))).toBeVisible();
  await openTodo(page);
  const findRow = page.getByRole("heading", { name: /^Places to find · \d+$/ }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem").filter({ hasText: titles.shop });
  await findRow.getByRole("button", { name: `Show ${titles.shop} in the trip`, exact: true }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(hideStops(page)).toBeVisible();
  await expect(logById(page, "shop")).toBeInViewport();
});

// "its tiles holding the photos of all of them in time order, its photo viewer titled with the group's name".
test("the group's row opens the viewer on its stops' photos, titled with the group's name", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openTodo(page);
  await groupRow(page).getByRole("button", { name: "Show the 5 photos", exact: true }).click();
  await expect(anyViewer(page)).toHaveAccessibleName("Forbidden City");
  if (test.info().project.name === "phone") await expect(viewerCount(page)).toHaveText(`${titles.a} · 11:18 · 1 / 5`);
  else await expect(anyViewer(page)).toContainText("1 / 5");
});
