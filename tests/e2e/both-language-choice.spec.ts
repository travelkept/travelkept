import { expect, test, type Locator, type Page } from "@playwright/test";
import { zhHant } from "../../src/ui/words/zh-hant";
import { expectFits, expectNoEnglish, pageLanguage } from "./language-helpers";
import { isPhone, openStoredTrip, pierTwice } from "./map-helpers";
import { shot } from "./pick-helpers";
import { closeSettings, openSettings, settingsItem, settingsSheet } from "./settings-helpers";
import { four, rows, seed } from "./trip-list-shared";

// Choosing the interface language (spec/platform.md, "The interface language": "The user can
// choose instead"; kept as the card size is,
// spec/features/timeline.md, "Card size").
//
// What the screens are expected to offer, by role and name:
// - the trip list's header, and the new-trip form a device with no trip opens to, hold a menu
//   button named "Menu" ("選單" in Chinese) beside the account button; the open trip's header has
//   its "Trip menu" ("行程選單");
// - each menu holds "Settings…" ("設定…"), which opens the Settings sheet (spec/features/trips.md,
//   "Settings"; settings-helpers.ts). The sheet holds a radio group named "Language" ("語言")
//   holding three radios named, in this order, "Automatic (device language)" (in Chinese, its
//   Chinese), "English" and "繁體中文". The one in use is told as checked, the others as not;
// - choosing applies at once, with no reload, and the sheet stays open until its Close.
// Where the app keeps the choice is its own: these tests read it back only by reloading and by
// opening a trip.
test.use({ timezoneId: "Asia/Taipei" });

type Choice = "auto" | "en" | "zh";
const names = { auto: "Automatic (device language)", en: "English", zh: "繁體中文" } as const;
type Ui = "en" | "zh";
const words = {
  en: { listMenu: "Menu", tripMenu: "Trip menu", language: "Language", trips: "Trips", newTrip: "New trip" },
  zh: { listMenu: "選單", tripMenu: "行程選單", language: "語言", trips: "行程", newTrip: "新增行程" },
} as const;

/** The chooser: a radio group named "Language" in the interface language. */
const chooserGroup = (page: Page) => page.getByRole("radiogroup", { name: new RegExp(`^(${words.en.language}|${words.zh.language})$`) });
const choices = (page: Page) => chooserGroup(page).getByRole("radio");
/** Automatic by its place, first, since its name is in the interface language; the others by name. */
const choiceItem = (page: Page, choice: Choice): Locator => (choice === "auto" ? choices(page).first() : chooserGroup(page).getByRole("radio", { name: names[choice], exact: true }));
const listMenu = (page: Page, ui: Ui) => page.getByRole("button", { name: words[ui].listMenu, exact: true });
const tripMenu = (page: Page, ui: Ui) => page.locator("header.trip-bar").getByRole("button", { name: words[ui].tripMenu, exact: true });

type Where = "list" | "trip";

/** Opens the list's menu or the trip menu, then "Settings…", and waits for the language group in the sheet. */
async function openLanguageChooser(page: Page, where: Where, ui: Ui): Promise<void> {
  await openSettings(page, where, ui);
  await expect(choices(page)).toHaveCount(3);
}

/** Closes the sheet with its Close button. */
async function closeLanguageChooser(page: Page): Promise<void> {
  await closeSettings(page);
  await expect(choices(page)).toHaveCount(0);
}

/**
 * Opens the sheet and chooses: the sheet stays open, redrawn in the language chosen (platform.md,
 * "A choice applies at once ... the sheet stays open"). Then closes it.
 */
async function chooseLanguage(page: Page, where: Where, ui: Ui, choice: Choice): Promise<void> {
  await openLanguageChooser(page, where, ui);
  await choiceItem(page, choice).click();
  await expect(choiceItem(page, choice)).toBeChecked();
  await expect(settingsSheet(page)).toBeVisible();
  await closeLanguageChooser(page);
}

