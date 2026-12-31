import { expect, test, type Locator, type Page } from "@playwright/test";
import { boxesNow } from "./layout-helpers";
import { onPhone } from "./edit-helpers";
import { anyViewer, closeViewer, groupCard, largePhoto, openGroup } from "./group-helpers";
import {
  anyCoverControl, card, closeLog, coverLabel, coverTrip, expectScene, hall, hallPin, openCoverTrip, openLogViewer, savedCovers, setAsCover, useAutomatic,
} from "./cover-shared";

// A log's own cover, what the layout decides: spec/features/timeline.md, "A log's own cover" (the
// control in the photo viewer opened from a log's card on a desktop or its sheet on a phone; "Set as
// cover", "Cover", "Use automatic cover"; the card and the pin follow without the viewer closing),
// "Layout" (the viewer's head: the photo's time and position, the log's cover control where it is
// offered, and Close) and "Read-only view" (no choosing a cover); the pin, spec/features/map.md.
// What is saved, merged, moved and refused, the same at either size, is in one-log-cover.spec.ts;
// the rules with many cases in src/domain/cover.test.ts and src/ui/shown-photos.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
/** Waits until every picture in `where` has loaded, so a screenshot shows none blank. */
const photosLoaded = (where: Locator) =>
  expect.poll(() => where.locator("img").evaluateAll((imgs) => imgs.every((i) => i instanceof HTMLImageElement && i.complete && i.naturalWidth > 0))).toBe(true);

// "On the photo that is the cover by the rule it is a plain "Cover" label, with no button ... On a
// photo that is not the log's cover it is a "Set as cover" button"; "Layout": the head shows "the
// photo's time and position, the log's cover control where it is offered and Close".
test("the viewer says Cover on the rule's cover, and offers Set as cover beside Close on another photo", async ({ page }) => {
  await openCoverTrip(page, coverTrip());

  await openLogViewer(page, "hall", hall, 1);
  await expect(coverLabel(page)).toBeVisible();
  await expect(setAsCover(page)).toHaveCount(0);
  await expect(useAutomatic(page)).toHaveCount(0);
  await shot(page, "log-cover-automatic.png");
  await closeLog(page);

  await openLogViewer(page, "hall", hall, 2);
  await expect(setAsCover(page)).toBeVisible();
  await expect(coverLabel(page)).toHaveCount(0);
  // In the head, on Close's line.
  const [set, close] = await boxesNow(setAsCover(page), closeViewer(page));
  if (!set || !close) throw new Error("the control or Close is not on screen");
  expect(Math.abs(set.y + set.height / 2 - (close.y + close.height / 2)), "Set as cover sits on Close's line").toBeLessThan(Math.max(set.height, close.height));
  await shot(page, "log-cover-set-button.png");
});

// "Choosing a cover ... is saved at once as an edit of the log. The card, the pin and the group's
// marker and card follow without the viewer closing"; "On the chosen cover it is the label "Cover"
// and a "Use automatic cover" button".
test("setting a photo as the cover shows it on the place's pin at once, then on the card and after a reload", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  // By the rule, the hall's earliest photo, h1 (the sea).
  await expectScene(card(page, "hall"), "sea");
  await expectScene(hallPin(page), "sea");
  await card(page, "hall").evaluate((el) => { el.scrollIntoView({ block: "center", inline: "center" }); });
  await photosLoaded(card(page, "hall"));
  await shot(page, "log-cover-card-before.png");

  await openLogViewer(page, "hall", hall, 3);
  await setAsCover(page).click();
  await expect(coverLabel(page)).toBeVisible();
  await expect(useAutomatic(page)).toBeVisible();
  await expect(setAsCover(page)).toHaveCount(0);
  await expect(anyViewer(page)).toBeVisible();
  // h3, the hill, on the pin while the viewer is still open.
  await expectScene(hallPin(page), "hill");
  await shot(page, "log-cover-chosen-viewer.png");
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ hall: "h3" });

  await closeLog(page);
  await expectScene(card(page, "hall"), "hill");
  if (!onPhone()) await card(page, "hall").evaluate((el) => { el.scrollIntoView({ block: "center" }); });
  await shot(page, "log-cover-card.png");

  await page.reload();
  await expectScene(card(page, "hall"), "hill");
  await expectScene(hallPin(page), "hill");
  // After the reload, nothing left over from the viewer: the card opens on its cover.
  await card(page, "hall").evaluate((el) => { el.scrollIntoView({ block: "center", inline: "center" }); });
  await photosLoaded(card(page, "hall"));
  await shot(page, "log-cover-card-reloaded.png");
  // The rule's photo is now one like any other: it can be set as the cover.
  await openLogViewer(page, "hall", hall, 1);
  await expect(setAsCover(page)).toBeVisible();
  await expect(coverLabel(page)).toHaveCount(0);
});

// "a "Use automatic cover" button, which returns the log to the rule".
test("Use automatic cover returns the pin and the card to the rule's photo, and the file to no cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3" }));
  await expectScene(card(page, "hall"), "hill");
  await expectScene(hallPin(page), "hill");

  await openLogViewer(page, "hall", hall, 3);
  await expect(coverLabel(page)).toBeVisible();
  await useAutomatic(page).click();
  // h3 is no longer the cover, and not the rule's.
  await expect(setAsCover(page)).toBeVisible();
  await expect(useAutomatic(page)).toHaveCount(0);
  await expect(coverLabel(page)).toHaveCount(0);
  await expectScene(hallPin(page), "sea");
  await shot(page, "log-cover-automatic-again.png");
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({});

  await closeLog(page);
  await page.reload();
  await expectScene(card(page, "hall"), "sea");
  await expectScene(hallPin(page), "sea");
});

// "Read-only view": "no choosing a cover of a log or a group"; "The demo trip is the same".
test("the demo's photo viewer has no cover control", async ({ page }) => {
  await page.goto("/?demo");
  await openLogViewer(page, "kasuga", "Kasuga-taisha", 1);
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyCoverControl(page)).toHaveCount(0);
  await closeLog(page);
  await openLogViewer(page, "kasuga", "Kasuga-taisha", 2);
  await expect(anyCoverControl(page)).toHaveCount(0);
  await shot(page, "log-cover-demo.png");
  await closeLog(page);

  // Nor in the viewer opened from a group.
  const open = await openGroup(page, groupCard(page, "Tōdai-ji"), "Tōdai-ji", /^Tōdai-ji · \d\d:\d\d–\d\d:\d\d$/);
  await largePhoto(open).click();
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyCoverControl(page)).toHaveCount(0);
});
