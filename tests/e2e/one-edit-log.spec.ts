import { expect, test } from "@playwright/test";
import { installWriteGate, holdWrites, releaseWrites } from "./add-place-helpers";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { cancelButton, choice, choices, chooser, dateField, descriptionField, editTrip, firstPhotoTime, followsHint, isMarkedCurrent, openEdit, openEditTrip, pickCancel, pickPoint, pickPointAt, pickingBar, photoToggle, photoToggles, formPlace, placeButton, renameButton, renameHint, renameInForm, renameInput, okButton, save, saveButton, saved, savedLog, savedPhoto, setHint, timeField, todoButton, utc, withLogs, moveButton, moveDialog, openTodo, type EditTrip } from "./edit-helpers";
import { bareMapPoint } from "./map-helpers";
import { coordinates } from "./pick-helpers";
import { card, startPick } from "./edit-log-shared";

// Editing a log: spec/features/timeline.md, "Editing a log", "Logs in the timeline" (a time the
// user set), "Layout" (the form moves with its log across the breakpoint), "Read-only view";
// spec/features/map.md, "Editing a place" (renaming from the form), "Adding a place on the map"
// (picking a point). The trip is edit-helpers.ts's editTrip, a day in Taipei. Moving photos is in
// both-move-photos.spec.ts, the to-do list's actions in both-todo-actions.spec.ts, the pin card's
// Rename in both-pin-rename.spec.ts, and the phone's sheet while picking in phone-edit-pick.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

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
