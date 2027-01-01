import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { backToTrip, choice, chooser, openTodo, formTodoBox, nameInBox, namesHint, placeButton, renameTo, saved, timeMayBeWrong, todoButton, todoHeading } from "./edit-helpers";
import { chooseImport, createTrip, fixturePaths, holdReads, importFiles, installReadGate, releaseReads, spots } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { unnamedPin } from "./pick-helpers";
import { answerPoi, poiCalls, ximen, several, buttonNames, summary, closeSummary, placeRows, candidateButtons, typeAName, cardAt, type SavedPlace, savedPlaceAt, photo, type NamesTrip, namesTrip, openNamesTrip } from "./place-names-shared";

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
//   a button "Type a name". A row without candidates says "No suggested names", with the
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
/** Makes writing trip.json wait while the page has `holdSaving`, or fail while it has `failSaving`. */
async function installSaveControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    type Control = { holdSaving?: boolean; failSaving?: boolean; releaseSaving?: () => void };
    const control = window as unknown as Control;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && control.failSaving === true) throw new DOMException("The disk is full (test)", "QuotaExceededError");
      if (this.name === "trip.json" && control.holdSaving === true) {
        await new Promise<void>((resolve) => { control.releaseSaving = resolve; });
      }
      return create.call(this, options);
    };
  });
}

// "With no candidates, the place stays unnamed and shows its coordinates, and it is on the to-do
// list to be named"; "After import": every new place left without a name counts.
test("with no point of interest near, the new place stays unnamed, is marked to do, and is on the list", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).not.toContainText("Named");
  await expect(summary(page)).toContainText("1 place to name · 1 photo");
  await expect(summary(page).getByRole("button", { name: "Open to-do list (1)", exact: true })).toBeVisible();
  expect(await poiCalls(page)).toHaveLength(1);
  await closeSummary(page);

  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  await expect(cardAt(page, "10:00")).toContainText("To do");
  await expect(unnamedPin(page)).toHaveCount(1);
  await expect(todoButton(page)).toHaveText("To do · 1");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page).first()).toContainText("No suggested names");
});

// map.md, "Map provider": a service that does not answer is given up on; "After import": a line, not an error.
test("a service that does not answer is given up on, the place left unnamed, and the summary says it didn't answer", async ({ page }) => {
  await createTrip(page);
  await answerPoi(page, [ximen], 60_000);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toContainText("The place-lookup service didn't answer, so the app will look again for the places left to name");
  await expect(summary(page)).not.toContainText("Couldn't look up");
  await expect(summary(page).getByRole("button", { name: "View details" })).toHaveCount(0);
  await closeSummary(page);
  await expect(cardAt(page, "10:00")).toContainText("25.033, 121.500");
  expect((await savedPlaceAt(page, spots.A))?.name).toBeUndefined();
});

// "Only places the import made are named. A place the import reuses is never renamed, so a name
// the user gave is never overwritten."
test("a later import at a place the user named keeps the name", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await closeSummary(page);
  expect(await poiCalls(page)).toHaveLength(1);
  await unnamedPin(page).click();
  await mapArea(page).getByRole("button", { name: "Rename", exact: true }).click();
  await renameTo(page, "Our hotel");
  await expect(cardAt(page, "10:00")).toContainText("Our hotel");

  await answerPoi(page, [{ ...ximen, distanceMeters: 5 }]);
  await importFiles(page, fixturePaths(["visit-a-second.jpg"]));

  await expect(summary(page)).not.toContainText("Named");
  // A typed name says nothing of what is nearest, so the place's point is looked up, only to tell
  // whether the visit is a place of its own ("Places a short walk apart"). The first import asked
  // about that point, and its answer is kept on the device (map.md, "Lookups kept on the device"),
  // so nothing more is sent.
  expect(await poiCalls(page)).toHaveLength(1);
  await closeSummary(page);
  await expect(cardAt(page, "10:00")).toContainText("Our hotel");
  await expect(cardAt(page, "10:00").locator(".photo-count")).toHaveText("2 photos");
  expect((await savedPlaceAt(page, spots.A))?.name).toBe("Our hotel");
});

