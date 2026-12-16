import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import {
  backToTrip, choice, chooser, editTrip, estimatedPlace, expectButtonsOnOwnLine, gapControl, noPlace, onPhone, openEditTrip, openTodo, pickBar, pickPoint, save, saveButton, saved, savedLog, savedPhoto, shot,
  surface, timeField, timeMayBeWrong, todoButton, todoHeading, withLogs,
} from "./edit-helpers";
import { chooseImport, createTrip, createTripAndImport, fixturePaths, holdReads, imported, importFiles, installReadGate, releaseReads } from "./import-helpers";
import { bareMapPoint } from "./map-helpers";
import { tapAt } from "./pick-helpers";

// Dealing with the to-do list: spec/features/photo-import.md, "Dealing with the to-do list" (the
// gap, "Give it a place", "Time is right", "Edit time", "Estimated place", "Confirm <place>"),
// "Placing photos" (the gap chains photos with no place), "After import" (counts); spec/concepts.md,
// "Invariants" (a row the user dealt with is not regrouped). The trip is edit-helpers.ts's
// editTrip: two rows with no place (15:00 – 15:04 and 15:20), a file time at 18:00 and an estimated
// photo in the Temple's morning log.
test.use({ timezoneId: "Asia/Taipei" });

const card = logById;
const rows = (group: ReturnType<typeof noPlace>) => group.getByRole("listitem");
const radio = (page: Page, name: string) => gapControl(page).getByRole("radio", { name, exact: true });
const fiveHint = "Photos with no place taken within 5 minutes of each other share one row.";
const offHint = "Every photo with no place is its own row.";

test("the gap regroups the rows with no place at once, Off making each photo a row, and is kept", async ({ page }) => {
  await openEditTrip(page);
  await openTodo(page);
  await expect(radio(page, "5 min")).toBeChecked();
  await expect(noPlace(page)).toContainText(fiveHint);
  await expect(rows(noPlace(page))).toHaveCount(2);
  await shot(page, "todo-gap.png");

  await radio(page, "30 min").click();
  await expect(rows(noPlace(page))).toHaveCount(1);
  await expect(rows(noPlace(page)).first()).toContainText("15:00 – 15:20");

  await radio(page, "Off").click();
  await expect(rows(noPlace(page))).toHaveCount(3);
  await expect(noPlace(page)).toContainText(offHint);
  await expect(page.getByRole("heading", { name: "No place · 3", exact: true })).toBeVisible();
  await expect.poll(async () => (await saved(page)).trip.unplacedGapMinutes).toBe(0);

  await page.reload();
  await openTodo(page);
  await expect(radio(page, "Off")).toBeChecked();
  await expect(rows(noPlace(page))).toHaveCount(3);
});

// "A gap a newer app wrote that is none of the three shows as one more option, chosen."
test("a gap a newer app chose shows as one more option, chosen, until another is picked", async ({ page }) => {
  await openEditTrip(page, { ...editTrip, trip: { ...editTrip.trip, unplacedGapMinutes: 10 } });
  await openTodo(page);
  await expect(radio(page, "10 min")).toBeChecked();
  await expect(radio(page, "5 min")).not.toBeChecked();
  await expect(gapControl(page).getByRole("radio")).toHaveCount(4);
  await radio(page, "30 min").click();
  await expect.poll(async () => (await saved(page)).trip.unplacedGapMinutes).toBe(30);
});

// "only rows nobody has dealt with: a row the user placed, edited or split stays as it is".
test("the gap leaves a row the user split as it is", async ({ page }) => {
  await openEditTrip(page, withLogs({ late: { photosSetByUser: true } }));
  await openTodo(page);
  await radio(page, "30 min").click();
  await expect.poll(async () => (await saved(page)).trip.unplacedGapMinutes).toBe(30);
  await expect(rows(noPlace(page))).toHaveCount(2);
  expect((await savedPhoto(page, "z1"))?.logId).toBe("late");
});

