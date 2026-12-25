import { expect, test } from "@playwright/test";
import { dragEvent, dragOver, dropOverlay, filesToDrop } from "./drop-helpers";
import { cancelButton, choices, chooser, dateField, descriptionField, editButton, editTrip, firstPhotoTime, followsHint, onPhone, openEdit, openEditTrip, pickPoint, pickPointAt, pickingBar, useThisPlace, photoToggles, formPlace, placeButton, renameButton, renameHint, renameInput, okButton, save, saveButton, saved, savedLog, setHint, shot, surface, timeField, utc } from "./edit-helpers";
import { chooseImport, expectAddingWaits, fixturePaths, holdReads, installReadGate, releaseReads } from "./import-helpers";
import { bareMapPoint, mapArea, pin } from "./map-helpers";
import { coordinates, mapMenuItem, openMapMenuAt } from "./pick-helpers";
import { card, startPick } from "./edit-log-shared";

// Editing a log: spec/features/timeline.md, "Editing a log", "Logs in the timeline" (a time the
// user set), "Layout" (the form moves with its log across the breakpoint), "Read-only view";
// spec/features/map.md, "Editing a place" (renaming from the form), "Adding a place on the map"
// (picking a point). The trip is edit-helpers.ts's editTrip, a day in Taipei. Moving photos is in
// both-move-photos.spec.ts, the to-do list's actions in both-todo-actions.spec.ts, the pin card's
// Rename in both-pin-rename.spec.ts, and the phone's sheet while picking in phone-edit-pick.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

test("opens one form for a log: its time, place, description and photos, with Save and Cancel", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");

  await expect(dateField(form)).toHaveValue("2026-10-01");
  await expect(timeField(form)).toHaveValue("10:00");
  await expect(form).toContainText(followsHint);
  await expect(firstPhotoTime(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Temple");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
  await expect(descriptionField(form)).toHaveValue("");
  await expect(photoToggles(form)).toHaveCount(3);
  await expect(cancelButton(form)).toBeVisible();
  await expect(saveButton(form)).toBeVisible();
  // On a phone the sheet head shows Cancel and Save in place of Close (S2).
  if (onPhone()) await expect(form.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  await shot(page, "edit-form.png");
});

test("saves a time set by hand, marks it 'set by you' on the log, and keeps it after a reload", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await timeField(form).fill("09:30");
  await expect(form).toContainText(setHint);
  await save(form);

  // "Logs in the timeline": a time the user set is shown alone, not as a range to the last photo.
  await expect(card(page, "morning").locator(".card-meta")).toContainText("09:30");
  await expect(card(page, "morning").locator(".card-meta")).not.toContainText("–");
  await expect(card(page, "morning")).toContainText("set by you");
  await expect.poll(async () => (await savedLog(page, "morning"))?.timeSetByUser).toBe(true);
  expect((await savedLog(page, "morning"))?.time.instant).toBe(utc("09:30"));
  await shot(page, "set-by-you.png");

  await page.reload();
  await expect(card(page, "morning").locator(".card-meta")).toContainText("09:30");
  await expect(card(page, "morning").locator(".card-meta")).not.toContainText("–");
  await expect(card(page, "morning")).toContainText("set by you");
  if (onPhone()) {
    await card(page, "morning").click();
    await expect(surface(page, "morning", "Temple")).toContainText("set by you");
  }
});

test("saves a description written in the form", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Incense and a quiet courtyard");
  await save(form);

  if (!onPhone()) await expect(card(page, "morning")).toContainText("Incense and a quiet courtyard");
  else {
    await card(page, "morning").click();
    await expect(surface(page, "morning", "Temple")).toContainText("Incense and a quiet courtyard");
  }
  await expect.poll(async () => (await savedLog(page, "morning"))?.description).toBe("Incense and a quiet courtyard");
});

test("Escape closes the form's dialog first, then cancels the form", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Not kept");
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(chooser(page)).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Not kept");

  await page.keyboard.press("Escape");
  await expect(saveButton(form)).toHaveCount(0);
  await expect(page.getByText("Not kept")).toHaveCount(0);
  expect(await saved(page)).toEqual(editTrip);
});

