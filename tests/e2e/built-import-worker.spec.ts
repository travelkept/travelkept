import { expect, test, type Page, type Worker } from "@playwright/test";
import { decodeCounts, photoWork, photoWorkerScript, watchPhotoWork } from "./worker-helpers";
import { fixturePaths, importFiles } from "./import-helpers";

// The production build, served from a folder as a hosted copy is (spec/platform.md, "Hosting and
// keys"): photos are read in the background worker (spec/features/photo-import.md, "Choosing
// photos"), whose script is one of the app's own files, so it loads from the app's folder online
// and is kept for offline use like the rest ("Working offline", "What is kept").
//
// The service worker answers the page's requests here, so the worker's script is not rewritten as
// in the development specs: where the work ran is seen from the page's own decoder (no chosen
// photo is decoded on the page) and from the workers the page starts.

test.use({ timezoneId: "Asia/Taipei" });
test.setTimeout(120_000);

const newTripHeading = (page: Page) => page.getByRole("heading", { name: "New trip" });
const files = ["gps-and-zone.jpg", "no-gps.jpg", "large.jpg", "rotated.jpg"];

/** The folder the app is served from, which the project's baseURL names. */
function appFolder(): string {
  const base = test.info().project.use.baseURL;
  if (!base) throw new Error("the built project has no baseURL");
  return base;
}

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

/** Every photo worker the page starts from now on. */
function photoWorkersStarted(page: Page): Worker[] {
  const started: Worker[] = [];
  page.on("worker", (worker) => {
    if (photoWorkerScript.test(worker.url())) started.push(worker);
  });
  return started;
}

/** Creates a trip and imports `files`, checking they were read in a photo worker from the app's folder. */
async function importInBackground(page: Page, name: string, started: Worker[]) {
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await importFiles(page, fixturePaths(files));

  await expect(page.getByRole("dialog", { name: `${String(files.length)} photos imported` })).toBeVisible();
  expect(started.length, "a photo worker started").toBeGreaterThan(0);
  for (const worker of started) expect(worker.url().startsWith(appFolder()), `${worker.url()} is inside ${appFolder()}`).toBe(true);
  const work = await photoWork(page);
  expect(decodeCounts(work.page, files), "no chosen photo was decoded on the page").toEqual(Object.fromEntries(files.map((f) => [f, 0])));
  expect(work.pageEncodes, "no stored copy was encoded on the page").toEqual([]);
}

test("reads photos in its background worker, loaded from its folder", async ({ page }) => {
  await watchPhotoWork(page);
  await openUntilControlled(page);
  const started = photoWorkersStarted(page);

  await importInBackground(page, "Online day", started);
});

test("reads photos in its background worker with no network, once opened", async ({ page, context }) => {
  await watchPhotoWork(page);
  await openUntilControlled(page);
  await context.setOffline(true);
  await page.reload();
  await expect(newTripHeading(page)).toBeVisible();
  const started = photoWorkersStarted(page);

  await importInBackground(page, "Offline day", started);
});
