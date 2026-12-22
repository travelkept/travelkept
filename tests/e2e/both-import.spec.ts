import { expect, test, type Locator, type Page } from "@playwright/test";
import { selectLog, shownImage } from "./card-helpers";
import { isPhone } from "./map-helpers";
import { openEditTrip } from "./edit-helpers";
import { chooseImport, copyName, count, createTrip, emptyImport, createTripAndImport, expectCardMeta, expectedLogs, fixture, fixtureBytes, fixturePaths, imported, importFiles, logCard, logOf, spots, storedTripIds, tripName } from "./import-helpers";

// Importing the fixture set (tests/fixtures/photos/manifest.json) through the file picker, as a
// user would: spec/features/photo-import.md, "After import", "When something fails", "Duplicates".
// The trip's home zone is the device's, Asia/Taipei, the zone of the fixtures.
test.use({ timezoneId: "Asia/Taipei" });

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
// "After import": counts of things to do count photos, not logs.
const onList = imported.filter((f) => (f.todo ?? []).length > 0);
// The to-do count holds estimated photos still marked, and those at a place with no name, on the
// trip page and in the summary alike (spec/features/photo-import.md, "Dealing with the to-do
// list"). The fake points of interest find nothing, so every place the import made is unnamed and
// every imported photo is on the list, whether it is at a place or waits for one.
const tripTodo = onList.length + count("estimated") + count("placed");
/** A log at an unnamed place carries the "to do" mark with the ones the import marked ("Name places"). */
const marked = (log: { todo: string[]; files: { outcome: string }[] }) => log.todo.length > 0 || log.files.some((f) => f.outcome !== "to-place");
const logs = expectedLogs();
const placedOnly = imported.filter((f) => f.outcome === "placed");
const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;
/** Paths to select for the named fixtures only. */
const pathsOf = (...files: string[]) => fixturePaths().filter((p) => files.some((f) => p.endsWith(`/${f}`)));
/** Paths of the fixtures placed from their own coordinates. */
const placedPaths = () => pathsOf(...placedOnly.map((f) => f.file));

/** The block a to-do group heading belongs to: its nearest ancestor holding list items. */
const group = (todo: Locator, heading: string) =>
  todo.getByRole("heading", { name: heading, exact: true }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem");

/** The to-do list: the block under the "To do" heading that holds its "Back to the trip" button. */
const todoList = (page: Page) =>
  page.getByRole("heading", { name: "To do", exact: true }).locator("xpath=ancestor::*[.//button[@aria-label='Back to the trip' or normalize-space()='Back to the trip']][1]");

test("says what the import did, in a summary that opens by itself", async ({ page }) => {
  const progress = await createTripAndImport(page);

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName(`${String(imported.length)} photos imported`);
  await expect(dialog).toContainText(`${String(count("placed"))} on the map`);
  await expect(dialog).toContainText(`${String(count("estimated"))} estimated`);
  await expect(dialog).toContainText(`${String(count("to-place"))} not placed`);
  // One duplicate in the fixture set: singular wording.
  await expect(dialog).toContainText("1 was already in this trip");
  await expect(dialog).toContainText("Placed where the adjacent photos were");
  // The explanation must hold for every reason a photo is left: not only "no location".
  await expect(dialog).toContainText("Please check the to-do list for more details");
  await expect(dialog).not.toContainText("nothing nearby in time");
  await expect(dialog.getByRole("button", { name: `Open to-do list (${String(tripTodo)})` })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
  // Progress counts every file selected.
  expect(progress.length).toBeGreaterThan(0);
  expect(progress.every((p) => p.endsWith(` of ${String(fixturePaths().length)}`))).toBe(true);
  await page.screenshot({ path: test.info().outputPath("summary.png"), animations: "disabled" });

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});

// "Platform limits": stripped coordinates are told apart from missing ones, with what to do.
test("says when the phone removed photo locations, suggesting a computer", async ({ page }) => {
  await createTripAndImport(page);

  const note = summary(page).getByText(/^Location was removed from/);
  await expect(note).toBeVisible();
  await expect(note).toContainText(/computer|desktop/);
});

test("says nothing about removed locations when no photo had its location removed", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, placedPaths());

  await expect(summary(page)).toContainText(`${String(placedPaths().length)} on the map`);
  await expect(summary(page)).not.toContainText("Location was removed");
});

