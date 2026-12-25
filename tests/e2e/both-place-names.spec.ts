import { expect, test, type Locator, type Page } from "@playwright/test";
import { backToTrip, openTodo, todoButton, todoHeading } from "./edit-helpers";
import { chooseImport, createTrip, fixturePaths, importFiles, savedTrip, spots } from "./import-helpers";
import { goOffline, pin } from "./map-helpers";
import { unnamedPin } from "./pick-helpers";
import { type FakeWindow, missing, answerPoi, poiCalls, ximen, several, buttonNames, summary, closeSummary, placeRows, candidateButtons, typeAName, cardAt, nearPoint, savedPlaces, savedPlaceAt, openNamesTrip } from "./place-names-shared";

// Naming imported places from nearby points of interest:
// - spec/features/photo-import.md, "Choosing photos" ("Naming places…" while names are looked
//   up), "Placing photos" (the new-place bullets: the app names no place on its own, so
//   candidates, one within 30 m included, are kept to choose from; none leaves it unnamed; offline nothing is asked; a failure
//   or a service that does not answer stops the asking and is shown; only places the import made
//   are named; an import cut short while names are looked up is kept), "After import" (the
//   summary's lines, every new place left unnamed counting to name; the to-do list's "places with
//   no name", a row per place) and "Dealing with the to-do list", "Name places";
// - spec/features/timeline.md, "Adding to a trip" (the progress) and "Reviewing imported logs"
//   (the "to do" mark on a log at a place to name);
// - spec/features/map.md, "Editing a place" (naming drops the candidates), "What is sent".
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the import's progress shows a heading "Naming places…" while names are looked up, after
//   "Placing photos…";
// - the summary says no "Named …" line while the app names no place on its own, "1 place to name · 1 photo" ("2 places to name · 3 photos", counting every new place
//   left unnamed, with candidates, none, or not asked about), offline "You were offline, so new
//   places were left unnamed", when the service was busy or did not answer the line "The
//   place-lookup service is busy, so the app will look again for the places left to name" ("didn't
//   answer" in place of "is busy"), not an error, and when the lookup failed otherwise "Couldn't
//   look up place names: something went wrong with the map service." with its "View details";
//   with places to name it offers "Open to-do list (N)";
// - the to-do list has a group headed "Name places · N" (N its rows, which are places), one row (a list item) per
//   place with no name. A row with candidates says "Several places nearby" (or, with a single one,
//   "A place nearby" within 30 m and, farther than that, "A place nearby, not close enough to be sure"), with one button per candidate,
//   nearest first, named "<name> · <Kind> · <distance> m" ("Ximen Station · Station · 18 m"), and
//   a button "Type a name". A row without candidates says "No nearby place found", with the
//   button "Type a name", or, while the app owes it a lookup, what looking up says of it
//   (tests/e2e/both-lookup-names.spec.ts). The group has a button "Name places with an
//   assistant" (tests/e2e/both-name-unnamed.spec.ts);
// - a log holding photos at a place to name carries the "To do" mark on its card.
//
// In the development server's e2e mode (src/main.tsx), the composition root uses
// `fakePointsOfInterest(3000)` from src/providers instead of Overpass and puts it on
// `window.pointsOfInterest`, as it does the fake search on `window.placeSearch`. It finds nothing
// until told, and is given up on after 3 seconds rather than Overpass's 8.
// The device is set to English, so names asked for in the device's language would be told apart.
test.use({ timezoneId: "Asia/Taipei", locale: "en-US" });

/** Makes every later ask fail with an error saying `message`. */
/** Makes every later lookup fail, by default as a busy Overpass does once it has been asked again. */
const failPoi = (page: Page, message: string, name = "BusyError") =>
  page.evaluate(({ message, name, missing }) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    fake.fail(Object.assign(new Error(message), { name }));
  }, { message, name, missing });