/** Opens the chooser and checks the three items: their names, order, and which is told as checked. */
async function expectLanguageTicked(page: Page, where: Where, ui: Ui, ticked: Choice): Promise<void> {
  await openLanguageChooser(page, where, ui);
  await expectLanguageChooser(page, ui, ticked);
  await closeLanguageChooser(page);
}

/** The open chooser's three items, in order, with `ticked` the only one checked. */
async function expectLanguageChooser(page: Page, ui: Ui, ticked: Choice): Promise<void> {
  const all = choices(page);
  await expect(all).toHaveCount(3);
  await expect(chooserGroup(page)).toHaveAccessibleName(words[ui].language);
  // Each language in its own language; Automatic in the interface language.
  if (ui === "en") await expect(all.nth(0)).toHaveAccessibleName(names.auto);
  else {
    await expect(all.nth(0)).toHaveAccessibleName(/\p{Script=Han}/u);
    await expect(all.nth(0)).not.toHaveAccessibleName(/[A-Za-z]/);
  }
  await expect(all.nth(1)).toHaveAccessibleName(names.en);
  await expect(all.nth(2)).toHaveAccessibleName(names.zh);
  const order: Choice[] = ["auto", "en", "zh"];
  for (const [i, c] of order.entries()) {
    if (c === ticked) await expect(all.nth(i), `${c} told as checked`).toBeChecked();
    else await expect(all.nth(i), `${c} told as not checked`).not.toBeChecked();
  }
}

/** The list in English: its heading and a trip's days the English way. */
async function expectEnglishList(page: Page): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1, name: words.en.trips, exact: true })).toBeVisible();
  await expect(rows(page).filter({ hasText: "Kyoto weekend" })).toContainText("20 – 24 Oct 2026");
}

/** The list in Chinese: its heading and a trip's days the Chinese way. */
async function expectChineseList(page: Page): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  await expect(page.getByRole("heading", { level: 1, name: words.zh.trips, exact: true })).toBeVisible();
  await expect(rows(page).filter({ hasText: "Kyoto weekend" })).toContainText("2026年10月20日 – 24日");
}

async function openList(page: Page): Promise<void> {
  await seed(page, four);
  await page.goto("/");
  await expect(rows(page)).toHaveCount(4);
}

