import { expect, test } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { openEditTrip } from "./edit-helpers";
import { copyName, count, createTrip, createTripAndImport, expectCardMeta, expectedLogs, fixture, fixtureBytes, fixturePaths, imported, importFiles, logCard, logOf, spots, storedTripIds } from "./import-helpers";
import { summary, tripTodo, logs, unnamed, group, todoList } from "./import-shared";
import { tripDates } from "./trip-header-helpers";

// Importing the fixture set (tests/fixtures/photos/manifest.json) through the file picker, as a
// user would: spec/features/photo-import.md, "After import", "When something fails", "Duplicates".
// The trip's home zone is the device's, Asia/Taipei, the zone of the fixtures.
test.use({ timezoneId: "Asia/Taipei" });
const placedOnly = imported.filter((f) => f.outcome === "placed");
/** Paths to select for the named fixtures only. */
const pathsOf = (...files: string[]) => fixturePaths().filter((p) => files.some((f) => p.endsWith(`/${f}`)));
/** Paths of the fixtures placed from their own coordinates. */
const placedPaths = () => pathsOf(...placedOnly.map((f) => f.file));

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

// "After import": a new place with no name shows its coordinates; an estimated log is at its neighbours' place.
test("shows the unnamed places photos were put at by their coordinates", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(logCard(page, logOf("gps-and-zone.jpg"))).toContainText(unnamed(spots.A));
  await expect(logCard(page, logOf("large.jpg"))).toContainText(unnamed(spots.B));
  await expect(page.locator("[data-log-id]").filter({ hasText: unnamed(spots.A) })).toHaveCount(1);
  await expect(page.locator("[data-log-id]").filter({ hasText: unnamed(spots.B) })).toHaveCount(1);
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

// Counts read as English, and a trip of one day names that day once.
test("says 1 photo, not 1 photos, and a one-day trip's date once", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  // At phone size, the header gives the date without its weekday.
  await expect(tripDates(page)).toHaveText(/^1 Oct · \d+ logs$/, { useInnerText: true });
  await expect(logCard(page, logOf("gps-zeroed.jpg")).locator(".photo-count")).toHaveText("1 photo");
  await expect(page.getByText(/\b1 photos\b/)).toHaveCount(0);
});
