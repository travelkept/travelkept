import { expect, test } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { storedTripIds } from "./import-helpers";
import { askToBinFromRow, askToDeleteNow, binEntries, binEntry, binHeading, binLink, binnedNotice, binRow, deletedFile, failBinWrites, forGoodWords, historyWords, hoursAgo, installBinWriteControl, keptFile, moveWords, newTripHeading, now, openBin, pressButton, unnamedAsk, unnamedForGood } from "./recently-deleted-shared";
import { askToDelete, backToTrips, broken, choice, filesUnder, four, importFromList, installStorageGate, holdStorage, kyoto, kyotoLater, listHeading, lisbon, openFromList, releaseStorage, row, rows, seed, storedJson, taipei, tripHeading, unreadText, writeZip } from "./trip-list-shared";
import { expectReloadHeld, reloadButton } from "./update-shared";
import { refuseRemoves } from "./kept-history-shared";

// Recently deleted on the device, what it does: spec/features/trips.md, "Deleting a trip" (moving
// a trip there, restoring it, Delete now, the removal after 30 days, the screen going back when it
// empties), "Several trips" (an address naming a trip in Recently deleted; a trip that cannot be
// read) and "Exporting a trip" (replacing a trip in Recently deleted); spec/platform.md, "Working
// offline" (work the update notice waits for); spec/features/location-history.md, "Deleting the
// trip". How it looks at both sizes is in both-recently-deleted.spec.ts; what is written to the
// trip's folder in src/storage/recently-deleted.test.ts.
test.use({ timezoneId: "Asia/Taipei" });

const DAY = 86_400_000;
const keptPath = ".history/kyoto.json";

/** The kept location histories in the browser's file storage, by path. */
const keptHistories = (page: Parameters<typeof filesUnder>[0]) => filesUnder(page, ".history");

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

// ---- Moving a trip to Recently deleted.

test("shows no Recently deleted row while it holds no trip", async ({ page }) => {
  await seed(page, four);

  await expect(rows(page)).toHaveCount(4);
  await expect(binRow(page)).toHaveCount(0);
});

// "Deleting from the list stays on the list, and adds no entry to the browser's history."
test("deleting from a row moves the trip to Recently deleted, staying on the list with no new history entry", async ({ page }) => {
  await seed(page, four);
  const entries = await page.evaluate(() => history.length);

  const confirm = await askToBinFromRow(page, "Kyoto weekend");
  await expect(confirm).toContainText(moveWords);
  await pressButton(confirm, "Delete");

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
  await expect(binRow(page, 1)).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
  // It stays on the device, in its folder, until removed for good.
  expect(await storedTripIds(page)).toContain("kyoto");

  await page.reload();

  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(binRow(page, 1)).toBeVisible();
});

test("counts each trip moved to Recently deleted", async ({ page }) => {
  await seed(page, four);

  await pressButton(await askToBinFromRow(page, "Kyoto weekend"), "Delete");
  await expect(binRow(page, 1)).toBeVisible();
  await pressButton(await askToBinFromRow(page, "Oslo"), "Delete");

  await expect(binRow(page, 2)).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
});

test("lists the trip deleted last first", async ({ page }) => {
  await seed(page, four);
  await pressButton(await askToBinFromRow(page, "Oslo"), "Delete");
  await expect(binRow(page, 1)).toBeVisible();
  await page.clock.setFixedTime(new Date(now.getTime() + 60_000));
  await pressButton(await askToBinFromRow(page, "Kyoto weekend"), "Delete");

  await openBin(page);

  await expect(binEntries(page)).toHaveCount(2);
  await expect(binEntries(page).nth(0)).toContainText("Kyoto weekend");
  await expect(binEntries(page).nth(1)).toContainText("Oslo");
});

// "After deleting, the list shows, or the new-trip form if no trip is left"; "When Recently
// deleted holds a trip, the form has a way to it, so the last trip deleted can still be restored."
test("deleting the last trip opens the new-trip form with its way to Recently deleted", async ({ page }) => {
  await seed(page, { lisbon });
  await openFromList(page, "Lisbon");

  await pressButton(await askToDelete(page), "Delete");

  await expect(newTripHeading(page)).toBeVisible();
  await expect(binLink(page)).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]trip=/);
});

// location-history.md, "Deleting the trip": "the kept part goes when the trip is removed for good".
test("keeps the trip's location history while it is in Recently deleted", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, keptFile("kyoto"));

  await pressButton(await askToBinFromRow(page, "Kyoto weekend"), "Delete");
  await expect(binRow(page, 1)).toBeVisible();

  expect(Object.keys(await keptHistories(page))).toEqual([keptPath]);
});

