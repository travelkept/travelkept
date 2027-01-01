import { expect, test } from "@playwright/test";
import { editTrip, moveButton, moveDialog, openEdit, openEditTrip, photoToggle, save, savedLog, savedPhoto, todoButton } from "./edit-helpers";
import { card, cards } from "./move-photos-shared";

// Moving photos in the edit form: spec/features/timeline.md, "Editing a log", "Photos" (select
// several, "Move to…" a new log or a log nearest in time; a log keeps at least one photo; a split
// is a move to a new log) and "Logs in the timeline" (a card's time); spec/features/photo-import.md,
// "Marks in the timeline" (a moved photo's estimated mark clears). The trip is edit-helpers.ts's
// editTrip: morning at the Temple holds 10:00, 10:10 (estimated) and 10:20.
test.use({ timezoneId: "Asia/Taipei" });

test("offers a new log, then the logs nearest in time in time order, each with its title, date, times and photos", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();

  const options = moveDialog(page, 1).getByRole("button").filter({ hasText: /\d\d:\d\d|A new log/ });
  await expect(options).toHaveCount(7);
  await expect(options.nth(0)).toHaveText(/^A new log at Temple/);
  // "under 'A new log', 'Move to…' offers a second dashed choice, 'A new log at another place…'".
  await expect(options.nth(1)).toHaveText("A new log at another place…");
  await expect(options.nth(2)).toContainText(/Garden.*Thu 1 Oct.*12:00.*1 photo/s);
  await expect(options.nth(3)).toContainText(/15:00 – 15:04.*2 photos/s);
  await expect(options.nth(4)).toContainText(/15:20.*1 photo/s);
  await expect(options.nth(5)).toContainText(/Garden.*18:00.*1 photo/s);
  await expect(options.nth(6)).toContainText(/Temple.*19:00/s);
  await expect(moveDialog(page, 1)).not.toContainText("10:00 – 10:20");
});

test("moves a photo into another log, which keeps its place and takes the photo's time when earlier", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button").filter({ hasText: "12:00" }).click();
  await save(form);

  await expect(card(page, "lunch")).toContainText("Garden");
  await expect(card(page, "lunch")).toContainText("10:20 – 12:00");
  await expect(card(page, "lunch")).toContainText("2 photos");
  await expect(card(page, "morning")).toContainText("10:00 – 10:10");
  await expect(card(page, "morning")).toContainText("2 photos");
  await expect.poll(async () => (await savedPhoto(page, "m3"))?.logId).toBe("lunch");
  expect(await savedLog(page, "lunch")).toMatchObject({ placeId: "garden", photosSetByUser: true });
});

// Settled assumption 6, R3: a log written by hand keeps its time, now the user's.
test("moving a photo into a log written by hand keeps that log's time, marked 'set by you'", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button").filter({ hasText: "19:00" }).click();
  await save(form);

  await expect(card(page, "note")).toContainText("19:00");
  // The card's own time line, not the shown photo's time beside its position.
  await expect(card(page, "note").locator(".card-meta")).not.toContainText("10:20");
  await expect(card(page, "note")).toContainText("1 photo");
  await expect(card(page, "note")).toContainText("set by you");
  await expect.poll(async () => (await savedLog(page, "note"))?.timeSetByUser).toBe(true);
  expect(await savedLog(page, "note")).toMatchObject({ placeSetByUser: true, description: "Tea" });
});

// "A new log made this way is at the log's place, carries its 'to do' mark for no place if it had one".
test("a new log split from a log with no place carries its 'to do' mark", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "burst", "Note");
  await photoToggle(form, "15:04").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button", { name: /^A new log with no place/ }).click();
  await save(form);

  await expect(cards(page)).toHaveCount(editTrip.logs.length + 1);
  await expect(card(page, "burst")).toContainText("To do");
  await expect(card(page, "burst")).not.toContainText("15:04");
  await expect(cards(page).filter({ hasText: "15:04" })).toContainText("To do");
  // Counts of things to do count photos, so the count stays.
  await expect(todoButton(page)).toHaveText("To do · 5");
});