test("Move offers the places that have a log, nearest in time first, with their number of logs", async ({ page }) => {
  await openEditTrip(page);
  // burst is at 15:00: the Garden was visited at 12:00 and 18:00 (3 hours off), the Temple at 10:00
  // and 19:00 (4 hours off). The old pier has no log.
  const form = await openEdit(page, "burst", "Note");
  await expect(formPlace(form)).toContainText("No place");
  // "Rename only for a place on the map".
  await expect(renameButton(form)).toHaveCount(0);
  await expect(placeButton(form)).toHaveText("Move");
  await placeButton(form).click();

  await expect(pickPoint(page)).toBeVisible();
  await expect(choices(page)).toHaveCount(2);
  await expect(choices(page).nth(0)).toContainText("Garden");
  await expect(choices(page).nth(0)).toContainText("2 logs");
  await expect(choices(page).nth(1)).toContainText("Temple");
  await expect(choices(page).nth(1)).toContainText("2 logs");
  await expect(chooser(page)).not.toContainText("Old pier");
  await expect(chooser(page)).not.toContainText("No place");
  await shot(page, "choose-place.png");
});

test("a point picked on the map becomes a new place, shown by its coordinates, made on Save", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "burst", "Note");
  await startPick(page, form);
  await expect(chooser(page)).toHaveCount(0);
  await shot(page, "edit-picking.png");

  await pickPointAt(page, await bareMapPoint(page));
  await expect(formPlace(form)).toContainText(coordinates);
  // Nothing is made until the form is saved.
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
  await save(form);

  await expect(card(page, "burst")).toContainText(coordinates);
  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const trip = await saved(page);
  const added = trip.places.find((p) => !editTrip.places.some((q) => q.id === p.id));
  // Saved without a name, it is owed a lookup (spec/features/photo-import.md, "Looking up names").
  expect(added).toEqual({ id: expect.any(String), lat: expect.any(Number), lng: expect.any(Number), source: "manual", lookUp: true });
  expect(trip.logs.find((l) => l.id === "burst")?.placeId).toBe(added?.id);
});

// map.md, "Picking a point": a tap on a marker means that place, used once the user says so.
test("a marker tapped while picking picks its place", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "burst", "Note");
  await startPick(page, form);
  await pin(page, "Garden, 2 visits").click();
  await expect(pickingBar(page)).toContainText("At Garden");
  await useThisPlace(page).click();

  await expect(pickingBar(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Garden");
  await save(form);
  await expect(card(page, "burst")).toContainText("Garden");
  await expect.poll(async () => (await savedLog(page, "burst"))?.placeId).toBe("garden");
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
});

test("renaming the place says how many logs it renames, and renames it on every log there", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await expect(form).toContainText(renameHint(2));
  await expect(renameInput(form)).toHaveValue("Temple");
  await shot(page, "rename-in-form.png");
  await renameInput(form).fill("Longshan Temple");
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Longshan Temple");
  await save(form);

  await expect(card(page, "morning")).toContainText("Longshan Temple");
  await expect(card(page, "note")).toContainText("Longshan Temple");
  await expect(pin(page, "Longshan Temple, 2 visits")).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.find((p) => p.id === "temple")?.name).toBe("Longshan Temple");
});

// "Read-only view": the demo trip is the same.
test("is not offered in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  if (onPhone()) {
    await page.locator("[data-log-id]").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
});

// "One form is open at a time. While it is, Edit on other logs waits, adding to the trip waits ...
// and the to-do list and the pin card's Rename are not offered."
test("while a form is open, other logs' Edit, adding, the to-do list and the pin card's Rename wait", async ({ page }) => {
  await openEditTrip(page);
  await openEdit(page, "morning", "Temple");

  if (!onPhone()) await expect(editButton(card(page, "lunch"))).toBeDisabled();
  await expectAddingWaits(page);
  await expect(page.locator("button:enabled").filter({ hasText: /^To do · / }).filter({ visible: true })).toHaveCount(0);
  // A button that waits looks it, not only to assistive technology.
  for (const waiting of await page.locator("button:disabled").filter({ hasText: /^To do · / }).filter({ visible: true }).all()) {
    await expect(waiting).toHaveCSS("opacity", "0.6");
  }
  if (!onPhone()) {
    await pin(page, "Garden, 2 visits").click();
    await expect(mapArea(page).getByRole("button", { name: "Rename", exact: true })).toHaveCount(0);
  }
});