// trips.md, "Several trips": a trip that cannot be read can be deleted too, from its row.
test("the Delete of a trip that cannot be read moves it to Recently deleted, and Delete now removes it", async ({ page }) => {
  await seed(page, { broken, kyoto });

  await rows(page).filter({ hasText: unreadText }).getByRole("button", { name: /^Delete/ }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText(unnamedAsk);
  await pressButton(confirm, "Delete");

  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).filter({ hasText: unreadText })).toHaveCount(0);
  await expect(binRow(page, 1)).toBeVisible();
  expect((await storedTripIds(page)).sort()).toEqual(["broken", "kyoto"]);

  await openBin(page);
  const entry = binEntry(page, unreadText);
  await expect(entry).toContainText("30 days left");
  const forGood = await askToDeleteNow(entry);
  await expect(forGood).toContainText(unnamedForGood);
  await expect(forGood).toContainText(forGoodWords);
  await pressButton(forGood, "Delete now");

  await expect(listHeading(page)).toBeVisible();
  expect(await storedTripIds(page)).toEqual(["kyoto"]);
});

// "A move ... that fails shows 'Couldn't delete the trip' with details, and leaves the trip where it was."
test("a move to Recently deleted that fails says so and leaves the trip in the list", async ({ page }) => {
  await installBinWriteControl(page);
  await seed(page, { kyoto, lisbon });
  await failBinWrites(page, true);

  await pressButton(await askToBinFromRow(page, "Kyoto weekend"), "Delete");

  await expect(page.getByRole("alert")).toContainText("Couldn't delete the trip");
  await failBinWrites(page, false);
  await page.reload();
  await expect(row(page, "Kyoto weekend")).toBeVisible();
  await expect(binRow(page)).toHaveCount(0);
  expect(Object.keys(await filesUnder(page, "kyoto"))).not.toContain("kyoto/deleted.json");
});

// spec/platform.md, "Working offline": Delete is itself work the update notice waits for.
test("disables Reload while a trip is being moved to Recently deleted", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, four);
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  const confirm = await askToBinFromRow(page, "Kyoto weekend");

  await holdStorage(page, "writes");
  await pressButton(confirm, "Delete");

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(reloadButton(page)).toBeEnabled();
});

// ---- Back (trips.md, "Deleting a trip": opening the screen adds a history entry).

test("back from Recently deleted returns to the list, by the browser and by Back to trips", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  const entries = await page.evaluate(() => history.length);
  await openBin(page);
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(row(page, "Lisbon")).toBeVisible();
  await page.goForward();
  await expect(binHeading(page)).toBeVisible();

  await backToTrips(page).click();

  await expect(listHeading(page)).toBeVisible();
  // It stepped back off the screen's entry rather than adding one.
  await page.goForward();
  await expect(binHeading(page)).toBeVisible();
});

test("back from Recently deleted returns to the new-trip form it was opened from", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await page.getByRole("button", { name: "New trip" }).click();
  await binLink(page).click();
  await expect(binHeading(page)).toBeVisible();

  await page.goBack();

  await expect(newTripHeading(page)).toBeVisible();
});

test("the emptied screen replaces its entry, so back never returns to it", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await openBin(page);
  const entries = await page.evaluate(() => history.length);
  await pressButton(binEntry(page, "Kyoto weekend"), "Restore");
  await expect(listHeading(page)).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect(await page.evaluate(() => history.state as unknown)).toBeNull();

  await page.goBack();

  await expect(listHeading(page)).toBeVisible();
  await expect(binHeading(page)).toHaveCount(0);
});

// ---- Restoring.

// "Restore: the entry leaves, the trip is back in the list; no message." "When the screen
// empties it goes back to the list."
test("Restore brings the trip back to the list as it was, with no message, and the emptied screen goes back to the list", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, keptFile("kyoto"));
  await pressButton(await askToBinFromRow(page, "Kyoto weekend"), "Delete");
  await openBin(page);

  await pressButton(binEntry(page, "Kyoto weekend"), "Restore");

  await expect(listHeading(page)).toBeVisible();
  await expect(row(page, "Kyoto weekend")).toBeVisible();
  await expect(binRow(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText(/restored/i)).toHaveCount(0);
  expect(Object.keys(await keptHistories(page))).toEqual([keptPath]);

  await openFromList(page, "Kyoto weekend");
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
});

