import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import {
  cityAsks,
  cityFromStart,
  clipboardWritten,
  imageName,
  jpegStart,
  logBox,
  modelText,
  near,
  openShare,
  openTaiwan,
  photoBox,
  pngStart,
  points,
  settledModel,
  shareButton,
  sharedFiles,
  shareLogs,
  stepOne,
  stepTwo,
  storedNames,
  storedTripJson,
  stubClipboard,
  stubShare,
  taiwanTrip,
} from "./share-helpers";
import { poiFromStart } from "./poi-helpers";
import { gatePhotoReads, releasePhotos } from "./photos-fill-in-shared";

// Sharing a trip as an image, what is shared, saved and looked up (spec/features/sharing.md, written
// in this change from the PR 6 plan; spec/features/map.md, "What is sent"; spec/features/sync.md,
// "Conflicts": a city the app fills in is not an edit; spec/implementation-guidelines.md, "Errors").
// The same at either size, so once, at phone size; the screens at both sizes are in
// both-share.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

const dialogText = (page: Page) => stepTwo(page).innerText();

test.describe("the image's way out", () => {
  test("shares a JPEG file named by the trip and its first day, with no photo metadata, where the device can share files", async ({ page }) => {
    await stubShare(page);
    await cityFromStart(page);
    await openTaiwan(page);
    const dialog = await shareLogs(page, "Taipei 101");
    await settledModel(page);

    await dialog.getByRole("button", { name: "Share", exact: true }).click();

    await expect.poll(async () => (await sharedFiles(page)).length).toBe(1);
    const [file] = await sharedFiles(page);
    expect(file?.name).toBe(imageName);
    expect(file?.type).toBe("image/jpeg");
    expect(file?.head.slice(0, 3)).toEqual(jpegStart);
    expect(file?.exif).toBe(false);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("says nothing when the share sheet is closed", async ({ page }) => {
    await stubShare(page, "AbortError");
    await cityFromStart(page);
    await openTaiwan(page);
    const dialog = await shareLogs(page, "Taipei 101");
    await settledModel(page);

    await dialog.getByRole("button", { name: "Share", exact: true }).click();

    await expect.poll(async () => (await sharedFiles(page)).length).toBe(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Couldn't share the image")).toHaveCount(0);
    await expect(dialog).toBeVisible();
  });

  test("says it couldn't share the image when sharing fails otherwise, with the details", async ({ page }) => {
    await stubShare(page, "DataError");
    await cityFromStart(page);
    await openTaiwan(page);
    const dialog = await shareLogs(page, "Taipei 101");
    await settledModel(page);

    await dialog.getByRole("button", { name: "Share", exact: true }).click();

    const notice = page.getByRole("alert");
    await expect(notice).toContainText("Couldn't share the image");
    await notice.getByRole("button", { name: "View details" }).click();
    await expect(notice).toContainText("The share was refused (test)");
  });

  test("downloads the JPEG where the device cannot share files", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    const dialog = await shareLogs(page, "Taipei 101");
    await settledModel(page);
    await expect(dialog.getByRole("button", { name: "Share", exact: true })).toHaveCount(0);

    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download", exact: true }).click();
    const saved = await download;

    expect(saved.suggestedFilename()).toBe(imageName);
    const path = test.info().outputPath(saved.suggestedFilename());
    await saved.saveAs(path);
    const bytes = readFileSync(path);
    expect([...bytes.subarray(0, 3)]).toEqual(jpegStart);
    expect(bytes.subarray(0, 4096).includes("Exif")).toBe(false);
  });

  test("copies the image as a PNG where the clipboard takes images", async ({ page }) => {
    await stubClipboard(page);
    await cityFromStart(page);
    await openTaiwan(page);
    const dialog = await shareLogs(page, "Taipei 101");
    await settledModel(page);

    await dialog.getByRole("button", { name: "Copy image", exact: true }).click();

    await expect(dialog.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
    // For a few seconds only.
    await expect(dialog.getByRole("button", { name: "Copy image", exact: true })).toBeVisible({ timeout: 6000 });
    await expect.poll(async () => (await clipboardWritten(page)).map((w) => w.type)).toEqual(["image/png"]);
    expect((await clipboardWritten(page))[0]?.head).toEqual(pngStart);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("says it couldn't copy the image when the clipboard refuses", async ({ page }) => {
    await stubClipboard(page, true);
    await cityFromStart(page);
    await openTaiwan(page);
    const dialog = await shareLogs(page, "Taipei 101");
    await settledModel(page);

    await dialog.getByRole("button", { name: "Copy image", exact: true }).click();

    await expect(page.getByRole("alert")).toContainText("Couldn't copy the image");
    await expect(dialog.getByRole("button", { name: "Copied", exact: true })).toHaveCount(0);
  });
});

// spec/features/timeline.md, "Layout", the paragraphs on the back button.
test("goes back from step 2 to step 1 with the back button, then closes the dialog, and stays on the trip", async ({ page }) => {
  await cityFromStart(page);
  await openTaiwan(page);
  await shareLogs(page, "Taipei 101");

  await page.goBack();
  await expect(stepOne(page)).toBeVisible();
  await expect(logBox(stepOne(page), "Taipei 101")).toBeChecked();

  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Taiwan" })).toBeVisible();

  // The dialog's own Back and Close take their steps of history with them.
  const two = await shareLogs(page, "Taipei 101");
  await two.getByRole("button", { name: "Back", exact: true }).click();
  await stepOne(page).getByRole("button", { name: "Next", exact: true }).click();
  await stepTwo(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (history.state as { layer?: number } | null)?.layer ?? 0)).toBe(0);
});

test("lets photos still being read be ticked, and draws the image once they are read", async ({ page }) => {
  await cityFromStart(page);
  await gatePhotoReads(page);
  await openTaiwan(page);
  const one = await openShare(page);

  // Still being read: a plain tile that can be ticked, not "Not on this device".
  await expect(photoBox(one, 1, "Taipei 101")).toBeEnabled();
  await expect(one.getByText("Not on this device")).toHaveCount(0);
  await logBox(one, "Taipei 101").click();
  await expect(one.getByText("1 log · 2 photos")).toBeVisible();
  await one.getByRole("button", { name: "Next", exact: true }).click();

  const two = stepTwo(page);
  await expect(two.getByText("Loading photos…")).toBeVisible();
  await expect(two.getByRole("button", { name: /^(Share|Download)$/ })).toBeDisabled();

  await releasePhotos(page);
  await expect(two.getByText("Loading photos…")).toHaveCount(0);
  await expect(two.getByRole("button", { name: /^(Share|Download)$/ })).toBeEnabled();
  expect((await settledModel(page)).photos.map((p) => p.id)).toEqual(["a1"]);
});

test("keeps Next disabled, saying why, when no layout fits what is ticked", async ({ page }) => {
  await cityFromStart(page);
  await openTaiwan(page);
  const dialog = await openShare(page);

  await logBox(dialog, "Note").click();

  await expect(logBox(dialog, "Note")).toBeChecked();
  await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await expect(dialog.getByText(/No layout fits/)).toBeVisible();
});

test.describe("cities", () => {
  test("labels the image with each place's city, in city mode", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    const two = await shareLogs(page, "Taipei 101", "Pier-2 Art Center");
    // A trip route starts at Exact name (PR 7 plan): the cities show in City only.
    await two.getByRole("radio", { name: "City only", exact: true }).click();

    await expect.poll(() => modelText(page)).toContain("臺北市");
    const text = await modelText(page);
    expect(text).toContain("高雄市");
    expect(text).not.toContain("Taipei 101");
    expect(text).not.toContain("Pier-2");
    expect(await dialogText(page)).not.toMatch(/City not known/);
  });

  test("says the city is not known, and leaves the place unlabelled, when the lookup fails offline", async ({ page }) => {
    await cityFromStart(page, { fail: "Failed to fetch" });
    await openTaiwan(page);
    const dialog = await shareLogs(page, "Taipei 101", "Pier-2 Art Center");
    // The trip route fits whatever the cities (PR 7 plan), and starts at Exact name.
    await expect(dialog.getByRole("radio", { name: "Trip route", exact: true })).toBeChecked();
    await dialog.getByRole("radio", { name: "City only", exact: true }).click();

    await expect(dialog.getByText("City not known for 2 places")).toBeVisible();
    const text = await modelText(page);
    for (const name of ["臺北市", "高雄市", "Taipei 101", "Pier-2"]) expect(text).not.toContain(name);
  });

  test("looks up the cities of ticked places only", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    const dialog = await openShare(page);

    await logBox(dialog, "Taipei 101").click();

    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
    const [asked] = await cityAsks(page);
    expect(asked && near(asked, points.taipei101)).toBe(true);
    await logBox(dialog, "Night snacks").click();
    await expect.poll(async () => (await cityAsks(page)).length).toBe(2);
    expect((await cityAsks(page)).some((p) => near(p, points.pier) || near(p, points.beitou) || near(p, points.spot))).toBe(false);
  });

  test("keeps a city found with the place, as no edit of it", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    await shareLogs(page, "Taipei 101");

    await expect.poll(async () => (await storedTripJson(page)).places.find((p) => p.id === "t101")?.city).toEqual({ name: "臺北市", ...points.taipei101 });
    const place = (await storedTripJson(page)).places.find((p) => p.id === "t101");
    expect(place).not.toHaveProperty("changedAt");
  });

  test("does not look up a city the place already has for its point", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page, taiwanTrip((places) => Object.assign(places.find((p) => p.id === "pier") ?? {}, { city: { name: "高雄市", ...points.pier } })));
    const dialog = await openShare(page);

    await logBox(dialog, "Pier-2 Art Center").click();
    await logBox(dialog, "Taipei 101").click();

    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
    expect((await cityAsks(page)).some((p) => near(p, points.pier))).toBe(false);
  });

  test("looks the city up again for a place moved since", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page, taiwanTrip((places) => Object.assign(places.find((p) => p.id === "pier") ?? {}, { city: { name: "高雄市", lat: 22.7, lng: 120.3 } })));
    const dialog = await openShare(page);

    await logBox(dialog, "Pier-2 Art Center").click();

    await expect.poll(async () => (await cityAsks(page)).some((p) => near(p, points.pier))).toBe(true);
  });
});

