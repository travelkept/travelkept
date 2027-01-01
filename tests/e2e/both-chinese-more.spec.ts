import { expect, test, type Locator, type Page } from "@playwright/test";
import { zhHant as zh } from "../../src/ui/words/zh-hant";
import { demoTrip } from "../demo-trip";
import { logById } from "./card-helpers";
import { coverStoredTrip, coverTrip } from "./cover-shared";
import { palaceGroup, type SavedGroup } from "./group-helpers";
import { stubInstallPrompt, iPhoneSafari } from "./install-shared";
import { expectFits, expectNoEnglish, inChinese } from "./language-helpers";
import { isPhone, openStoredTrip, pierTwice } from "./map-helpers";
import { shot } from "./pick-helpers";
import { deletedFile, hoursAgo, keptFile } from "./recently-deleted-shared";
import { broken, four, kyoto, kyotoJson, kyotoPhotos, lisbon, rows, seed } from "./trip-list-shared";

// More of the interface in Traditional Chinese (spec/platform.md, "The interface language"):
// the parts both-chinese.spec.ts does not reach. Each is asked for with "?lang=zh-TW", which is
// kept for the rest of the visit in that tab, so a test asks for it once at the start and then
// writes its trip and opens it as the English specs do. On each part: no word of the app's own in
// English, in what is shown or in the names given for assistive technology (language-helpers.ts
// says what is let through), and the words fit where they are drawn. Words are read from the
// app's catalogue (src/ui/words/zh-hant.ts), the Chinese the spec says is kept there.
//
// The screens are reached by their structure or their Chinese names, not their English names.
test.use({ timezoneId: "Asia/Taipei" });

/** Asks for Chinese for the rest of this visit, before anything is written or opened. */
async function askForChinese(page: Page): Promise<void> {
  await page.goto(inChinese("/"));
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
}

/** The trip names of trip-list-shared.ts's `four`, and Broken: the user's own words. */
const listNames = ["Kyoto weekend", "Taipei day", "Lisbon", "Oslo", "Broken"];

/**
 * The demo's own words (tests/demo-trip.ts): its name, its places' names, its notes, its place to
 * find and its group's name. Longest first, so a name holding another is let through whole.
 */
const demoWords = {
  allow: [
    demoTrip.name,
    ...demoTrip.places.flatMap((p) => (p.name === undefined ? [] : [p.name])),
    ...demoTrip.logs.flatMap((l) => [l.description ?? "", l.toFind?.name ?? "", l.toFind?.area ?? ""]),
    ...(demoTrip.groups ?? []).map((g) => g.name),
  ]
    .filter((w) => w !== "")
    .sort((a, b) => b.length - a.length),
};

const zhTripBar = (page: Page) => page.locator("header.trip-bar");
const tripMenuItems = (page: Page) => zhTripBar(page).locator(".trip-menu-items");
/** The map, by its Chinese name. */
const zhMap = (page: Page) => page.getByLabel(zh.map.label, { exact: true });

/**
 * Writes group-helpers.ts's Beijing trip, each photo with its own scene, with `groups` and the
 * `covers` chosen (cover-shared.ts's coverTrip), and opens it, waiting for the map by its Chinese name.
 */
async function openBeijingZh(page: Page, groups: SavedGroup[] = [], covers: Record<string, string> = {}): Promise<void> {
  const trip = coverTrip(groups, covers);
  await seed(page, { [trip.trip.id]: coverStoredTrip(trip) });
  await page.goto(`/?trip=${trip.trip.id}`);
  await expect(page.getByRole("heading", { name: trip.trip.name, exact: true })).toBeVisible();
  await expect(zhMap(page).locator(".maplibregl-canvas")).toBeVisible();
}

