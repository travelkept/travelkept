import { expect, test, type Page } from "@playwright/test";
import { backToTrip, openTodo, todoButton } from "./edit-helpers";
import { fixturePaths, importFiles } from "./import-helpers";
import { goOffline, mapArea, pin } from "./map-helpers";
import { setLookup } from "./name-lookup-setting-shared";
import { unnamedPin } from "./pick-helpers";
import { carried, expectAsks, poiAsks, poiFromStart } from "./poi-helpers";
import {
  arashiyamaFiles, arashiyamaTrip, cafe, cafeButton, cafeFiles, cafeName, cafeSide, cardAt, cards, checkHeading, checkRows, closeSummary, expectKeptApart, keepApart, kibuneAnswers, kibuneFiles,
  nameChoice, nameChoices, nameRows, pairJson, pairPhotos, pairWords, samePlace, samePlaceDialog, savedPlaceAt, savedPlaces, shrine, station, stationName, stationOnlyJson, stationOnlyPhotos, summary, upper,
} from "./places-apart-shared";
import { openFromList, seed } from "./trip-list-shared";

// Places a short walk apart, what a user sees at either size:
// - spec/features/photo-import.md, "Placing photos", "Places a short walk apart" (the user's
//   decision, January 2027: the café and the station at Arashiyama, 67 m apart, are two places; the
//   two bursts 56 m apart at Kibune's shrine are one; offline or with "Look up names automatically"
//   Off, the distance rule holds), and the naming exception under "The app names no place on its
//   own" (the place kept apart is named after its point of interest);
// - "After import": the summary's "1 place to check";
// - "Dealing with the to-do list", "Places to check": the row, "Keep apart", "Same place" and its
//   "Same place?" dialog, the "To do" mark and count;
// - spec/concepts.md, "Invariants": Same place is a merge the user confirmed; no photo is dropped.
// What the screens offer, by role and name, is in places-apart-shared.ts. Sync is in
// one-places-apart.spec.ts; the rules with many cases in src/domain/places-apart.test.ts and
// tests/run-import.test.ts. The fake points of interest are reached as poi-helpers.ts says.
test.use({ timezoneId: "Asia/Tokyo", locale: "en-US" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** Imports Arashiyama's café and station into a new trip, the service answering, and closes the summary. */
async function importArashiyama(page: Page): Promise<void> {
  await arashiyamaTrip(page);
  await importFiles(page, fixturePaths(arashiyamaFiles));
  await expect(summary(page)).toContainText("1 place to check");
  await closeSummary(page);
  await expectKeptApart(page);
}

/** Names the café from its one close candidate on "Name places", as the user would. */
async function nameCafe(page: Page): Promise<void> {
  await nameRows(page).filter({ hasText: "10:20" }).getByRole("button", { name: cafeButton, exact: true }).click();
  await expect.poll(async () => (await savedPlaceAt(page, cafe))?.name).toBe(cafeName);
}

// "at Arashiyama the café is the one point of interest within 30 m of the café's photos, and the
// station the one within 30 m of the station's, so the station visit gets a place of its own";
// "The new place is ... named after its point of interest ... It keeps no candidates and is not on
// "Name places". It is on "Places to check""; "After import": "("1 place to check")".
test("an import keeps Arashiyama's station apart from the café: two pins, the station named 嵐山駅, two logs, and a place to check", async ({ page }) => {
  await arashiyamaTrip(page);
  await importFiles(page, fixturePaths(arashiyamaFiles));

  // The station visit's point went in the same ask as the café's new place.
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [cafe, station])).toBe(true);
  await expect(summary(page)).toContainText("1 place to check");
  await expect(summary(page)).toContainText("1 place to name · 2 photos");
  // Counted as a place to check, not among the places named.
  await expect(summary(page)).not.toContainText("Named");
  await shot(page, "apart-summary.png");
  await closeSummary(page);

  await expect(pin(page, stationName)).toBeVisible();
  await expect(unnamedPin(page)).toHaveCount(1);
  await expect(cards(page)).toHaveCount(2);
  await expect(cardAt(page, "10:20")).toContainText("10:20 – 10:31");
  await expect(cardAt(page, "16:57")).toContainText(stationName);
  // The station's log is on the list, so its card carries the mark and its photo counts.
  await expect(cardAt(page, "16:57")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 3");
  await shot(page, "apart-map.png");

  const cafePlace = await savedPlaceAt(page, cafe);
  expect(cafePlace?.name).toBeUndefined();
  expect(cafePlace?.candidates).toEqual(cafeSide);
  const stationPlace = await savedPlaceAt(page, station);
  expect(stationPlace).toMatchObject({ name: stationName, providerId: "osm:N5002", source: "inferred", apartFrom: cafePlace?.id });
  expect(stationPlace?.candidates).toBeUndefined();

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Places to check · 1", exact: true })).toBeVisible();
  await expect(checkRows(page)).toHaveCount(1);
  const row = checkRows(page).first();
  // The café unnamed, by its coordinates, first: its first log is the earlier.
  await expect(row).toContainText(/35\.01\d, 135\.67\d and 嵐山駅 · 67 m apart/);
  await expect(row.locator("img")).toHaveCount(3);
  await expect(row).toContainText("10:20");
  await expect(row).toContainText("16:57");
  await expect(keepApart(row)).toBeVisible();
  await expect(samePlace(row)).toBeVisible();
  // The station is not on "Name places": only the café is.
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(nameRows(page)).toHaveCount(1);

  // Named, the café's name takes the coordinates' place in the row.
  await nameCafe(page);
  await expect(row).toContainText(pairWords(cafeName, stationName));
  await shot(page, "apart-todo.png");
});

// "So at Kibune both bursts have the shrine's grounds at 0 m and stay one place".
test("Kibune's two bursts 56 m apart stay one place and one log, with nothing to check", async ({ page }) => {
  await arashiyamaTrip(page, kibuneAnswers);
  await importFiles(page, fixturePaths(kibuneFiles));

  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [shrine, upper])).toBe(true);
  await expect(summary(page)).not.toContainText("to check");
  await closeSummary(page);

  await expect(cards(page)).toHaveCount(1);
  await expect(cardAt(page, "11:00")).toContainText("11:00 – 11:20");
  await expect(unnamedPin(page)).toHaveCount(1);
  expect(await savedPlaces(page)).toHaveLength(1);
  await openTodo(page);
  await expect(checkHeading(page)).toHaveCount(0);
});

