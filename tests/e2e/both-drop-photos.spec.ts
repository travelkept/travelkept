import { expect, test, type Locator, type Page } from "@playwright/test";
import { kyotoAndTokyo } from "./add-place-helpers";
import { dragEvent, dragOver, dropFiles, dropOverlay, filesToDrop } from "./drop-helpers";
import { createTrip, emptyPanel, progressSeen, watchProgress } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { shot } from "./pick-helpers";
import { openTrip, summary, cards, dropOnMap } from "./drop-photos-shared";

// Dragging photos onto the trip screen: spec/features/photo-import.md, "Choosing photos" (anywhere
// on the screen, the overlay, what is skipped and counted, when a drop does nothing and never
// reaches the browser) and "After import" (the summary's count of files skipped). Dropping works
// whichever arrangement the window shows, so every case runs at both sizes. Folders cannot be
// built in a page, so their walk is unit-tested in src/ui/dropped-files.test.ts; the signatures
// that tell a photo from another file are unit-tested in src/providers/photo-reader.test.ts.
//
// The summary's line for skipped files reads "1 file skipped: not a photo" and "2 files skipped:
// not photos".
test.use({ timezoneId: "Asia/Taipei" });

/**
 * Whether the element holding `text` belongs to something covering the whole window: each corner
 * of the window, a little inside, is that thing.
 */
function coversWindow(text: Locator): Promise<boolean> {
  return text.evaluate((el) => {
    const { innerWidth: w, innerHeight: h } = window;
    const corners = [[4, 4], [w - 4, 4], [4, h - 4], [w - 4, h - 4]] as const;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const r = e.getBoundingClientRect();
      if (r.left > 1 || r.top > 1 || r.right < w - 1 || r.bottom < h - 1) continue;
      const cover = e;
      return corners.every(([x, y]) => cover.contains(document.elementFromPoint(x, y)));
    }
    return false;
  });
}

// ---- The overlay.

test("shows Drop photos to import over the whole screen while files are dragged over the trip, and hides it when they leave", async ({ page }) => {
  await createTrip(page);
  const transfer = await filesToDrop(page, ["gps-and-zone.jpg"]);

  await dragOver(mapArea(page), transfer);

  await expect(dropOverlay(page)).toBeVisible();
  expect(await coversWindow(dropOverlay(page)), "the overlay covers the whole screen").toBe(true);
  await shot(page, "drop-overlay.png");

  await dragEvent(mapArea(page), "dragleave", transfer);
  await expect(dropOverlay(page)).toBeHidden();
  await expect(summary(page)).toHaveCount(0);
});

const targets: [string, (page: Page) => Locator][] = [
  ["the map", (page) => mapArea(page)],
  ["the timeline", (page) => page.getByRole("region", { name: "Logs by day" })],
  ["the title", (page) => page.getByRole("heading", { name: kyotoAndTokyo.trip.name })],
];
for (const [where, target] of targets) {
  test(`imports a photo dropped on ${where} of a trip with logs`, async ({ page }) => {
    await openTrip(page);

    const cancelled = await dropFiles(page, target(page), ["gps-and-zone.jpg"]);

    expect(cancelled).toEqual({ over: true, drop: true });
    await expect(summary(page)).toHaveAccessibleName("1 photo imported", { timeout: 30_000 });
    await summary(page).getByRole("button", { name: "Close" }).click();
    await expect(cards(page)).toHaveCount(kyotoAndTokyo.logs.length + 1);
  });
}

// ---- What is not a photo: "A file is a photo when the browser calls it an image, or its signature
// names an image format"; others "are skipped, and the summary says how many".

test("skips a dropped file that is not a photo, saying 1 file skipped", async ({ page }) => {
  await createTrip(page);
  await watchProgress(page);

  await dropOnMap(page, ["gps-and-zone.jpg", "notes.txt"]);

  await expect(summary(page)).toHaveAccessibleName("1 photo imported", { timeout: 30_000 });
  await expect(summary(page)).toContainText("1 file skipped: not a photo");
  await expect(summary(page)).not.toContainText("Not imported");
  // "The progress counts every file chosen or dropped, skipped ones too."
  const progress = await progressSeen(page);
  expect(progress.length).toBeGreaterThan(0);
  expect(progress.every((p) => p.endsWith(" of 2")), progress.join(", ")).toBe(true);
  await shot(page, "summary-skipped.png");
});

// "A drop with no photos in it ... still ends with the summary, saying that nothing was imported
// and how many files were skipped."
test("shows the summary for a drop with no photos in it, saying nothing was imported and how many files were skipped", async ({ page }) => {
  await createTrip(page);

  await dropOnMap(page, ["notes.txt", "clip.mp4"]);

  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect(summary(page)).toHaveAccessibleName(/^(0|No) photos imported$/);
  await expect(summary(page)).toContainText("2 files skipped: not photos");
  await shot(page, "summary-all-skipped.png");
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(cards(page)).toHaveCount(0);
  await expect(emptyPanel(page)).toBeVisible();
});
