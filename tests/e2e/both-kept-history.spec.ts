import { expect, test, type Page } from "@playwright/test";
import { estimatedPlace, noPlace, openTodo, shot, utc } from "./edit-helpers";
import { fixturePaths, importFiles, savedTrip, tripName } from "./import-helpers";
import { pin } from "./map-helpers";
import { binLink } from "./recently-deleted-shared";
import { spotE, farPoint, unnamed, track, keptLine, importSummary, historyDialog, importHistoryItem, keptItem, anyKeptItem, button, card, openTripMenu, closeTripMenu, importTrack, photoTrip, keptTrip, importBurst, keptFiles, openKeptDialog, refuseRemoves } from "./kept-history-shared";

// The part of an imported location history kept on this device for the trip, and later photo
// imports placing from it: spec/features/location-history.md, "What is kept" (shown in the trip
// menu, its dialog, Forget it, waiting while work runs, a kept part that cannot be read, not in
// the demo, deleting the trip) and "The result" (the kept line and Forget it);
// spec/features/photo-import.md, "After import" (the summary's row); spec/features/trips.md,
// "Deleting a trip" (the confirm's words); spec/trip-format.md, "Where the folders live" (beside
// the trips' folders, never in an export). The rules with many cases are in
// src/domain/kept-history.test.ts, src/storage/kept-history.test.ts and tests/run-kept-history.test.ts.
//
// The trip is four fixture photos with coordinates, imported on Thursday 1 October 2026 in
// Taipei: spot A at 10:00 and 10:10, spot B at 16:00 and 16:10. The GPX track, written here with
// made-up points, passes spot E around 15:00. The burst without coordinates at 15:00 and 15:04
// (no-gps-moved.jpg, no-gps-burst.jpg) is imported afterwards, so only the kept part can place it.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the history import's result, the dialog "Location history", says "Location history kept on
//   this device for 1 Oct" with a button "Forget it", which then reads "Location history forgotten.";
// - the trip menu ("Trip menu") has, after "Import location history…", an item "Location history:
//   1 Oct…" opening a dialog "Location history" with the words of "What is kept" and the buttons
//   "Forget it" and "Keep it"; "Location history: can't be read…" when it cannot be read, whose
//   dialog says "Couldn't read the location history kept on this device" with "View details",
//   "Forget it" and "Close";
// - a photo import's summary has "2 placed from location history" with "Placed where your history
//   says you were";
// - the Delete now confirm in Recently deleted says "The location history kept for it goes too."
//   when one is kept; the Delete trip confirm, from the trip menu or the trip's row menu on the
//   list ("Menu for <trip>"), does not, as the trip only moves to Recently deleted;
// - the history import's result says "Couldn't keep the location history on this device" with
//   "View details" when keeping failed, and "Couldn't read the location history kept on this
//   device" with "View details" and "Forget it" when the kept part cannot be read.
test.use({ timezoneId: "Asia/Taipei" });
const dialogWords =
  "Location history kept on this device for 1 Oct. Photos you import into this trip later are placed from it. It stays on this device: it is not in the trip's file, not synced to Drive and not shared.";
