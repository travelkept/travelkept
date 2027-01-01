import { expect, test, type Page } from "@playwright/test";
import { answerSearches, type FakeResult } from "./add-place-helpers";
import {
  cancelButton,
  choice,
  chooser,
  editTrip,
  moveButton,
  moveDialog,
  openEdit,
  openEditTrip,
  pickBar,
  pickCancel,
  pickPoint,
  pickPointAt,
  photoToggle,
  photoToggles,
  save,
  saveButton,
  saved,
  shot,
  type EditTrip,
} from "./edit-helpers";
import { bareMapPoint, pin } from "./map-helpers";
import { card, cards } from "./move-photos-shared";
import { answerWhatIsAt, coordinates, unnamedPin } from "./pick-helpers";

// Moving photos to a new log at another place: spec/features/timeline.md, "Editing a log", "A new
// log at another place" (a second dashed choice under "A new log" opens "Choose a place": the
// search field, "Pick a point on the map" and the trip's places; the photos move on Save into a new
// log at the chosen place, the user's, with no "to do" mark for no place; Cancel goes back to "Move
// to…", a cancelled pick to the form, the photos still selected), with "Photos" and "Searching for
// the place to move to" above it. Which place a suggestion or a point is has its many cases in
// src/domain/edit.test.ts, "editLog moving photos to a new log at another place". The trip is
// edit-helpers.ts's editTrip: morning at the Temple holds 10:00, 10:10 (estimated) and 10:20.
test.use({ timezoneId: "Asia/Taipei" });

const field = (page: Page) => chooser(page).getByLabel("Name, link or coordinates");
const suggestion = (page: Page, text: string) => chooser(page).getByRole("option").filter({ hasText: text });
const anotherPlace = (page: Page) => moveDialog(page, 2).getByRole("button", { name: /^A new log at another place(…|\.\.\.)$/ });

/** Longshan Temple, about 430 m from the trip's Temple: far enough to be a place of its own. */
const longshan: FakeResult = { id: "osm:W3000003", name: "Longshan Temple", line: "萬華區, 臺北市, 臺灣", lat: 25.0372, lng: 121.4999 };

/** Opens morning's form, selects its 10:10 and 10:20 photos and opens "Move 2 photos to". */
async function openMoveTwo(page: Page) {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await photoToggle(form, "10:10").click();
  await photoToggle(form, "10:20").click();
  await moveButton(form).click();
  await expect(moveDialog(page, 2)).toBeVisible();
  return form;
}

/** The log the save made, with its photos' ids. */
async function madeLog(page: Page, before: EditTrip = editTrip) {
  const trip = await saved(page);
  const made = trip.logs.find((l) => !before.logs.some((e) => e.id === l.id));
  if (!made) throw new Error("no new log was saved");
  return { trip, made, photoIds: trip.photos.filter((p) => p.logId === made.id).map((p) => p.id).sort() };
}

// "under 'A new log', 'Move to…' offers a second dashed choice, 'A new log at another place…'".
test("offers 'A new log at another place…' right under 'A new log' at the log's place", async ({ page }) => {
  await openMoveTwo(page);

  await expect(anotherPlace(page)).toBeVisible();
  const names = await moveDialog(page, 2).getByRole("button").evaluateAll((els) => els.map((e) => e.textContent.trim()));
  const first = names.findIndex((n) => n.startsWith("A new log at Temple"));
  expect(first, "'A new log at Temple' is offered").toBeGreaterThanOrEqual(0);
  expect(names[first + 1], "the next choice is 'A new log at another place…'").toMatch(/^A new log at another place/);
  const [newBox, otherBox] = [
    await moveDialog(page, 2).getByRole("button", { name: /^A new log at Temple/ }).boundingBox(),
    await anotherPlace(page).boundingBox(),
  ];
  if (!newBox || !otherBox) throw new Error("a choice is not on screen");
  expect(otherBox.y, "it sits below 'A new log at Temple'").toBeGreaterThanOrEqual(newBox.y + newBox.height - 1);
  await shot(page, "move-photos-another-place.png");
});

// "It opens 'Choose a place' as Move does for the log itself: the search field, 'Pick a point on
// the map' and the trip's places that have a log."
test("'A new log at another place…' opens 'Choose a place' with the search field, Pick a point and the places", async ({ page }) => {
  await openMoveTwo(page);
  await anotherPlace(page).click();

  await expect(chooser(page)).toBeVisible();
  await expect(field(page)).toBeVisible();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await expect(choice(page, "Garden")).toBeVisible();
  await expect(choice(page, "Temple")).toBeVisible();
  await expect(chooser(page)).not.toContainText("Old pier");
});

// "Cancel in 'Choose a place' goes back to 'Move to…' with the photos still selected."
test("Cancel in 'Choose a place' goes back to 'Move 2 photos to', the photos still selected", async ({ page }) => {
  const form = await openMoveTwo(page);
  await anotherPlace(page).click();
  await expect(chooser(page)).toBeVisible();

  await cancelButton(chooser(page)).click();

  await expect(chooser(page)).toHaveCount(0);
  await expect(moveDialog(page, 2)).toBeVisible();
  await expect(anotherPlace(page)).toBeVisible();
  await expect(photoToggles(form)).toHaveCount(3);
});