test("'Give it a place' with a place the trip has places the log and takes its row off the list", async ({ page }) => {
  await openEditTrip(page);
  await openTodo(page);
  await rows(noPlace(page)).filter({ hasText: "15:00 – 15:04" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(chooser(page)).toBeVisible();
  await shot(page, "todo-give-place.png");
  await choice(page, "Garden").click();

  await expect(rows(noPlace(page))).toHaveCount(1);
  await expect(rows(noPlace(page)).first()).toContainText("15:20");
  await expect.poll(async () => (await savedLog(page, "burst"))?.placeId).toBe("garden");
  expect(await savedLog(page, "burst")).toMatchObject({ placeSetByUser: true });
  expect((await savedLog(page, "burst"))?.todo ?? []).toEqual([]);

  await backToTrip(page);
  await expect(card(page, "burst")).toContainText("Garden");
  await expect(card(page, "burst")).not.toContainText("To do");
});

test("'Give it a place' with a point picked on the map makes a new place there, the list coming back", async ({ page }) => {
  await openEditTrip(page);
  await openTodo(page);
  await rows(noPlace(page)).filter({ hasText: "15:20" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  // On a phone the list hides while the point is picked.
  if (onPhone()) await expect(todoHeading(page)).toBeHidden();

  await tapAt(page, await bareMapPoint(page));
  await expect(pickBar(page)).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
  await expect(rows(noPlace(page))).toHaveCount(1);
  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const trip = await saved(page);
  const added = trip.places.find((p) => !editTrip.places.some((q) => q.id === p.id));
  expect(added).toMatchObject({ source: "manual" });
  expect(added?.name).toBeUndefined();
  expect(trip.logs.find((l) => l.id === "late")?.placeId).toBe(added?.id);
});

test("'Time is right' takes the row off the list and the mark off the log, the photo's time still from the file", async ({ page }) => {
  await openEditTrip(page);
  await expect(card(page, "filetime")).toContainText("To do");
  await openTodo(page);
  await timeMayBeWrong(page).getByRole("button", { name: "Time is right", exact: true }).click();

  await expect(page.getByRole("heading", { name: /^Time may be wrong/ })).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "filetime"))?.todo ?? []).toEqual([]);
  expect((await savedPhoto(page, "f1"))?.timeSource).toBe("file");
  await backToTrip(page);
  await expect(card(page, "filetime")).not.toContainText("To do");
});

// "A log on the list for two reasons still shows in both groups, and dealing with one leaves the other."
test("dealing with one reason of a log on the list for two leaves it in the other group", async ({ page }) => {
  await openEditTrip(page, withLogs({ filetime: { placeId: undefined, todo: ["no-place", "time-from-file"] } }));
  await openTodo(page);
  await expect(rows(noPlace(page))).toHaveCount(3);
  await timeMayBeWrong(page).getByRole("button", { name: "Time is right", exact: true }).click();

  await expect(page.getByRole("heading", { name: /^Time may be wrong/ })).toHaveCount(0);
  await expect(rows(noPlace(page))).toHaveCount(3);
  await expect(rows(noPlace(page)).filter({ hasText: "18:00" })).toHaveCount(1);
});

test("'Edit time' closes the list and opens the log's edit form, where setting the time clears the mark", async ({ page }) => {
  await openEditTrip(page);
  await openTodo(page);
  await timeMayBeWrong(page).getByRole("button", { name: "Edit time", exact: true }).click();

  await expect(todoHeading(page)).toHaveCount(0);
  const form = surface(page, "filetime", "Garden");
  await expect(saveButton(form)).toBeVisible();
  await expect(timeField(form)).toHaveValue("18:00");
  await timeField(form).fill("17:45");
  await save(form);

  await expect(card(page, "filetime")).toContainText("17:45");
  await expect(card(page, "filetime")).not.toContainText("To do");
  await expect.poll(async () => (await savedLog(page, "filetime"))?.timeSetByUser).toBe(true);
  expect((await savedLog(page, "filetime"))?.todo ?? []).toEqual([]);
});

test("an Estimated place group offers 'Confirm <place>', which clears the log's estimated marks", async ({ page }) => {
  await openEditTrip(page);
  // A log holding estimated photos has no "to do" mark; it says how many were estimated.
  await expect(card(page, "morning")).toContainText("1 of 3 estimated");
  await expect(card(page, "morning")).not.toContainText("To do");
  await openTodo(page);

  await expect(page.getByRole("heading", { name: "Estimated place · 1", exact: true })).toBeVisible();
  const row = estimatedPlace(page).getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("1 of 3 photos placed at Temple by estimate, from the photos before and after.");
  // Its tiles show only the estimated photos: one of the log's three.
  await expect(row.locator("img")).toHaveCount(1);
  await shot(page, "todo-estimated.png");
  await row.getByRole("button", { name: "Confirm Temple", exact: true }).click();

  await expect(page.getByRole("heading", { name: /^Estimated place/ })).toHaveCount(0);
  await expect.poll(async () => (await savedPhoto(page, "m2"))?.estimated).toBeUndefined();
  expect((await savedLog(page, "morning"))?.placeSetByUser).toBe(true);
  await backToTrip(page);
  await expect(card(page, "morning")).not.toContainText("estimated");
});

// S6: "Its photos count in the trip page's to-do count."
test("the trip's to-do count counts estimated photos still marked, until they are confirmed", async ({ page }) => {
  await openEditTrip(page);
  // 3 photos with no place, 1 with a file time, 1 estimated.
  await expect(todoButton(page)).toHaveText("To do · 5");
  await openTodo(page);
  await estimatedPlace(page).getByRole("button", { name: "Confirm Temple", exact: true }).click();
  await backToTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 4");
});

// "Its photos count in the to-do count, on the trip page and in the summary alike, so the two agree."
test("the import summary's to-do figure counts estimated photos, as the trip's count does", async ({ page }) => {
  const onList = imported.filter((f) => (f.todo ?? []).length > 0).length;
  const estimated = imported.filter((f) => f.outcome === "estimated").length;
  // The photos at the places the import made, which the fake points of interest leave unnamed.
  const placed = imported.filter((f) => f.outcome === "placed").length;
  expect(estimated).toBeGreaterThan(0);
  await createTripAndImport(page);
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary.getByRole("button", { name: `Open to-do list (${String(onList + estimated + placed)})`, exact: true })).toBeVisible();
  await summary.getByRole("button", { name: "Close" }).click();

  await expect(todoButton(page)).toHaveText(`To do · ${String(onList + estimated + placed)}`);
});

