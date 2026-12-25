import { expect, test } from "@playwright/test";
import { editTrip, moveButton, moveDialog, openEdit, openEditTrip, photoToggle, photoToggles, save, saved, shot } from "./edit-helpers";
import { card, cards } from "./move-photos-shared";

// Moving photos in the edit form: spec/features/timeline.md, "Editing a log", "Photos" (select
// several, "Move to…" a new log or a log nearest in time; a log keeps at least one photo; a split
// is a move to a new log) and "Logs in the timeline" (a card's time); spec/features/photo-import.md,
// "Marks in the timeline" (a moved photo's estimated mark clears). The trip is edit-helpers.ts's
// editTrip: morning at the Temple holds 10:00, 10:10 (estimated) and 10:20.
test.use({ timezoneId: "Asia/Taipei" });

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
