import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { cancelButton, chooser, editTrip, formPlace, okButton, openEdit, openEditTrip, placeButton, renameButton, renameHint, renameInForm, renameInput, save, saveButton, saved, withLogs } from "./edit-helpers";
import { templeName } from "./place-section-shared";

// The edit form's place field and its Rename (spec/features/timeline.md, "Editing a log"):
// - "Place": the place's name or coordinates, the name to find with "No point on the map", or "No
//   place", with Rename and Move beside it, Rename only for a place on the map. Move opens "Choose
//   a place". ("No place" is in both-edit-log.spec.ts, the place to find in
//   both-places-to-find.spec.ts, the "To do" box in its place in both-todo-in-edit.spec.ts.)
// - "Renaming the place": Rename opens a text input under the field, holding the place's own name
//   as the form has it, with OK and the hint "Renames it in every log there (3 logs)" ("1 log" for
//   one). OK, or Enter, puts the name in the form and closes the input; the rename applies on Save,
//   in every log at the place, and Cancel undoes it. An empty name leaves the place unnamed, shown
//   by its coordinates. Escape, or back, closes an open input first, dropping what was typed. A
//   name typed in an open input but not confirmed is applied by Save as OK would.
// The trip is edit-helpers.ts's editTrip: the Temple (25.033, 121.500) has "morning" and "note",
// the Garden "lunch" and "filetime".
test.use({ timezoneId: "Asia/Taipei" });

test("Move opens 'Choose a place'", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
});

test("Rename's hint says '1 log' for a place with one log", async ({ page }) => {
  // The note moves to the Garden: the Temple keeps only the morning.
  await openEditTrip(page, withLogs({ note: { placeId: "garden" } }));
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await expect(form).toContainText(renameHint(1));
  await expect(form).not.toContainText("(1 logs)");
});

test("OK puts the name in the form and closes the input; Save renames the place in every log there", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await renameInput(form).fill("Longshan Temple");
  await okButton(form).click();

  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Longshan Temple");
  await expect(renameButton(form)).toBeVisible();
  await expect(saveButton(form), "the form stays open").toBeVisible();
  expect(await templeName(form), "nothing saved before Save").toBe("Temple");

  await save(form);
  await expect.poll(async () => templeName(form)).toBe("Longshan Temple");
  await expect(logById(page, "morning")).toContainText("Longshan Temple");
  await expect(logById(page, "note")).toContainText("Longshan Temple");
});

test("Cancel undoes a rename confirmed with OK", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameInForm(form, "Longshan Temple");
  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  expect(await saved(page)).toEqual(editTrip);
  await expect(page.getByText("Longshan Temple")).toHaveCount(0);
});

// "An empty name leaves the place unnamed, shown by its coordinates."
test("an empty name leaves the place unnamed, shown by its coordinates, and Save saves it without a name", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameInForm(form, "");

  await expect(formPlace(form)).toContainText("25.033, 121.500");
  await expect(formPlace(form)).not.toContainText("Temple");
  await expect(renameButton(form), "still a place on the map").toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");

  await save(form);
  await expect.poll(async () => templeName(form)).toBeUndefined();
});

// "A name typed in an open input but not confirmed with OK is not lost to Save: Save applies it as OK would."
test("Save with a name typed in Rename's input but not confirmed applies it", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await renameInput(form).fill("Longshan Temple");
  await save(form);

  await expect.poll(async () => templeName(form)).toBe("Longshan Temple");
  await expect(logById(page, "note")).toContainText("Longshan Temple");
});
