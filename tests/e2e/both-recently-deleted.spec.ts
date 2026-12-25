import { expect, test, type Page } from "@playwright/test";
import { storedTripIds } from "./import-helpers";
import { binEntries, binEntry, binHeading, binLink, binRow, askToDeleteNow, deletedFile, drawnGrey, forGoodWords, historyWords, hoursAgo, keptFile, moveWords, newTripHeading, now, openBin, pressButton, unknownWhen, unnamedAsk, unnamedForGood } from "./recently-deleted-shared";
import { askToDelete, backToTrips, broken, four, kyoto, listHeading, lisbon, openFromList, row, rows, seed, taipei, unreadText } from "./trip-list-shared";

// Recently deleted on the device, as it looks at phone and desktop sizes: spec/features/trips.md,
// "Deleting a trip" (the confirm, the list's "Recently deleted · N", the screen and its entries, the
// Delete now confirm, the new-trip form's way to it) and "Several trips" (a trip that cannot be
// read). Behaviour that is the same at either size is in one-recently-deleted.spec.ts; what is
// written to the trip's folder in src/storage/recently-deleted.test.ts. The words and roles the
// screens are expected to use are listed in recently-deleted-shared.ts.
test.use({ timezoneId: "Asia/Taipei" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

test("Delete trip asks first, saying it moves to Recently deleted, then the list shows the Recently deleted row", async ({ page }) => {
  await seed(page, four);
  await openFromList(page, "Kyoto weekend");

  const confirm = await askToDelete(page);

  await expect(confirm).toContainText("Delete Kyoto weekend?");
  await expect(confirm).toContainText(moveWords);
  await expect(confirm).not.toContainText("location history");
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Export first" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  await shot(page, "recently-deleted-delete-confirm.png");

  await pressButton(confirm, "Delete");

  await expect(listHeading(page)).toBeVisible();
  await expect(row(page, "Kyoto weekend")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
  await expect(binRow(page, 1)).toBeVisible();
  await shot(page, "recently-deleted-list-row.png");
});

// location-history.md, "Deleting the trip"; trips.md, "Deleting a trip": the kept part goes when
// the trip is removed for good, so Delete now says so, and Delete trip, which only moves it to
// Recently deleted, does not.
test("Delete now's confirm says the location history kept for the trip goes too, and Delete trip's does not", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, keptFile("kyoto"));
  await openFromList(page, "Kyoto weekend");

  const confirm = await askToDelete(page);
  await expect(confirm).toContainText(moveWords);
  await expect(confirm).not.toContainText(historyWords);
  await pressButton(confirm, "Delete");
  await openBin(page);

  const forGood = await askToDeleteNow(binEntry(page, "Kyoto weekend"));

  await expect(forGood).toContainText(forGoodWords);
  await expect(forGood).toContainText(historyWords);
  await shot(page, "recently-deleted-delete-now-confirm-history.png");
});

test("the Delete of a trip that cannot be read asks to move it to Recently deleted", async ({ page }) => {
  await seed(page, { broken, kyoto });

  await rows(page).filter({ hasText: unreadText }).getByRole("button", { name: /^Delete/ }).click();

  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText(unnamedAsk);
  await expect(confirm).toContainText(moveWords);
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
  await shot(page, "recently-deleted-delete-unreadable-confirm.png");
});

// "Each entry 'N days left'; most recently deleted first; grey cover like the trip list."
test("Recently deleted lists its trips most recently deleted first, each with its cover in grey, span and days left", async ({ page }) => {
  await seed(page, { kyoto, taipei, lisbon }, { "taipei/deleted.json": deletedFile(hoursAgo(5 * 24 + 1)), "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await expect(rows(page)).toHaveCount(1);
  await expect(binRow(page, 2)).toBeVisible();

  await openBin(page);

  await expect(binEntries(page)).toHaveCount(2);
  await expect(binEntries(page).nth(0)).toContainText("Kyoto weekend");
  await expect(binEntries(page).nth(1)).toContainText("Taipei day");
  const kyotoEntry = binEntry(page, "Kyoto weekend");
  await expect(kyotoEntry).toContainText("20 – 24 Oct 2026");
  await expect(kyotoEntry).toContainText("30 days left");
  await expect(binEntry(page, "Taipei day")).toContainText("25 days left");
  for (const name of ["Kyoto weekend", "Taipei day"]) {
    await expect(binEntry(page, name).getByRole("button", { name: "Restore", exact: true })).toBeVisible();
    await expect(binEntry(page, name).getByRole("button", { name: "Delete now", exact: true })).toBeVisible();
  }
  const cover = kyotoEntry.locator('img[src^="blob:"], [style*="blob:"]').first();
  await expect(cover).toBeVisible();
  expect(await drawnGrey(cover)).toBe(true);
  await shot(page, "recently-deleted.png");

  await backToTrips(page).click();

  await expect(listHeading(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, "Lisbon")).toBeVisible();
});

// "An unreadable trip in Recently deleted: its entry is the list's unreadable row ... plus days
// left, Restore, Delete now"; a deleted.json that cannot be read: "Can't tell when it was
// deleted", the error a tap away; one from a newer version: no days count, no Restore.
test("Recently deleted shows a trip that cannot be read, and trips whose deleted.json cannot be read", async ({ page }) => {
  await seed(page, { broken, taipei, oslo: four.oslo, lisbon }, {
    "broken/deleted.json": deletedFile(hoursAgo(1)),
    "taipei/deleted.json": "{ half a file",
    "oslo/deleted.json": JSON.stringify({ schemaVersion: 2, deletedAt: hoursAgo(3) }),
  });
  await expect(binRow(page, 3)).toBeVisible();

  await openBin(page);

  const unread = binEntry(page, unreadText);
  await expect(unread).toContainText("30 days left");
  await expect(unread.getByRole("button", { name: "View details" })).toBeVisible();
  await expect(unread.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  await expect(unread.getByRole("button", { name: "Delete now", exact: true })).toBeVisible();

  const unknown = binEntry(page, "Taipei day");
  await expect(unknown).toContainText(unknownWhen);
  await expect(unknown).not.toContainText(/days? left/);
  await expect(unknown.getByRole("button", { name: "View details" })).toBeVisible();
  await expect(unknown.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  await expect(unknown.getByRole("button", { name: "Delete now", exact: true })).toBeVisible();

  // refusal.ts words it for the file from a newer app (trip-format.md, "Changing the format").
  const newer = binEntry(page, "Oslo");
  await expect(newer).toContainText("saved by a newer version of the app. To restore it, update the app");
  await expect(newer).not.toContainText(/days? left/);
  await expect(newer.getByRole("button", { name: "Restore", exact: true })).toHaveCount(0);
  await expect(newer.getByRole("button", { name: "Delete now", exact: true })).toBeVisible();
  await shot(page, "recently-deleted-unreadable.png");

  const confirm = await askToDeleteNow(unread);
  await expect(confirm).toContainText(unnamedForGood);
  await expect(confirm).toContainText(forGoodWords);
  await shot(page, "recently-deleted-delete-now-unreadable-confirm.png");
});

// "Most recently deleted first": a trip whose time of deletion cannot be read, from a broken
// deleted.json or one from a newer version, has none to order by, so it comes after all the others.
test("Recently deleted lists trips whose time of deletion cannot be read after all the others", async ({ page }) => {
  await seed(page, four, {
    "kyoto/deleted.json": "{ half a file",
    "lisbon/deleted.json": deletedFile(hoursAgo(20 * 24)),
    "oslo/deleted.json": JSON.stringify({ schemaVersion: 2, deletedAt: hoursAgo(1) }),
    "taipei/deleted.json": deletedFile(hoursAgo(2)),
  });

  await binLink(page).click();
  await expect(binHeading(page)).toBeVisible();

  await expect(binEntries(page)).toHaveCount(4);
  await expect(binEntries(page).nth(0)).toContainText("Taipei day");
  await expect(binEntries(page).nth(1)).toContainText("Lisbon");
  // The last two in either order: neither has a time to put it before the other.
  await expect(binEntries(page).nth(2)).toContainText(/Kyoto weekend|Oslo/);
  await expect(binEntries(page).nth(3)).toContainText(/Kyoto weekend|Oslo/);
  await expect(binEntry(page, "Kyoto weekend")).toContainText(unknownWhen);
});

test("Delete now asks first, saying it cannot be undone, and Cancel keeps the trip", async ({ page }) => {
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await openBin(page);

  const confirm = await askToDeleteNow(binEntry(page, "Kyoto weekend"));

  await expect(confirm).toContainText("Delete Kyoto weekend for good?");
  await expect(confirm).toContainText(forGoodWords);
  await expect(confirm).not.toContainText("location history");
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete now", exact: true })).toBeVisible();
  await shot(page, "recently-deleted-delete-now-confirm.png");

  await pressButton(confirm, "Cancel");

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(binEntry(page, "Kyoto weekend")).toBeVisible();
  expect(await storedTripIds(page)).toContain("kyoto");
});

// trips.md, "Creating a trip": "When Recently deleted holds a trip, the form has a way to it."
test("the new-trip form has a way to Recently deleted when every trip is in it", async ({ page }) => {
  await seed(page, { kyoto }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });

  await expect(newTripHeading(page)).toBeVisible();
  await expect(binLink(page)).toBeVisible();
  await shot(page, "recently-deleted-new-trip-link.png");

  await binLink(page).click();

  await expect(binHeading(page)).toBeVisible();
  await expect(binEntry(page, "Kyoto weekend")).toContainText("30 days left");
});
