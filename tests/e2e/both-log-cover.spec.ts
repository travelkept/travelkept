import { expect, test, type Locator, type Page } from "@playwright/test";
import { mainPhoto, selectLog, thumbnails } from "./card-helpers";
import { onPhone } from "./edit-helpers";
import { anyViewer, groupCard, largePhoto, openGroup } from "./group-helpers";
import {
  card, changeCover, closePicker, closeSheet, coverTrip, expectNotPressed, expectPressed, expectScene, hall, hallPin, openCoverTrip, openLogPicker, openLogSurface, picker,
  pickCover, pickerTiles, savedCovers, tile,
} from "./cover-shared";

// A log's own cover, what the layout decides: spec/features/timeline.md, "A log's own cover"
// ("Change cover": a labelled button over the top right of the log's large photo, the cover photo in
// a phone's sheet and the main photo of a desktop's card; tapping it opens the cover picker, not the
// photo viewer, and does not make the card current. "The cover picker": titled "Change cover" with
// the log's title under it, Close, "Automatic" first showing the rule's photo, then every photo; the
// current choice told as pressed; Close, Escape, a tap outside it close it without a change. "One
// tap chooses": saved at once, the picker closes with focus back on the button, the sheet or card
// shows the new cover, the pin follows. "It closes ... when the width crosses"), "Layout" (the
// phone sheet and the desktop card carry the button; the viewer's head holds only the time, the
// position and Close) and "Read-only view" (no choosing a cover); the pin, spec/features/map.md.
// What is saved, merged, moved and refused, the same at either size, is in one-log-cover.spec.ts;
// the rules with many cases in src/domain/cover.test.ts and src/ui/shown-photos.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
/** Waits until every picture in `where` has loaded, so a screenshot shows none blank. */
const photosLoaded = (where: Locator) =>
  expect.poll(() => where.locator("img").evaluateAll((imgs) => imgs.every((i) => i instanceof HTMLImageElement && i.complete && i.naturalWidth > 0))).toBe(true);

// "A labelled "Change cover" button sits over the top right of the log's large photo ... Tapping it
// opens the cover picker; it does not open the photo viewer or make the card current."
test("the log's large photo carries Change cover, which opens the picker without the viewer", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  // On a desktop another card is current first, so a card made current by the tap would show.
  if (!onPhone()) {
    await selectLog(card(page, "gate"));
    await expect(card(page, "gate")).toHaveAttribute("aria-current", "true");
  }
  const where = await openLogSurface(page, "hall", hall);
  const button = changeCover(where);
  await expect(button).toBeVisible();
  // Over the top right of the large photo.
  const [photoBox, buttonBox] = [await mainPhoto(where).boundingBox(), await button.boundingBox()];
  if (!photoBox || !buttonBox) throw new Error("the photo or the button is not on screen");
  expect(buttonBox.y, "the button is over the photo's top").toBeGreaterThanOrEqual(photoBox.y - 1);
  expect(buttonBox.y + buttonBox.height, "the button is in the photo's top half").toBeLessThan(photoBox.y + photoBox.height / 2);
  expect(buttonBox.x + buttonBox.width, "the button is inside the photo's right edge").toBeLessThanOrEqual(photoBox.x + photoBox.width + 1);
  expect(buttonBox.x + buttonBox.width / 2, "the button is on the photo's right").toBeGreaterThan(photoBox.x + photoBox.width / 2);
  await photosLoaded(where);
  await shot(page, "log-cover-button.png");

  await button.click();
  await expect(picker(page)).toBeVisible();
  await expect(anyViewer(page)).toHaveCount(0);
  if (!onPhone()) {
    await expect(card(page, "hall")).not.toHaveAttribute("aria-current", "true");
    await expect(card(page, "gate")).toHaveAttribute("aria-current", "true");
  }
  await closePicker(page).click();
  await expect(picker(page)).toHaveCount(0);

  // The viewer itself offers no cover control any more ("Layout": its head holds the time, the
  // position and Close).
  await mainPhoto(where).click();
  await expect(anyViewer(page)).toBeVisible();
  await expect(anyViewer(page).getByRole("button", { name: /cover/i })).toHaveCount(0);
  await shot(page, "log-cover-viewer.png");
});