/** `namesTrip` with some logs and photos changed. */
function withChanges(logs: Record<string, Record<string, unknown>>, photos: Record<string, Record<string, unknown>> = {}, extraPhotos: ReturnType<typeof photo>[] = []): NamesTrip {
  return {
    ...namesTrip,
    logs: namesTrip.logs.map((l) => ({ ...l, ...logs[l.id] })),
    photos: [...namesTrip.photos.map((p) => ({ ...p, ...photos[p.id] })), ...extraPhotos],
  };
}
const card = logById;
const savedSpot = async (page: Page) => (await saved(page)).places.find((p) => p.id === "spot") as SavedPlace | undefined;

// "Marks in the timeline"; timeline.md, "Reviewing imported logs": a log at a place to name
// carries the "to do" mark; "A log written by hand at such a place is never marked", "and a place
// to name with no photos at it is not on the list".
test("logs holding photos at a place to name are marked to do; notes written by hand there are not", async ({ page }) => {
  await openNamesTrip(page);
  await expect(card(page, "morning")).toContainText("To do");
  await expect(card(page, "evening")).toContainText("To do");
  await expect(card(page, "note")).not.toContainText("To do");
  await expect(card(page, "walk")).not.toContainText("To do");
  await expect(card(page, "lunch")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 3");
});

// ""Type a name" opens ... the edit form of the row's first visit, where the "To do" box's own
// "Type a name" ... names it."
test("'Type a name' opens the first visit's edit form, where the box's 'Type a name' takes the place off the list", async ({ page }) => {
  await openNamesTrip(page);
  await openTodo(page);
  await typeAName(placeRows(page).first()).click();

  await expect(todoHeading(page)).toHaveCount(0);
  const form = onPhoneSurface(page);
  await expect(form.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(form.getByLabel("Time", { exact: true })).toHaveValue("10:00");
  await expect(formTodoBox(form)).toContainText(namesHint(3));
  await nameInBox(form, "Grandma's house");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);

  await expect.poll(async () => (await savedSpot(page))?.name).toBe("Grandma's house");
  const place = await savedSpot(page);
  expect(place?.candidates).toBeUndefined();
  expect(place?.source).toBe("inferred");
  await closeSheet(page);
  await expect(card(page, "evening")).toContainText("Grandma's house");
  await expect(card(page, "evening")).not.toContainText("To do");
  await expect(card(page, "morning")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveCount(0);
});

// "moving logs to or from it changes only which photos the row shows".
test("moving a log off a place to name changes the row's photos, and the row goes once no photos are left there", async ({ page }) => {
  await openNamesTrip(page);
  await moveLogTo(page, "evening", "Garden");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(placeRows(page).first().locator("img")).toHaveCount(2);
  await backToTrip(page);
  await expect(card(page, "evening")).not.toContainText("To do");

  await moveLogTo(page, "morning", "Garden");
  // Only the note written by hand is left at the place: it is not on the list.
  await expect(todoButton(page)).toHaveCount(0);
  // The place keeps its candidates: it is still unnamed.
  expect((await savedSpot(page))?.candidates).toEqual(several);
});

// "A log on the list for two reasons still shows in both groups, and dealing with one leaves the other."
test("a log with a file time at a place to name is in both groups, and dealing with one leaves the other", async ({ page }) => {
  await openNamesTrip(page, withChanges({ evening: { todo: ["time-from-file"] } }, { e1: { timeSource: "file" } }));
  await openTodo(page);
  await expect(timeMayBeWrong(page).getByRole("listitem")).toHaveCount(1);
  await expect(placeRows(page)).toHaveCount(1);

  await timeMayBeWrong(page).getByRole("button", { name: "Time is right", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Time may be wrong/ })).toHaveCount(0);
  await expect(placeRows(page)).toHaveCount(1);
  await backToTrip(page);
  await expect(card(page, "evening")).toContainText("To do");
});

test("choosing a candidate for a place whose log also has a file time leaves the time to check", async ({ page }) => {
  await openNamesTrip(page, withChanges({ evening: { todo: ["time-from-file"] } }, { e1: { timeSource: "file" } }));
  await openTodo(page);
  await placeRows(page).first().getByRole("button", { name: "Ximen Station · Station · 18 m", exact: true }).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect(timeMayBeWrong(page).getByRole("listitem")).toHaveCount(1);
  await backToTrip(page);
  await expect(card(page, "evening")).toContainText("To do");
  await expect(card(page, "morning")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 1");
});

// "each of their photos counts once in the to-do count, on the trip page and in the summary
// alike, whatever other reasons the log is on the list for".
test("each photo of a log at a place to name counts once, however many other reasons the log is listed for", async ({ page }) => {
  const e2 = photo("e2", "evening", "19:05", { coords: { kind: "absent" }, estimated: "neighbours" });
  // A file time, a reason a newer app wrote, and an estimated photo, all at the place to name.
  await openNamesTrip(page, withChanges({ evening: { todo: ["time-from-file", "check-the-zone"] } }, { e1: { timeSource: "file" } }, [e2]));
  // m1, m2, e1 and e2: four photos, each once.
  await expect(todoButton(page)).toHaveText("To do · 4");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
});

// "None of it is offered in the read-only view or the demo ... and all of it waits while the
// trip has work running": while photos import, the list is not reachable at all.
test("the to-do list is not reachable, and so offers no candidates, while an import runs on the trip", async ({ page }) => {
  await installReadGate(page);
  await openNamesTrip(page);
  // Offered before the import starts.
  await openTodo(page);
  await expect(page.getByRole("button", { name: "Ximen Station · Station · 18 m", exact: true })).toBeVisible();
  await backToTrip(page);
  await holdReads(page);
  await chooseImport(page, fixturePaths(["large.jpg"]));

  await expect(page.getByRole("heading", { name: "Importing photos" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^To do · / })).toHaveCount(0);
  for (const name of [...buttonNames, "Type a name"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await releaseReads(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
});

// "all of it waits while the trip has work running": with the list open, a save in flight
// disables the candidates and "Type a name" until it is done.
test("with the list open, the candidates and 'Type a name' wait while a save is in flight", async ({ page }) => {
  await installSaveControl(page);
  await openNamesTrip(page);
  await openTodo(page);
  const row = placeRows(page).first();
  await expect(candidateButtons(row).first()).toBeEnabled();

  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await row.getByRole("button", { name: "Fong Da Coffee · Café · 22 m", exact: true }).click();

  await expect(candidateButtons(row)).toHaveCount(3);
  for (const button of await candidateButtons(row).all()) await expect(button).toBeDisabled();
  await expect(typeAName(row)).toBeDisabled();

  // The buttons wait as soon as the save starts, which can be before it reaches trip.json and is held.
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await page.evaluate(() => { (window as unknown as { releaseSaving: () => void }).releaseSaving(); });
  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect.poll(async () => (await savedSpot(page))?.name).toBe("Fong Da Coffee");
});

// "A failed save leaves the row in place and shows the error".
test("a failed save of a chosen candidate leaves the row in place and shows the error", async ({ page }) => {
  await installSaveControl(page);
  await openNamesTrip(page);
  await openTodo(page);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));

  await placeRows(page).first().getByRole("button", { name: "Fong Da Coffee · Café · 22 m", exact: true }).click();

  await expect(page.getByRole("alert")).toContainText("Couldn't save the name");
  await expect(placeRows(page)).toHaveCount(1);
  await expect(candidateButtons(placeRows(page).first())).toHaveText(buttonNames);
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  const place = await savedSpot(page);
  expect(place?.name).toBeUndefined();
  expect(place?.candidates).toHaveLength(3);
});

// "Name places": a row whose only candidate is farther than 30 m is not several places.
test("a row whose only candidate is farther than 30 m says so, and still offers it", async ({ page }) => {
  const far = { ...ximen, distanceMeters: 55 };
  await openNamesTrip(page, { ...namesTrip, places: namesTrip.places.map((p) => (p.id === "spot" ? { ...p, candidates: [far] } : p)) });
  await openTodo(page);
  const row = placeRows(page).first();
  await expect(row).toContainText("A place nearby, not close enough to be sure");
  await expect(row).not.toContainText("Several places nearby");
  await expect(candidateButtons(row)).toHaveText(["Ximen Station · Station · 55 m"]);
});

// ---- Steps.

/** Where a log's edit form is at phone size: the open sheet. */
function onPhoneSurface(page: Page): Locator {
  return page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) });
}

/** Closes the phone's sheet, if one is open. */
async function closeSheet(page: Page): Promise<void> {
  const close = page.getByRole("button", { name: "Close", exact: true });
  if ((await close.count()) > 0) await close.first().click();
}

/** Opens a log's edit form, moves it to a place the trip has, and saves. */
async function moveLogTo(page: Page, logId: string, place: string): Promise<void> {
  await card(page, logId).click();
  const where = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Edit", exact: true }) });
  await where.getByRole("button", { name: "Edit", exact: true }).click();
  const form = onPhoneSurface(page);
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
  await choice(page, place).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await closeSheet(page);
  await expect(card(page, logId)).toContainText(place);
}
