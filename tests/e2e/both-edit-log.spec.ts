import { expect, test, type Page } from "@playwright/test";
import { installWriteGate, holdWrites, releaseWrites } from "./add-place-helpers";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { dragEvent, dragOver, dropOverlay, filesToDrop } from "./drop-helpers";
import {
  cancelButton, choice, choices, chooser, dateField, descriptionField, editButton, editTrip, firstPhotoTime, followsHint, isMarkedCurrent, onPhone, openEdit, openEditTrip,
  pickBar, pickCancel, pickPoint, pickPointAt, pickingBar, useThisPlace, photoToggle, photoToggles, formPlace, placeButton, renameButton, renameHint, renameInForm, renameInput, okButton, save, saveButton, saved, savedLog, savedPhoto, setHint, shot, surface,
  timeField, todoButton, utc, withLogs, moveButton, moveDialog, openTodo, type EditTrip,
} from "./edit-helpers";
import { chooseImport, expectAddingWaits, fixturePaths, holdReads, installReadGate, releaseReads } from "./import-helpers";
import { bareMapPoint, mapArea, pin } from "./map-helpers";
import { coordinates, mapMenuItem, openMapMenuAt } from "./pick-helpers";

// Editing a log: spec/features/timeline.md, "Editing a log", "Logs in the timeline" (a time the
// user set), "Layout" (the form moves with its log across the breakpoint), "Read-only view";
// spec/features/map.md, "Editing a place" (renaming from the form), "Adding a place on the map"
// (picking a point). The trip is edit-helpers.ts's editTrip, a day in Taipei. Moving photos is in
// both-move-photos.spec.ts, the to-do list's actions in both-todo-actions.spec.ts, the pin card's
// Rename in both-pin-rename.spec.ts, and the phone's sheet while picking in phone-edit-pick.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

const card = logById;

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

test("'Use the first photo's time' goes back to the first photo's time and drops the mark", async ({ page }) => {
  await openEditTrip(page, withLogs({ morning: { time: { instant: utc("09:30"), zone: "+08:00", zoneSource: "user" }, timeSetByUser: true } }));
  await expect(card(page, "morning")).toContainText("set by you");
  const form = await openEdit(page, "morning", "Temple");
  await expect(form).toContainText(setHint);

  await firstPhotoTime(form).click();
  await expect(timeField(form)).toHaveValue("10:00");
  await expect(form).toContainText(followsHint);
  await save(form);

  await expect(card(page, "morning")).toContainText("10:00 – 10:20");
  await expect(card(page, "morning")).not.toContainText("set by you");
  await expect.poll(async () => (await savedLog(page, "morning"))?.timeSetByUser).toBeUndefined();
  expect((await savedLog(page, "morning"))?.time.instant).toBe(utc("10:00"));
});

// "Logs in the timeline": the log's day comes from its time, as for any log.
test("a time moved to the date before moves the log to that day", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "lunch", "Garden");
  await dateField(form).fill("2026-09-30");
  await timeField(form).fill("22:00");
  await save(form);

  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 2"]);
  await expect(page.locator("[data-log-id]").first()).toHaveAttribute("data-log-id", "lunch");
  await expect(card(page, "lunch")).toContainText("22:00");
  expect((await savedLog(page, "lunch"))?.time.instant).toBe(utc("22:00", "2026-09-30"));
});

// "Time": read as the clock showed it in the log's own zone, by the rule for a photo's time
// (concepts.md, "Time"): a time the clock showed twice is the earlier.
test("reads the time typed as the clock showed it in the log's zone, the earlier of a time shown twice", async ({ page }) => {
  // Los Angeles's clocks go back from 02:00 to 01:00 on 1 November 2026, so 01:30 came twice:
  // first at 08:30 UTC, in daylight time.
  const la: EditTrip = {
    schemaVersion: 1,
    trip: { id: "la-edit", name: "LA edits", homeZone: "America/Los_Angeles" },
    places: [{ id: "pier", lat: 34.0092, lng: -118.4976, name: "Santa Monica Pier", source: "search" }],
    logs: [{ id: "walk", time: { instant: "2026-11-01T16:00:00Z", zone: "America/Los_Angeles", zoneSource: "user" }, createdAt: "2026-11-01T16:00:00Z", placeId: "pier" }],
    photos: [],
  };
  await openEditTrip(page, la);
  const form = await openEdit(page, "walk", "Santa Monica Pier");
  await expect(timeField(form)).toHaveValue("08:00");
  await timeField(form).fill("01:30");
  await save(form);

  await expect(card(page, "walk")).toContainText("01:30");
  await expect.poll(async () => (await savedLog(page, "walk"))?.time.instant).toBe("2026-11-01T08:30:00Z");
});

