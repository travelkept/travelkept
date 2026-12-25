import { expect, test, type Locator, type Page } from "@playwright/test";
import { preview } from "./add-place-helpers";
import { backToTrip, formTodoBox, nameInBox, namesHint, editTrip, noPlace, openEditTrip, openTodo, pickBar, pickPoint, pickPointAt, renameTo, saved, todoButton, todoHeading } from "./edit-helpers";
import { createTrip, fixturePaths, importFiles, savedTrip } from "./import-helpers";
import { bareMapPoint, mapArea } from "./map-helpers";
import { type FakeWindow, missing, answerPoi, poiCalls, type SavedPlace, shanghai, openShanghai, savedPlace, card, namePlaces, placeRows, rowAt, laneRow, lookUpAgain, typeAName, candidateButtons, leftLine, pinStarting, noneFound, assistantButton, sheet, sheetButton, copied, noList, leavingBox, boxText, answerBox, openSheet, toTrip, installSaveControl, reply, startCheck } from "./name-unnamed-shared";

// Every place with no name on the to-do list, and naming places with an assistant:
// - spec/features/photo-import.md, "Placing photos" (with no candidates the place is on the list;
//   places left unnamed offline or by a failure too), "After import" (the summary counts every new
//   place left unnamed; "places with no name" on the list; the mark of a log at a place to name is
//   worked out from the place), "Dealing with the to-do list" ("No place": a picked point is a new
//   place with no name, owed a lookup; "Name places": rows with and without candidates, "Type a
//   name", the group's "Name places with an assistant") and "Naming places with an assistant";
//   looking up names itself, its status line and its schedule, are in both-lookup-names.spec.ts;
// - spec/features/map.md, "Finding points with an assistant" (the sheet this shares), "What is
//   sent", "Editing a place" (an empty name leaves the place on the list);
// - spec/features/timeline.md, "Reviewing imported logs" (the "to do" mark).
// The rules with many cases (the rows, the list's text, reading an answer, applying names) are in
// src/domain/place-names.test.ts; the import's counts in tests/run-import.test.ts.
//
// What the screens are expected to offer, by role and name, so the implementation follows them
// (beside what tests/e2e/both-place-names.spec.ts and both-places-to-find.spec.ts list):
// - a "Name places · N" row without candidates says "No nearby place found" and has the button
//   "Type a name", and no "Look up again"; a row owed a lookup says what looking up says of it
//   ("Waiting for network" offline), as both-lookup-names.spec.ts lists;
// - the group has a button "Name places with an assistant", which opens a dialog of that name: a
//   list of the places (list items, each with its coordinates and first visit's date and time),
//   the box "Everything that leaves the app" and the privacy line, the buttons "Copy list and
//   instructions", "I already have an answer or a file" and "Close"; then the answer box (a text
//   box whose name holds "answer" or "reply"), "Choose a file…" and "Check N names"; the check
//   shows "1 of N", the place's coordinates, "Day N · HH:MM", "Name: <name>", the kind when given,
//   "Source: <source>", "Assistant sure" or "Assistant unsure", "Accept" and "Skip", and the map's
//   preview marker (an image named "Place being added"); the last step says "Done. N places
//   named. M still to name." ("1 place named"), with "Close".
//
// The fake points of interest are those of both-place-names.spec.ts, on window.pointsOfInterest
// in the development server's e2e mode, given up on after 3 seconds.
test.use({ timezoneId: "Asia/Shanghai" });

/** Makes every later ask fail with an error saying `message`. */
/** Makes every later lookup fail, by default as a busy Overpass does once it has been asked again. */
const failPoi = (page: Page, message: string, name = "BusyError") =>
  page.evaluate(({ message, name, missing }) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    fake.fail(Object.assign(new Error(message), { name }));
  }, { message, name, missing });
const nearPoint = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;
const chooseFile = (page: Page) => sheet(page).getByRole("button", { name: /^Choose a file(…|\.\.\.)$/ });