// sharing.md, "Cities": how lookups stand is said in "City only".
test("says it is looking up cities while a lookup is out", async ({ page }) => {
  await cityFromStart(page, { afterMs: 2000 });
  await openTaiwan(page);
  const two = await shareLogs(page, "Taipei 101");
  await expect(two.getByText("Looking up cities…")).toBeVisible();
  await expect(two.getByText("Looking up cities…")).toHaveCount(0, { timeout: 5000 });
  await expect(two.getByText(/City not known/)).toHaveCount(0);
});

test("keeps the layout picked while cities arrive", async ({ page }) => {
  await cityFromStart(page, { afterMs: 2000 });
  await openTaiwan(page);
  // Chosen at first: a trip route. The user picks the postcard before the cities are known.
  const two = await shareLogs(page, "Taipei 101", "Pier-2 Art Center");
  await two.getByRole("radio", { name: "Postcard", exact: true }).click();
  await expect.poll(() => modelText(page), { timeout: 5000 }).toContain("臺北市");
  await expect(two.getByRole("radio", { name: "Postcard", exact: true })).toBeChecked();
});

test("offers a collage no place, time or title, only what it draws", async ({ page }) => {
  await cityFromStart(page);
  await openTaiwan(page);
  const one = await openShare(page);
  await one.getByRole("button", { name: "Select all", exact: true }).click();
  await one.getByRole("button", { name: "Next", exact: true }).click();
  const two = stepTwo(page);
  await two.getByRole("radio", { name: "Collage", exact: true }).click();

  await expect(two.getByRole("checkbox", { name: "TravelKept mark", exact: true })).toBeVisible();
  for (const name of ["City only", "Exact name", "Hidden"]) await expect(two.getByRole("radio", { name, exact: true })).toHaveCount(0);
  for (const name of ["Time", "Trip title", "Map"]) await expect(two.getByRole("checkbox", { name, exact: true })).toHaveCount(0);
});