// "When something fails": a photo that cannot be read does not stop the import and is named.
test("names the photos it could not import and why, importing the rest", async ({ page }) => {
  await createTripAndImport(page);

  const dialog = summary(page);
  await expect(dialog).toContainText("Not imported:");
  // A TIFF is told by its signature, and named as such.
  await expect(dialog.getByRole("listitem").filter({ hasText: "unsupported.tiff" })).toContainText("TIFF, a format not supported yet");
  // A damaged JPEG, and a HEIC neither the browser nor the app's decoder can read, could not be read.
  for (const damaged of ["damaged.jpg", "damaged.heic"]) {
    const item = dialog.getByRole("listitem").filter({ hasText: damaged });
    await expect(item, damaged).toContainText("could not be read");
    await expect(item, damaged).not.toContainText("not supported");
  }
  await expect(dialog.getByText("format not supported yet")).toHaveCount(count("unsupported"));
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("[data-log-id]")).toHaveCount(logs.length);
});

// implementation-guidelines.md, "Errors": the full error is one click away.
test("shows why a damaged photo could not be read when asked", async ({ page }) => {
  await createTripAndImport(page);

  const dialog = summary(page);
  // One for each photo that could not be read: the damaged JPEG and the damaged HEIC.
  await expect(dialog.getByRole("button", { name: "View details" })).toHaveCount(count("unreadable"));
  const row = dialog.getByRole("listitem").filter({ hasText: "damaged.jpg" });
  await row.getByRole("button", { name: "View details" }).click();
  await expect(row.getByRole("button", { name: "Copy error" })).toBeVisible();
  // The error itself, as the browser raised it ("SomethingError: what went wrong"), is on screen.
  const details = dialog.getByText(/Couldn't read damaged\.jpg/).filter({ hasText: /\b\w*(Error|Exception)\b/ });
  await expect(details).toBeVisible();
  await expect(details).toContainText(/\b\w*(Error|Exception)\b:? \S/);
});

// "When something fails": saving that fails stops the import and shows the error; trip.json is
// written last, so the trip as saved is unchanged.
test("shows the error when saving the import fails, and keeps the trip as it was", async ({ page }) => {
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
  await createTrip(page);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));

  await chooseImport(page, fixturePaths());

  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Couldn't save the imported photos", { timeout: 30_000 });
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await page.screenshot({ path: test.info().outputPath("save-error.png"), animations: "disabled" });
  await expect(summary(page)).toHaveCount(0);

  // After a reload (which writes normally again) the trip has none of the photos.
  await page.reload();
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  await expect(emptyImport(page)).toBeVisible();
  await expect(page.locator("[data-log-id]")).toHaveCount(0);
});

test("fixtures that should fail really cannot be decoded by this browser", async ({ page }) => {
  await page.goto("/");
  const decodes = (file: string) =>
    page.evaluate(async (bytes) => {
      try {
        (await createImageBitmap(new Blob([new Uint8Array(bytes)]))).close();
        return true;
      } catch {
        return false;
      }
    }, [...fixtureBytes(file)]);

  expect(await decodes("unsupported.tiff")).toBe(false);
  // Chromium cannot open a HEIC, so importing one in these tests is the app's own decoder's work.
  expect(await decodes("iphone.heic")).toBe(false);
  expect(await decodes("damaged.heic")).toBe(false);
  expect(await decodes("damaged.jpg")).toBe(false);
  expect(await decodes("gps-and-zone.jpg")).toBe(true);
});

// "After import", "Marks in the timeline"; timeline.md, "Reviewing imported logs".
test("marks logs holding estimated photos with how many, and logs on the to-do list, and only those", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(page.locator("[data-log-id]")).toHaveCount(logs.length);
  for (const log of logs) {
    const c = logCard(page, log);
    await expect(c).toHaveCount(1);
    if (log.estimated > 0) await expect(c).toContainText(`${String(log.estimated)} of ${String(log.files.length)} estimated`);
    else await expect(c).not.toContainText(/estimated/i);
    if (marked(log)) await expect(c).toContainText("To do");
    else await expect(c).not.toContainText("To do");
  }
  await page.screenshot({ path: test.info().outputPath("marks.png"), animations: "disabled" });
  await logCard(page, logOf("no-gps-moved.jpg")).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("marks-todo.png"), animations: "disabled" });
});

