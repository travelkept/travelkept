import { expect, test, type Page } from "@playwright/test";
import { fixturePaths, importFiles, savedTrip, sha256 } from "./import-helpers";

// The production build, served from a folder as a hosted copy is (spec/platform.md, "Hosting and
// keys"): the HEIC decoder is one of the app's own files, kept for offline use like the rest
// ("Working offline", "What is kept"; spec/features/photo-import.md, "Reading metadata"), so once
// the app has been opened a HEIC imports with no network. Chromium cannot open a HEIC itself, so
// the import needs the app's decoder.

test.use({ timezoneId: "Asia/Taipei" });
test.setTimeout(120_000);

const newTripHeading = (page: Page) => page.getByRole("heading", { name: "New trip" });

/** Opens the app online and waits until its service worker controls the page. */
async function openUntilControlled(page: Page) {
  await page.goto("./");
  await expect(newTripHeading(page)).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? "none"), {
      message: "a service worker is registered and active",
      timeout: 20_000,
    })
    .toBe("activated");
  if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) {
    await page.reload();
    await expect(newTripHeading(page)).toBeVisible();
  }
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), { message: "the page is controlled" }).toBe(true);
}

test("imports a HEIC with no network, once the app has been opened", async ({ page, context }) => {
  await openUntilControlled(page);
  await context.setOffline(true);
  await page.reload();
  await expect(newTripHeading(page)).toBeVisible();

  await page.getByLabel("Name", { exact: true }).fill("Offline iPhone day");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name: "Offline iPhone day" })).toBeVisible();
  await importFiles(page, fixturePaths(["iphone.heic"]));

  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toHaveAccessibleName("1 photo imported");
  await expect(summary).toContainText("1 on the map");
  await expect(summary).not.toContainText("Not imported");
  expect((await savedTrip(page)).tripJson.photos.map((p) => p.contentHash)).toEqual([sha256("iphone.heic")]);
});