// "A log without photos has no such mark or link: its time is always the user's."
test("a log written by hand has no 'set by you' mark, no link to a photo's time and no photos to move", async ({ page }) => {
  await openEditTrip(page);
  await expect(card(page, "note")).not.toContainText("set by you");
  const form = await openEdit(page, "note", "Temple");
  await expect(firstPhotoTime(form)).toHaveCount(0);
  await expect(form).not.toContainText(followsHint);
  await expect(form).not.toContainText(setHint);
  await expect(photoToggles(form)).toHaveCount(0);
  await expect(moveButton(form)).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Tea");

  await timeField(form).fill("19:30");
  await save(form);
  await expect(card(page, "note")).toContainText("19:30");
  await expect(card(page, "note")).not.toContainText("set by you");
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

test("Cancel undoes everything in the form: time, place, description, a move and a rename", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await timeField(form).fill("09:30");
  await descriptionField(form).fill("Changed my mind");
  await placeButton(form).click();
  await choice(page, "Garden").click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Garden");
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button", { name: /^A new log at Garden/ }).click();
  await expect(photoToggles(form)).toHaveCount(2);
  await renameInForm(form, "Botanical Garden");
  await expect(formPlace(form)).toContainText("Botanical Garden");

  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);

  await expect(page.locator("[data-log-id]")).toHaveCount(editTrip.logs.length);
  await expect(card(page, "morning")).toContainText("10:00 – 10:20");
  await expect(card(page, "morning")).toContainText("Temple");
  await expect(card(page, "morning")).toContainText("3 photos");
  await expect(card(page, "morning")).not.toContainText("Changed my mind");
  await expect(card(page, "lunch")).toContainText("Garden");
  await expect(page.getByText("Botanical Garden")).toHaveCount(0);
  // Nothing was saved.
  expect(await saved(page)).toEqual(editTrip);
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

test("Move marks the log's current place", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await expect(choices(page).nth(0)).toContainText("Temple");
  expect(await isMarkedCurrent(choice(page, "Temple"))).toBe(true);
  expect(await isMarkedCurrent(choice(page, "Garden"))).toBe(false);
});

// "choosing a different place ... clears the estimated marks of the photos concerned".
test("choosing another place moves the log there and clears its estimated marks", async ({ page }) => {
  await openEditTrip(page);
  await expect(card(page, "morning")).toContainText("1 of 3 estimated");
  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await choice(page, "Garden").click();
  await save(form);

  await expect(card(page, "morning")).toContainText("Garden");
  await expect(card(page, "morning")).not.toContainText("estimated");
  await expect.poll(async () => (await savedLog(page, "morning"))?.placeId).toBe("garden");
  expect((await savedLog(page, "morning"))?.placeSetByUser).toBe(true);
  expect((await savedPhoto(page, "m2"))?.estimated).toBeUndefined();
});

test("giving a log with no place a place clears its 'to do' mark", async ({ page }) => {
  await openEditTrip(page);
  await expect(card(page, "burst")).toContainText("To do");
  const form = await openEdit(page, "burst", "Note");
  await placeButton(form).click();
  await choice(page, "Garden").click();
  await save(form);

  await expect(card(page, "burst")).toContainText("Garden");
  await expect(card(page, "burst")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 3");
  await expect.poll(async () => (await savedLog(page, "burst"))?.todo ?? []).toEqual([]);
});

/** Starts picking from the form's "Choose a place", once the drawn map offers it. */
async function startPick(page: Page, form: ReturnType<typeof surface>): Promise<void> {
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
}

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

test("a picked point can be named in the form before it is saved", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "burst", "Note");
  await startPick(page, form);
  await pickPointAt(page, await bareMapPoint(page));
  await expect(formPlace(form)).toContainText(coordinates);

  await renameButton(form).click();
  await expect(form).toContainText(renameHint(1));
  await renameInput(form).fill("Night market");
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Night market");
  await save(form);

  await expect(card(page, "burst")).toContainText("Night market");
  await expect.poll(async () => (await saved(page)).places.find((p) => p.name === "Night market")?.source).toBe("manual");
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

test("Cancel while picking returns to the form as it was", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Still here");
  await startPick(page, form);
  await pickCancel(page).click();

  await expect(pickingBar(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Temple");
  await expect(descriptionField(form)).toHaveValue("Still here");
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

// "Logs in the timeline": a card's time runs to its last photo when that is later, and is the
// log's time alone otherwise.
test("a time set after the log's last photo shows alone on the card, with no range", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await timeField(form).fill("11:00");
  await save(form);

  await expect(card(page, "morning")).toContainText("11:00");
  await expect(card(page, "morning")).not.toContainText(/\d\d:\d\d – \d\d:\d\d/);
  await expect(card(page, "morning")).toContainText("set by you");
});

// "In a browser that cannot draw the map": a point is picked only on the drawn base map.
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("Move offers no Pick a point on the map on the plain drawing", async ({ page }) => {
    await storeTrip(page, editTrip as unknown as StoredTripJson, Object.fromEntries(editTrip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    const form = await openEdit(page, "burst", "Note");
    await placeButton(form).click();
    await expect(choice(page, "Garden")).toBeVisible();
    await expect(pickPoint(page)).toHaveCount(0);
  });

  test("Give it a place offers no Pick a point on the map on the plain drawing", async ({ page }) => {
    await storeTrip(page, editTrip as unknown as StoredTripJson, Object.fromEntries(editTrip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    await openTodo(page);
    await page.getByRole("button", { name: "Give it a place", exact: true }).first().click();
    await expect(choice(page, "Garden")).toBeVisible();
    await expect(pickPoint(page)).toHaveCount(0);
  });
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

test("Save waits while the form's save is being written", async ({ page }) => {
  await installWriteGate(page);
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await descriptionField(form).fill("Slow disk");
  await holdWrites(page);
  await saveButton(form).click();

  await expect(saveButton(form)).toBeDisabled();
  await releaseWrites(page);
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "morning"))?.description).toBe("Slow disk");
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