// "Offline, while "Look up names automatically" is Off, ... the distance rule holds".
test("offline, an import keeps the café and the station one place and one log, and says nothing of checking", async ({ page, context }) => {
  await arashiyamaTrip(page);
  await goOffline(page, context);
  await importFiles(page, fixturePaths(arashiyamaFiles));

  await expect(summary(page)).toContainText("You were offline, so new places were left unnamed");
  await expect(summary(page)).not.toContainText("to check");
  expect(await poiAsks(page)).toEqual([]);
  await closeSummary(page);

  await expect(cards(page)).toHaveCount(1);
  await expect(cardAt(page, "10:20")).toContainText("10:20 – 16:57");
  await expect(unnamedPin(page)).toHaveCount(1);
  expect(await savedPlaces(page)).toHaveLength(1);
  await openTodo(page);
  await expect(checkHeading(page)).toHaveCount(0);
});

test("with looking up names automatically Off, an import keeps the café and the station one place and one log", async ({ page }) => {
  await arashiyamaTrip(page);
  await setLookup(page, "Off");
  await importFiles(page, fixturePaths(arashiyamaFiles));

  await expect(summary(page)).not.toContainText("to check");
  expect(await poiAsks(page)).toEqual([]);
  await closeSummary(page);

  await expect(cards(page)).toHaveCount(1);
  await expect(cardAt(page, "10:20")).toContainText("10:20 – 16:57");
  expect(await savedPlaces(page)).toHaveLength(1);
  // The distance rule alone, as every import joined them before: the "today" beside apart-map.png.
  await shot(page, "apart-map-today.png");
  await openTodo(page);
  await expect(checkHeading(page)).toHaveCount(0);
});

