import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  aTitle, card, changeCover, closePicker, closeSheet, coverTrip, expectNotPressed, expectPressed, expectScene, group, groupMarker, hall, openCoverTrip, openGroupPicker, openLogPicker,
  palaceCard, picker, pickCover, pickerTiles, savedCovers, tile,
} from "./cover-shared";
import { onPhone } from "./edit-helpers";
import { anyViewer, groupThumbnails, hideStops, largePhoto, openGroup, palaceGroup, showStops } from "./group-helpers";

// A group's own cover, what the layout decides: spec/features/timeline.md, "A group's own cover"
// ("Change cover": the open group's large photo, in a phone's group sheet and on a desktop's group
// card, carries the button; a phone's collapsed group card has none; its picker is a log's with the
// group's name under its title, "Automatic" showing the first stop's cover, chosen or by the rule,
// then every photo of the group named "Photo 5 of 9, Hall of Supreme Harmony, 11:55"; the group's
// card, marker and open group follow; its marker, the first photo of its card, the one an open
// group starts on; the other tiles keep each stop's own cover), "A log's own cover" (a stop carries
// only its log's button; the first stop's cover is the group's when it has none), "A group in the
// timeline" ("Its card", "Opening a group"); spec/features/map.md, "Groups on the map" (the square
// shows the group's cover). What is saved and when a group's cover goes is in
// one-group-cover.spec.ts; the desktop's expanded group in desktop-group-cover.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
/** Waits until every picture in `where` has loaded, so a screenshot shows none blank. */
const photosLoaded = (where: Locator) =>
  expect.poll(() => where.locator("img").evaluateAll((imgs) => imgs.every((i) => i instanceof HTMLImageElement && i.complete && i.naturalWidth > 0))).toBe(true);

/** The palace trip, its group expanded so its stops' cards show. */
async function openPalace(page: Page, covers: Record<string, string> = {}): Promise<void> {
  await openCoverTrip(page, coverTrip([palaceGroup], covers));
  await showStops(palaceCard(page)).click();
  await expect(hideStops(page)).toBeVisible();
  await expect(card(page, "hall")).toBeVisible();
}

// "The open group's large photo ... carries the same "Change cover" button ...; a phone's collapsed
// group card in the row has none. Its picker is a log's, with the group's name under its title ...
// A choice is saved at once as an edit of the group ..., and the group's card, marker and open
// group follow"; "the other tiles of its card keep each stop's own cover".
test("the open group's Change cover sets the group's cover: the open group, the card and the square show it, the stop keeps its own", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup]));
  // By the rule, the first stop's cover: a1, the skyline.
  await expectScene(groupMarker(page), "skyline");
  await expectScene(palaceCard(page), "skyline");
  await photosLoaded(palaceCard(page));
  await shot(page, "group-cover-card-before.png");
  if (onPhone()) await expect(changeCover(palaceCard(page)), "none on a phone's collapsed group card").toHaveCount(0);

  const open = await openGroup(page, palaceCard(page), group, /^Forbidden City · /);
  await expect(changeCover(open)).toBeVisible();
  await shot(page, "group-cover-button.png");
  await changeCover(open).click();
  await expect(picker(page)).toBeVisible();
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(picker(page)).toContainText("Change cover");
  await expect(picker(page)).toContainText(group);
  // Automatic, then the nine photos of the group in the open group's order: a1, a2, h1, h2, h3, ...
  await expect(pickerTiles(page)).toHaveCount(10);
  await expect(pickerTiles(page).first()).toHaveAccessibleName("Automatic");
  await expect(tile(page, 5)).toHaveAccessibleName("Photo 5 of 9, Hall of Supreme Harmony, 11:55");
  await expectPressed(tile(page, "Automatic"));
  await expectScene(tile(page, "Automatic"), "skyline");
  await expectScene(tile(page, 5), "hill");
  await photosLoaded(picker(page));
  await shot(page, "group-cover-picker.png");

  await pickCover(page, 5);
  await expect(changeCover(open)).toBeFocused();
  await expectScene(open, "hill");
  await expect.poll(async () => await savedCovers(page)).toEqual({ logs: {}, groups: { [palaceGroup.id]: "h3" } });
  await changeCover(open).click();
  await expectPressed(tile(page, 5));
  await expectNotPressed(tile(page, "Automatic"));
  await closePicker(page).click();
  await expect(picker(page)).toHaveCount(0);

  await closeSheet(page);
  await expectScene(palaceCard(page), "hill");

  await page.reload();
  await expectScene(groupMarker(page), "hill");
  await expectScene(palaceCard(page), "hill");
  await photosLoaded(palaceCard(page));
  await shot(page, "group-cover-card-after.png");
  // The open group starts on its cover, the group's fifth photo.
  const again = await openGroup(page, palaceCard(page), group, /^Forbidden City · /);
  await expect(largePhoto(again)).toHaveAccessibleName(/^Photo 5 of 9\b/);
  await closeSheet(page);
  // The hall's own card keeps its own cover, h1.
  await showStops(palaceCard(page)).click();
  await expectScene(card(page, "hall"), "sea");
});

