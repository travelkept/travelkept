import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, kyotoAndTokyo, releaseWrites, type Stored } from "./add-place-helpers";
import { dropFiles } from "./drop-helpers";
import { addControl, allowDecodes, chooseImport, createTrip, expectAddingWaits, fixturePaths, holdDecodes, importFiles, importProgress, installDecodeGate, oldProgressSeen, progressBar, progressCount, progressSeen, progressStates, releaseDecodes, tripName, watchProgress } from "./import-helpers";
import { isPhone, mapArea, makeCurrent, openStoredTrip, pin } from "./map-helpers";
import { shot } from "./pick-helpers";
import { summary, twoVisits, countsOf, installSaveFailure, failSaving } from "./import-progress-shared";

// An import's progress: spec/features/timeline.md, "Layout" and "Adding to a trip" ("While photos
// import"); spec/features/photo-import.md, "Choosing photos" (the count) and "After import" (the
// to-do list is not offered while photos import). While photos import, the progress takes the
// place of the empty panel, or of the cards: "Importing photos", "3 of 12" and a bar, then
// "Placing photos…" while the photos are placed and saved, until the summary opens.
//
// The steps can be quick, so the browser's decoding of pictures and its writes are held, as a slow
// device would hold them, to look at each step; every state shown is also recorded as it appears.
test.use({ timezoneId: "Asia/Taipei" });

const duringTrip = new Date("2026-10-22T05:30:00Z");

async function openTrip(page: Page, stored: Stored = kyotoAndTokyo): Promise<void> {
  await page.clock.setFixedTime(duringTrip);
  await openStoredTrip(page, stored);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}
const importingHeading = (page: Page) => page.getByRole("heading", { name: "Importing photos", exact: true });
const placingHeading = (page: Page) => page.getByRole("heading", { name: "Placing photos…", exact: true });
const mapHint = (page: Page) => mapArea(page).getByText("Your places will appear here", { exact: true });
const cardsShown = (page: Page) => page.locator("[data-log-id]").filter({ visible: true });
const todoButton = (page: Page) => page.getByRole("button", { name: /^To do · / });
const todoHeading = (page: Page) => page.getByRole("heading", { name: "To do", exact: true });

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

/** The log is current and its card in view: on a phone in the middle of the row. */
async function expectCurrentInView(page: Page, logId: string, placeName: string) {
  const card = page.locator(`[data-log-id="${logId}"]`);
  await expect(pin(page, placeName)).toHaveAttribute("aria-current", "location");
  if (!isPhone()) await expect(card).toHaveAttribute("aria-current", "true");
  await expect(card).toBeInViewport();
  if (isPhone()) {
    // The row scrolls there smoothly, so its place is read until the scroll has ended.
    const width = page.viewportSize()?.width ?? 0;
    await expect.poll(async () => { const shown = await box(card); return Math.abs(shown.x + shown.width / 2 - width / 2) / shown.width; }, { message: "in the middle of the row" }).toBeLessThan(0.5);
  }
}

/** The share of the element's pixels drawn in a saturated colour, as the bar's filled part is. */
async function colouredShare(page: Page, element: Locator): Promise<number> {
  const png = (await element.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2d context");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let coloured = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const [r = 0, g = 0, b = 0] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (Math.max(r, g, b) - Math.min(r, g, b) > 60) coloured += 1;
    }
    return coloured / (pixels.length / 4);
  }, png);
}

/** How full the bar is, 0 to 1, or undefined when it shows no amount. */
const barFilled = (bar: Locator) =>
  bar.evaluate((el) => {
    if (el instanceof HTMLProgressElement) return el.position < 0 ? undefined : el.position;
    const [now, max] = [el.getAttribute("aria-valuenow"), el.getAttribute("aria-valuemax") ?? "100"];
    return now === null ? undefined : Number(now) / Number(max);
  });

/**
 * Checks the progress is where the timeline would be: on a phone the panel along the bottom,
 * under the map; on a desktop the timeline's column, left of the map and under the title.
 */
async function expectWhereTheTimelineWouldBe(page: Page, title: string): Promise<void> {
  const [panel, map] = [await box(importProgress(page)), await box(mapArea(page))];
  if (isPhone()) {
    const v = page.viewportSize();
    if (!v) throw new Error("no viewport");
    expect(panel.y + panel.height, "the panel reaches the bottom").toBeGreaterThanOrEqual(v.height - 24);
    expect(panel.width, "the panel spans the screen").toBeGreaterThanOrEqual(v.width * 0.85);
    expect(panel.y, "the panel is in the lower part").toBeGreaterThan(v.height / 2);
    expect(map.y, "the map is above it").toBeLessThan(panel.y);
  } else {
    const heading = await box(page.getByRole("heading", { name: title }));
    expect(panel.x + panel.width, "left of the map").toBeLessThanOrEqual(map.x + 1);
    expect(panel.y, "under the title").toBeGreaterThanOrEqual(heading.y + heading.height);
  }
}

// ---- An empty trip.