test("Restore of one trip leaves the others in Recently deleted on screen", async ({ page }) => {
  await seed(page, { kyoto, taipei, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)), "taipei/deleted.json": deletedFile(hoursAgo(3)) });
  await openBin(page);

  await pressButton(binEntry(page, "Kyoto weekend"), "Restore");

  await expect(binEntry(page, "Kyoto weekend")).toHaveCount(0);
  await expect(binHeading(page)).toBeVisible();
  await expect(binEntries(page)).toHaveCount(1);
  await expect(binEntry(page, "Taipei day")).toBeVisible();
});

test("Restore from the new-trip form's way brings the last trip back to the list", async ({ page }) => {
  await seed(page, { kyoto }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await expect(newTripHeading(page)).toBeVisible();
  await binLink(page).click();

  await pressButton(binEntry(page, "Kyoto weekend"), "Restore");

  await expect(listHeading(page)).toBeVisible();
  await expect(row(page, "Kyoto weekend")).toBeVisible();
});

// trip-format.md, "deleted.json": one that cannot be read can still be restored.
test("restores a trip whose deleted.json cannot be read", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": "{ half a file" });
  await openBin(page);

  await pressButton(binEntry(page, "Kyoto weekend"), "Restore");

  await expect(listHeading(page)).toBeVisible();
  await expect(row(page, "Kyoto weekend")).toBeVisible();
});

test("a restore that fails says so and leaves the trip in Recently deleted", async ({ page }) => {
  await installBinWriteControl(page);
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await openBin(page);
  await failBinWrites(page, true);

  await pressButton(binEntry(page, "Kyoto weekend"), "Restore");

  await expect(page.getByRole("alert")).toContainText("Couldn't restore the trip");
  await expect(binEntry(page, "Kyoto weekend")).toBeVisible();
  await failBinWrites(page, false);
  await page.reload();
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(binRow(page, 1)).toBeVisible();
});

// "Restore and Delete now are tracked as work on the trip, and the update notice waits for them."
test("disables Reload while a trip is being restored", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await page.goto("/?update-ready");
  await expect(reloadButton(page)).toBeEnabled();
  await openBin(page);

  await holdStorage(page, "writes");
  await pressButton(binEntry(page, "Kyoto weekend"), "Restore");

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect(row(page, "Kyoto weekend")).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
});

// ---- Removing for good.

test("Delete now removes the trip for good, with its kept location history", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)), ...keptFile("kyoto") });
  await openBin(page);

  await pressButton(await askToDeleteNow(binEntry(page, "Kyoto weekend")), "Delete now");

  await expect(listHeading(page)).toBeVisible();
  await expect(binRow(page)).toHaveCount(0);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  expect(await storedTripIds(page)).toEqual(["lisbon"]);
  expect(await keptHistories(page)).toEqual({});
});

test("Delete now of the last trip on the device goes back to the new-trip form, with no way to Recently deleted", async ({ page }) => {
  await seed(page, { kyoto }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await binLink(page).click();

  await pressButton(await askToDeleteNow(binEntry(page, "Kyoto weekend")), "Delete now");

  await expect(newTripHeading(page)).toBeVisible();
  await expect(binLink(page)).toHaveCount(0);
  expect(await storedTripIds(page)).toEqual([]);
});

// "A ... Delete now that fails says so ('Couldn't delete the trip') ... so does a Delete now that
// fails before removing anything" leave the trip where it was.
test("a Delete now that fails before removing anything says so and leaves the trip in Recently deleted", async ({ page }) => {
  await refuseRemoves(page);
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)), ...keptFile("kyoto") });
  await openBin(page);
  await page.evaluate(() => Object.assign(window, { failRemoves: true }));

  await pressButton(await askToDeleteNow(binEntry(page, "Kyoto weekend")), "Delete now");

  await expect(page.getByRole("alert")).toContainText("Couldn't delete the trip");
  await expect(binEntry(page, "Kyoto weekend")).toBeVisible();
  await page.evaluate(() => Object.assign(window, { failRemoves: false }));
  await page.reload();
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(binRow(page, 1)).toBeVisible();
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
  expect(Object.keys(await keptHistories(page))).toEqual([keptPath]);
  await openBin(page);
  await expect(binEntry(page, "Kyoto weekend")).toContainText("30 days left");
});