// "Keep apart, the primary button, filled, takes the row off the list, saved at once: the two places
// stay apart."
test("Keep apart takes the row off the list and both places stay, after a reload too", async ({ page }) => {
  await importArashiyama(page);
  await openTodo(page);
  await keepApart(checkRows(page).first()).click();

  await expect(checkHeading(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlaceAt(page, station))?.apartFrom).toBeUndefined();
  expect(await savedPlaces(page)).toHaveLength(2);
  expect((await savedPlaceAt(page, station))?.name).toBe(stationName);
  await backToTrip(page);
  await expect(cards(page)).toHaveCount(2);
  await expect(cardAt(page, "16:57")).not.toContainText("To do");
  await expect(pin(page, stationName)).toBeVisible();
  await expect(unnamedPin(page)).toHaveCount(1);
  // The café is still to name: its two photos are all the list counts.
  await expect(todoButton(page)).toHaveText("To do · 2");

  await page.reload();
  await expect(pin(page, stationName)).toBeVisible();
  await openTodo(page);
  await expect(checkHeading(page)).toHaveCount(0);
  expect(await savedPlaces(page)).toHaveLength(2);
});

// "Same place opens a dialog, "Same place?", asking "Keep which name?" with a choice for each place's
// name ..., the earlier place chosen, ... with Cancel and "Same place". Cancel, Escape and back close
// it with nothing changed." Confirmed, "the café and the station become one log again, "10:20 – 16:57"".
test("Same place asks which name to keep, the earlier place chosen; Cancel and Escape change nothing; confirmed, one place and one log", async ({ page }) => {
  await importArashiyama(page);
  await openTodo(page);
  await nameCafe(page);
  const row = checkRows(page).first();

  await samePlace(row).click();
  const dialog = samePlaceDialog(page);
  await expect(dialog).toBeVisible();
  await expect(nameChoices(dialog)).toHaveCount(2);
  await expect(nameChoice(dialog, cafeName)).toBeChecked();
  await expect(nameChoice(dialog, stationName)).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Same place", exact: true })).toBeVisible();
  await shot(page, "apart-same-place.png");

  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(checkRows(page)).toHaveCount(1);
  expect(await savedPlaces(page)).toHaveLength(2);

  await samePlace(row).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(checkRows(page)).toHaveCount(1);
  expect(await savedPlaces(page)).toHaveLength(2);

  await samePlace(row).click();
  await dialog.getByRole("button", { name: "Same place", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(checkHeading(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlaces(page)).length).toBe(1);
  expect((await savedPlaces(page))[0]).toMatchObject({ name: cafeName, lat: cafe.lat, lng: cafe.lng });
  await backToTrip(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(cardAt(page, "10:20")).toContainText("10:20 – 16:57");
  await expect(cardAt(page, "10:20")).toContainText(cafeName);
  await expect(pin(page, cafeName)).toBeVisible();
  await expect(mapArea(page).getByRole("button", { name: stationName, exact: true })).toHaveCount(0);
});

test("Same place keeping the later place's name leaves one place with that name at its own point, and one log, 10:20 – 16:57", async ({ page }) => {
  await importArashiyama(page);
  await openTodo(page);
  await samePlace(checkRows(page).first()).click();
  const dialog = samePlaceDialog(page);
  // The café is unnamed: its choice is its coordinates, and it is the earlier.
  await expect(nameChoice(dialog, "35.01")).toBeChecked();
  await nameChoice(dialog, stationName).check();
  await dialog.getByRole("button", { name: "Same place", exact: true }).click();

  await expect(checkHeading(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlaces(page)).length).toBe(1);
  const kept = (await savedPlaces(page))[0];
  expect(kept).toMatchObject({ name: stationName, providerId: "osm:N5002", lat: station.lat, lng: station.lng });
  expect(kept?.apartFrom).toBeUndefined();
  await backToTrip(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(cardAt(page, "10:20")).toContainText("10:20 – 16:57");
  await expect(cardAt(page, "10:20")).toContainText(stationName);
  await expect(pin(page, stationName)).toBeVisible();
  await expect(unnamedPin(page)).toHaveCount(0);

  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await expect(cardAt(page, "10:20")).toContainText("10:20 – 16:57");
});

// "A visit that the rule above puts at an existing place, one already in the trip ..."; the
// station's point of interest is "known from the place's provider identifier", so only the café's
// point is asked. "the earlier place first, the one whose first log is earlier": here the place kept
// apart, the café, is the earlier.
test("the café imported after the station already in the trip is kept apart and named, first in its row and chosen in Same place", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: cafe, found: cafeSide }] });
  await seed(page, { arashiyama: { json: stationOnlyJson, photos: stationOnlyPhotos } });
  await openFromList(page, "Arashiyama");
  await importFiles(page, fixturePaths(cafeFiles));

  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [cafe])).toBe(true);
  await expect(summary(page)).toContainText("1 place to check");
  await expect(summary(page)).not.toContainText("to name");
  await closeSummary(page);

  await expect(pin(page, cafeName)).toBeVisible();
  await expect(pin(page, stationName)).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  expect(await savedPlaceAt(page, cafe)).toMatchObject({ name: cafeName, providerId: "osm:N5001", source: "inferred", apartFrom: "station" });
  expect((await savedPlaceAt(page, station))?.apartFrom).toBeUndefined();

  await openTodo(page);
  await expect(checkRows(page).first()).toContainText(pairWords(cafeName, stationName));
  await samePlace(checkRows(page).first()).click();
  await expect(nameChoice(samePlaceDialog(page), cafeName)).toBeChecked();
});

