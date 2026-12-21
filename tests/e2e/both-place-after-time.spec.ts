import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import {
  editTrip, estimatedPlace, noPlace, onPhone, openEdit, openEditTrip, openTodo, save, saved, savedLog, savedPhoto, shot, surface, timeField, timeMayBeWrong, todoButton, todoHeading, utc, type EditLog, type EditPhoto, type EditTrip,
} from "./edit-helpers";

// A time the user sets on a log with no place: spec/features/photo-import.md, "Placing photos" ("A
// time the user sets on a log with no place", "No coordinates", "A photo whose time came from the
// file"), "Marks in the timeline", "Dealing with the to-do list" ("No place", "Time may be wrong",
// "Estimated place"); spec/features/timeline.md, "Editing a log" ("Time"), "Logs in the timeline";
// spec/trip-format.md, "trip.json" (`set-time`). Every case of the rule is in
// src/domain/edit.test.ts, "a time the user sets on a log with no place".
//
// The trip is edit-helpers.ts's editTrip, whose Temple log has photos from their own coordinates at
// 10:00 and 10:20 (its 10:10 one estimated) and whose Garden log has one at 12:00, with one more
// log: a screenshot at 21:30, with no place, its photo with no coordinates and its time from the
// file, on the to-do list for both reasons.
//
// What the screens are expected to show, by role and name: the card of a log placed this way names
// its place and says "1 of 1 estimated" and "set by you"; its photo's "Estimated" tag explains
// "This photo had no location. You set this log's time, and the photos just before and just after
// that time were both here, so it was placed here too."; its "Estimated place" row says "1 of 1
// photos placed at Temple by estimate, from the time you set and the photos around it.".
test.use({ timezoneId: "Asia/Taipei" });

const at = (hhmm: string) => ({ instant: utc(hhmm), zone: "+08:00", zoneSource: "metadata" });
const screenshotLog: EditLog = { id: "screenshot", time: at("21:30"), createdAt: utc("09:00"), description: "Ferry ticket", todo: ["no-place", "time-from-file"] };
const screenshotPhoto: EditPhoto = { id: "s1", logId: "screenshot", contentHash: "5c4ee45807".padEnd(64, "c"), time: at("21:30"), timeSource: "file", coords: { kind: "absent" } };
const tripWithScreenshot: EditTrip = { ...editTrip, logs: [...editTrip.logs, screenshotLog], photos: [...editTrip.photos, screenshotPhoto] };

const card = logById;
const setTimeWhy = "This photo had no location. You set this log's time, and the photos just before and just after that time were both here, so it was placed here too.";
const setTimeLine = "1 of 1 photo placed at Temple by estimate, from the time you set and the photos around it.";

/** The trip's to-do count, from "To do · 6". */
async function todoCount(page: Page): Promise<number> {
  const text = (await todoButton(page).textContent()) ?? "";
  return Number(/(\d+)$/.exec(text)?.[1]);
}

/** Where a log is read: on a phone its sheet, opened if it is not open already; on a desktop its card. */
async function openLog(page: Page, logId: string, title: string): Promise<Locator> {
  if (!onPhone()) return card(page, logId);
  const sheet = surface(page, logId, title);
  if (!(await sheet.isVisible())) await card(page, logId).click();
  await expect(sheet).toBeVisible();
  return sheet;
}