/** Every candidate button, and "Type a name", lies within its row's box: none runs past the card. */
async function expectButtonsInside(row: Locator): Promise<void> {
  const rowBox = await row.boundingBox();
  if (!rowBox) throw new Error("the row has no box");
  const buttons = row.getByRole("button");
  expect(await buttons.count()).toBeGreaterThan(1);
  for (const button of await buttons.all()) {
    const box = await button.boundingBox();
    if (!box) throw new Error("a button has no box");
    expect(box.x).toBeGreaterThanOrEqual(rowBox.x - 0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
  }
}
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

// ---- Importing: asking, naming, and what the summary says.

test("one clear point of interest leaves the new place unnamed and offers it, and tapping it names the place", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, [{ ...ximen, distanceMeters: 8 }]);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toContainText("1 place to name · 1 photo");
  await expect(summary(page)).not.toContainText("Named");
  await shot(page, "place-names-one-close-summary.png");

  // "What is sent": the place's point, from the photo, and that the place's own names are wanted,
  // whatever the device's language (map.md, "Points of interest need no key"; this file runs in English).
  const calls = await poiCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.points).toHaveLength(1);
  expect(nearPoint(calls[0]?.points[0] ?? { lat: 0, lng: 0 }, spots.A)).toBe(true);
  expect(calls[0]?.options.names).toBe("local");

  await closeSummary(page);
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  await expect(cardAt(page, "10:00")).toContainText("To do");
  await expect(unnamedPin(page)).toHaveCount(1);
  expect((await savedPlaceAt(page, spots.A))?.name).toBeUndefined();
  expect((await savedPlaceAt(page, spots.A))?.providerId).toBeUndefined();

  await openTodo(page);
  const row = placeRows(page).first();
  await expect(row).toContainText("A place nearby");
  await expect(row).not.toContainText("not close enough");
  await expect(candidateButtons(row)).toHaveText(["Ximen Station · Station · 8 m"]);
  await shot(page, "place-names-one-close-row.png");
  await candidateButtons(row).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await backToTrip(page);
  await expect(cardAt(page, "10:00")).toContainText("Ximen Station");
  await expect(cardAt(page, "10:00")).not.toContainText("To do");
  await expect(pin(page, "Ximen Station")).toBeVisible();
  await expect(todoButton(page)).toHaveCount(0);

  // It keeps its provider identifier and the photos' point; its source stays inferred.
  await expect.poll(async () => (await savedPlaceAt(page, spots.A))?.name).toBe("Ximen Station");
  const place = await savedPlaceAt(page, spots.A);
  expect(place).toMatchObject({ providerId: "osm:N1001", source: "inferred" });
  expect(place?.candidates).toBeUndefined();
});

test("several points of interest leave the place to name: coordinates and a to-do mark, then a row with the candidates", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, several);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));

  // The summary names both units, so its count reads beside the button's, which counts photos.
  await expect(summary(page)).toContainText("1 place to name · 2 photos");
  await expect(summary(page)).not.toContainText("Named");
  // Both photos of the log at the place count.
  const open = summary(page).getByRole("button", { name: "Open to-do list (2)", exact: true });
  await expect(open).toBeVisible();
  await shot(page, "place-names-summary.png");
  await closeSummary(page);

  // "the trip page and in the summary alike".
  await expect(todoButton(page)).toHaveText("To do · 2");
  await expect(cardAt(page, "10:00")).toContainText("To do");
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  await expect(unnamedPin(page)).toHaveCount(1);
  expect((await savedPlaceAt(page, spots.A))?.candidates).toEqual(several);
  await shot(page, "place-names-marked.png");

  await openTodo(page);
  // The heading counts its rows, the places to name.
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page)).toHaveCount(1);
  const row = placeRows(page).first();
  await expect(row).toContainText("Several places nearby");
  await expect(row).toContainText("10:00");
  // Nearest first, each with its kind and distance; a kind with no word of its own is its tag's value in words.
  await expect(candidateButtons(row)).toHaveText(buttonNames);
  await expect(typeAName(row)).toBeVisible();
  await expectButtonsInside(row);
  await shot(page, "place-names-todo.png");
});

test("choosing a candidate names the place at once, takes the row off the list, and is kept", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, several);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await summary(page).getByRole("button", { name: /^Open to-do list/ }).click();
  await expect(todoHeading(page)).toBeVisible();

  await placeRows(page).first().getByRole("button", { name: "Fong Da Coffee · Café · 22 m", exact: true }).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect.poll(async () => (await savedPlaceAt(page, spots.A))?.name).toBe("Fong Da Coffee");
  const place = await savedPlaceAt(page, spots.A);
  expect(place).toMatchObject({ providerId: "osm:N1002", source: "inferred" });
  expect(place?.candidates).toBeUndefined();
  // Named, it keeps the photos' point.
  expect(nearPoint(place ?? { lat: 0, lng: 0 }, spots.A)).toBe(true);

  await backToTrip(page);
  await expect(cardAt(page, "10:00")).toContainText("Fong Da Coffee");
  await expect(cardAt(page, "10:00")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveCount(0);
  await shot(page, "place-names-chosen.png");

  await page.reload();
  await expect(cardAt(page, "10:00")).toContainText("Fong Da Coffee");
  await expect(pin(page, "Fong Da Coffee")).toBeVisible();
});