async function openTripMenuZh(page: Page): Promise<Locator> {
  const button = zhTripBar(page).getByRole("button", { name: zh.trip.menu, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(tripMenuItems(page)).toBeVisible();
  return tripMenuItems(page);
}

/** Fills the Chinese new-trip form and creates the trip. */
async function createTripZh(page: Page, name: string): Promise<void> {
  await expect(page.getByRole("heading", { name: zh.newTrip.title, exact: true })).toBeVisible();
  await page.getByLabel(zh.newTrip.name, { exact: true }).fill(name);
  await page.getByRole("button", { name: zh.newTrip.create, exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

// ---- Installing (platform.md, "Installing"), in Chinese.

test.describe("in a browser that offers its own install prompt", () => {
  test.beforeEach(async ({ page }) => {
    await stubInstallPrompt(page);
  });

  test("shows the install note above the new-trip form, and Install app in the trip menu, in Chinese", async ({ page }) => {
    await askForChinese(page);
    await page.evaluate(() => window.offerInstall?.("accepted"));
    const note = page.locator(".install-note");
    await expect(note).toBeVisible();
    await expect(note).toContainText(zh.install.note);
    await expect(note.getByRole("button", { name: zh.install.install, exact: true })).toBeVisible();
    await expectNoEnglish(page, {}, note);
    await expectFits(note, "the install note");
    await shot(page, "zh-install-note.png");

    await createTripZh(page, "Taipei day");
    await page.evaluate(() => window.offerInstall?.("accepted"));
    const items = await openTripMenuZh(page);
    await expect(items.getByText(zh.install.install, { exact: true })).toBeVisible();
    await expectNoEnglish(page, {}, items);
    await expectFits(items, "the trip menu");
    await shot(page, "zh-trip-menu-install.png");
  });
});

test.describe("in a browser on an iPhone", () => {
  test.use({ userAgent: iPhoneSafari });

  test("shows the home-screen steps above the new-trip form, and in their dialog from the trip menu, in Chinese", async ({ page }) => {
    await askForChinese(page);
    const note = page.locator(".install-note");
    await expect(note).toContainText(zh.install.homeScreenSteps);
    await expectNoEnglish(page, {}, note);
    await expectFits(note, "the install steps");
    await shot(page, "zh-install-steps-note.png");

    await createTripZh(page, "Taipei day");
    const items = await openTripMenuZh(page);
    await items.getByText(zh.install.install, { exact: true }).click();
    const dialog = page.getByRole("dialog", { name: zh.install.title, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(zh.install.homeScreenSteps);
    await expectNoEnglish(page, {}, dialog);
    await expectFits(dialog, "the install steps dialog");
    await shot(page, "zh-install-dialog.png");
  });
});

test.describe("in a browser on Android", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" });

  const androidSite = `/?served-at=${encodeURIComponent("https://alice.github.io/travelkept/")}`;
  /** Android is a company's product, named the same in Chinese (src/ui/words/index.ts, `brands`). */
  const androidBrand = { allow: ["Android"] };

  test("points to the Android app on the new-trip form and from the trip menu, in Chinese", async ({ page }) => {
    await page.goto(inChinese(androidSite));
    const note = page.locator(".install-note");
    await expect(note.getByRole("link", { name: zh.install.getApp("Android"), exact: true })).toBeVisible();
    await expect(note).toContainText(zh.install.appNote);
    await expectNoEnglish(page, androidBrand, note);
    await expectFits(note, "the Android app's note");
    await shot(page, "zh-get-app-note.png");

    await createTripZh(page, "Kyoto weekend");
    const items = await openTripMenuZh(page);
    const item = items.getByText(zh.install.getApp("Android"), { exact: true });
    await expect(item).toBeVisible();
    await expectNoEnglish(page, androidBrand, items);
    await shot(page, "zh-trip-menu-get-app.png");
    await item.click();
    const dialog = page.getByRole("dialog", { name: zh.install.title, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(zh.install.appNote);
    await expectNoEnglish(page, androidBrand, dialog);
    await expectFits(dialog, "the Android app's dialog");
    await shot(page, "zh-get-app-dialog.png");
  });
});

// ---- The trip list and the new-trip form.

// trips.md, "Several trips": "An address naming a trip the device does not hold opens the list, with a notice."
test("says in Chinese that the trip the address names is not on this device", async ({ page }) => {
  await askForChinese(page);
  await seed(page, four);
  await page.goto("/?trip=nowhere");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByText(zh.unopened.absent)).toBeVisible();
  await expectNoEnglish(page, { allow: listNames });
  await expectFits(page.getByText(zh.unopened.absent), "the notice");
  await shot(page, "zh-list-absent-notice.png");
});

// trips.md, "Deleting a trip": the address naming a trip in Recently deleted opens the list with a
// notice, and the list ends with "Recently deleted · N".
test("says in Chinese that the trip the address names is in Recently deleted, the list ending with its row", async ({ page }) => {
  await askForChinese(page);
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await page.goto("/?trip=kyoto");
  await expect(page.getByText(zh.unopened.binned)).toBeVisible();
  const binRow = page.getByRole("button", { name: zh.list.recentlyDeletedCount(1), exact: true }).or(page.getByRole("link", { name: zh.list.recentlyDeletedCount(1), exact: true }));
  await expect(binRow).toBeVisible();
  await expectNoEnglish(page, { allow: listNames });
  await expectFits(binRow, "the Recently deleted row");
  await shot(page, "zh-list-binned-notice.png");
});

// trips.md, "Several trips": a trip that cannot be read keeps its row, which says why, with a Delete.
test("shows a trip that cannot be read as a row saying so in Chinese, with its Delete in Chinese", async ({ page }) => {
  await askForChinese(page);
  await seed(page, { broken, kyoto });
  const unreadable = rows(page).filter({ hasText: zh.list.unreadable });
  await expect(unreadable).toHaveCount(1);
  await expect(unreadable.getByRole("button", { name: new RegExp(`^${zh.list.deleteUnreadable}`) })).toBeVisible();
  // Why it cannot be read is the error's details, copied as they came (platform.md); the buttons
  // showing them are the error frame's, whose Chinese comes later (ErrorDetails).
  await expectNoEnglish(page, { allow: [...listNames, /Trip "broken": logs\[0\]\.placeId: no place "nowhere"/g], skip: [".error-actions"] });
  await expectFits(rows(page), "the list's rows");
  await shot(page, "zh-list-unreadable.png");
});

// trips.md, "Several trips", "A menu on each row".
test("opens a row's menu in Chinese, named for its trip", async ({ page }) => {
  await askForChinese(page);
  await seed(page, four);
  const button = page.getByRole("button", { name: zh.list.menuFor("Kyoto weekend"), exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: zh.trip.export, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: zh.trip.delete, exact: true })).toBeVisible();
  await expectNoEnglish(page, { allow: listNames });
  await expectFits(rows(page).filter({ hasText: "Kyoto weekend" }), "the row with its menu");
  await shot(page, "zh-row-menu.png");
});

// trips.md, "Creating a trip": a missing name is asked for; "When Recently deleted holds a trip,
// the form has a way to it."
test("asks for the trip's name in Chinese on the new-trip form, with its way to Recently deleted in Chinese", async ({ page }) => {
  await askForChinese(page);
  await seed(page, { kyoto }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)) });
  await expect(page.getByRole("heading", { name: zh.newTrip.title, exact: true })).toBeVisible();
  const binLink = page.getByRole("button", { name: new RegExp(`^${zh.newTrip.recentlyDeleted}`) }).or(page.getByRole("link", { name: new RegExp(`^${zh.newTrip.recentlyDeleted}`) }));
  await expect(binLink).toBeVisible();

  await page.getByRole("button", { name: zh.newTrip.create, exact: true }).click();
  await expect(page.getByText(zh.newTrip.nameMissing)).toBeVisible();
  await expectNoEnglish(page, { allow: ["Google"] });
  await expectFits(page.locator("form"), "the new-trip form");
  await shot(page, "zh-new-trip-no-name.png");
});

// ---- An open trip's parts.

test("opens the Add menu in Chinese", async ({ page }) => {
  await askForChinese(page);
  await seed(page, four);
  await rows(page).filter({ hasText: "Kyoto weekend" }).getByText("Kyoto weekend", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();

  const add = page.getByRole("button", { name: zh.add.label, exact: true });
  await add.click();
  await expect(add).toHaveAttribute("aria-expanded", "true");
  const importItem = page.getByText(zh.add.importPhotos, { exact: true });
  await expect(importItem).toBeVisible();
  await expect(page.getByText(zh.add.addPlace, { exact: true })).toBeVisible();
  const menu = importItem.locator("xpath=ancestor::*[.//*[normalize-space(text())=" + JSON.stringify(zh.add.addPlace) + "]][1]");
  await expectNoEnglish(page, {}, menu);
  await expectFits(menu, "the Add menu");
  await shot(page, "zh-add-menu.png");
});

// location-history.md: the trip menu names the kept history with its days, written the Chinese way.
test("names the kept location history in the trip menu in Chinese, with its days the Chinese way", async ({ page }) => {
  await askForChinese(page);
  await seed(page, { kyoto, lisbon }, keptFile("kyoto"));
  await rows(page).filter({ hasText: "Kyoto weekend" }).getByText("Kyoto weekend", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();

  const items = await openTripMenuZh(page);
  const kept = items.getByRole("button", { name: /^位置歷程：/ });
  await expect(kept).toBeVisible();
  await expect(kept).toContainText("10月20日");
  await expectNoEnglish(page, {}, items);
  await expectFits(items, "the trip menu");
  await shot(page, "zh-trip-menu-kept-history.png");
});

// timeline.md, "Cards": the to-do button in the header, the to-do mark, a place to find with no
// point, and the count of estimated photos, on the demo.
test("shows the demo's to-do button, to-do mark, no-point mark and estimated count in Chinese", async ({ page }) => {
  await page.goto(inChinese("/?demo"));
  await expect(logById(page, "arrive")).toBeVisible();

  // On the trip's header or beside it, with the trip's other tools.
  const todoButton = page.getByRole("button", { name: /^待辦 · \d+$/ });
  await expect(todoButton).toBeVisible();
  await expectNoEnglish(page, demoWords, todoButton);
  await expectFits(todoButton, "the to-do button");

  const taiyaki = logById(page, "taiyaki");
  await taiyaki.scrollIntoViewIfNeeded();
  await expect(taiyaki).toContainText(zh.card.noPoint);
  await expectNoEnglish(page, demoWords, taiyaki);
  await expectFits(taiyaki, "the card with no point");
  await shot(page, "zh-card-no-point.png");

  const backStreet = logById(page, "back-street");
  await backStreet.scrollIntoViewIfNeeded();
  await expect(backStreet).toContainText(zh.card.toDo);
  await expect(backStreet).toContainText(zh.card.estimatedCount(1, 2));
  await expectNoEnglish(page, demoWords, backStreet);
  await expectFits(backStreet, "the card with a to-do and an estimated photo");
  await shot(page, "zh-card-marks.png");
});

// photo-import.md, "Marks in the timeline": the shown photo, when estimated, carries the
// "Estimated" mark, which explains when tapped why the photo was placed there; on a phone in the
// opened log, on a desktop in the card. The demo's back street has two photos, the second
// estimated from its neighbours (tests/demo-trip.ts).
test("explains in Chinese why a photo marked Estimated was placed there", async ({ page }) => {
  await page.goto(inChinese("/?demo"));
  const card = logById(page, "back-street");
  await card.scrollIntoViewIfNeeded();
  let where: Locator = card;
  if (isPhone()) {
    await card.click();
    where = page.getByRole("dialog").and(page.locator(".sheet"));
    await expect(where).toBeVisible();
  }
  await where.getByRole("button", { name: /^顯示第 \d+ 張照片，\d\d:\d\d，推估$/ }).click();
  const mark = where.getByRole("button", { name: zh.card.estimated, exact: true });
  await expect(mark).toBeVisible();
  await mark.click();
  const why = where.getByText(zh.card.whyEstimated.neighbours, { exact: true });
  await expect(why).toBeVisible();
  await expectNoEnglish(page, demoWords, where);
  await expectFits(why, "the explanation");
  await shot(page, "zh-estimated-explain.png");
});

// timeline.md, "Cards": a log whose time the user set says "set by you".
test("says in Chinese that a log's time was set by the user", async ({ page }) => {
  await askForChinese(page);
  const json = { ...kyotoJson, logs: kyotoJson.logs.map((l, i) => (i === 0 ? { ...l, timeSetByUser: true } : l)) };
  await seed(page, { kyoto: { json, photos: kyotoPhotos } });
  await page.goto("/?trip=kyoto");
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();

  const gold = logById(page, "gold");
  await expect(gold).toContainText(zh.card.setByYou);
  await expectNoEnglish(page, { allow: ["Kyoto weekend"] }, gold);
  await expectFits(gold, "the card");
  await shot(page, "zh-card-set-by-you.png");
});

// map.md, "Overview": a place visited more than once has a pin named with its visits.
test("names a pin with several visits in Chinese", async ({ page }) => {
  await askForChinese(page);
  await openStoredTrip(page, pierTwice);
  const pierPin = zhMap(page).getByRole("button", { name: zh.map.visits("Ferry Pier", 2), exact: true });
  await expect(pierPin).toBeVisible();
  await expectNoEnglish(page, { allow: ["Pier twice", "Ferry Pier", "Fish Market", "Station"] }, zhMap(page));
});

// map.md, groups: zoomed out, a group is one marker named with its stops.
test("names a group's marker with its stops in Chinese", async ({ page }) => {
  await askForChinese(page);
  await openBeijingZh(page, [palaceGroup]);
  const marker = zhMap(page).getByRole("button", { name: zh.map.stops("Forbidden City", 6), exact: true });
  await expect(marker).toBeVisible();
  await expectNoEnglish(page, { allow: ["Forbidden City", "Tiananmen", "Jingshan Park", "Temple of Heaven", /\d+\.\d+, \d+\.\d+/g] }, zhMap(page));
  await shot(page, "zh-group-marker.png");
});

// map.md, "Map provider": a browser that cannot draw the map shows the plain drawing and says so.
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("says in Chinese that the map can't be drawn, its pins named as their places", async ({ page }) => {
    await page.goto(inChinese("/?demo"));
    await expect(page.getByText(zh.map.plain)).toBeVisible();
    await expectNoEnglish(page, demoWords, zhMap(page));
    await expectFits(page.getByText(zh.map.plain), "the plain map's note");
    await shot(page, "zh-plain-map.png");
  });
});

// timeline.md, "A log's own cover": the photo viewer's cover control, on a trip that can be edited.
test("shows the photo viewer's cover control in Chinese", async ({ page }) => {
  await askForChinese(page);
  await openBeijingZh(page);
  const hall = "Hall of Supreme Harmony";
  const card = logById(page, "hall");
  await card.scrollIntoViewIfNeeded();
  let where: Locator = card;
  if (isPhone()) {
    await card.click();
    where = page.getByRole("dialog", { name: hall, exact: true }).and(page.locator(".sheet"));
    await expect(where).toBeVisible();
  }
  await where.locator("img.large-photo").first().click();
  const viewer = page.getByRole("dialog", { name: hall, exact: true }).and(page.locator(".viewer"));
  await expect(viewer).toBeVisible();

  // The first photo is the cover by the rule: the plain label.
  await expect(viewer.getByText(zh.cover.cover, { exact: true })).toBeVisible();
  await expectNoEnglish(page, { allow: [hall] }, viewer);
  await shot(page, "zh-viewer-cover.png");

  // The second is not: the button to set it. Opened from its thumbnail, as a phone has no arrows.
  await viewer.getByRole("button", { name: zh.photo.viewerClose, exact: true }).click();
  await expect(viewer).toHaveCount(0);
  await where.getByRole("button", { name: /^顯示第 2 張照片/ }).click();
  await where.locator("img.large-photo").first().click();
  await expect(viewer).toBeVisible();
  await expect(viewer).toContainText("2 / 3");
  const set = viewer.getByRole("button", { name: zh.cover.set, exact: true });
  await expect(set).toBeVisible();
  await expectNoEnglish(page, { allow: [hall] }, viewer);
  await expect(async () => { await expectFits(viewer.locator(".viewer-head"), "the viewer's head"); }).toPass();
  await shot(page, "zh-viewer-set-cover.png");

  await set.click();
  await expect(viewer.getByRole("button", { name: zh.cover.automatic, exact: true })).toBeVisible();
  await expectNoEnglish(page, { allow: [hall] }, viewer);
});