test("a time set from the to-do list places a screenshot where the photos around that time agree, as an estimate", async ({ page }) => {
  await openEditTrip(page, tripWithScreenshot);
  const countBefore = await todoCount(page);
  await openTodo(page);
  await expect(noPlace(page).getByRole("listitem").filter({ hasText: "21:30" })).toHaveCount(1);

  await timeMayBeWrong(page).getByRole("listitem").filter({ hasText: "21:30" }).getByRole("button", { name: "Edit time", exact: true }).click();
  await expect(todoHeading(page)).toHaveCount(0);
  const form = surface(page, "screenshot", "Note");
  await timeField(form).fill("10:15");
  await save(form);

  // The card: at the Temple, its one photo estimated, the time the user's.
  const placed = card(page, "screenshot");
  await expect(placed).toContainText("Temple");
  await expect(placed).toContainText("1 of 1 estimated");
  await expect(placed).toContainText("set by you");
  await expect(placed).toContainText("10:15");
  await expect(placed).not.toContainText("To do");
  // It stays its own log: the Temple's morning log is a card of its own, as it was.
  await expect(card(page, "morning")).toContainText("1 of 3 estimated");
  await expect(card(page, "morning")).not.toContainText("set by you");
  await shot(page, "place-after-time-card.png");

  // The photo's "Estimated" tag says why.
  const where = await openLog(page, "screenshot", "Temple");
  const tag = where.getByRole("button", { name: "Estimated", exact: true });
  await expect(tag).toBeVisible();
  const why = where.getByText(/^This photo had no location\./);
  if ((await why.count()) === 0) await tag.click();
  await expect(why).toHaveText(setTimeWhy);
  await shot(page, "place-after-time-tag.png");
  if (onPhone()) {
    await where.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  // What was saved: the place, not the user's; the reasons cleared; the photo marked `set-time`.
  await expect.poll(async () => (await savedLog(page, "screenshot"))?.placeId).toBe("temple");
  const savedScreenshot = await savedLog(page, "screenshot");
  expect(savedScreenshot).toMatchObject({ timeSetByUser: true, description: "Ferry ticket", time: { instant: utc("10:15") } });
  expect(savedScreenshot?.placeSetByUser).toBeUndefined();
  expect(savedScreenshot?.todo ?? []).toEqual([]);
  expect(await savedPhoto(page, "s1")).toMatchObject({ logId: "screenshot", estimated: "set-time", timeSource: "file" });
  expect((await savedPhoto(page, "m1"))?.logId).toBe("morning");
  expect((await saved(page)).logs).toHaveLength(tripWithScreenshot.logs.length);

  // The to-do list: off "No place" and "Time may be wrong", on "Estimated place" in the set-time words.
  expect(await todoCount(page)).toBe(countBefore);
  await openTodo(page);
  await expect(noPlace(page).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Time may be wrong · 1", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Estimated place · 2", exact: true })).toBeVisible();
  const row = estimatedPlace(page).getByRole("listitem").filter({ hasText: setTimeLine });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(setTimeLine);
  await expect(row.getByRole("button", { name: "Confirm Temple", exact: true })).toBeVisible();
  // Its time is the one the user set, alone: the photo's file time (21:30) never stretches it, as on the card.
  await expect(row.locator(".todo-time")).toHaveText("10:15");
  await expect(estimatedPlace(page).getByRole("listitem").filter({ hasText: "1 of 3 photos placed at Temple by estimate, from the photos before and after." })).toHaveCount(1);
  await row.scrollIntoViewIfNeeded();
  await shot(page, "place-after-time-todo.png");
});

test("a time set in the log's own form, where the photos around it disagree, leaves the log with no place", async ({ page }) => {
  await openEditTrip(page, tripWithScreenshot);
  const form = await openEdit(page, "screenshot", "Note");
  // 11:00 sits between the Temple's 10:20 photo and the Garden's 12:00 one.
  await timeField(form).fill("11:00");
  await save(form);

  await expect(card(page, "screenshot")).toContainText("11:00");
  await expect(card(page, "screenshot")).toContainText("set by you");
  await expect(card(page, "screenshot")).toContainText("To do");
  await expect(card(page, "screenshot")).not.toContainText("estimated");
  await expect.poll(async () => (await savedLog(page, "screenshot"))?.timeSetByUser).toBe(true);
  expect((await savedLog(page, "screenshot"))?.placeId).toBeUndefined();
  expect((await savedLog(page, "screenshot"))?.todo).toEqual(["no-place"]);
  expect((await savedPhoto(page, "s1"))?.estimated).toBeUndefined();

  const sheet = surface(page, "screenshot", "Note");
  if (onPhone() && (await sheet.isVisible())) {
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await openTodo(page);
  await expect(noPlace(page).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Estimated place · 1", exact: true })).toBeVisible();
});
