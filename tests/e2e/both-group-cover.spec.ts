import { expect, test, type Page } from "@playwright/test";
import {
  card, chooseCoverFor, closeLog, coverChoice, coverLabel, coverTrip, expectScene, group, groupCoverLabel, groupMarker, hall, openCoverTrip, openLogViewer, palaceCard, savedCovers, setAsCover, useAutomatic,
} from "./cover-shared";
import { onPhone } from "./edit-helpers";
import { anyViewer, closeViewer, groupThumbnails, hideStops, largePhoto, openGroup, palaceGroup, showStops } from "./group-helpers";

// A group's own cover, what the layout decides: spec/features/timeline.md, "A log's own cover" (for
// a stop of a group, and in the viewer opened from a group, "Set as cover" offers "Cover of <log>"
// and "Cover of <group>"; the labels "Cover", "Group cover"; "Use automatic cover of <name>" when
// both show), "A group's own cover" (its marker, the first photo of its card, the one an open group
// starts on; the other tiles keep each stop's own cover); spec/features/map.md, "Groups on the map"
// (the square shows the group's cover). What is saved and when a group's cover goes is in
// one-group-cover.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** The palace trip, its group expanded so its stops' cards show. */
async function openPalace(page: Page, covers: Record<string, string> = {}): Promise<void> {
  await openCoverTrip(page, coverTrip([palaceGroup], covers));
  await showStops(palaceCard(page)).click();
  await expect(hideStops(page)).toBeVisible();
  await expect(card(page, "hall")).toBeVisible();
}

// "Set as cover offers two choices, named with the log's title as its card shows it and the
// group's name"; "A group's cover ... shows as the group's marker on the map, as the first photo of
// its card ... The other tiles of its card keep each stop's own cover".
test("a stop's photo can be the group's cover: the square and the group's card show it, the stop keeps its own", async ({ page }) => {
  await openPalace(page);
  // By the rule, the first stop's cover: a1, the skyline; shown with the group closed, as after.
  await hideStops(page).click();
  await expectScene(groupMarker(page), "skyline");
  await expectScene(palaceCard(page), "skyline");
  await shot(page, "group-cover-card-before.png");
  await showStops(palaceCard(page)).click();

  await openLogViewer(page, "hall", hall, 3);
  await setAsCover(page).click();
  await expect(coverChoice(page, hall)).toBeVisible();
  await expect(coverChoice(page, group)).toBeVisible();
  await shot(page, "group-cover-choices.png");
  await coverChoice(page, group).click();

  await expect(groupCoverLabel(page)).toBeVisible();
  await expect(coverLabel(page)).toHaveCount(0);
  await expect(useAutomatic(page)).toBeVisible();
  // Still offered for the log, "leaving out one the photo already is".
  await expect(setAsCover(page)).toBeVisible();
  await setAsCover(page).click();
  await expect(coverChoice(page, hall)).toBeVisible();
  await expect(coverChoice(page, group)).toHaveCount(0);
  await setAsCover(page).click();
  await expect(coverChoice(page, hall)).toHaveCount(0);
  await expect(anyViewer(page)).toBeVisible();
  await expectScene(groupMarker(page), "hill");
  await shot(page, "group-cover-chosen-viewer.png");
  await expect.poll(async () => await savedCovers(page)).toEqual({ logs: {}, groups: { [palaceGroup.id]: "h3" } });

  await closeLog(page);
  await expectScene(palaceCard(page), "hill");
  // The stop's own card keeps its own cover, h1.
  // On a desktop the stop's card shows the photo its viewer was left on ("It opens on the photo the
  // card shows, moves the card's photo with it"), so there its own cover is read after the reload.
  if (onPhone()) await expectScene(card(page, "hall"), "sea");
  // Shown as before, with the group closed: its square and the first photo of its card.
  await hideStops(page).click();
  await expectScene(groupMarker(page), "hill");
  await shot(page, "group-cover-card.png");
  await showStops(palaceCard(page)).click();

  await page.reload();
  await expectScene(groupMarker(page), "hill");
  await expectScene(palaceCard(page), "hill");
  await showStops(palaceCard(page)).click();
  await expectScene(card(page, "hall"), "sea");
});

// "in the viewer opened from a group ("A group in the timeline", "The photo viewer"), the control
// covers the group too"; "the one an open group starts on".
test("the viewer opened from the group sets the group's cover, which the open group then starts on", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup]));
  const open = await openGroup(page, palaceCard(page), group, /^Forbidden City · /);
  // a1, a2, h1, h2, h3: the hall's third photo is the group's fifth.
  await groupThumbnails(open).nth(4).click();
  await largePhoto(open).click();
  await expect(anyViewer(page)).toBeVisible();
  await chooseCoverFor(page, group);
  await expect(groupCoverLabel(page)).toBeVisible();
  // The open group frames its stops, where the map shows their own pins, not its square; the
  // square's photo is checked once the group is closed (above).
  await shot(page, "group-cover-group-viewer.png");
  await expect.poll(async () => (await savedCovers(page)).groups).toEqual({ [palaceGroup.id]: "h3" });

  await page.reload();
  const again = await openGroup(page, palaceCard(page), group, /^Forbidden City · /);
  await expect(largePhoto(again)).toHaveAccessibleName(/^Photo 5 of 9\b/);
});

// "The labels say "Cover", "Group cover" or both, and each chosen cover has its own "Use automatic
// cover", named the same way when both show".
test("a photo that is both covers says so, and each goes back to automatic on its own", async ({ page }) => {
  await openPalace(page, { hall: "h3", [`group:${palaceGroup.id}`]: "h3" });
  await expectScene(groupMarker(page), "hill");

  await openLogViewer(page, "hall", hall, 3);
  await expect(coverLabel(page)).toBeVisible();
  await expect(groupCoverLabel(page)).toBeVisible();
  await expect(setAsCover(page)).toHaveCount(0);
  await expect(useAutomatic(page, hall)).toBeVisible();
  await expect(useAutomatic(page, group)).toBeVisible();
  // Each named button reads whole, on one line, inside the screen with Close, at either size.
  for (const button of [useAutomatic(page, hall), useAutomatic(page, group), closeViewer(page)]) {
    const fit = await button.evaluate((b) => ({ cut: b.scrollWidth > b.clientWidth, tall: b.getBoundingClientRect().height, right: b.getBoundingClientRect().right, screen: document.documentElement.clientWidth }));
    expect(fit.cut).toBe(false);
    expect(fit.tall).toBeLessThan(48);
    expect(fit.right).toBeLessThanOrEqual(fit.screen);
  }
  await shot(page, "group-cover-both.png");

  await useAutomatic(page, group).click();
  await expect(groupCoverLabel(page)).toHaveCount(0);
  await expect(coverLabel(page)).toBeVisible();
  await expect(useAutomatic(page)).toBeVisible();
  await expectScene(groupMarker(page), "skyline");
  await expect.poll(async () => await savedCovers(page)).toEqual({ logs: { hall: "h3" }, groups: {} });
});
