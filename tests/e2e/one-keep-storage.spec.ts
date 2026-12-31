import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { createTrip } from "./import-helpers";
import { confirmPreview } from "./share-helpers";

// Asking the browser to keep the app's storage: spec/platform.md, "Installing", "Asking to keep
// data", and spec/features/trips.md, "Creating a trip". Nothing is shown whatever the answer, so
// these tests watch the request itself; only a failure to ask is seen, as an error.
test.use({ timezoneId: "Asia/Taipei" });

declare global {
  interface Window {
    /** How many times the app asked the browser to keep its storage, since this page loaded. */
    keepRequests?: number;
  }
}

/** Stands in for the browser's answer to keeping storage: already kept or not, and asking failing. */
async function stubKeepStorage(page: Page, answer: { kept: boolean; fails?: boolean }) {
  await page.addInitScript(({ kept, fails }) => {
    window.keepRequests = 0;
    navigator.storage.persisted = () => Promise.resolve(kept);
    navigator.storage.persist = () => {
      window.keepRequests = (window.keepRequests ?? 0) + 1;
      return fails ? Promise.reject(new DOMException("Keeping storage failed (test)", "InvalidStateError")) : Promise.resolve(false);
    };
  }, answer);
}

const keepRequests = (page: Page) => page.evaluate(() => window.keepRequests ?? 0);

/** A trip with nothing in it, exported as a zip, for importing on the new-trip form. */
function emptyTripZip(): string {
  const trip = { schemaVersion: 1, trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" }, places: [], logs: [], photos: [] };
  const path = test.info().outputPath("kyoto.zip");
  writeFileSync(path, zipSync({ "kyoto/trip.json": strToU8(JSON.stringify(trip, null, 2)) }));
  return path;
}

async function importTrip(page: Page, path: string) {
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import a trip" }).click();
  await (await chooser).setFiles(path);
  await confirmPreview(page);
}

// "Not at first load: Firefox shows a prompt for it, which reads as noise before there is anything to keep."
test("does not ask to keep storage when the app opens with no trip", async ({ page }) => {
  await stubKeepStorage(page, { kept: false });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip" })).toBeVisible();

  // Nothing on screen marks the moment a request would have been made; give it time to happen.
  await page.waitForTimeout(500);
  expect(await keepRequests(page)).toBe(0);
});

test("asks to keep storage when the first trip is created", async ({ page }) => {
  await stubKeepStorage(page, { kept: false });

  await createTrip(page, "Taipei day");

  await expect.poll(() => keepRequests(page)).toBeGreaterThanOrEqual(1);
});

test("asks to keep storage when a trip is imported", async ({ page }) => {
  await stubKeepStorage(page, { kept: false });
  await page.goto("/");

  await importTrip(page, emptyTripZip());

  await expect(page.getByRole("heading", { name: "Kyoto weekend" })).toBeVisible();
  await expect.poll(() => keepRequests(page)).toBeGreaterThanOrEqual(1);
});

test("asks again on a later start while a trip exists and storage is not yet kept", async ({ page }) => {
  await stubKeepStorage(page, { kept: false });
  await createTrip(page, "Taipei day");

  await page.reload();

  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
  await expect.poll(() => keepRequests(page)).toBeGreaterThanOrEqual(1);
});

test("does not ask again on a later start once storage is kept", async ({ page }) => {
  await stubKeepStorage(page, { kept: true });
  await createTrip(page, "Taipei day");

  await page.reload();

  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await keepRequests(page)).toBe(0);
});

// "A failure to ask is an error, shown without stopping the trip from opening."
test("opens the new trip and shows the error when asking to keep storage fails", async ({ page }) => {
  await stubKeepStorage(page, { kept: false, fails: true });

  await createTrip(page, "Taipei day");

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("Keeping storage failed (test)");
  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New trip" })).toHaveCount(0);
});

test("opens a stored trip on start and shows the error when asking to keep storage fails", async ({ page }) => {
  await createTrip(page, "Taipei day");
  await stubKeepStorage(page, { kept: false, fails: true });

  await page.reload();

  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
  const notice = page.getByRole("alert");
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("Keeping storage failed (test)");
  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
});
