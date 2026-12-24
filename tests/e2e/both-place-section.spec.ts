import { expect, test, type Locator } from "@playwright/test";
import { logById } from "./card-helpers";
import {
  cancelButton, chooser, descriptionField, editTrip, formPlace, okButton, openEdit, openEditTrip, placeButton, renameButton, renameHint, renameInForm, renameInput, save, saveButton,
  saved, shot, withLogs,
} from "./edit-helpers";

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

const discardDialog = (where: Locator) =>
  where.page().getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(where.page().getByRole("dialog", { name: "Discard your changes?", exact: true }));
const templeName = async (where: Locator) => (await saved(where.page())).places.find((p) => p.id === "temple")?.name;

async function rectOf(where: Locator) {
  const box = await where.boundingBox();
  if (!box) throw new Error("not on screen");
  return box;
}

test("a named place shows its name with Rename and Move beside it", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  const field = formPlace(form);
  const name = field.getByText("Temple", { exact: true });
  await expect(name).toBeVisible();
  await expect(renameButton(field)).toBeVisible();
  await expect(placeButton(field)).toHaveText("Move");

  // Beside the name, Rename then Move, on its line, once the form has settled: read once, the
  // boxes can be taken mid-layout while the form opens.
  const layout = async () => {
    const [n, r, m] = [await rectOf(name), await rectOf(renameButton(field)), await rectOf(placeButton(field))];
    return {
      renameBeside: r.y < n.y + n.height && n.y < r.y + r.height,
      moveBeside: m.y < n.y + n.height && n.y < m.y + m.height,
      renameAfterName: r.x >= n.x + n.width - 0.5,
      moveAfterRename: m.x >= r.x + r.width - 0.5,
    };
  };
  await expect.poll(layout, { message: "Rename then Move beside the name" }).toEqual({ renameBeside: true, moveBeside: true, renameAfterName: true, moveAfterRename: true });

  await field.scrollIntoViewIfNeeded();
  await shot(page, "place-section-named.png");
});

test("Move opens 'Choose a place'", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
});

test("Rename opens a text input under the field holding the place's name, with OK and how many logs it renames", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();

  await expect(renameInput(form)).toBeVisible();
  await expect(renameInput(form)).toHaveValue("Temple");
  await expect(okButton(form)).toBeVisible();
  await expect(form).toContainText(renameHint(2));
  // Inline, under the field: not a dialog.
  await expect(page.getByRole("dialog").filter({ has: page.getByRole("textbox", { name: "Name", exact: true }) }).filter({ hasNot: page.getByRole("button", { name: "Save", exact: true }) })).toHaveCount(0);
  const nameBox = await rectOf(formPlace(form).getByText("Temple", { exact: true }));
  expect((await rectOf(renameInput(form))).y, "under the field").toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 0.5);
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await shot(page, "place-section-rename.png");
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

test("Enter in Rename's input does what OK does, without saving the form", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await renameInput(form).fill("Longshan Temple");
  await renameInput(form).press("Enter");

  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Longshan Temple");
  await expect(saveButton(form), "Enter does not save the form").toBeVisible();
  await page.waitForTimeout(300);
  expect(await templeName(form)).toBe("Temple");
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

// "Escape, or back, closes an open input first, dropping what was typed"; the input holds "the
// place's own name as the form has it, so a name given earlier in the form".
test("Escape closes only Rename's input, dropping what was typed; reopened, it holds the form's name", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Incense");
  await renameInForm(form, "Longshan Temple");

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("Longshan Temple");
  await renameInput(form).fill("Not this one");
  await renameInput(form).press("Escape");

  await expect(renameInput(form)).toHaveCount(0);
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await expect(descriptionField(form)).toHaveValue("Incense");
  await expect(formPlace(form)).toContainText("Longshan Temple");
  await expect(form).not.toContainText("Not this one");

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("Longshan Temple");
});

test("back closes only Rename's input, dropping what was typed, without asking; the next back closes the form", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await renameInput(form).fill("Not this one");

  await page.goBack();
  await expect(renameInput(form)).toHaveCount(0);
  await expect(discardDialog(form)).toHaveCount(0);
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await expect(formPlace(form)).toContainText("Temple");
  await expect(form).not.toContainText("Not this one");

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("Temple");
  await renameInput(form).press("Escape");
  await expect(renameInput(form)).toHaveCount(0);

  // Unchanged, the next back closes the form.
  await page.goBack();
  await expect(saveButton(form)).toHaveCount(0);
  expect(await saved(page)).toEqual(editTrip);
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