// "Later imports fill in": an import that places photos an earlier import left on the to-do list
// says so, and moves them into their visit's log; the log they were left in goes.
test("moves photos an earlier import left unplaced into the log they are estimated into, and says how many", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, pathsOf("no-gps.jpg"));
  await expect(summary(page)).toContainText("1 not placed");
  await expect(summary(page)).not.toContainText("placed by estimate");
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(page.locator("[data-log-id]")).toHaveCount(1);
  await expect(page.locator("[data-log-id]")).toContainText("To do");

  // Its neighbours, at one place 40 minutes apart: two visits on one day with nothing elsewhere
  // between, so one log, and it is estimated into it.
  await importFiles(page, pathsOf("gps-and-zone.jpg", "gps-no-zone.jpg"));
  await expect(summary(page)).toHaveAccessibleName("2 photos imported");
  await expect(summary(page)).toContainText("1 earlier photo placed by estimate");
  await expect(summary(page)).not.toContainText("1 earlier photos");
  await summary(page).getByRole("button", { name: "Close" }).click();

  const cards = page.locator("[data-log-id]");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("10:00 – 10:40");
  await expect(cards.locator(".photo-count")).toHaveText("3 photos");
  await expect(cards).toContainText("1 of 3 estimated");
  await expect(cards).toContainText(unnamed(spots.A));
  // The log is at spot A, which has no name, so it is marked and its photos are to do: the
  // estimated photo, waiting to be confirmed, and its two neighbours.
  await expect(cards.filter({ hasText: "To do" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "To do · 3" })).toBeVisible();

  // The emptied to-do log stays gone once saved.
  await page.reload();
  await expect(page.locator("[data-log-id]")).toHaveCount(1);
  await expect(page.locator("[data-log-id]")).toContainText("1 of 3 estimated");
});

// "Marks in the timeline": map pins carry no estimate mark, even the pin of a log holding an
// estimated photo (spot A).
test("draws every pin solid, also while a log holding an estimated photo is current", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const currentPin = page.locator('button[aria-current="location"]');

  // Every log in turn, so whichever holds the estimated photo is current at some point.
  const all = page.locator("[data-log-id]");
  for (let i = 0; i < (await all.count()); i++) {
    await selectLog(all.nth(i));
    if (isPhone()) await expect(page.getByRole("dialog")).toBeVisible();
    else await expect(all.nth(i)).toHaveAttribute("aria-current", "true");
    if ((await currentPin.count()) > 0) await expect(currentPin).toHaveCSS("border-top-style", "solid");
    if (isPhone()) await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  await selectLog(logCard(page, logOf("no-gps.jpg")));
  await expect(currentPin).toHaveAccessibleName(unnamed(spots.A));
  await expect(currentPin).toHaveCSS("border-top-style", "solid");
  // The map pans to the current place; wait for the pins to settle inside it before the shot.
  await expect.poll(async () => {
    const [pin, map] = [await currentPin.boundingBox(), await page.locator(".map").boundingBox()];
    return !!pin && !!map && pin.x >= map.x && pin.x + pin.width <= map.x + map.width;
  }).toBe(true);
  await page.screenshot({ path: test.info().outputPath("estimated-pin.png"), animations: "disabled" });
});

// "After import": a new place with no name shows its coordinates; an estimated log is at its neighbours' place.
test("shows the unnamed places photos were put at by their coordinates", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(logCard(page, logOf("gps-and-zone.jpg"))).toContainText(unnamed(spots.A));
  await expect(logCard(page, logOf("large.jpg"))).toContainText(unnamed(spots.B));
  await expect(page.locator("[data-log-id]").filter({ hasText: unnamed(spots.A) })).toHaveCount(1);
  await expect(page.locator("[data-log-id]").filter({ hasText: unnamed(spots.B) })).toHaveCount(1);
});

