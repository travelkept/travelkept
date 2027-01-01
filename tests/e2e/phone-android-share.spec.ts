import { expect, test, type Page } from "@playwright/test";
import { appUserAgent, failureMessage, runInApp, savedFile } from "./android-helpers";
import { cityFromStart, imageName, jpegStart, openTaiwan, settledModel, shareLogs } from "./share-helpers";

// Sharing a trip as an image inside the Android app (spec/features/sharing.md, written in this
// change; spec/platform.md, "Its capabilities": the Downloads bridge also saves shared images). The
// app's page cannot share files, so the image goes by Download, which in the app is the bridge's
// save to Downloads, reached by capability with no branch for Android. The app exists on Android
// phones only, so this runs at phone size.
test.use({ timezoneId: "Asia/Taipei", userAgent: appUserAgent });

function countDownloads(page: Page): () => number {
  let downloads = 0;
  page.on("download", () => {
    downloads++;
  });
  return () => downloads;
}

test("saves the image to Downloads through the app, named as the browser's download, starting no download", async ({ page }) => {
  await runInApp(page);
  await cityFromStart(page);
  await openTaiwan(page);
  const downloads = countDownloads(page);
  const dialog = await shareLogs(page, "Taipei 101");
  await settledModel(page);

  await dialog.getByRole("button", { name: "Download", exact: true }).click();

  const file = await savedFile(page);
  expect(file.name).toBe(imageName);
  expect(file.mime, "saved as a JPEG, so Android adds no .zip to its name").toBe("image/jpeg");
  const bytes = Buffer.from(file.base64, "base64");
  expect(file.size).toBe(bytes.length);
  expect([...bytes.subarray(0, 3)]).toEqual(jpegStart);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(downloads(), "no browser download starts in the app").toBe(0);
});

test("offers no Copy image in the app, which saves to Downloads", async ({ page }) => {
  await runInApp(page);
  await cityFromStart(page);
  await openTaiwan(page);
  const dialog = await shareLogs(page, "Taipei 101");

  await expect(dialog.getByRole("button", { name: "Download", exact: true })).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Copy image" })).toHaveCount(0);
});

test("says it couldn't save the image when the app cannot save it", async ({ page }) => {
  await runInApp(page, { save: "fail" });
  await cityFromStart(page);
  await openTaiwan(page);
  const dialog = await shareLogs(page, "Taipei 101");
  await settledModel(page);

  await dialog.getByRole("button", { name: "Download", exact: true }).click();

  await savedFile(page);
  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Couldn't save the image");
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText(failureMessage);
  await page.screenshot({ path: test.info().outputPath("app-share-save-failed.png"), animations: "disabled" });
});