// "The cover picker is titled "Change cover", with the log's title ... under it, a Close button and
// a grid of tiles: first "Automatic", showing the photo the rule picks and labelled "Automatic", then
// every photo of the log in its order. The current choice is ticked, and told as pressed ...:
// Automatic while no cover is chosen."
test("the picker shows the log's title, Automatic first and pressed with the rule's photo, then every photo", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  await openLogPicker(page, "hall", hall);
  const dialog = picker(page);
  await expect(dialog).toContainText("Change cover");
  await expect(dialog).toContainText(hall);
  await expect(closePicker(page)).toBeVisible();
  await expect(pickerTiles(page)).toHaveCount(4);
  await expect(pickerTiles(page).nth(0)).toHaveAccessibleName("Automatic");
  await expect(pickerTiles(page).nth(1)).toHaveAccessibleName("Photo 1 of 3, 11:42");
  await expect(pickerTiles(page).nth(2)).toHaveAccessibleName("Photo 2 of 3, 11:50");
  await expect(pickerTiles(page).nth(3)).toHaveAccessibleName("Photo 3 of 3, 11:55");
  await expect(tile(page, "Automatic")).toContainText("Automatic");
  await expectPressed(tile(page, "Automatic"));
  for (const n of [1, 2, 3]) await expectNotPressed(tile(page, n));
  // Automatic shows the rule's photo, h1 (the sea); each photo's tile its own.
  await expectScene(tile(page, "Automatic"), "sea");
  await expectScene(tile(page, 1), "sea");
  await expectScene(tile(page, 2), "sunset");
  await expectScene(tile(page, 3), "hill");
  await photosLoaded(dialog);
  await shot(page, "log-cover-picker.png");
});

// "One tap chooses. A tile tapped is saved at once as an edit of the log ... and closes the picker,
// with focus back on the button. The open sheet or card then shows the new cover ... and the pin ...
// follow."
test("a photo tapped in the picker becomes the cover: the picker closes, the card and the pin show it, and it is kept", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  // By the rule, the hall's earliest photo, h1 (the sea).
  await expectScene(card(page, "hall"), "sea");
  await expectScene(hallPin(page), "sea");
  await card(page, "hall").evaluate((el) => { el.scrollIntoView({ block: "center", inline: "center" }); });
  await photosLoaded(card(page, "hall"));
  await shot(page, "log-cover-card-before.png");

  const where = await openLogPicker(page, "hall", hall);
  await pickCover(page, 3);
  await expect(changeCover(where)).toBeFocused();
  await expect(anyViewer(page)).toHaveCount(0);
  // h3, the hill, in the open sheet or card and on the pin.
  await expectScene(where, "hill");
  await expectScene(hallPin(page), "hill");
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({ hall: "h3" });
  await photosLoaded(where);
  await shot(page, "log-cover-chosen.png");

  // Reopened, the picker tells h3 as the choice.
  await changeCover(where).click();
  await expectPressed(tile(page, 3));
  await expectNotPressed(tile(page, "Automatic"));
  await closePicker(page).click();
  await expect(picker(page)).toHaveCount(0);

  await closeSheet(page);
  await expectScene(card(page, "hall"), "hill");
  await card(page, "hall").evaluate((el) => { el.scrollIntoView({ block: "center", inline: "center" }); });
  await photosLoaded(card(page, "hall"));
  await shot(page, "log-cover-card-after.png");

  await page.reload();
  await expectScene(card(page, "hall"), "hill");
  await expectScene(hallPin(page), "hill");
});

// "One tap chooses": "the rule's photo for Automatic".
test("Automatic returns the card and the pin to the rule's photo, and the file to no cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip([], { hall: "h3" }));
  await expectScene(card(page, "hall"), "hill");
  await expectScene(hallPin(page), "hill");

  const where = await openLogPicker(page, "hall", hall);
  await expectPressed(tile(page, 3));
  await expectNotPressed(tile(page, "Automatic"));
  // Automatic shows the rule's photo, not the chosen one.
  await expectScene(tile(page, "Automatic"), "sea");
  await pickCover(page, "Automatic");
  await expect(changeCover(where)).toBeFocused();
  await expectScene(where, "sea");
  await expectScene(hallPin(page), "sea");
  await expect.poll(async () => (await savedCovers(page)).logs).toEqual({});

  await changeCover(where).click();
  await expectPressed(tile(page, "Automatic"));
  await expectNotPressed(tile(page, 3));
  await closePicker(page).click();

  await closeSheet(page);
  await page.reload();
  await expectScene(card(page, "hall"), "sea");
  await expectScene(hallPin(page), "sea");
});

// "One tap chooses": "The open sheet or card then shows the new cover, the rule's photo for
// Automatic", even when the user had moved to another photo first.
test("after a choice the large photo shows the new cover, or the rule's photo for Automatic, even after moving to another photo", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  const where = await openLogSurface(page, "hall", hall);
  await thumbnails(where).nth(1).click();
  await expect(mainPhoto(where)).toHaveAccessibleName(/^Photo 2 of 3\b/);
  await expectScene(where, "sunset");

  await changeCover(where).click();
  await expect(picker(page)).toBeVisible();
  await pickCover(page, 3);
  await expect(mainPhoto(where)).toHaveAccessibleName(/^Photo 3 of 3\b/);
  await expectScene(where, "hill");

  // With h3 chosen, moved to another photo, Automatic brings back the rule's photo, h1.
  await thumbnails(where).nth(1).click();
  await expect(mainPhoto(where)).toHaveAccessibleName(/^Photo 2 of 3\b/);
  await changeCover(where).click();
  await expect(picker(page)).toBeVisible();
  await pickCover(page, "Automatic");
  await expect(mainPhoto(where)).toHaveAccessibleName(/^Photo 1 of 3\b/);
  await expectScene(where, "sea");
});