// location-history.md, "A kept part that cannot be read" is an error, never taken as nothing kept:
// Delete now still says it goes, and Delete trip, which keeps it, still does not.
test("Delete now's confirm says the kept location history goes too when its file cannot be read", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { [keptPath]: "{ half a file" });
  await openFromList(page, "Kyoto weekend");
  const confirm = await askToDelete(page);
  await expect(confirm).not.toContainText(historyWords);
  await pressButton(confirm, "Delete");
  await openBin(page);

  const forGood = await askToDeleteNow(binEntry(page, "Kyoto weekend"));

  await expect(forGood).toContainText(forGoodWords);
  await expect(forGood).toContainText(historyWords);
});

test("disables Reload while a trip is being removed for good", async ({ page }) => {
  await installStorageGate(page);
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await page.goto("/?update-ready");
  await openBin(page);
  const confirm = await askToDeleteNow(binEntry(page, "Kyoto weekend"));

  await holdStorage(page, "removes");
  await pressButton(confirm, "Delete now");

  await expectReloadHeld(page);
  await releaseStorage(page);
  await expect(listHeading(page)).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
});

// "Each entry 'N days left'"; "After 30 days it is removed for good."
test("counts the days left down as the clock moves, and removes the trip for good after 30 days", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, keptFile("kyoto"));
  await pressButton(await askToBinFromRow(page, "Kyoto weekend"), "Delete");
  await openBin(page);
  await expect(binEntry(page, "Kyoto weekend")).toContainText("30 days left");

  await page.clock.setFixedTime(new Date(now.getTime() + 10 * DAY + 60_000));
  await page.reload();
  await openBin(page);
  await expect(binEntry(page, "Kyoto weekend")).toContainText("20 days left");

  await page.clock.setFixedTime(new Date(now.getTime() + 30 * DAY + 60_000));
  await page.reload();

  await expect(listHeading(page)).toBeVisible();
  await expect(binRow(page)).toHaveCount(0);
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect.poll(() => storedTripIds(page)).toEqual(["lisbon"]);
  expect(await keptHistories(page)).toEqual({});
});

// trip-format.md, "deleted.json": with no time to count from, it is never removed by expiry.
test("never removes a trip whose deleted.json cannot be read, however long it has been", async ({ page }) => {
  await page.clock.setFixedTime(new Date(now.getTime() + 400 * DAY));
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": "{ half a file" });

  await expect(binRow(page, 1)).toBeVisible();
  expect((await storedTripIds(page)).sort()).toEqual(["kyoto", "lisbon"]);
});

// ---- The address of a trip in Recently deleted (trips.md, "Several trips").

test("an address naming a trip in Recently deleted opens the list, saying so", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });

  await page.goto("/?trip=kyoto");

  await expect(listHeading(page)).toBeVisible();
  await expect(page.getByText(binnedNotice)).toBeVisible();
  await expect(binRow(page, 1)).toBeVisible();
  await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
});

// "All trips in Recently deleted: the device counts as having no trip ... A binned trip's address
// then opens the form with the notice 'That trip is in Recently deleted'."
test("an address naming a trip in Recently deleted opens the new-trip form, saying so, when every trip is there", async ({ page }) => {
  await seed(page, { kyoto }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });

  await page.goto("/?trip=kyoto");

  await expect(newTripHeading(page)).toBeVisible();
  await expect(page.getByText(binnedNotice)).toBeVisible();
  await expect(binLink(page)).toBeVisible();
  await expect(tripHeading(page, "Kyoto weekend")).toHaveCount(0);
});

// ---- Importing a trip that is in Recently deleted (trips.md, "Exporting a trip").

test("replacing a trip in Recently deleted from an archive brings it back to the list", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));
  await choice(page).getByRole("button", { name: "Replace", exact: true }).click();
  await page.getByRole("dialog").filter({ hasText: /removed/i }).last().getByRole("button", { name: "Replace", exact: true }).click();

  await expect.poll(async () => (await storedJson(page, "kyoto")).trip.name).toBe("Kyoto again");
  await page.goto("/");
  await expect(row(page, "Kyoto again")).toBeVisible();
  await expect(binRow(page)).toHaveCount(0);
});

test("offers no Replace for a trip whose deleted.json is from a newer version, and Keep both stays", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": JSON.stringify({ schemaVersion: 2, deletedAt: hoursAgo(2) }) });

  await importFromList(page, writeZip("kyoto-again.zip", "kyoto", kyotoLater()));

  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/newer version/);
  await expect(dialog.getByRole("button", { name: "Replace", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Keep both" })).toBeEnabled();
});