// S2: "The edited log stays current: ... choosing a marker or a visit on the map do not change it."
// timeline.md, "Editing a log": the pin card's Rename is not offered while a form is open.
test("choosing a visit on another marker's card while a form is open keeps the edited log current and the form as it was", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Typed before");
  await pin(page, "Garden, 2 visits").click();
  const visits = mapArea(page).getByRole("list", { name: "Garden", exact: true }).getByRole("button");
  await expect(visits).toHaveCount(2);
  await expect(mapArea(page).getByRole("button", { name: "Rename", exact: true })).toHaveCount(0);
  await visits.nth(1).click();

  if (onPhone()) await expect(page.getByRole("dialog", { name: "Temple", exact: true })).toBeVisible();
  else {
    await expect(card(page, "morning")).toHaveAttribute("aria-current", "true");
    await expect(card(page, "filetime")).not.toHaveAttribute("aria-current", "true");
  }
  await expect(descriptionField(form)).toHaveValue("Typed before");
  await expect(saveButton(form)).toBeVisible();
  await expect(formPlace(form)).toContainText("Temple");
});

// "Adding to the trip waits as it does while 'Add a place' is open": no drop, no map menu.
test("while a form is open, dropped photos are not taken and the map offers no Add a place here", async ({ page }) => {
  await openEditTrip(page);
  // The map's menu works here first, so its absence later is down to the form.
  const gesture = onPhone() ? "long press" : "right-click";
  await expect(async () => {
    await openMapMenuAt(page, await bareMapPoint(page), gesture);
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(mapMenuItem(page)).toHaveCount(0);

  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Still editing");
  const transfer = await filesToDrop(page, ["gps-and-zone.jpg"]);
  await dragOver(mapArea(page), transfer);
  await expect(dropOverlay(page)).toHaveCount(0);
  await dragEvent(mapArea(page), "drop", transfer);
  await page.waitForTimeout(1000);
  await expect(page.getByRole("dialog", { name: /photos? imported$/ })).toHaveCount(0);
  await expect(page.locator("[data-log-id]")).toHaveCount(editTrip.logs.length);

  await openMapMenuAt(page, await bareMapPoint(page), gesture);
  await page.waitForTimeout(1000);
  await expect(mapMenuItem(page)).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Still editing");
  expect((await saved(page)).photos).toHaveLength(editTrip.photos.length);
});

test("a save that fails shows the error and keeps the form as it was", async ({ page }) => {
  // Writing trip.json fails once the test says so, as a full disk would.
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && (window as unknown as { failSaving?: boolean }).failSaving === true) {
        return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      }
      return create.call(this, options);
    };
  });
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Worth keeping");
  await timeField(form).fill("09:45");
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await saveButton(form).click();

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(saveButton(form)).toBeVisible();
  await expect(descriptionField(form)).toHaveValue("Worth keeping");
  await expect(timeField(form)).toHaveValue("09:45");
  await shot(page, "edit-save-failed.png");

  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await save(form);
  await expect.poll(async () => (await savedLog(page, "morning"))?.description).toBe("Worth keeping");
});

// "While the trip has work running, Edit and Save wait." While photos import, their progress takes
// the timeline's place ("Layout"), so no log is there to edit until the import ends.
test("Edit is not offered while an import runs on the trip, and is again once it ends", async ({ page }) => {
  await installReadGate(page);
  await openEditTrip(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(page.getByRole("heading", { name: "Importing photos" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await releaseReads(page);
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await summary.getByRole("button", { name: "Close" }).click();
  if (onPhone() && !(await surface(page, "morning", "Temple").isVisible())) await card(page, "morning").click();
  await expect(editButton(surface(page, "morning", "Temple"))).toBeEnabled();
});

// "Layout" and S1: "An open edit form is the exception: it moves with its log, into the desktop's
// card or into a phone sheet opened on that log."
test("a form open when the window crosses between phone and desktop moves with its log, its values kept", async ({ page }) => {
  await openEditTrip(page);
  const startedOnPhone = onPhone();
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Across the breakpoint");
  await timeField(form).fill("09:45");

  await page.setViewportSize(startedOnPhone ? { width: 1280, height: 800 } : { width: 412, height: 860 });
  const moved = startedOnPhone ? card(page, "morning") : page.getByRole("dialog", { name: "Temple", exact: true });
  await expect(saveButton(moved)).toBeVisible();
  await expect(descriptionField(moved)).toHaveValue("Across the breakpoint");
  await expect(timeField(moved)).toHaveValue("09:45");
  await shot(page, "edit-across-breakpoint.png");

  await save(moved);
  await expect.poll(async () => (await savedLog(page, "morning"))?.description).toBe("Across the breakpoint");
});