test("shows the import's progress in place of the empty trip's panel, then Placing photos…, until the summary opens", async ({ page }) => {
  await installDecodeGate(page);
  await installWriteGate(page);
  await createTrip(page);
  const paths = fixturePaths();
  const total = paths.length;
  await watchProgress(page);

  await holdDecodes(page);
  await chooseImport(page, paths);
  await allowDecodes(page, 2);

  // Reading: "Importing photos", how many files are done and a bar filling up.
  await expect(importingHeading(page)).toBeVisible();
  await expect(progressCount(page)).toHaveText(new RegExp(`^[1-9]\\d* of ${String(total)}$`));
  await expect(progressBar(page)).toBeVisible();
  // Read again until the count and the bar are from the same moment: a held file can finish
  // between the two reads.
  await expect
    .poll(async () => {
      const done = Number(/^(\d+)/.exec((await progressCount(page).textContent()) ?? "")?.[1]);
      const filled = await barFilled(progressBar(page));
      return filled === undefined ? Number.NaN : Math.abs(filled - done / total);
    }, { message: "the bar shows how many are done" })
    .toBeLessThan(0.005);
  // In place of the empty panel; the map stays as it was.
  await expect(page.getByText("No photos yet", { exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Import photos", exact: true })).toBeHidden();
  await expect(page.getByText("Add a place by hand", { exact: true })).toBeHidden();
  await expect(mapHint(page)).toBeVisible();
  await expectWhereTheTimelineWouldBe(page, tripName);
  await shot(page, "import-progress-reading.png");

  // Placing: once every file is read, until the photos are placed and saved.
  await holdWrites(page);
  await releaseDecodes(page);
  await expect(placingHeading(page)).toBeVisible({ timeout: 30_000 });
  await expect(importingHeading(page)).toHaveCount(0);
  await expect(importProgress(page).getByRole("progressbar")).toBeVisible();
  await expect(summary(page)).toHaveCount(0);
  await expect(page.getByText("No photos yet", { exact: true })).toBeHidden();
  await expectWhereTheTimelineWouldBe(page, tripName);
  await shot(page, "import-progress-placing.png");

  await releaseWrites(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect(importProgress(page)).toHaveCount(0);
  await expect(progressBar(page)).toHaveCount(0);

  const states = await progressStates(page);
  expect(states.at(-1), states.join(", ")).toBe("Placing photos…");
  expect(states.filter((s) => s === "Placing photos…"), "placing comes once, after reading").toHaveLength(1);
  countsOf(states, total);
  // The small "Importing 3 of 12" over the map is no more.
  expect(await oldProgressSeen(page)).toEqual([]);
});

// ---- A trip with logs.

test("shows the import's progress in place of the cards, keeps adding waiting, and brings the cards back with the import's first log current and in view", async ({ page }) => {
  await installDecodeGate(page);
  await installWriteGate(page);
  await openTrip(page);
  // A later log is current, scrolled to first.
  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await expect(cardsShown(page)).toHaveCount(kyotoAndTokyo.logs.length);
  await watchProgress(page);

  await holdDecodes(page);
  await chooseImport(page, fixturePaths(twoVisits));
  await allowDecodes(page, 1);

  await expect(importingHeading(page)).toBeVisible();
  await expect(progressCount(page)).toHaveText(`1 of ${String(twoVisits.length)}`);
  await expect(progressBar(page)).toBeVisible();
  await expect(cardsShown(page)).toHaveCount(0);
  await expectAddingWaits(page);
  if (isPhone()) await expect(addControl(page)).toBeHidden();
  else await expect(addControl(page)).toBeDisabled();
  // The map stays as it was.
  await expect(pin(page, "Tokyo Tower")).toBeVisible();
  await expectWhereTheTimelineWouldBe(page, kyotoAndTokyo.trip.name);
  await shot(page, "import-progress-cards.png");

  await holdWrites(page);
  await releaseDecodes(page);
  await expect(placingHeading(page)).toBeVisible({ timeout: 30_000 });
  // The bar is named as the panel's heading reads, and shows it is working: some of it is
  // coloured, not an empty track.
  const placingBar = importProgress(page).getByRole("progressbar", { name: "Placing photos…", exact: true });
  await expect(placingBar).toBeVisible();
  expect(await colouredShare(page, placingBar), "the bar shows it is working").toBeGreaterThan(0.1);
  await expect(cardsShown(page)).toHaveCount(0);
  await shot(page, "import-progress-cards-placing.png");
  await releaseWrites(page);

  // The cards come back when the summary opens.
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect(importProgress(page)).toHaveCount(0);
  await expect(cardsShown(page)).toHaveCount(kyotoAndTokyo.logs.length + 2);
  await summary(page).getByRole("button", { name: "Close" }).click();

  // The import placed photos, so its first log is current (photo-import.md, "After import"), and
  // its card is in view: on a phone in the middle of the row.
  const first = page.locator("[data-log-id]").filter({ hasText: "25.033, 121.500" }).first();
  await expectCurrentInView(page, (await first.getAttribute("data-log-id")) ?? "", "25.033, 121.500");
  if (isPhone()) await expect(addControl(page)).toBeVisible();
  else await expect(addControl(page)).toBeEnabled();
  expect(await oldProgressSeen(page)).toEqual([]);
});

test("shows the error and the cards as they were when saving fails while photos are placed", async ({ page }) => {
  await installSaveFailure(page);
  await openTrip(page);
  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await failSaving(page);
  await watchProgress(page);

  await chooseImport(page, fixturePaths(twoVisits));

  await expect(page.getByRole("alert")).toContainText("Couldn't save the imported photos", { timeout: 30_000 });
  expect(await progressStates(page)).toContain("Placing photos…");
  await expect(importProgress(page)).toHaveCount(0);
  await expect(cardsShown(page)).toHaveCount(kyotoAndTokyo.logs.length);
  await expect(summary(page)).toHaveCount(0);
  await expectCurrentInView(page, "tower", "Tokyo Tower");
  if (isPhone()) await expect(addControl(page)).toBeVisible();
  else await expect(addControl(page)).toBeEnabled();
});

// ---- The to-do list: "An open to-do list closes when an import starts, and 'To do' is not
// offered while it runs; it comes back when the summary opens."

test("closes an open to-do list when an import starts, and offers To do again when the summary opens", async ({ page }) => {
  await installDecodeGate(page);
  await createTrip(page);
  // A photo whose location the phone removed stays on the list; the photo imported next, ten
  // hours earlier, does not place it.
  await importFiles(page, fixturePaths(["gps-zeroed.jpg"]));
  await summary(page).getByRole("button", { name: "Open to-do list (1)" }).click();
  await expect(todoHeading(page)).toBeVisible();

  await holdDecodes(page);
  // A desktop starts it from Add beside the list; a phone's list covers the screen and hides the
  // "+", so there photos are dropped on the list.
  if (isPhone()) expect(await dropFiles(page, todoHeading(page), ["gps-and-zone.jpg"]), "the app takes the drop").toEqual({ over: true, drop: true });
  else await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(importingHeading(page)).toBeVisible();
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(todoButton(page)).toBeHidden();
  await shot(page, "import-progress-todo-closed.png");

  await releaseDecodes(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect(importProgress(page)).toHaveCount(0);
  await expect(todoButton(page)).toBeVisible();
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(todoButton(page)).toBeVisible();
  expect(await progressSeen(page)).not.toEqual([]);
});

// timeline.md, "Adding to a trip": a log's sheet open when an import starts (photos dropped on a
// narrow window) gives way to the progress, and is back when the import ends, unless the import
// placed photos (photo-import.md, "After import"). This photo has no place.
test("hides an open log's sheet while photos import, and shows it again after an import that placed nothing", async ({ page }) => {
  test.skip(!isPhone(), "the sheet is the phone's way of opening a log");
  await installDecodeGate(page);
  await openTrip(page);
  await page.locator('[data-log-id="tower"]').click();
  const sheet = page.getByRole("dialog", { name: "Tokyo Tower" });
  await expect(sheet).toBeVisible();

  await holdDecodes(page);
  expect(await dropFiles(page, sheet, ["no-gps-moved.jpg"]), "the app takes the drop").toEqual({ over: true, drop: true });
  await expect(importingHeading(page)).toBeVisible();
  await expect(sheet).toHaveCount(0);

  await releaseDecodes(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeVisible();
});

test("shows the import's first log instead of the sheet open before, when the import placed photos", async ({ page }) => {
  test.skip(!isPhone(), "the sheet is the phone's way of opening a log");
  await installDecodeGate(page);
  await openTrip(page);
  await page.locator('[data-log-id="tower"]').click();
  const sheet = page.getByRole("dialog", { name: "Tokyo Tower" });
  await expect(sheet).toBeVisible();

  await holdDecodes(page);
  expect(await dropFiles(page, sheet, ["gps-and-zone.jpg"]), "the app takes the drop").toEqual({ over: true, drop: true });
  await expect(importingHeading(page)).toBeVisible();
  await expect(sheet).toHaveCount(0);

  await releaseDecodes(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByLabel("Map", { exact: true }).getByRole("button", { name: "25.033, 121.500", exact: true })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("region", { name: "Logs by day" })).toBeVisible();
});

// timeline.md, "Layout": when the cards come back after the to-do list, the current log is in view.
test("brings the current card back into view when the to-do list closes", async ({ page }) => {
  const withTodo: Stored = { ...kyotoAndTokyo, logs: kyotoAndTokyo.logs.map((l) => (l.id === "temple" ? { ...l, todo: ["choose-between-candidates"] } : l)) };
  await openTrip(page, withTodo);
  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");

  await todoButton(page).click();
  await expect(todoHeading(page)).toBeVisible();
  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expect(todoHeading(page)).toHaveCount(0);

  await expectCurrentInView(page, "tower", "Tokyo Tower");
});
