import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createTrip, fixtureBytes, fixturePaths, importFiles, tripName } from "./import-helpers";
import { appUserAgent, postedTypes, runInApp } from "./android-helpers";

// The import summary's note on removed locations inside the Android app: spec/features/photo-import.md,
// "After import" and "Platform limits", and spec/platform.md, "The Android app" (the bridge reports
// photo-location access). The app answers "granted", "limited" or "refused"; a browser has no bridge
// and keeps today's wording. The app exists on Android phones only, so this runs at phone size.
test.use({ timezoneId: "Asia/Taipei", userAgent: appUserAgent });

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const note = (page: Page) => summary(page).getByText(/^Location was removed from/);

/**
 * Two photos whose coordinates were zeroed: the fixture, and a copy with bytes after its end so it
 * is not a duplicate. Both keep their capture time.
 */
function strippedPhotos(): string[] {
  const [zeroed] = fixturePaths(["gps-zeroed.jpg"]);
  if (!zeroed) throw new Error("no gps-zeroed.jpg fixture");
  const copy = test.info().outputPath("gps-zeroed-again.jpg");
  writeFileSync(copy, Buffer.concat([fixtureBytes("gps-zeroed.jpg"), Buffer.from("another photo")]));
  return [zeroed, copy];
}

/** A photo placed from its own coordinates, so the import is not only stripped photos. */
const placedPhoto = () => fixturePaths(["gps-and-zone.jpg"]);

test("says the locations were removed before the photos reached the phone, when the app may read them", async ({ page }) => {
  await runInApp(page, { state: "granted" });
  await createTrip(page);

  await importFiles(page, [...placedPhoto(), ...strippedPhotos()]);

  await expect(note(page)).toHaveText("Location was removed from 2 photos before they reached this phone.");
  await expect(summary(page)).not.toContainText(/computer|browser|settings/i);
  await page.screenshot({ path: test.info().outputPath("app-summary-kept.png"), animations: "disabled" });
});

for (const state of ["refused", "limited"] as const) {
  test(`asks to allow access to all photos in Android settings, when the app's photo access is ${state}`, async ({ page }) => {
    await runInApp(page, { state });
    await createTrip(page);

    await importFiles(page, [...placedPhoto(), ...strippedPhotos()]);

    await expect(note(page)).toHaveText("Location was removed from 2 photos. Allow TravelKept to access all photos in Android settings, then import again.");
    await expect(summary(page)).not.toContainText(/computer|browser/i);
    if (state === "refused") await page.screenshot({ path: test.info().outputPath("app-summary-settings.png"), animations: "disabled" });
  });
}

test("says nothing about removed locations in the app when no photo had its location removed", async ({ page }) => {
  await runInApp(page, { state: "refused" });
  await createTrip(page);

  await importFiles(page, placedPhoto());

  await expect(summary(page)).toContainText("1 on the map");
  await expect(summary(page)).not.toContainText("Location was removed");
  await expect(summary(page)).not.toContainText("Android settings");
});

// "Browsers": every browser answers that locations are lost on this device, which keeps today's wording.
test("keeps the browser's wording, suggesting a computer, when there is no app around the page", async ({ page }) => {
  await createTrip(page);

  await importFiles(page, [...placedPhoto(), ...strippedPhotos()]);

  await expect(note(page)).toHaveText(
    "Location was removed from 2 photos by the phone. Android hides photo locations from browsers. Import them from a computer to keep theirs.",
  );
  await expect(summary(page)).not.toContainText("TravelKept");
});

// The to-do list words a removed location as the summary does, by what the app may read.
test("says on the to-do list that the location was removed before it reached the phone, when the app may read them", async ({ page }) => {
  await runInApp(page, { state: "granted" });
  await createTrip(page);
  await importFiles(page, strippedPhotos());

  await summary(page).getByRole("button", { name: /^Open to-do list/ }).click();

  const todo = page.getByRole("heading", { name: "To do", exact: true }).locator("xpath=ancestor::section[1]");
  await expect(todo).toContainText("Location removed before it reached this phone");
  await expect(todo).not.toContainText("by the phone");
  await page.screenshot({ path: test.info().outputPath("app-todo-kept.png"), animations: "disabled" });
});

// The bridge protocol: the page greets the app as it starts, then asks again at each import, so a
// grant made in Android's settings shows at the next import with no reload.
test("asks the app again at each import and uses the newer answer", async ({ page }) => {
  await runInApp(page, { state: "refused" });
  await createTrip(page);
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  await expect.poll(() => postedTypes(page)).toEqual(["hello"]);

  await importFiles(page, strippedPhotos());
  await expect(note(page)).toContainText("Allow TravelKept to access all photos in Android settings");
  expect(await postedTypes(page)).toEqual(["hello", "hello"]);
  await summary(page).getByRole("button", { name: "Close" }).click();

  // The user allows all photos in settings and comes back to the page, which is not reloaded.
  await page.evaluate(() => { window.fakeBridge?.setState("granted"); });
  const another = test.info().outputPath("gps-zeroed-third.jpg");
  writeFileSync(another, Buffer.concat([fixtureBytes("gps-zeroed.jpg"), Buffer.from("a third photo")]));
  await importFiles(page, [another]);

  await expect(note(page)).toHaveText("Location was removed from 1 photo before it reached this phone.");
  expect(await postedTypes(page)).toEqual(["hello", "hello", "hello"]);
});