// "picking a point on the map that is cancelled goes back to the form, the photos still selected."
test("a pick on the map that is cancelled goes back to the form, the photos still selected", async ({ page }) => {
  const form = await openMoveTwo(page);
  await anotherPlace(page).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();

  await pickCancel(page).click();

  await expect(pickBar(page)).toHaveCount(0);
  await expect(chooser(page)).toHaveCount(0);
  await expect(saveButton(form)).toBeVisible();
  await expect(photoToggles(form)).toHaveCount(3);
  await expect(moveButton(form)).toHaveText(/^Move 2 to/);
});

// "Choosing one moves the photos, on Save, into a new log at that place"; a search result not in
// the trip is "a new place, made on Save, named as the result" with "its provider identifier and the
// source `search`" ("Searching for the place to move to").
test("moves 2 photos to a new log at a place found by name, made on Save", async ({ page }) => {
  const form = await openMoveTwo(page);
  await anotherPlace(page).click();
  await answerSearches(page, [longshan]);
  await field(page).fill("Longshan");
  await suggestion(page, longshan.line).click();

  await expect(chooser(page)).toHaveCount(0);
  await expect(moveDialog(page, 2)).toHaveCount(0);
  await expect(photoToggles(form)).toHaveCount(1);
  // Nothing moves, and no place is made, until Save.
  await expect(cards(page)).toHaveCount(editTrip.logs.length);
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
  await save(form);

  await expect(cards(page)).toHaveCount(editTrip.logs.length + 1);
  const moved = cards(page).filter({ hasText: "Longshan Temple" });
  await expect(moved).toHaveCount(1);
  await expect(moved).toContainText("2 photos");
  await expect(moved).toContainText("10:10 – 10:20");
  await expect(pin(page, "Longshan Temple")).toBeVisible();
  await expect(card(page, "morning")).toContainText("Temple");
  await expect(card(page, "morning")).toContainText("1 photo");

  await expect.poll(async () => (await saved(page)).logs.length).toBe(editTrip.logs.length + 1);
  const { trip, made, photoIds } = await madeLog(page);
  expect(photoIds).toEqual(["m2", "m3"]);
  const place = trip.places.find((p) => p.id === made.placeId);
  expect(place).toEqual({ id: expect.any(String), lat: longshan.lat, lng: longshan.lng, name: "Longshan Temple", providerId: longshan.id, source: "search" });
  expect(made).toMatchObject({ placeSetByUser: true, photosSetByUser: true });
  expect(made.todo ?? []).toEqual([]);
  expect(trip.logs.find((l) => l.id === "morning")).toMatchObject({ placeId: "temple" });
  expect(trip.photos.filter((p) => p.logId === "morning").map((p) => p.id)).toEqual(["m1"]);
});

// "A suggestion or a picked point is that place or a new one by the same rules as when moving the
// log itself": a point on bare map is "a new hand-placed place, unnamed, showing its coordinates".
test("moves 2 photos to a new log at a point picked on the map, a new unnamed place", async ({ page }) => {
  const form = await openMoveTwo(page);
  await answerWhatIsAt(page, undefined);
  await anotherPlace(page).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await pickPointAt(page, await bareMapPoint(page));

  await expect(saveButton(form)).toBeVisible();
  await expect(photoToggles(form)).toHaveCount(1);
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
  await save(form);

  await expect(cards(page)).toHaveCount(editTrip.logs.length + 1);
  const moved = cards(page).filter({ hasText: coordinates });
  await expect(moved).toHaveCount(1);
  await expect(moved).toContainText("2 photos");
  await expect(unnamedPin(page)).toHaveCount(1);
  await expect(card(page, "morning")).toContainText("1 photo");

  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const { trip, made, photoIds } = await madeLog(page);
  expect(photoIds).toEqual(["m2", "m3"]);
  const place = trip.places.find((p) => p.id === made.placeId);
  expect(place).toMatchObject({ source: "manual" });
  expect(place).not.toHaveProperty("name");
  expect(editTrip.places.map((p) => p.id)).not.toContain(made.placeId);
  expect(made).toMatchObject({ placeSetByUser: true, photosSetByUser: true });
});

// "the trip's places that have a log"; the new log has "no 'to do' mark for no place" even when
// the log the photos left is on the list for no place.
test("moves a photo of a log with no place to a new log at one of the trip's places, off the list for no place", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "burst", "Note");
  await photoToggle(form, "15:04").click();
  await moveButton(form).click();
  await moveDialog(page, 1).getByRole("button", { name: /^A new log at another place/ }).click();
  await expect(choice(page, "Garden")).toBeVisible({ timeout: 15_000 });
  await choice(page, "Garden").click();

  await expect(chooser(page)).toHaveCount(0);
  await expect(photoToggles(form)).toHaveCount(1);
  await save(form);

  await expect(cards(page)).toHaveCount(editTrip.logs.length + 1);
  await expect.poll(async () => (await saved(page)).logs.length).toBe(editTrip.logs.length + 1);
  const { trip, made, photoIds } = await madeLog(page);
  expect(photoIds).toEqual(["b2"]);
  expect(made).toMatchObject({ placeId: "garden", placeSetByUser: true, photosSetByUser: true });
  expect(made.todo ?? []).toEqual([]);
  expect(trip.places).toHaveLength(editTrip.places.length);
  expect(trip.logs.find((l) => l.id === "burst")?.todo).toEqual(["no-place"]);
});