// "Offline, nothing is asked and the new places stay unnamed; the summary says so."
test("offline, nothing is asked, the new places stay unnamed, and the summary says so", async ({ page, context }) => {
  await createTrip(page);
  await answerPoi(page, [ximen]);
  await goOffline(page, context);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

  await expect(summary(page)).toContainText("You were offline, so new places were left unnamed");
  await expect(summary(page)).not.toContainText("Named");
  await shot(page, "place-names-offline.png");
  expect(await poiCalls(page)).toEqual([]);
  await closeSummary(page);
  await expect(unnamedPin(page)).toHaveCount(2);
  for (const p of await savedPlaces(page)) expect(p.name).toBeUndefined();
});

// "The new places are asked about together, in as few asks as can carry them ... An ask that
// fails, is busy or does not answer leaves its places ... unnamed, and the summary says so";
// "After import": "when the service was busy or did not answer, a line, not an error".
test("a busy lookup asks once about every new place, leaves them unnamed and on the list, and says so in a line, not an error", async ({ page }) => {
  await createTrip(page);
  await failPoi(page, "Overpass is busy");
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

  await expect(summary(page)).toContainText("The place-lookup service is busy, so the app will look again for the places left to name");
  await expect(summary(page)).toContainText("2 places to name · 2 photos");
  await expect(summary(page)).not.toContainText("Couldn't look up");
  await expect(summary(page).getByRole("button", { name: "View details" })).toHaveCount(0);
  await shot(page, "place-names-busy.png");
  // One ask carrying both new places, in time order.
  const calls = await poiCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.points).toHaveLength(2);
  expect(nearPoint(calls[0]?.points[0] ?? { lat: 0, lng: 0 }, spots.A)).toBe(true);
  expect(nearPoint(calls[0]?.points[1] ?? { lat: 0, lng: 0 }, spots.B)).toBe(true);

  await closeSummary(page);
  await expect(cardAt(page, "16:00")).toContainText("25.067, 121.500");
  await expect(cardAt(page, "16:00")).toContainText("To do");
  const place = await savedPlaceAt(page, spots.B);
  expect(place?.name).toBeUndefined();
  expect(place?.candidates ?? []).toEqual([]);
  await page.getByRole("button", { name: /^To do · \d+$/ }).click();
  const row = page.locator(".todo-row").filter({ hasText: "16:00" });
  await expect(row.getByRole("button", { name: "Look up again" })).toHaveCount(0);
  await expect(row).toContainText("Waiting");
});

// "Choosing photos": "then "Naming places…" while names are looked up"; "an import cut short while
// names are looked up is kept, its places unnamed".
test("says it is naming places while names are looked up, and an import cut short then is kept, unnamed", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, [ximen], 2500);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "visit-a-second.jpg"]));

  await expect(page.getByRole("heading", { name: "Naming places…", exact: true })).toBeVisible({ timeout: 30_000 });
  await shot(page, "place-names-progress.png");
  await page.reload();

  await expect(cardAt(page, "10:00")).toBeVisible();
  await expect(cardAt(page, "10:00").locator(".photo-count")).toHaveText("2 photos");
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  const trip = await savedTrip(page);
  expect(trip.tripJson.photos).toHaveLength(2);
  expect(trip.tripJson.places.map((p) => p.name)).toEqual([undefined]);
});

// "each row is a place, asked about once however many visits it has, with the photos of all its
// logs and its first visit's day and time".
test("a place visited twice is one row, with the photos of both visits and the first visit's time", async ({ page }) => {
  await openNamesTrip(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page)).toHaveCount(1);
  const row = placeRows(page).first();
  // The first visit's time, and the visits it covers ("Name places", the visits lines).
  await expect(row.locator(".todo-time")).toContainText("10:00");
  await expect(row.locator(".todo-time")).not.toContainText("19:00");
  await expect(row).toContainText("2 visits · 3 photos");
  await expect(row).toContainText("10:00, 19:00");
  await expect(row.locator("img")).toHaveCount(3);
  await expect(candidateButtons(row)).toHaveText(buttonNames);
  await shot(page, "place-names-two-visits.png");
});