async function openKyoto(page: Page): Promise<void> {
  await rows(page).filter({ hasText: "Kyoto weekend" }).getByText("Kyoto weekend", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();
}

/** Marks this page's window, so a reload would show as the mark's loss. */
const markWindow = (page: Page) => page.evaluate(() => Object.assign(window, { notReloaded: true }));
const stillMarked = (page: Page) => page.evaluate(() => (window as unknown as { notReloaded?: boolean }).notReloaded === true);

test("the trip list's menu offers the chooser, in English, with Automatic ticked on a device that never chose", async ({ page }) => {
  await openList(page);
  await expectEnglishList(page);
  await openLanguageChooser(page, "list", "en");
  await expectLanguageChooser(page, "en", "auto");
  await shot(page, "lang-chooser-en.png");
});

test("choosing 繁體中文 from the trip list's menu switches the list at once, is kept after a reload, and opens trips in Chinese", async ({ page }) => {
  await openList(page);
  await markWindow(page);

  await chooseLanguage(page, "list", "en", "zh");
  await expectChineseList(page);
  expect(await stillMarked(page), "applied without reloading").toBe(true);
  await expectNoEnglish(page, { allow: ["Lisbon", "Kyoto weekend", "Taipei day", "Oslo"] });

  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expectChineseList(page);
  await expectLanguageTicked(page, "list", "zh", "zh");

  await openKyoto(page);
  expect(await pageLanguage(page)).toBe("zh-Hant-TW");
  await expect(page.locator("header.trip-bar")).toContainText("10月20日");
  await expect(tripMenu(page, "zh")).toBeVisible();
});

test("the chooser in Chinese names Automatic in Chinese and each language in its own, ticking 繁體中文", async ({ page }) => {
  await openList(page);
  await chooseLanguage(page, "list", "en", "zh");
  await expectChineseList(page);

  await openLanguageChooser(page, "list", "zh");
  await expectLanguageChooser(page, "zh", "zh");
  await expectNoEnglish(page, { allow: [names.en, "Lisbon", "Kyoto weekend", "Taipei day", "Oslo"] });
  await shot(page, "lang-chooser-zh.png");
});

test("choosing English from the trip menu switches the open trip to English at once", async ({ page }) => {
  await openList(page);
  await chooseLanguage(page, "list", "en", "zh");
  await openKyoto(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  await markWindow(page);

  await chooseLanguage(page, "trip", "zh", "en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(tripMenu(page, "en")).toBeVisible();
  await expect(page.locator("header.trip-bar")).toContainText("20 Oct");
  await expect(page.locator("header.trip-bar")).not.toContainText("10月20日");
  expect(await stillMarked(page), "applied without reloading").toBe(true);
  await expectLanguageTicked(page, "trip", "en", "en");
});

// trips.md, "Settings": it holds, in order, "Language", "Card size" (at phone size only) and "Look up
// names automatically".
test("the sheet from the trip menu holds Language first, before the card size row on a phone", async ({ page }) => {
  await openList(page);
  await openKyoto(page);
  await openLanguageChooser(page, "trip", "en");
  const rest = settingsSheet(page).getByRole("group", { name: /^(Card size|Look up names automatically)$/ });
  await expect(rest.first()).toBeVisible();
  if (isPhone()) await expect(settingsSheet(page).getByRole("group", { name: "Card size", exact: true })).toBeVisible();
  for (const g of await rest.all()) {
    expect(await chooserGroup(page).evaluate((lang, other) => (lang.compareDocumentPosition(other as Node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, await g.elementHandle()), "after Language").toBe(true);
  }
});

/** Opens the list's menu (or the first-trip form's) by its Chinese name, then 設定…, and gives the sheet. */
async function openListMenuZh(page: Page): Promise<Locator> {
  await listMenu(page, "zh").click();
  await expect(listMenu(page, "zh")).toHaveAttribute("aria-expanded", "true");
  await expect(settingsItem(page, "zh")).toBeVisible();
  await settingsItem(page, "zh").click();
  const sheet = settingsSheet(page, "zh");
  await expect(sheet).toBeVisible();
  await expect(chooserGroup(page)).toHaveAccessibleName(words.zh.language);
  return sheet;
}

test("the trip list's menu in Chinese offers 設定…, whose sheet holds 語言", async ({ page }) => {
  await seed(page, four);
  await page.goto("/?lang=zh-TW");
  await expect(rows(page)).toHaveCount(4);
  await expectChineseList(page);
  const sheet = await openListMenuZh(page);
  await expectNoEnglish(page, { allow: [names.en] }, sheet);
  await expectFits(sheet, "the sheet");
  await shot(page, "zh-list-settings.png");
});

test("the first-trip form's menu in Chinese offers 設定…, whose sheet holds 語言", async ({ page }) => {
  await page.goto("/?lang=zh-TW");
  await expect(page.getByRole("heading", { name: words.zh.newTrip, exact: true })).toBeVisible();
  const sheet = await openListMenuZh(page);
  await expectNoEnglish(page, { allow: [names.en] }, sheet);
  await expectFits(sheet, "the sheet");
  await shot(page, "zh-new-trip-settings.png");
});

// trips.md, "Several trips": "With none, the app opens to the new-trip form."
test("the new-trip form a device with no trip opens to has the menu too, and choosing 繁體中文 there switches it at once", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("textbox").first()).toBeVisible();
  await markWindow(page);

  await openLanguageChooser(page, "list", "en");
  await expectLanguageChooser(page, "en", "auto");
  await choiceItem(page, "zh").click();
  await closeLanguageChooser(page);

  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  await expect(page.getByRole("heading", { name: words.zh.newTrip, exact: true })).toBeVisible();
  expect(await stillMarked(page), "applied without reloading").toBe(true);
  await expectNoEnglish(page, { allow: ["Google"] });
  await expectLanguageTicked(page, "list", "zh", "zh");
});

// "Automatic, the default, follows the device's languages."
for (const [locale, chinese] of [["zh-TW", true], ["zh-CN", false], ["en-US", false]] as const) {
  test.describe(`on a device set to ${locale}`, () => {
    test.use({ locale });

    const ui: Ui = chinese ? "zh" : "en";
    const expectDeviceList = chinese ? expectChineseList : expectEnglishList;

    test(`opens in ${chinese ? "Chinese" : "English"} on Automatic, and comes back to it from a choice`, async ({ page }) => {
      await openList(page);
      expect(await page.evaluate(() => navigator.languages[0])).toBe(locale);
      await expectDeviceList(page);
      await expectLanguageTicked(page, "list", ui, "auto");

      const other = chinese ? "en" : "zh";
      await chooseLanguage(page, "list", ui, other);
      await (chinese ? expectEnglishList : expectChineseList)(page);

      await chooseLanguage(page, "list", other, "auto");
      await expectDeviceList(page);
      await expectLanguageTicked(page, "list", ui, "auto");

      await page.reload();
      await expect(rows(page)).toHaveCount(4);
      await expectDeviceList(page);
      await expectLanguageTicked(page, "list", ui, "auto");
    });
  });
}

/**
 * Makes the browser's storage refuse every write once `failKeepingNow` is called, as a device that
 * keeps nothing (a full quota) does. It stands in for the browser, not for any of the app's code.
 */
async function breakLanguageKeeping(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value as Storage["setItem"];
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if ((window as unknown as { failKeeping?: boolean }).failKeeping === true) throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
}

const failKeepingNow = (page: Page) => page.evaluate(() => Object.assign(window, { failKeeping: true }));

/** The reason the storage gives, part of the error's details, copied as it came (platform.md). */
const quotaReason = /QuotaExceededError:? ?The quota has been exceeded \(test\)/g;

// "where the device keeps nothing, it is Automatic each time the app opens".
test("where the device keeps nothing, a choice still applies until a reload, and then it is Automatic", async ({ page }) => {
  await breakLanguageKeeping(page);
  await openList(page);
  await failKeepingNow(page);

  await chooseLanguage(page, "list", "en", "zh");
  await expectChineseList(page);
  await expectLanguageTicked(page, "list", "zh", "zh");

  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expectEnglishList(page);
  await expectLanguageTicked(page, "list", "en", "auto");
});

// "'?lang=zh-TW' ... is kept for the rest of that visit in that tab and wins over the choice
// ('?lang=en' likewise gives English)".
test("?lang=en in the address wins over a chosen 繁體中文, for the visit", async ({ page }) => {
  await openList(page);
  await chooseLanguage(page, "list", "en", "zh");
  await expectChineseList(page);

  await page.goto("/?lang=en");
  await expect(rows(page)).toHaveCount(4);
  await expectEnglishList(page);

  await page.goto("/");
  await expect(rows(page)).toHaveCount(4);
  await expectEnglishList(page);
});

// "... wins over the choice ... until a language is chosen in the app, which ends it."
test("choosing a language during a ?lang visit applies at once and ends the address's language", async ({ page }) => {
  await openList(page);
  await page.goto("/?lang=en");
  await expect(rows(page)).toHaveCount(4);
  await expectEnglishList(page);

  await chooseLanguage(page, "list", "en", "zh");
  await expectChineseList(page);
  expect(new URL(page.url()).searchParams.has("lang"), "the address no longer asks for a language").toBe(false);

  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expectChineseList(page);
  await page.goto("/");
  await expect(rows(page)).toHaveCount(4);
  await expectChineseList(page);
});

// "a choice that could not be kept still applies until the app is closed, with the error
// 'Couldn't keep the language on this device: it will follow the device's language next time the
// app opens.' ..., the browser's own error only in its details"; "the words of errors and notices"
// follow the interface language, so the notice is in the language just chosen.
test("where saving the choice fails, says so in the language just chosen: in Chinese, then in English", async ({ page }) => {
  await breakLanguageKeeping(page);
  await openList(page);
  await failKeepingNow(page);

  await chooseLanguage(page, "list", "en", "zh");
  await expectChineseList(page);
  const zhNotice = page.getByRole("alert").filter({ hasText: zhHant.language.keepFailed });
  await expect(zhNotice).toBeVisible();
  const zhMessage = zhNotice.locator(".error-summary");
  await expect(zhMessage).toHaveText("無法在這台裝置上保留語言設定，下次打開會跟隨裝置語言。");
  await expectNoEnglish(page, {}, zhMessage);
  await expectFits(zhMessage, "the notice's message");
  await shot(page, "zh-language-keep-failed.png");

  await chooseLanguage(page, "list", "zh", "en");
  await expectEnglishList(page);
  const enNotice = page.getByRole("alert").filter({ hasText: "Couldn't keep the language on this device" });
  await expect(enNotice).toBeVisible();
  const enMessage = enNotice.locator(".error-summary");
  await expect(enMessage).toHaveText("Couldn't keep the language on this device: it will follow the device's language next time the app opens.");
  await expect(enNotice).not.toContainText(zhHant.language.keepFailed);
  // The browser's own error is only in the details.
  await expect(enMessage).not.toContainText(quotaReason);
  await enNotice.getByRole("button", { name: "View details" }).click();
  await expect(enNotice).toContainText(quotaReason);
});

// "'?lang=zh-TW' ... is kept for the rest of that visit in that tab": kept, so the address need
// not hold it, and the language asked for stays after a reload.
test("takes ?lang out of the address as soon as it opens, keeping Chinese after a reload", async ({ page }) => {
  await openList(page);
  await page.goto("/?lang=zh-TW");
  await expect(rows(page)).toHaveCount(4);
  await expectChineseList(page);
  expect(new URL(page.url()).searchParams.has("lang"), "the address no longer asks for a language").toBe(false);

  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expectChineseList(page);
});

// "... wins over the choice ... until a language is chosen in the app, which ends it": ended for
// good, so going back to the address that asked for it and reloading does not bring it back.
test("a language chosen in the app stays after going back to the ?lang address and reloading", async ({ page }) => {
  await openList(page);
  await page.goto("/?lang=zh-TW");
  await expect(rows(page)).toHaveCount(4);
  await expectChineseList(page);
  await openKyoto(page);

  await chooseLanguage(page, "trip", "zh", "en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.goBack();
  await expect(rows(page)).toHaveCount(4);
  await expectEnglishList(page);
  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expectEnglishList(page);
  await expectLanguageTicked(page, "list", "en", "en");
});

// "every word the app itself shows ... and the controls the map draws"; "A choice applies at once,
// without reloading (an open trip's map is drawn again in the new language ...)".
test("choosing 繁體中文 on an open trip renames the map and the map's own controls at once", async ({ page }) => {
  await openStoredTrip(page, pierTwice);
  const canvas = page.locator("canvas.maplibregl-canvas");
  const attribution = page.locator(".maplibregl-ctrl-attrib-button");
  await expect(canvas).toHaveAttribute("aria-label", "Streets and places");
  await expect(attribution).toHaveAttribute("aria-label", "Toggle attribution");
  await expect(page.getByLabel("Map", { exact: true })).toBeVisible();
  await markWindow(page);

  await chooseLanguage(page, "trip", "en", "zh");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  await expect(page.getByLabel(zhHant.map.label, { exact: true })).toBeVisible();
  await expect(page.locator("canvas.maplibregl-canvas")).toHaveAttribute("aria-label", zhHant.map.title);
  await expect(page.locator(".maplibregl-ctrl-attrib-button")).toHaveAttribute("aria-label", zhHant.map.attribution);
  await expect(page.locator(".maplibregl-ctrl-attrib-button")).toHaveAttribute("title", zhHant.map.attribution);
  expect(await stillMarked(page), "applied without reloading").toBe(true);

  await chooseLanguage(page, "trip", "zh", "en");
  await expect(page.locator("canvas.maplibregl-canvas")).toHaveAttribute("aria-label", "Streets and places");
  await expect(page.locator(".maplibregl-ctrl-attrib-button")).toHaveAttribute("aria-label", "Toggle attribution");
});
