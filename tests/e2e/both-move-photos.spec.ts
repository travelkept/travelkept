import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { editTrip, moveButton, moveDialog, openEdit, openEditTrip, photoToggle, photoToggles, save, saved, savedLog, savedPhoto, shot, todoButton } from "./edit-helpers";

// Moving photos in the edit form: spec/features/timeline.md, "Editing a log", "Photos" (select
// several, "Move to…" a new log or a log nearest in time; a log keeps at least one photo; a split
// is a move to a new log) and "Logs in the timeline" (a card's time); spec/features/photo-import.md,
// "Marks in the timeline" (a moved photo's estimated mark clears). The trip is edit-helpers.ts's
// editTrip: morning at the Temple holds 10:00, 10:10 (estimated) and 10:20.
test.use({ timezoneId: "Asia/Taipei" });

const card = logById;
const cards = (page: import("@playwright/test").Page) => page.locator("[data-log-id]");

test("moves selected photos to a new log at the same place, splitting the visit in two on Save", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:10").click();
  await photoToggle(form, "10:20").click();
  await expect(moveButton(form)).toHaveText(/^Move 2 to/);
  await moveButton(form).click();
  await shot(page, "move-photos.png");
  await moveDialog(page, 2).getByRole("button", { name: /^A new log at Temple/ }).click();

  await expect(moveDialog(page, 2)).toHaveCount(0);
  await expect(photoToggles(form)).toHaveCount(1);
  // Nothing moves until Save.
  await expect(cards(page)).toHaveCount(editTrip.logs.length);
  await save(form);

  await expect(cards(page)).toHaveCount(editTrip.logs.length + 1);
  const temple = cards(page).filter({ hasText: "Temple" });
  await expect(card(page, "morning")).toContainText("10:00");
  await expect(card(page, "morning")).not.toContainText("10:00 – ");
  await expect(card(page, "morning")).toContainText("1 photo");
  const split = temple.filter({ hasText: "10:10 – 10:20" });
  await expect(split).toHaveCount(1);
  await expect(split).toContainText("2 photos");
  // The moved estimated photo lost its mark.
  await expect(temple.filter({ hasText: "estimated" })).toHaveCount(0);

  await expect.poll(async () => (await saved(page)).logs.length).toBe(editTrip.logs.length + 1);
  const trip = await saved(page);
  const made = trip.logs.find((l) => !editTrip.logs.some((e) => e.id === l.id));
  expect(made).toMatchObject({ placeId: "temple", photosSetByUser: true });
  expect(trip.logs.find((l) => l.id === "morning")?.photosSetByUser).toBe(true);
  expect(trip.photos.filter((p) => p.logId === made?.id).map((p) => p.id).sort()).toEqual(["m2", "m3"]);
  expect(trip.photos.find((p) => p.id === "m2")?.estimated).toBeUndefined();
});

test("offers a new log, then the logs nearest in time in time order, each with its title, date, times and photos", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();

  const options = moveDialog(page, 1).getByRole("button").filter({ hasText: /\d\d:\d\d|A new log/ });
  await expect(options).toHaveCount(6);
  await expect(options.nth(0)).toHaveText(/^A new log at Temple/);
  await expect(options.nth(1)).toContainText(/Garden.*Thu 1 Oct.*12:00.*1 photo/s);
  await expect(options.nth(2)).toContainText(/15:00 – 15:04.*2 photos/s);
  await expect(options.nth(3)).toContainText(/15:20.*1 photo/s);
  await expect(options.nth(4)).toContainText(/Garden.*18:00.*1 photo/s);
  await expect(options.nth(5)).toContainText(/Temple.*19:00/s);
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

// "A log keeps at least one photo: with all of its photos selected, Move waits and says so."
test("with every photo selected, Move waits and says a log keeps at least one photo", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  for (const t of ["10:00", "10:10", "10:20"]) await photoToggle(form, t).click();

  await expect(moveButton(form)).toBeDisabled();
  await expect(form).toContainText("A log keeps at least one photo.");
  await shot(page, "move-all-selected.png");
  await photoToggle(form, "10:00").click();
  await expect(moveButton(form)).toBeEnabled();
  await expect(form).not.toContainText("A log keeps at least one photo.");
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
