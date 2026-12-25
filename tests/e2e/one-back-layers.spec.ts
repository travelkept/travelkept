import { expect, test } from "@playwright/test";
import { cancelButton, chooser, openEdit, placeButton, saveButton } from "./edit-helpers";
import { tripHeading, discardDialog, openFromList } from "./back-layers-shared";

test("closes the form's own dialog first on back, keeping the form", async ({ page }) => {
  await openFromList(page);
  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();

  await page.goBack();

  await expect(chooser(page)).toHaveCount(0);
  await expect(saveButton(form)).toBeVisible();
  await expect(cancelButton(form)).toBeVisible();
  await expect(discardDialog(page)).toHaveCount(0);

  // Unchanged, the next back closes the form.
  await page.goBack();
  await expect(saveButton(form)).toHaveCount(0);
  await expect(tripHeading(page)).toBeVisible();
});