// "A group's own cover": "the group's card, marker and open group follow"; "One tap chooses" ("A
// log's own cover"): the open group shows the new cover even when the user had moved to another photo.
test("after a choice the open group shows the new cover even after moving to another photo", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup]));
  const open = await openGroup(page, palaceCard(page), group, /^Forbidden City · /);
  await groupThumbnails(open).nth(1).click();
  await expect(largePhoto(open)).toHaveAccessibleName(/^Photo 2 of 9\b/);
  await expectScene(open, "mountain");

  await changeCover(open).click();
  await expect(picker(page)).toBeVisible();
  await pickCover(page, 5);
  await expect(largePhoto(open)).toHaveAccessibleName(/^Photo 5 of 9\b/);
  await expectScene(open, "hill");
});

// "A log's own cover": a log's cover shows as "its group's cover when it is the first stop and the
// group has no cover of its own"; "Automatic shows the first stop's cover, chosen or by the rule".
test("the first stop's chosen cover becomes the group's square, card and Automatic while the group has none", async ({ page }) => {
  await openPalace(page);
  await openLogPicker(page, "a", aTitle);
  await pickCover(page, 2);
  await expect.poll(async () => await savedCovers(page)).toEqual({ logs: { a: "a2" }, groups: {} });
  await closeSheet(page);

  // a2, the mountain.
  await hideStops(page).click();
  await expectScene(groupMarker(page), "mountain");
  await expectScene(palaceCard(page), "mountain");

  await openGroupPicker(page);
  await expectPressed(tile(page, "Automatic"));
  await expectScene(tile(page, "Automatic"), "mountain");
});

// A photo that is both the hall's and the group's cover: each is its own choice ("A log's own
// cover", "A group's own cover").
test("the group's Automatic leaves the stop's own cover on the same photo", async ({ page }) => {
  await openPalace(page, { hall: "h3", [`group:${palaceGroup.id}`]: "h3" });
  await expectScene(groupMarker(page), "hill");

  await hideStops(page).click();
  await openGroupPicker(page);
  await expectPressed(tile(page, 5));
  await pickCover(page, "Automatic");
  await expect.poll(async () => await savedCovers(page)).toEqual({ logs: { hall: "h3" }, groups: {} });
  await closeSheet(page);
  await expectScene(palaceCard(page), "skyline");

  await showStops(palaceCard(page)).click();
  await openLogPicker(page, "hall", hall);
  await expectPressed(tile(page, 3));
});

test("the stop's Automatic leaves the group's cover on the same photo", async ({ page }) => {
  await openPalace(page, { hall: "h3", [`group:${palaceGroup.id}`]: "h3" });

  await openLogPicker(page, "hall", hall);
  await expectPressed(tile(page, 3));
  await pickCover(page, "Automatic");
  await expect.poll(async () => await savedCovers(page)).toEqual({ logs: {}, groups: { [palaceGroup.id]: "h3" } });
  await closeSheet(page);
  await expectScene(card(page, "hall"), "sea");

  await hideStops(page).click();
  await expectScene(groupMarker(page), "hill");
  await expectScene(palaceCard(page), "hill");
  await openGroupPicker(page);
  await expectPressed(tile(page, 5));
});