test("offers no Share on an empty trip", async ({ page }) => {
  await openTaiwan(page, { ...taiwanTrip(), logs: [], photos: [] });
  await expect(page.getByRole("button", { name: "Trip menu" })).toBeVisible();
  await expect(shareButton(page)).toHaveCount(0);
});

// photo-import.md, "Looking up names": the dialog does not hold the lookup, and neither save undoes the other.
test("names places while the dialog is open, keeping the cities found too", async ({ page }) => {
  await cityFromStart(page);
  await poiFromStart(page, { otherwise: [], afterMs: 2000 });
  await openTaiwan(page, taiwanTrip((places) => Object.assign(places.find((p) => p.id === "spot") ?? {}, { lookUp: true })));
  await shareLogs(page, "Taipei 101");

  const place = async (id: string) => (await storedTripJson(page)).places.find((p) => p.id === id);
  await expect.poll(async () => await place("spot"), { timeout: 6000 }).not.toHaveProperty("lookUp");
  await expect(stepTwo(page)).toBeVisible();
  expect(await place("t101")).toHaveProperty("city");
});

test.describe("what the image never shows", () => {
  test("shows a log at an unnamed place with no place in exact mode, never its coordinates", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    const one = await openShare(page);
    // Only the unnamed point's log: a postcard, and nothing to name its place by.
    await one.getByRole("checkbox", { name: /^Photo 1 of 25\.04/ }).click();
    await one.getByRole("button", { name: "Next", exact: true }).click();
    const two = stepTwo(page);
    await expect(two.getByRole("radio", { name: "Postcard", exact: true })).toBeChecked();
    for (const place of ["Exact name", "Hidden"]) {
      await two.getByRole("radio", { name: place, exact: true }).click();
      await expect.poll(async () => (await settledModel(page)).texts.some((t) => t.role === "date")).toBe(true);
      const texts = (await settledModel(page)).texts;
      expect(texts.filter((t) => t.role === "place")).toEqual([]);
      const text = texts.map((t) => t.text).join("\n");
      expect(text).not.toMatch(/\d[.,]\d/);
      expect(text).not.toContain("25.04");
      expect(text).not.toContain("121.50");
    }
  });

  test("never shows a log's description", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    const two = await shareLogs(page, "Taipei 101");
    for (const place of ["City only", "Exact name", "Hidden"]) {
      await two.getByRole("radio", { name: place, exact: true }).click();
      await settledModel(page);
      expect(await modelText(page)).not.toContain("door code");
    }
  });

  // Select all while the photos are still being read ticks the one that then turns out not to be
  // here, which showed ticked though it is not counted (CI, January 2027). Every photo's file is
  // held back until the tap has landed, then let go, so the tap always comes while they are being
  // read: a fixed delay on each read made the test take nearly its whole time limit.
  test("shows a photo not on this device unticked after Select all while photos were being read", async ({ page }) => {
    await page.addInitScript(() => {
      const waiting: (() => void)[] = [];
      let open = false;
      Object.assign(window, { letPhotosGo: () => { open = true; for (const go of waiting.splice(0)) go(); } });
      const proto = FileSystemDirectoryHandle.prototype;
      const get = Reflect.get<FileSystemDirectoryHandle, "getFileHandle">(proto, "getFileHandle");
      proto.getFileHandle = async function (this: FileSystemDirectoryHandle, name: string, options?: FileSystemGetFileOptions) {
        // Only the app's reads wait, not the test's own writing of the photos into storage.
        if (!open && options?.create !== true && /\.(jpe?g|heic|webp|png)$/i.test(name)) await new Promise<void>((go) => waiting.push(go));
        return get.call(this, name, options);
      };
    });
    await cityFromStart(page);
    await openTaiwan(page);
    const one = await openShare(page);
    await one.getByRole("button", { name: "Select all", exact: true }).click();
    // Still being read, it can be ticked, and Select all ticks it.
    await expect(photoBox(one, 3, "Night snacks")).toBeChecked();
    await page.evaluate(() => { (window as unknown as { letPhotosGo: () => void }).letPhotosGo(); });
    await expect(photoBox(one, 3, "Night snacks")).not.toBeChecked();
    await expect(photoBox(one, 3, "Night snacks")).toBeDisabled();
  });

  test("leaves out photos that are not on this device", async ({ page }) => {
    await cityFromStart(page);
    await openTaiwan(page);
    const one = await openShare(page);
    await one.getByRole("button", { name: "Select all", exact: true }).click();
    await expect(photoBox(one, 3, "Night snacks")).not.toBeChecked();
    await one.getByRole("button", { name: "Next", exact: true }).click();
    await stepTwo(page).getByRole("radio", { name: "Collage", exact: true }).click();
    await expect.poll(async () => (await settledModel(page)).photos.length).toBeGreaterThan(0);
    expect((await settledModel(page)).photos.map((p) => p.id)).not.toContain("rx");
  });
});

