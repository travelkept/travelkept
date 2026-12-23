import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { cancelButton, descriptionField, openEdit, openEditTrip, pickBar, pickCancel, pickPoint, pickPointAt, formPlace, placeButton, save, saveButton, savedLog, shot, timeField } from "./edit-helpers";
import { bareMapPoint, mapArea } from "./map-helpers";
import { coordinates } from "./pick-helpers";

// The phone's sheet while editing: spec/features/timeline.md, "Editing a log" ("On a phone the
// sheet rises for the form but keeps a strip of map above it, does not close by dragging, and
// shows Cancel and Save in place of Close"; "On a phone the sheet hides while a point is being
// picked and comes back with the form as it was"). A desktop's card stays beside the map, so this
// exists on a phone only. The trip is edit-helpers.ts's editTrip.
test.use({ timezoneId: "Asia/Taipei" });

const sheet = (page: import("@playwright/test").Page, title: string) => page.getByRole("dialog", { name: title, exact: true });

test("the sheet rises for the form, keeps a strip of map above it, and shows Cancel and Save in place of Close", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await expect(cancelButton(form)).toBeVisible();
  await expect(saveButton(form)).toBeVisible();
  await expect(form.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);

  const [map, box] = [await mapArea(page).boundingBox(), await form.boundingBox()];
  expect(map && box && box.y - map.y, "pixels of map above the sheet").toBeGreaterThan(40);
});

test("the sheet hides while a point is picked and comes back with the form as it was", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "burst", "Note");
  await descriptionField(form).fill("Typed before picking");
  await timeField(form).fill("14:55");
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();

  await expect(pickBar(page)).toBeVisible();
  await expect(sheet(page, "Note")).toBeHidden();
  await shot(page, "phone-edit-picking.png");
  await pickPointAt(page, await bareMapPoint(page));

  await expect(sheet(page, "Note")).toBeVisible();
  await expect(descriptionField(form)).toHaveValue("Typed before picking");
  await expect(timeField(form)).toHaveValue("14:55");
  await expect(formPlace(form)).toContainText(coordinates);
  await save(form);
  await expect(logById(page, "burst")).toContainText(coordinates);
  await expect.poll(async () => (await savedLog(page, "burst"))?.description).toBe("Typed before picking");
});

test("Cancel while picking brings the sheet back with the form as it was", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Kept through a cancelled pick");
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(sheet(page, "Temple")).toBeHidden();
  await pickCancel(page).click();

  await expect(sheet(page, "Temple")).toBeVisible();
  await expect(formPlace(form)).toContainText("Temple");
  await expect(descriptionField(form)).toHaveValue("Kept through a cancelled pick");
});

// "On a phone the sheet ... does not close by dragging" while a form is open.
test("dragging the sheet down by its handle keeps the form open, its values kept", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Not dragged away");
  const box = await form.boundingBox();
  if (!box) throw new Error("the sheet is not rendered");
  // The handle is at the sheet's top edge, in the middle.
  const from = { x: box.x + box.width / 2, y: box.y + 10 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...from, id: 1 }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y: from.y + (400 * i) / 12, id: 1 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(500);

  await expect(sheet(page, "Temple")).toBeVisible();
  await expect(saveButton(form)).toBeVisible();
  await expect(descriptionField(form)).toHaveValue("Not dragged away");
});