const unreadableItem = (page: Page) => page.getByRole("button", { name: /^Location history: can't be read(…|\.\.\.)$/ });

/** Writes `text` as the trip's kept history, straight into the browser's storage. */
function writeKept(page: Page, id: string, text: string): Promise<void> {
  return page.evaluate(async ([id, text]) => {
    const top = await navigator.storage.getDirectory();
    const dir = await top.getDirectoryHandle(".history", { create: true });
    const writable = await (await dir.getFileHandle(`${id}.json`, { create: true })).createWritable();
    await writable.write(text);
    await writable.close();
  }, [id, text] as const);
}

// ---- The result of a history import ----

// "The result": "'Location history kept on this device for 12–19 Dec' with 'Forget it', when a part
// is kept for the trip ... whatever else the sheet says; after 'Forget it', 'Location history forgotten.'"
test("says the history is kept on this device for the trip's days, even when no photo was waiting, and Forget it forgets it", async ({ page }) => {
  await photoTrip(page);
  const { tripJson } = await savedTrip(page);

  const result = await importTrack(page);

  await expect(result).toContainText("No photo in this trip is waiting for a place.");
  await expect(result).toContainText(keptLine);
  await expect(button(result, "Forget it")).toBeVisible();
  await shot(page, "kept-history-result.png");
  // Kept beside the trips' folders, only the part within the trip's days.
  const files = await keptFiles(page);
  expect(Object.keys(files)).toEqual([`${tripJson.trip.id}.json`]);
  expect(files[`${tripJson.trip.id}.json`]).toContain(String(spotE.lat));
  expect(files[`${tripJson.trip.id}.json`]).not.toContain(String(farPoint.lng));
  // Never in trip.json.
  expect(JSON.stringify((await savedTrip(page)).tripJson)).not.toContain(String(spotE.lng));

  await button(result, "Forget it").click();

  await expect(result).toContainText("Location history forgotten.");
  await expect(result).not.toContainText(keptLine);
  await expect(button(result, "Forget it")).toHaveCount(0);
  await shot(page, "kept-history-forgotten.png");
  expect(await keptFiles(page)).toEqual({});
  // The trip is unchanged.
  expect((await savedTrip(page)).tripJson).toEqual(tripJson);
  await button(result, "Close").click();
  await openTripMenu(page);
  await expect(importHistoryItem(page)).toBeVisible();
  await expect(anyKeptItem(page)).toHaveCount(0);
});

// "The result": "when the kept part cannot be read, its error with 'Forget it'".
test("says on the result when the kept history cannot be read, and Forget it there removes it", async ({ page }) => {
  await photoTrip(page);
  const id = (await savedTrip(page)).tripJson.trip.id;
  await writeKept(page, id, "{ half a file");
  await page.reload();
  await expect(card(page, "10:00").first()).toBeVisible();

  const result = await importTrack(page);

  await expect(result).toContainText("Couldn't read the location history kept on this device");
  await expect(result).not.toContainText(keptLine);
  await expect(button(result, "View details")).toBeVisible();
  await expect(button(result, "Forget it")).toBeVisible();
  await shot(page, "kept-history-result-unreadable.png");
  // Left as it was: the import placed from its file but did not overwrite it.
  expect(await keptFiles(page)).toEqual({ [`${id}.json`]: "{ half a file" });

  await button(result, "Forget it").click();

  await expect(result).not.toContainText("Couldn't read the location history kept on this device");
  await expect(button(result, "Forget it")).toHaveCount(0);
  expect(await keptFiles(page)).toEqual({});
  await button(result, "Close").click();
  await openTripMenu(page);
  await expect(anyKeptItem(page)).toHaveCount(0);
});

// "The result": "when keeping failed, 'Couldn't keep the location history on this device' with the
// full error a click away, beside the line of what was kept before, if anything".
test("says on the result when the history could not be kept, with the error a click away, and no kept line when none was kept before", async ({ page }) => {
  await refuseKeeps(page);
  await photoTrip(page);
  await page.evaluate(() => Object.assign(window, { failKeeps: true }));

  const result = await importTrack(page);

  await expect(result).toContainText("Couldn't keep the location history on this device");
  await expect(result).not.toContainText("kept on this device for");
  await expect(button(result, "Forget it")).toHaveCount(0);
  await shot(page, "kept-history-keep-failed.png");
  await result.getByRole("button", { name: "View details" }).click();
  await expect(page.getByText(/disk is full \(test\)/).last()).toBeVisible();
  expect(await keptFiles(page)).toEqual({});
});

test("says on the result when the history could not be kept, beside the line of what was kept before", async ({ page }) => {
  await refuseKeeps(page);
  await keptTrip(page);
  const before = await keptFiles(page);
  await page.evaluate(() => Object.assign(window, { failKeeps: true }));
  // Another track of the same day, through a spot the first did not cover, so there is more to keep.
  const more = { lat: 25.07, lng: 121.55 };
  const second = track
    .replaceAll(String(spotE.lat), String(more.lat))
    .replaceAll(String(spotE.lng), String(more.lng))
    .replace(utc("14:50"), utc("12:50"))
    .replace(utc("15:10"), utc("13:10"));

  const result = await importTrack(page, second);

  await expect(result).toContainText("Couldn't keep the location history on this device");
  await expect(button(result, "View details")).toBeVisible();
  await expect(result).toContainText(keptLine);
  await expect(button(result, "Forget it")).toBeVisible();
  await shot(page, "kept-history-keep-failed-earlier.png");
  expect(await keptFiles(page)).toEqual(before);
});

// ---- A later photo import ----

// "Later photo imports place from it ... with the same marks"; photo-import.md, "After import":
// "N placed from location history" ("Placed where your history says you were"), not counted among
// those left to place.
test("places photos imported later from the kept history, saying so in the summary and marking them estimated", async ({ page }) => {
  await keptTrip(page);

  const summary = await importBurst(page);

  await expect(summary).toContainText("2 placed from location history");
  await expect(summary).toContainText("Placed where your history says you were");
  await expect(summary).not.toContainText("not placed");
  await shot(page, "kept-history-import-summary.png");
  await button(summary, "Close").click();
  await expect(summary).toHaveCount(0);

  const burst = card(page, "15:00 – 15:04");
  await expect(burst).toHaveCount(1);
  await expect(burst).toContainText("2 of 2 estimated");
  await expect(burst).toContainText(unnamed(spotE));
  const photos = (await savedTrip(page)).tripJson.photos.filter((p) => p.time.instant === utc("15:00") || p.time.instant === utc("15:04"));
  expect(photos.map((p) => p.estimated)).toEqual(["history", "history"]);

  await openTodo(page);
  const row = estimatedPlace(page).getByRole("listitem").filter({ hasText: "from your location history" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(/2 of 2 photos placed at .+ from your location history\./);
  await expect(noPlace(page)).toHaveCount(0);
  await row.scrollIntoViewIfNeeded();
  await shot(page, "kept-history-todo.png");
});

// photo-import.md, "After import": "earlier photos placed from it ('N earlier photos placed from
// location history')"; "The map shows the import": "and of the logs that gained photos an earlier
// import had left to place".
test("places earlier photos from the kept history at a later import, saying so and framing them", async ({ page }) => {
  await keptTrip(page);
  const id = (await savedTrip(page)).tripJson.trip.id;
  const good = (await keptFiles(page))[`${id}.json`] ?? "";
  // The burst is imported while the kept part cannot be read, so it is left without a place.
  await writeKept(page, id, "{ half a file");
  await page.reload();
  await expect(card(page, "10:00").first()).toBeVisible();
  const first = await importBurst(page);
  await expect(first).toContainText("2 not placed");
  await button(first, "Close").click();
  await writeKept(page, id, good);
  await page.reload();
  await expect(card(page, "10:00").first()).toBeVisible();

  // Kaohsiung, the next day and 300 km away: the frame keeps to the first day, the burst's.
  await importFiles(page, fixturePaths(["kaohsiung-day-2.jpg"]));
  const summary = importSummary(page);

  await expect(summary).toContainText("2 earlier photos placed from location history");
  await shot(page, "kept-history-earlier-photos.png");
  await expect(pin(page, unnamed(spotE))).toHaveAttribute("aria-current", "location");
  await button(summary, "Close").click();
  await expect(card(page, "15:00 – 15:04")).toContainText("2 of 2 estimated");
});

// ---- The trip menu ----

// "Shown in the trip menu, after 'Import location history…', as 'Location history: 12–19 Dec…'. It
// opens a dialog titled 'Location history' saying ..., with 'Forget it' and 'Keep it'."
test("shows the kept history in the trip menu, explains it, keeps it with Keep it and forgets it with Forget it", async ({ page }) => {
  await keptTrip(page);

  await openTripMenu(page);
  await expect(keptItem(page)).toBeVisible();
  const items = await page.getByRole("button").evaluateAll((els) => els.map((el) => el.textContent.trim()));
  const importAt = items.findIndex((t) => /^Import location history/.test(t));
  expect(items[importAt + 1], "right after Import location history").toMatch(/^Location history: 1 Oct/);
  await shot(page, "kept-history-menu.png");
  await keptItem(page).click();

  const dialog = historyDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(dialogWords);
  await expect(button(dialog, "Forget it")).toBeVisible();
  await expect(button(dialog, "Keep it")).toBeVisible();
  await shot(page, "kept-history-dialog.png");

  await button(dialog, "Keep it").click();
  await expect(dialog).toHaveCount(0);
  expect(Object.keys(await keptFiles(page))).toHaveLength(1);

  const again = await openKeptDialog(page);
  await button(again, "Forget it").click();
  await expect(again).toHaveCount(0);
  expect(await keptFiles(page)).toEqual({});
  await closeTripMenu(page);
  await openTripMenu(page);
  await expect(importHistoryItem(page)).toBeVisible();
  await expect(anyKeptItem(page)).toHaveCount(0);
  await closeTripMenu(page);

  // Forgotten, it places nothing more: the burst is left without a place.
  const summary = await importBurst(page);
  await expect(summary).toContainText("2 not placed");
  await expect(summary).not.toContainText("placed from location history");
});

/** Makes the browser's storage refuse to create files in `.history` once `window.failKeeps` is set, as a full disk would. */
async function refuseKeeps(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const proto = FileSystemDirectoryHandle.prototype as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const original = proto.getFileHandle;
    if (typeof original !== "function") return;
    proto.getFileHandle = function (this: FileSystemDirectoryHandle, ...args: unknown[]) {
      const create = (args[1] as { create?: boolean } | undefined)?.create === true;
      if (create && this.name === ".history" && (window as unknown as { failKeeps?: boolean }).failKeeps) {
        return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      }
      return original.apply(this, args);
    };
  });
}

// "A forget that fails says so, with the full error a click away, and the part stays kept."
test("says when forgetting fails, with the error a click away, and keeps it", async ({ page }) => {
  await refuseRemoves(page);
  await keptTrip(page);
  await page.evaluate(() => Object.assign(window, { failRemoves: true }));

  const dialog = await openKeptDialog(page);
  await button(dialog, "Forget it").click();

  const details = page.getByRole("button", { name: "View details" });
  await expect(details).toBeVisible();
  await details.click();
  await expect(page.getByText(/could not be removed \(test\)/)).toBeVisible();
  await shot(page, "kept-history-forget-failed.png");
  expect(Object.keys(await keptFiles(page))).toHaveLength(1);
});

// "A kept part that cannot be read is an error, never taken as nothing kept: 'Couldn't read the
// location history kept on this device', with the full error a click away, wherever the kept part
// is shown or used ... a photo import places nothing from it; 'Forget it' still removes it."
test("says when the kept history cannot be read, in the menu and the photo import's summary, and Forget it still removes it", async ({ page }) => {
  await photoTrip(page);
  const id = (await savedTrip(page)).tripJson.trip.id;
  await writeKept(page, id, "{ half a file");
  await page.reload();
  await expect(card(page, "10:00").first()).toBeVisible();

  const summary = await importBurst(page);
  await expect(summary).toContainText("Couldn't read the location history kept on this device");
  await expect(summary).toContainText("2 not placed");
  await expect(summary).not.toContainText("placed from location history");
  await expect(summary.getByRole("button", { name: "View details" })).toBeVisible();
  await button(summary, "Close").click();

  const dialog = await openKeptDialog(page, unreadableItem);
  await expect(dialog).toContainText("Couldn't read the location history kept on this device");
  await expect(button(dialog, "View details")).toBeVisible();
  await expect(button(dialog, "Close")).toBeVisible();
  await shot(page, "kept-history-unreadable.png");
  await button(dialog, "Forget it").click();
  await expect(dialog).toHaveCount(0);
  expect(await keptFiles(page)).toEqual({});
  await closeTripMenu(page);
  await openTripMenu(page);
  await expect(anyKeptItem(page)).toHaveCount(0);
});

// ---- Deleting and exporting ----

// location-history.md, "Deleting the trip": the kept part goes when the trip is removed for good,
// so while the trip is in Recently deleted it stays (removed for good in
// one-recently-deleted.spec.ts). So Delete trip's confirm says nothing of it, and Delete now's
// adds "The location history kept for it goes too.".
test("deleting the trip keeps the history while the trip is in Recently deleted, and Delete now says it goes too", async ({ page }) => {
  await keptTrip(page);

  await openTripMenu(page);
  await page.getByRole("button", { name: "Delete trip" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await expect(confirm).not.toContainText("The location history kept for it goes too.");
  await button(confirm, "Delete").click();

  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(Object.keys(await keptFiles(page))).toHaveLength(1);

  await binLink(page).click();
  await page.getByRole("listitem").filter({ hasText: tripName }).getByRole("button", { name: "Delete now", exact: true }).click();
  const forGood = page.getByRole("dialog");
  await expect(forGood).toBeVisible();
  await expect(forGood).toContainText("The location history kept for it goes too.");
  await shot(page, "kept-history-delete-now-confirm.png");
});

// trips.md, "Deleting a trip": "Delete trip is in the trip menu and in the trip's row menu on the list."
test("deleting from the trip's row on the list says nothing of the kept history, and keeps it", async ({ page }) => {
  await keptTrip(page);
  await page.goto("/");

  await page.getByRole("button", { name: `Menu for ${tripName}`, exact: true }).click();
  await page.getByRole("button", { name: "Delete trip", exact: true }).click();

  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await expect(confirm).not.toContainText("The location history kept for it goes too.");
  await button(confirm, "Delete").click();
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  expect(Object.keys(await keptFiles(page))).toHaveLength(1);
});