/** Where a log's edit form is at phone size: the open sheet. */
function formOf(page: Page): Locator {
  return page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) });
}

/** Closes the phone's sheet, if one is open. */
async function closePhoneSheet(page: Page): Promise<void> {
  const close = page.getByRole("button", { name: "Close", exact: true });
  if ((await close.count()) > 0) await close.first().click();
}

/** Makes the browser fail to read a chosen file named `name`, as a file on a removed card would. */
async function installUnreadableFile(page: Page, name: string): Promise<void> {
  await page.addInitScript((unreadableName) => {
    const unreadable = (b: unknown) => b instanceof File && b.name === unreadableName;
    const failure = () => new DOMException("The file could not be read (test)", "NotReadableError");
    const blob = Blob.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const method of ["text", "arrayBuffer", "bytes"]) {
      const original = blob[method];
      if (typeof original !== "function") continue;
      blob[method] = function (this: Blob, ...args: unknown[]) {
        return unreadable(this) ? Promise.reject(failure()) : original.apply(this, args);
      };
    }
    const reader = FileReader.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    for (const method of ["readAsText", "readAsArrayBuffer", "readAsDataURL", "readAsBinaryString"]) {
      const original = reader[method];
      if (typeof original !== "function") continue;
      reader[method] = function (this: FileReader, ...args: unknown[]) {
        if (!unreadable(args[0])) {
          original.apply(this, args);
          return;
        }
        setTimeout(() => this.dispatchEvent(new ProgressEvent("error")));
      };
    }
  }, name);
}