// "all of it waits while the trip has work running". While photos import, the to-do list is not
// reachable at all (photo-import.md, "After import"), so none of its actions can be used.
test("the list and its actions are not offered while an import runs on the trip", async ({ page }) => {
  await installReadGate(page);
  await openEditTrip(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(page.getByRole("heading", { name: "Importing photos" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^To do · / })).toHaveCount(0);
  for (const name of ["Give it a place", "Time is right", "Edit time", "Confirm Temple"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole("radiogroup", { name: "Group photos taken within" })).toHaveCount(0);
  await releaseReads(page);
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toBeVisible({ timeout: 30_000 });
});

// "an import that only estimated does not open the list by itself" (photo-import.md, "Estimated place").
test("an import that only estimated offers no to-do list in its summary, while the trip's count has the photo", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "gps-no-zone.jpg"]));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await summary.getByRole("button", { name: "Close" }).click();
  await importFiles(page, fixturePaths(["no-gps.jpg"]));

  await expect(summary).toContainText("1 estimated");
  await expect(summary.getByRole("button", { name: /^Open to-do list/ })).toHaveCount(0);
  await summary.getByRole("button", { name: "Close" }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  // The three photos are at spot A, which has no name: the estimated one, waiting to be confirmed,
  // and the two placed from their own coordinates.
  await expect(todoButton(page)).toHaveText("To do · 3");
});

// "Dealing with the to-do list": every group's row has its buttons on a line of their own under its
// photos and words, each with its words on one line, at 360 and 390 px phones and on a desktop.
for (const width of [360, 390, undefined]) {
  test(`every group's buttons sit on their own line under the row, each on one line${width ? ` (${String(width)} px)` : ""}`, async ({ page }) => {
    test.skip(onPhone() !== (width !== undefined), width ? "a phone's width" : "the project's own size");
    if (width) await page.setViewportSize({ width, height: 800 });
    await openEditTrip(page);
    await openTodo(page);
    await expectButtonsOnOwnLine(rows(noPlace(page)).first(), ["Give it a place"]);
    await expectButtonsOnOwnLine(rows(timeMayBeWrong(page)).first(), ["Time is right", "Edit time"]);
    await expectButtonsOnOwnLine(rows(estimatedPlace(page)).first(), [/* named for its place */ await rows(estimatedPlace(page)).first().getByRole("button", { name: /^Confirm / }).innerText()]);
    await shot(page, `todo-buttons${width ? `-${String(width)}` : ""}.png`);
  });
}