// spec/features/timeline.md, "Read-only view", named here by this change: Share is offered in the
// demo and the read-only view, since an image saves nothing. Cities are kept in memory only, so a
// reopened dialog asks again. (The read-only view of a shared trip is not built yet; the demo is the
// same view.)
test.describe("the demo", () => {
  test("offers Share, saves nothing on the device, and keeps its cities in memory only", async ({ page }) => {
    await cityFromStart(page);
    await page.goto("/?demo");
    await expect(page.getByRole("heading", { name: "Japan & Hawaii" })).toBeVisible();
    await expect(shareButton(page)).toBeVisible();

    const two = await shareLogs(page, "Nara Park");
    await settledModel(page);
    const download = page.waitForEvent("download");
    await two.getByRole("button", { name: "Download", exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(/^Japan & Hawaii .*\.jpg$/);
    await expect.poll(async () => (await cityAsks(page)).length).toBe(1);
    expect(await storedNames(page)).toEqual([]);

    // Back works in the demo too.
    await page.goBack();
    await expect(stepOne(page)).toBeVisible();
    await page.goForward();
    await expect(stepOne(page)).toBeVisible();
    await stepOne(page).getByRole("button", { name: "Next", exact: true }).click();

    // Closed and opened again: the city found before was not kept.
    await two.getByRole("button", { name: "Close", exact: true }).click();
    const again = await openShare(page);
    await logBox(again, "Nara Park").click();
    await expect.poll(async () => (await cityAsks(page)).length).toBe(2);
    expect(await storedNames(page)).toEqual([]);
  });
});