// map.md, "Editing a place": "An empty name leaves the place unnamed, shown by its coordinates, and
// on the to-do list to be named when photos are at it"; the mark is worked out from the place.
test("a place whose name is cleared by a rename comes onto the list, its log marked to do", async ({ page }) => {
  await openShanghai(page);
  await pinStarting(page, "The Bund").click();
  await mapArea(page).getByRole("button", { name: "Rename", exact: true }).click();
  await renameTo(page, "");

  await expect(card(page, "bund-1")).toContainText("31.240, 121.490");
  await expect(card(page, "bund-1")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 6");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  await expect(rowAt(page, "18:30")).toContainText(noneFound);
  // A name the user cleared is owed no lookup ("Looking up names"): the row is for "Type a name".
  await expect(rowAt(page, "18:30")).not.toContainText(/Waiting|Looking up/);
  await expect(typeAName(rowAt(page, "18:30"))).toBeVisible();
  await expect(lookUpAgain(rowAt(page, "18:30"))).toHaveCount(0);
  await expect(leftLine(page)).toHaveText("6 photos left · Shanghai walk");
  await expect.poll(async () => (await savedPlace(page, "bund"))?.name).toBeUndefined();
  expect((await savedPlace(page, "bund"))?.lookUp).toBeUndefined();
});

// ""Type a name" opens ... the edit form of the row's first visit, where the "To do" box's own
// "Type a name" ... names it."
test("'Type a name' on a row without candidates opens the first visit's edit form, where the box's 'Type a name' takes it off the list", async ({ page }) => {
  await openShanghai(page);
  await openTodo(page);
  await typeAName(laneRow(page)).click();

  await expect(todoHeading(page)).toHaveCount(0);
  const form = formOf(page);
  await expect(form.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(form.getByLabel("Time", { exact: true })).toHaveValue("14:20");
  await expect(formTodoBox(form)).toContainText(namesHint(2));
  await nameInBox(form, "Tianzifang");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);

  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
  await closePhoneSheet(page);
  await expect(card(page, "lane-2")).toContainText("Tianzifang");
  await expect(card(page, "lane-2")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 2");
});

// "No place": "A picked point is a new place with no name, so its row moves to "Name places" ("No
// nearby place found"), and the to-do count stays the same until it is named." "Looking up names":
// "a point picked on the map and saved without a name" is owed a lookup, saved with the place.
test("giving a row with no place a point picked on the map moves it to 'Name places', the count unchanged, owed a lookup", async ({ page }) => {
  await openEditTrip(page);
  // Busy, so whenever the app asks the point stays owed a lookup.
  await failPoi(page, "Overpass is busy");
  await expect(todoButton(page)).toHaveText("To do · 5");
  await openTodo(page);
  await noPlace(page).getByRole("listitem").filter({ hasText: "15:20" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await pickPointAt(page, await bareMapPoint(page));

  await expect(todoHeading(page)).toBeVisible();
  await expect(noPlace(page).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(rowAt(page, "15:20")).toBeVisible();
  await expect(lookUpAgain(rowAt(page, "15:20"))).toHaveCount(0);
  await expect(leftLine(page)).toHaveText(`5 photos left · ${editTrip.trip.name}`);
  await backToTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 5");
  await expect(card(page, "late")).toContainText("To do");

  const placeOf = async () => {
    const trip = await saved(page);
    const placeId = trip.logs.find((l) => l.id === "late")?.placeId;
    return (trip.places as SavedPlace[]).find((p) => p.id === placeId);
  };
  await expect.poll(async () => (await placeOf())?.source).toBe("manual");
  expect(await placeOf()).toMatchObject({ lookUp: true });
  expect((await placeOf())?.name).toBeUndefined();

  // The trip opens again, the service no longer busy: the point is asked about, once.
  const picked = await placeOf();
  await page.reload();
  await expect(card(page, "late")).toBeVisible();
  await expect.poll(async () => (await poiCalls(page)).length).toBe(1);
  const [ask] = await poiCalls(page);
  expect(ask?.points.some((p) => nearPoint(p, picked ?? { lat: 0, lng: 0 }))).toBe(true);
  // Nothing found is an answer: owed no more, the row says so.
  await expect.poll(async () => (await placeOf())?.lookUp).toBeUndefined();
  await openTodo(page);
  await expect(rowAt(page, "15:20")).toContainText(noneFound);
});

test("says to select the text in the box when copying fails", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
  });
  await openShanghai(page);
  await openSheet(page);
  await sheetButton(page, "Copy list and instructions").click();
  await expect(sheet(page)).toContainText(/select the text/i);
  await expect(sheet(page)).not.toContainText(copied);
  await expect(leavingBox(page)).toBeVisible();
});

// "Adding the answer is as for finding points, with "Choose a file…" for the assistant's JSON
// (.json); Google Takeout's saved places ... are not read here"; "The app's own list pasted back
// holds no names"; "A file that cannot be read says "That file couldn't be read.""
test("reads the assistant's JSON from a file, but not a file it cannot read, Takeout's saved places, or its own list", async ({ page }) => {
  await installUnreadableFile(page, "Unreadable.json");
  await openShanghai(page);
  await openSheet(page);
  const ownList = await boxText(page);
  await sheetButton(page, "I already have an answer or a file").click();

  await answerBox(page).fill(ownList);
  await expect(sheet(page)).toContainText(noList);
  await answerBox(page).fill("");

  const unreadable = page.waitForEvent("filechooser");
  await chooseFile(page).click();
  await (await unreadable).setFiles({ name: "Unreadable.json", mimeType: "application/json", buffer: Buffer.from("[]") });
  await expect(sheet(page)).toContainText("That file couldn't be read.");

  const takeout = {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "Point", coordinates: [121.4642, 31.208] }, properties: { Title: "Tianzifang" } }],
  };
  const second = page.waitForEvent("filechooser");
  await chooseFile(page).click();
  const chosen = await second;
  const accept = (await chosen.element().getAttribute("accept")) ?? "";
  expect(accept).toMatch(/\.json/);
  expect(accept).not.toMatch(/geojson/);
  await chosen.setFiles({ name: "Saved Places.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(takeout)) });
  await expect(sheet(page)).toContainText(noList);

  const answers = [{ id: "corner", name: "Jing'an Corner Café", kind: "Café", found: true, source: "https://example.com/corner", sure: true }];
  const third = page.waitForEvent("filechooser");
  await chooseFile(page).click();
  await (await third).setFiles({ name: "names.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(answers)) });
  await sheet(page).getByRole("button", { name: /^Check 1 names?$/ }).click();
  await expect(sheet(page)).toContainText("1 of 1");
  await expect(sheet(page)).toContainText(/Name:\s*Jing'an Corner Café/);
  await expect(sheet(page)).toContainText("Day 1 · 16:05");
});

// "Closing during the check ... as for finding points": "Closing the sheet during the check applies nothing."
test("closing the sheet during the check names nothing, even a name already accepted", async ({ page }) => {
  await openShanghai(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await sheetButton(page, "Close").click();
  await toTrip(page);

  await expect(preview(page)).toHaveCount(0);
  await expect(card(page, "lane-1")).toContainText("31.208, 121.464");
  await page.waitForTimeout(500);
  expect((await saved(page)).places).toEqual(shanghai.places);
  await expect(todoButton(page)).toHaveText("To do · 5");
});

// "... a save that fails says so and leaves the trip as it was saved."
test("a save of the accepted names that fails says so and leaves the trip as it was saved", async ({ page }) => {
  await installSaveControl(page);
  await openShanghai(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await sheetButton(page, "Accept").click();

  const notice = page.getByRole("alert").filter({ hasText: /couldn.t/i });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await page.reload();
  await expect(card(page, "lane-1")).toContainText("31.208, 121.464");
  expect((await saved(page)).places).toEqual(shanghai.places);
});

// "Since only unnamed places are ever named by the app, no import or lookup renames it later."
test("a name given with an assistant stays through a later import at that place", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();
  await openSheet(page);
  const id = /^(\S+) \| 25\.03\d*, 121\.5\d* \|/m.exec(await boxText(page))?.[1];
  expect(id, "the list has a line for the place").toBeDefined();
  await sheetButton(page, "I already have an answer or a file").click();
  await answerBox(page).fill(JSON.stringify([{ id, name: "Grandma's teahouse", kind: "Teahouse", found: true, source: "https://example.com/tea", sure: true }]));
  await sheet(page).getByRole("button", { name: /^Check 1 names?$/ }).click();
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText(/Done\. 1 place named\./);
  await sheetButton(page, "Close").click();
  await toTrip(page);
  const cardAt10 = page.locator("[data-log-id]").filter({ hasText: "10:00" });
  await expect(cardAt10).toContainText("Grandma's teahouse");

  await answerPoi(page, [{ name: "Ximen Station", tag: "railway=station", distanceMeters: 5, providerId: "osm:N1001" }]);
  await importFiles(page, fixturePaths(["visit-a-second.jpg"]));
  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).not.toContainText("Named");
  await summary.getByRole("button", { name: "Close" }).click();
  await expect(cardAt10).toContainText("Grandma's teahouse");
  await expect(cardAt10.locator(".photo-count")).toHaveText("2 photos");
  expect((await savedTrip(page)).tripJson.places.map((p) => p.name)).toEqual(["Grandma's teahouse"]);
  await expect(todoButton(page)).toHaveCount(0);
});

// ---- The demo

// "None of it is offered in the read-only view or the demo"; "Naming places with an assistant":
// "not being offered in the read-only view or the demo, are as for finding points". The demo trip
// (tests/demo-trip.ts) is to have a place with no name and photos at it, so the group shows.
test("the demo shows its places to name for reading, with nothing to do about them", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);
  await expect(page.getByRole("heading", { name: /^Name places · \d+$/ })).toBeVisible();
  await expect(placeRows(page).first()).toBeVisible();
  await expect(assistantButton(page)).toHaveCount(0);
  await expect(namePlaces(page).getByRole("button", { name: "Look up again", exact: true })).toHaveCount(0);
  await expect(namePlaces(page).getByRole("button", { name: "Type a name", exact: true })).toHaveCount(0);
  await expect(candidateButtons(namePlaces(page))).toHaveCount(0);
});