// "The cover picker": "On a phone it rises from the bottom over the screen; on a desktop it is a
// dialog over the page."
test("the picker rises from the bottom on a phone and is a dialog centred over the page on a desktop", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  await openLogPicker(page, "hall", hall);
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("no viewport");
  // Polled, so a picker still rising or fading in has settled.
  const box = async () => {
    const b = await picker(page).boundingBox();
    if (!b) throw new Error("the picker is not on screen");
    return b;
  };
  if (onPhone()) {
    await expect.poll(async () => { const b = await box(); return Math.abs(b.y + b.height - viewport.height); }, { message: "its bottom edge is the screen's" }).toBeLessThanOrEqual(1);
    const b = await box();
    expect(b.y, "it leaves the top of the screen").toBeGreaterThan(0);
  } else {
    await expect.poll(async () => { const b = await box(); return Math.abs(b.x + b.width / 2 - viewport.width / 2); }, { message: "centred across" }).toBeLessThanOrEqual(viewport.width * 0.05);
    await expect.poll(async () => { const b = await box(); return Math.abs(b.y + b.height / 2 - viewport.height / 2); }, { message: "centred up and down" }).toBeLessThanOrEqual(viewport.height * 0.05);
    const b = await box();
    expect(b.width, "narrower than the page").toBeLessThan(viewport.width * 0.8);
    expect(b.y + b.height, "clear of the page's bottom").toBeLessThan(viewport.height - 1);
  }
});

// "Close, Escape, a tap outside it and back close it without a change." Back is in
// both-back-layers.spec.ts.
test("Close, Escape and a tap outside close the picker without a change", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  const where = await openLogPicker(page, "hall", hall);
  await closePicker(page).click();
  await expect(picker(page)).toHaveCount(0);
  await expect(changeCover(where)).toBeFocused();

  // A phone has no Escape key.
  if (!onPhone()) {
    await changeCover(where).click();
    await expect(picker(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker(page)).toHaveCount(0);
  }

  await changeCover(where).click();
  await expect(picker(page)).toBeVisible();
  // The top left corner, away from the picker at either size.
  await page.mouse.click(4, 4);
  await expect(picker(page)).toHaveCount(0);
  await expect(anyViewer(page)).toHaveCount(0);

  // Reopened, the picker still tells Automatic as the choice, and nothing was written.
  await changeCover(where).click();
  await expectPressed(tile(page, "Automatic"));
  for (const n of [1, 2, 3]) await expectNotPressed(tile(page, n));
  expect((await savedCovers(page)).logs).toEqual({});
  await expectScene(hallPin(page), "sea");
});

// The same return of focus on a busy device, the processor slowed as a loaded machine's is: the
// tap on "Change cover" can come while the page still owes an earlier render's effects.
test("Close gives focus back to Change cover on a busy device too", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await openCoverTrip(page, coverTrip());
  const where = await openLogPicker(page, "hall", hall);
  await closePicker(page).click();
  await expect(picker(page)).toHaveCount(0);
  await expect(changeCover(where)).toBeFocused();
});

// "It closes, changing nothing, when the width crosses between the arrangements."
test("the picker closes, changing nothing, when the width crosses", async ({ page }) => {
  await openCoverTrip(page, coverTrip());
  await openLogPicker(page, "hall", hall);
  await expect(picker(page)).toBeVisible();

  if (onPhone()) await page.setViewportSize({ width: 1280, height: 800 });
  else await page.setViewportSize({ width: 412, height: 839 });

  await expect(picker(page)).toHaveCount(0);
  // Reopened at the new size, the picker still tells Automatic as the choice, and nothing was written.
  // The project's size no longer says where the log's photo is: a desktop's card, or a phone's sheet
  // opened from its card.
  const where = onPhone() ? card(page, "hall") : page.getByRole("dialog", { name: hall, exact: true });
  if (!onPhone() && !(await where.isVisible())) await card(page, "hall").click();
  await changeCover(where).click();
  await expect(picker(page)).toBeVisible();
  await expectPressed(tile(page, "Automatic"));
  for (const n of [1, 2, 3]) await expectNotPressed(tile(page, n));
  expect((await savedCovers(page)).logs).toEqual({});
  await expectScene(hallPin(page), "sea");
});

// "Read-only view": "no choosing a cover of a log or a group"; "The demo trip is the same". "Change
// cover": "It is not shown ... on a read-only trip or the demo".
test("the demo offers no Change cover, on a log or on a group", async ({ page }) => {
  await page.goto("/?demo");
  const where = await openLogSurface(page, "kasuga", "Kasuga-taisha");
  await expect(mainPhoto(where)).toBeVisible();
  await expect(changeCover(where)).toHaveCount(0);
  await shot(page, "log-cover-demo.png");
  await closeSheet(page);

  const open = await openGroup(page, groupCard(page, "Tōdai-ji"), "Tōdai-ji", /^Tōdai-ji · \d\d:\d\d–\d\d:\d\d$/);
  await expect(largePhoto(open)).toBeVisible();
  await expect(changeCover(open)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change cover", exact: true })).toHaveCount(0);
});