test("lists what needs a look, one row per log, grouped by reason, in time order, with the reason in words", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: `Open to-do list (${String(tripTodo)})` }).click();

  const todo = todoList(page);
  await expect(todo).toBeVisible();
  // Logs on the list, by time: the 15:00 burst of two photos with no location, 20:00 stripped,
  // 20:03 no metadata. Headings count photos; rows are logs, each with all its photos.
  const noPlace = group(todo, "No place · 4");
  await expect(noPlace).toHaveCount(3);
  await expect(noPlace.nth(0)).toContainText("15:00");
  await expect(noPlace.nth(0)).toContainText("No location");
  expect(await photosShown(noPlace.nth(0))).toBe(2);
  await expect(noPlace.nth(1)).toContainText("20:00");
  await expect(noPlace.nth(1)).toContainText("Location removed by the phone");
  expect(await photosShown(noPlace.nth(1))).toBe(1);
  await expect(noPlace.nth(2)).toContainText("20:03");
  await expect(noPlace.nth(2)).toContainText("No location");
  const timeWrong = group(todo, "Time may be wrong · 1");
  await expect(timeWrong).toHaveCount(1);
  await expect(timeWrong.nth(0)).toContainText("20:03");
  await expect(timeWrong.nth(0)).toContainText("No time in the photo, so the time the file was saved is used");
  // Each group gives only its own reason, though 20:03 is in both.
  await expect(noPlace.nth(2)).not.toContainText("No time in the photo");
  await expect(timeWrong.nth(0)).not.toContainText("No location");
  for (const row of [...(await noPlace.all()), ...(await timeWrong.all())]) {
    await expect(row).toContainText("Day 1 · Thu 1 Oct");
    // The photos are shown large enough to recognise: one square of up to four tiles, not badges.
    expect((await row.locator(".todo-photos").boundingBox())?.width).toBeGreaterThanOrEqual(64);
  }
  await page.screenshot({ path: test.info().outputPath("todo-list.png"), animations: "disabled" });

  // On a desktop the list sits beside the map.
  if (test.info().project.name === "desktop") {
    const listBox = await todo.boundingBox();
    const mapBox = await page.getByLabel("Map", { exact: true }).boundingBox();
    if (!listBox || !mapBox) throw new Error("to-do list or map is not on screen");
    expect(listBox.x + listBox.width).toBeLessThanOrEqual(mapBox.x + 1);
  }

  await todo.getByRole("button", { name: "Back to the trip" }).click();
  await expect(page.getByRole("heading", { name: "To do", exact: true })).toHaveCount(0);
});

test("opens the to-do list from the trip page at any time", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: `To do · ${String(tripTodo)}` }).click();
  await expect(todoList(page)).toBeVisible();
  await expect(group(todoList(page), "No place · 4")).toHaveCount(3);
});

// "After import": counts of things to do count photos whether or not their copies have loaded.
// One copy of the two-photo burst is gone from storage; its photo is still in the trip.
test("counts a photo on the to-do list whose copy could not be loaded", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const [tripId] = await storedTripIds(page);
  if (tripId === undefined) throw new Error("no trip saved");
  await page.evaluate(
    async ({ tripId, name }) => {
      const photos = await (await (await navigator.storage.getDirectory()).getDirectoryHandle(tripId)).getDirectoryHandle("photos");
      await photos.removeEntry(name);
    },
    { tripId, name: copyName(fixture("no-gps-burst.jpg")) },
  );
  await page.reload();

  await page.getByRole("button", { name: `To do · ${String(tripTodo)}` }).click();
  await expect(group(todoList(page), "No place · 4")).toHaveCount(3);
});

// A card's photo count and time range come from the log's photo records too: losing the copy of
// visit A's last photo leaves it 5 photos running to that photo's time, still with a cover.
test("keeps a card's photo count and times when a copy could not be loaded", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const [tripId] = await storedTripIds(page);
  if (tripId === undefined) throw new Error("no trip saved");
  await page.evaluate(
    async ({ tripId, name }) => {
      const photos = await (await (await navigator.storage.getDirectory()).getDirectoryHandle(tripId)).getDirectoryHandle("photos");
      await photos.removeEntry(name);
    },
    { tripId, name: copyName(fixture("gps-no-zone.jpg")) },
  );
  await page.reload();

  const visitA = logCard(page, logOf("gps-no-zone.jpg"));
  await expectCardMeta(visitA, logOf("gps-no-zone.jpg"));
  await expect(visitA).toContainText("1 of 5 estimated");
  await expect.poll(() => shownImage(visitA)).toMatch(/^blob:/);
});

test("keeps the imported logs, places and marks after a reload", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  await page.reload();

  await expect(page.locator("[data-log-id]")).toHaveCount(logs.length);
  const visitA = logCard(page, logOf("no-gps.jpg"));
  await expectCardMeta(visitA, logOf("no-gps.jpg"));
  await expect(visitA).toContainText("1 of 5 estimated");
  await expect(visitA).toContainText(unnamed(spots.A));
  await expectCardMeta(logCard(page, logOf("no-gps-burst.jpg")), logOf("no-gps-burst.jpg"));
  await expect(logCard(page, logOf("gps-zeroed.jpg"))).toContainText("To do");
  await expect.poll(() => shownImage(visitA)).toMatch(/^blob:/);
  await expect(page.getByRole("button", { name: `To do · ${String(tripTodo)}` })).toBeVisible();
});

// "Duplicates": importing the same photos twice creates one log, not two.
test("adds nothing when the same photos are imported again, and says they were already there", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await importFiles(page, fixturePaths());

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName("0 photos imported");
  await expect(dialog).toContainText(`${String(imported.length + count("duplicate"))} were already in this trip`);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("[data-log-id]")).toHaveCount(logs.length);
});