// "Cancel, Escape and back close it with nothing changed" (spec/features/photo-import.md, "Places to
// check"); spec/features/timeline.md, "Layout": each layer adds a step to history, and back closes the top one.
test("back with the Same place? dialog open closes only the dialog, changing nothing, the list still open with its row", async ({ page }) => {
  await seed(page, { arashiyama: { json: pairJson, photos: pairPhotos } });
  await openFromList(page, "Arashiyama");
  await openTodo(page);
  await samePlace(checkRows(page).first()).click();
  await expect(samePlaceDialog(page)).toBeVisible();

  await page.goBack();

  await expect(samePlaceDialog(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "To do", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Places to check · 1", exact: true })).toBeVisible();
  await expect(checkRows(page)).toHaveCount(1);
  await expect(checkRows(page).first()).toContainText(pairWords(cafeName, stationName));
  const places = await savedPlaces(page);
  expect(places).toHaveLength(2);
  expect(places.find((p) => p.id === "station")?.apartFrom).toBe("cafe");
});

// "After import": the summary "opens [the to-do list], when this import left ... places to check".
test("after the Arashiyama import the summary opens the to-do list, on Places to check", async ({ page }) => {
  await arashiyamaTrip(page);
  await importFiles(page, fixturePaths(arashiyamaFiles));
  // The café's two photos to name and the station's one to check.
  const open = summary(page).getByRole("button", { name: "Open to-do list (3)", exact: true });
  await expect(open).toBeVisible();

  await open.click();

  await expect(summary(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Places to check · 1", exact: true })).toBeVisible();
  await expect(checkRows(page).first()).toContainText(/ and 嵐山駅 · 67 m apart/);
});

test("an import whose only thing left to do is a place to check still offers to open the to-do list", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: cafe, found: cafeSide }] });
  await seed(page, { arashiyama: { json: stationOnlyJson, photos: stationOnlyPhotos } });
  await openFromList(page, "Arashiyama");
  await importFiles(page, fixturePaths(cafeFiles));
  await expect(summary(page)).not.toContainText("to name");
  // The café kept apart: its two photos are all the list counts.
  const open = summary(page).getByRole("button", { name: "Open to-do list (2)", exact: true });
  await expect(open).toBeVisible();

  await open.click();

  await expect(page.getByRole("heading", { name: "Places to check · 1", exact: true })).toBeVisible();
  await expect(checkRows(page).first()).toContainText(pairWords(cafeName, stationName));
});
