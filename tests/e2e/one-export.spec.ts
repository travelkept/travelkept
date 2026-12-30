import { expect, test } from "@playwright/test";
import { shownImage } from "./card-helpers";
import { strToU8 } from "fflate";
import { createTrip, storedTripIds } from "./import-helpers";
import { deviceFiles, importTrip, writeZip, kyotoEntries } from "./export-shared";
import { openExportSheet, sheetButton } from "./share-helpers";

// Exporting a trip as one zip, and importing it on a device with none: spec/features/trips.md,
// "Exporting a trip", and spec/trip-format.md, "Where the folders live". The many ways an
// archive can be wrong are in src/storage/trip-archive.test.ts; here is what a user meets.
test.use({ timezoneId: "Asia/Taipei" });

// spec/trip-format.md: "a user may unzip one, look, and zip the folder again with any tool".
test("imports an export zipped again by another tool, compressed and with the files it adds", async ({ page }) => {
  const path = writeZip(
    "rezipped.zip",
    {
      "kyoto/": new Uint8Array(),
      "kyoto/photos/": new Uint8Array(),
      ...kyotoEntries(),
      "kyoto/.DS_Store": strToU8("finder"),
      "__MACOSX/kyoto/._trip.json": strToU8("resource fork"),
      "__MACOSX/kyoto/photos/._2026-10-22_13-21-19_3f9a1c2e04d7.jpg": strToU8("resource fork"),
    },
    6,
  );
  await page.goto("/");

  await importTrip(page, path);

  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect(page.locator('[data-log-id="gold"]')).toContainText("Kinkaku-ji");
  await expect.poll(() => shownImage(page.locator('[data-log-id="gold"]'))).toMatch(/^blob:/);
  expect(Object.keys(await deviceFiles(page)).sort()).toEqual(["kyoto/photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg", "kyoto/photos/2026-10-22_15-00-00_bbbbbbbbbbbb.jpg", "kyoto/trip.json"]);
});

// spec/trip-format.md: importing "removes what it wrote if anything fails, so a trip is never partly imported".
test("shows the error when saving an imported trip fails, and keeps no part of the trip", async ({ page }) => {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json") return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      return create.call(this, options);
    };
  });
  const path = writeZip("full-disk.zip", kyotoEntries());
  await page.goto("/");
  await page.getByLabel("Name", { exact: true }).fill("Half typed");

  await importTrip(page, path);

  const notice = page.getByRole("alert");
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  // "... above the form, which stays as it was".
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Half typed");
  expect(await storedTripIds(page)).toEqual([]);
});

// spec/implementation-guidelines.md, "Errors": an export that fails says so, and the trip stays.
test("shows the error when an export fails, keeping the trip on screen", async ({ page }) => {
  await createTrip(page, "Kyoto weekend");
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await openExportSheet(page);
  // The trip and its sheet are loaded; from now on reading a stored file fails, as a broken disk would.
  await page.evaluate(() => {
    FileSystemFileHandle.prototype.getFile = () => Promise.reject(new DOMException("The file could not be read (test)", "NotReadableError"));
  });

  await sheetButton(page, "Export").click();

  // Reads after the break fail too, so a late re-read of the trip list may add its own notice.
  const notice = page.getByRole("alert").filter({ hasText: "Couldn't export the trip" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The file could not be read (test)");
  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New trip" })).toHaveCount(0);
});