// "It closes, or, when this import left something on it, opens the to-do list": to-dos an earlier
// import left are reached from the trip page, not offered by a summary that added none.
test("offers no to-do list after an import that added nothing to it, though the trip has some", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /^To do · / })).toBeVisible();

  await importFiles(page, fixturePaths(["notes.txt"]));
  await expect(summary(page)).toContainText("1 file skipped: not a photo");
  await expect(summary(page)).not.toContainText("Open to-do list");
});

test("offers no to-do list when nothing needs a look", async ({ page }) => {
  // A place with a name needs no look: every spot the photos were taken at has one already, so the
  // import makes no new place.
  const names = [...new Set(placedOnly.flatMap((f) => f.spot ?? []))];
  const places = names.map((spot) => ({ id: `spot-${spot}`, ...spots[spot], name: `Spot ${spot}`, source: "search" }));
  await openEditTrip(page, { schemaVersion: 1, trip: { id: "named-spots", name: "Named spots", homeZone: "Asia/Taipei" }, places, logs: [], photos: [] });
  await importFiles(page, placedPaths());

  await expect(summary(page)).not.toContainText("Open to-do list");
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(page.locator("[data-log-id]")).toHaveCount(expectedLogs(placedOnly).length);
  await expect(page.getByRole("button", { name: /^To do · / })).toHaveCount(0);
});

/** How many photos `row` shows. */
function photosShown(row: Locator): Promise<number> {
  return row.evaluate(
    (el) =>
      [el, ...el.querySelectorAll("*")].filter(
        (e) => (e instanceof HTMLImageElement && e.src.startsWith("blob:")) || getComputedStyle(e).backgroundImage.includes("blob:"),
      ).length,
  );
}

// Counts read as English, and a trip of one day names that day once.
test("says 1 photo, not 1 photos, and a one-day trip's date once", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(page.locator(".trip-bar span")).toHaveText(/^Thu 1 Oct · \d+ logs$/);
  await expect(logCard(page, logOf("gps-zeroed.jpg")).locator(".photo-count")).toHaveText("1 photo");
  await expect(page.getByText(/\b1 photos\b/)).toHaveCount(0);
});

// Guards the marks against another rule sharing their class name, as the to-do list's once did.
test("draws the To do mark as the same small badge as the Estimated one", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  const todo = page.getByText("To do", { exact: true }).first();
  const estimated = page.getByText("1 of 5 estimated", { exact: true }).first();
  await expect(todo).toHaveCSS("padding", "3px 8px");
  const height = async (l: Locator) => (await l.boundingBox())?.height;
  expect(await height(todo)).toBe(await height(estimated));
});

// Nothing the trip page floats over the map or a card may hide what it covers.
test("keeps pins clear of the map's buttons and marks clear of card titles", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const overlap = (a: { x: number; y: number; width: number; height: number } | null, b: typeof a) =>
    !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  // A button that is not on screen (the phone's + while a sheet is open) covers nothing.
  const buttons = [page.getByRole("button", { name: /^To do · / }), page.getByRole("button", { name: "Add to this trip" })];
  const boxOf = async (l: Locator) => ((await l.count()) === 0 ? null : l.boundingBox());
  for (const pin of await page.locator(".map .pin").all()) {
    for (const button of buttons) expect(overlap(await pin.boundingBox(), await boxOf(button))).toBe(false);
  }
  // The map's attribution must stay readable: no floating button covers it.
  const attribution = page.locator(".maplibregl-ctrl-attrib");
  for (const button of buttons) expect(overlap(await attribution.boundingBox(), await boxOf(button))).toBe(false);

  // With a log open on a phone, or current on a desktop, pins stay inside the map and clear of its buttons.
  await selectLog(logCard(page, logOf("no-gps.jpg")));
  const map = page.locator(".map");
  await expect.poll(async () => {
    const box = await map.boundingBox();
    for (const pin of await page.locator(".map .pin").all()) {
      const p = await pin.boundingBox();
      if (!box || !p || p.x < box.x || p.x + p.width > box.x + box.width) return false;
      for (const button of buttons) if (overlap(p, await boxOf(button))) return false;
    }
    return true;
  }).toBe(true);
  for (const c of await page.locator("[data-log-id]").all()) {
    const mark = c.locator(".mark");
    if ((await mark.count()) === 0) continue;
    expect(overlap(await mark.first().boundingBox(), await c.locator(".card-title").boundingBox())).toBe(false);
  }
});
