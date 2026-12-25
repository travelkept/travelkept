import { expect, test } from "@playwright/test";
import { backToTrip, choice, chooser, editTrip, estimatedPlace, expectButtonsOnOwnLine, noPlace, onPhone, openEditTrip, openTodo, pickBar, pickPoint, pickPointAt, saved, savedLog, savedPhoto, shot, timeMayBeWrong, todoHeading } from "./edit-helpers";
import { bareMapPoint } from "./map-helpers";
import { card, rows, radio } from "./todo-actions-shared";

// Dealing with the to-do list: spec/features/photo-import.md, "Dealing with the to-do list" (the
// gap, "Give it a place", "Time is right", "Edit time", "Estimated place", "Confirm <place>"),
// "Placing photos" (the gap chains photos with no place), "After import" (counts); spec/concepts.md,
// "Invariants" (a row the user dealt with is not regrouped). The trip is edit-helpers.ts's
// editTrip: two rows with no place (15:00 – 15:04 and 15:20), a file time at 18:00 and an estimated
// photo in the Temple's morning log.
test.use({ timezoneId: "Asia/Taipei" });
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

  await pickPointAt(page, await bareMapPoint(page));
  await expect(todoHeading(page)).toBeVisible();
  await expect(rows(noPlace(page))).toHaveCount(1);
  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const trip = await saved(page);
  const added = trip.places.find((p) => !editTrip.places.some((q) => q.id === p.id));
  expect(added).toMatchObject({ source: "manual" });
  expect(added?.name).toBeUndefined();
  expect(trip.logs.find((l) => l.id === "late")?.placeId).toBe(added?.id);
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
