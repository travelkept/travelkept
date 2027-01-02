import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { descriptionField, openEdit } from "./edit-helpers";
import { stubInstallPrompt } from "./install-shared";
import { expectFits, expectNoEnglish, inChinese } from "./language-helpers";
import { dragMap, inView, isPhone, mapArea, pin, pinCard, settledCentre } from "./map-helpers";
import { bar, beijingTrip, openMergeTrip, shot, startHeldExport, startMerging, tick } from "./merge-helpers";
import {
  closeButton, closeSettings, languageGroup, languageRadios, listMenuButton, lookupChoice, lookupRow, menuContents, openMenu, openSettings,
  settingsItem, settingsSheet, settingsWords, sizeItem, sizeRow, SIZES, tripMenuButton, type Ui,
} from "./settings-helpers";
import { four, openFromList, rows, seed } from "./trip-list-shared";

// One Settings sheet, and the ⋯ menus split (the user's decision, January 2027):
// - spec/features/trips.md, "Several trips": "What the ⋯ menus hold", "Settings", "Menus";
// - spec/features/timeline.md, "Card size", "Looking up names automatically", "Read-only view";
// - spec/platform.md, "The interface language", "Saying how to install".
// The names the screens are expected to offer are in settings-helpers.ts. What each setting does
// is in its own specs (both-language-choice, phone-card-size, one-name-lookup-setting).
test.use({ timezoneId: "Asia/Shanghai" });

const beijingPlaces = ["Forbidden City", "Wangfujing", "Quanjude", "Nanluoguxiang", "Drum Tower"];

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

/** Whether `a` comes before `b` in the page. */
async function comesBefore(a: Locator, b: Locator): Promise<boolean> {
  const other = await b.elementHandle();
  return a.evaluate((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, other);
}

/** The list, with the four trips seeded beside the `others` trips the device already holds. */
async function openList(page: Page, others = 0): Promise<void> {
  await seed(page, four);
  await page.goto("/");
  await expect(rows(page)).toHaveCount(4 + others);
}

const inside = (p: { x: number; y: number }, b: { x: number; y: number; width: number; height: number }) =>
  p.x >= b.x - 4 && p.x <= b.x + b.width + 4 && p.y >= b.y - 4 && p.y <= b.y + b.height + 4;

/** The first of `candidates` whose middle lies outside `sheet` and on screen, with that point. */
async function firstOutside(page: Page, sheet: Locator, candidates: Locator[]): Promise<{ el: Locator; at: { x: number; y: number } } | undefined> {
  const s = await box(sheet);
  const vp = page.viewportSize() ?? { width: 0, height: 0 };
  const header = await page.locator("header").first().boundingBox();
  for (const el of candidates) {
    const b = await el.boundingBox();
    if (!b) continue;
    const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    if (at.x < 0 || at.y < 0 || at.x > vp.width || at.y > vp.height) continue;
    if (inside(at, s) || (header && inside(at, header))) continue;
    return { el, at };
  }
  return undefined;
}

/** The place whose pin the map marks current, if any. */
const currentPin = (page: Page) => mapArea(page).locator("[aria-current='location']").getAttribute("aria-label").catch(() => null);

// ---- What the ⋯ menus hold

// trips.md, "What the ⋯ menus hold": "The trip menu has only this trip's actions ..., then a
// separator and 'Settings…'". Language, card size, the name lookup and the install item left it.
test("the trip menu holds only the trip's actions, then a separator and Settings…", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await openMenu(page, "trip");
  expect(await menuContents(page)).toEqual(["Select logs…", "Camera clocks…", "Import location history…", "Rename trip", "Export trip", "Delete trip", "—", "Settings…"]);
  for (const gone of ["Language", "Card size", "Look up names automatically"]) {
    await expect(page.getByRole("group", { name: gone, exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: gone, exact: true })).toHaveCount(0);
  }
  await shot(page, "settings-trip-menu-en.png");
});

// trips.md, "What the ⋯ menus hold": the install item is in the list's and the form's menus, not
// the trip's (platform.md, "Saying how to install"), even where the browser offers to install.
test("the trip menu has no install item where the browser offers to install", async ({ page }) => {
  await stubInstallPrompt(page);
  await openMergeTrip(page, beijingTrip);
  await page.evaluate(() => { (window as unknown as { offerInstall: (outcome: string) => void }).offerInstall("accepted"); });
  await openMenu(page, "trip");
  await expect(page.locator(".trip-menu-items").getByText(/Install app|Get the Android app/)).toHaveCount(0);
  expect(await menuContents(page)).toEqual(["Select logs…", "Camera clocks…", "Import location history…", "Rename trip", "Export trip", "Delete trip", "—", "Settings…"]);
});

test("the trip menu in Chinese ends with a separator and 設定…", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await page.goto(inChinese(`/?trip=${beijingTrip.trip.id}`));
  await expect(page.getByRole("heading", { name: beijingTrip.trip.name })).toBeVisible();
  await openMenu(page, "trip", "zh");
  expect(await menuContents(page)).toEqual(["選取紀錄…", "相機時間…", "匯入位置歷程…", "重新命名行程", "匯出行程", "刪除行程", "—", "設定…"]);
  const items = page.locator(".trip-menu-items");
  await expectNoEnglish(page, {}, items);
  await expectFits(items, "the trip menu");
  await shot(page, "settings-trip-menu-zh.png");
});

// timeline.md, "Read-only view": the demo's menu keeps what it offers, less the settings rows.
test("the demo's trip menu holds Camera clocks…, then a separator and Settings…", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openMenu(page, "trip");
  expect(await menuContents(page)).toEqual(["Camera clocks…", "—", "Settings…"]);
  await shot(page, "settings-demo-menu-en.png");
});

// trips.md, "What the ⋯ menus hold": "The list's ⋯ menu and the new-trip form's hold 'Settings…'
// and the install item when there is one, and nothing else." Chromium under test offers no install.
test("the trip list's menu holds only Settings… where nothing can be installed", async ({ page }) => {
  await openList(page);
  await openMenu(page, "list");
  expect(await menuContents(page)).toEqual(["Settings…"]);
  await shot(page, "settings-list-menu-en.png");
});

test("the trip list's menu in Chinese holds only 設定…", async ({ page }) => {
  await seed(page, four);
  await page.goto(inChinese("/"));
  await expect(rows(page)).toHaveCount(4);
  await openMenu(page, "list", "zh");
  expect(await menuContents(page)).toEqual(["設定…"]);
  const items = page.locator(".trip-menu-items");
  await expectNoEnglish(page, {}, items);
  await expectFits(items, "the list's menu");
  await shot(page, "settings-list-menu-zh.png");
});

// trips.md, "Creating a trip": "On a device with no trip, the form has the list's ⋯ menu".
test("the new-trip form's menu holds only Settings…, which opens the same sheet", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "New trip", exact: true })).toBeVisible();
  await openMenu(page, "list");
  expect(await menuContents(page)).toEqual(["Settings…"]);
  await settingsItem(page).click();
  await expect(settingsSheet(page, "en")).toBeVisible();
  await expect(languageGroup(page, "en")).toBeVisible();
  await expect(lookupRow(page)).toBeVisible();
  // "from a trip, the list or the new-trip form": Card size, at phone size.
  if (isPhone()) await expect(sizeRow(page)).toBeVisible();
  await closeSettings(page);
  await expect(listMenuButton(page)).toBeFocused();
});

// ---- The sheet

/** The sheet's parts, in order, at this size: Language, Card size at phone size, the name lookup where offered. */
async function expectSheetParts(page: Page, { lookup }: { lookup: boolean }): Promise<void> {
  const sheet = settingsSheet(page, "en");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Settings", exact: true }).or(sheet.getByText("Settings", { exact: true })).first()).toBeVisible();
  await expect(sheet.getByText(settingsWords.en.subtitle, { exact: true })).toBeVisible();
  await expect(closeButton(page)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(languageRadios(page)).toHaveCount(3);
  if (isPhone()) {
    await expect(sizeRow(page)).toBeVisible();
    await expect(sizeRow(page).getByRole("button")).toHaveText(["S", "M", "L"]);
    expect(await comesBefore(languageGroup(page), sizeRow(page)), "Card size after Language").toBe(true);
  } else {
    await expect(sheet.getByRole("group", { name: "Card size", exact: true })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: /^(Small|Medium|Large)$/ })).toHaveCount(0);
  }
  if (lookup) {
    await expect(lookupRow(page)).toBeVisible();
    await expect(lookupRow(page).getByRole("button")).toHaveText(["On", "Off"]);
    await expect(sheet.getByText(settingsWords.en.lookupLine, { exact: true })).toBeVisible();
    expect(await comesBefore(languageGroup(page), lookupRow(page)), "the name lookup after Language").toBe(true);
    if (isPhone()) expect(await comesBefore(sizeRow(page), lookupRow(page)), "the name lookup after Card size").toBe(true);
  } else {
    await expect(sheet.getByRole("group", { name: "Look up names automatically", exact: true })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: /^(On|Off)$/ })).toHaveCount(0);
  }
}

// trips.md, "Settings": "a bottom sheet on a phone, a dialog on a desktop."
async function expectSheetShape(page: Page): Promise<void> {
  const b = await box(settingsSheet(page));
  const vp = page.viewportSize() ?? { width: 0, height: 0 };
  if (isPhone()) {
    expect(Math.abs(b.y + b.height - vp.height), "a bottom sheet: along the bottom").toBeLessThanOrEqual(2);
    expect(b.width, "a bottom sheet: across the screen").toBeGreaterThanOrEqual(vp.width * 0.95);
  } else {
    expect(b.y + b.height, "a dialog: clear of the bottom").toBeLessThan(vp.height - 16);
    expect(b.width, "a dialog: narrower than the window").toBeLessThan(vp.width * 0.8);
    expect(Math.abs(b.x + b.width / 2 - vp.width / 2), "a dialog: in the middle").toBeLessThanOrEqual(8);
  }
}

// trips.md, "Settings": "one sheet, the same from the trip menu, the list's ⋯ menu and the new-trip
// form's"; it holds, in order, Language, Card size at phone size only, and Look up names
// automatically; "a 'Close' button and no 'Save'".
test("Settings… opens the same sheet from a trip and from the list: Language, Card size at phone size, the name lookup", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await openSettings(page, "trip");
  await expectSheetParts(page, { lookup: true });
  await expectSheetShape(page);
  await shot(page, "settings-from-trip-en.png");
  await closeSettings(page);

  await openList(page, 1);
  await openSettings(page, "list");
  await expectSheetParts(page, { lookup: true });
  await expectSheetShape(page);
  await shot(page, "settings-from-list-en.png");
});

test("the sheet in Chinese, from a trip and from the list, holds no English but the name of English", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await page.goto(inChinese(`/?trip=${beijingTrip.trip.id}`));
  await expect(page.getByRole("heading", { name: beijingTrip.trip.name })).toBeVisible();
  const zh: Ui = "zh";
  let sheet = await openSettings(page, "trip", zh);
  await expect(sheet).toHaveAccessibleDescription(settingsWords.zh.subtitle);
  await expect(languageGroup(page, zh)).toBeVisible();
  await expect(sheet.getByRole("group", { name: settingsWords.zh.lookup, exact: true })).toBeVisible();
  await expect(sheet.getByText(settingsWords.zh.lookupLine, { exact: true })).toBeVisible();
  if (isPhone()) await expect(sheet.getByRole("group", { name: settingsWords.zh.cardSize, exact: true })).toBeVisible();
  await expect(closeButton(page, zh)).toBeVisible();
  await expectNoEnglish(page, { allow: ["English"] }, sheet);
  await expectFits(sheet, "the sheet");
  await shot(page, "settings-from-trip-zh.png");
  await closeButton(page, zh).click();
  await expect(settingsSheet(page)).toHaveCount(0);

  await seed(page, four);
  await page.goto(inChinese("/"));
  await expect(rows(page)).toHaveCount(5);
  sheet = await openSettings(page, "list", zh);
  await expectNoEnglish(page, { allow: ["English"] }, sheet);
  await expectFits(sheet, "the sheet");
  await shot(page, "settings-from-list-zh.png");
});

// timeline.md, "Card size": "The row comes and goes as the window crosses widths with the sheet open".
test("the card size row comes and goes as the window crosses widths, with the sheet open", async ({ page }) => {
  const phone = { width: 412, height: 839 };
  const desktop = { width: 1280, height: 800 };
  const start = page.viewportSize() ?? phone;
  await openMergeTrip(page, beijingTrip);
  await openSettings(page, "trip");
  const expectRow = async (shown: boolean) => {
    if (shown) await expect(sizeRow(page)).toBeVisible();
    else await expect(settingsSheet(page).getByRole("group", { name: "Card size", exact: true })).toHaveCount(0);
    await expect(settingsSheet(page)).toBeVisible();
  };
  await expectRow(isPhone());
  await page.setViewportSize(isPhone() ? desktop : phone);
  await expectRow(!isPhone());
  await page.setViewportSize(start);
  await expectRow(isPhone());
});

// timeline.md, "Read-only view": "Its Settings sheet is the demo's: 'Language' and, at phone size,
// 'Card size', with no 'Look up names automatically'".
test("the demo's sheet holds Language and, at phone size, Card size, with no name lookup", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openSettings(page, "trip");
  await expectSheetParts(page, { lookup: false });
  if (isPhone()) for (const s of SIZES) await expect(sizeItem(page, s)).toHaveAttribute("aria-pressed", s === "Medium" ? "true" : "false");
  await shot(page, "settings-demo-sheet-en.png");
});

// ---- Closing it

// trips.md, "Settings": "'Close', Escape or a tap outside closes it, and focus returns to the ⋯
// button"; "Menus": "A dialog opened from a menu, as 'Settings' is, returns focus to that menu's ⋯
// button when it closes."
test("Close and Escape close the sheet, with focus back on the ⋯ button it came from", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await openSettings(page, "trip");
  await closeButton(page).click();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(tripMenuButton(page)).toBeFocused();
  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "false");

  await openSettings(page, "trip");
  await page.keyboard.press("Escape");
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(tripMenuButton(page)).toBeFocused();

  await openList(page, 1);
  await openSettings(page, "list");
  await page.keyboard.press("Escape");
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(listMenuButton(page)).toBeFocused();
});

// trips.md, "Settings": "A tap outside only closes it: the map does not pan, the current log does
// not change and no card or marker is opened."
test("a tap outside on a map marker only closes the sheet: no pan, the current log unchanged, nothing opened", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  const before = await currentPin(page);
  await openSettings(page, "trip");
  const target = await firstOutside(page, settingsSheet(page), beijingPlaces.map((p) => pin(page, p)));
  expect(target, "a marker outside the sheet to tap").toBeDefined();
  if (!target) return;
  const name = (await target.el.getAttribute("aria-label")) ?? "";
  // A marker other than the current one, so a tap that went through would show.
  const other = beijingPlaces.find((p) => p !== before && p !== name) ?? "";
  const still = await settledCentre(pin(page, other));

  await page.mouse.click(target.at.x, target.at.y);
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(tripMenuButton(page)).toBeFocused();
  await page.waitForTimeout(800);
  expect(await currentPin(page), "the current log is unchanged").toBe(before);
  await expect(pinCard(page, name)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await settledCentre(pin(page, other));
  expect(Math.hypot(after.x - still.x, after.y - still.y), "the map did not pan").toBeLessThanOrEqual(2);
});

// The same, over a card: on a desktop the list of cards lies beside the dialog; on a phone the
// bottom sheet covers the row of cards, so no card can be tapped outside it there.
test("a tap outside on a card only closes the sheet: the current log unchanged, nothing opened", async ({ page }) => {
  test.skip(isPhone(), "the bottom sheet covers the row of cards");
  await openMergeTrip(page, beijingTrip);
  const before = await currentPin(page);
  await openSettings(page, "trip");
  const ids = beijingTrip.logs.map((l) => l.id);
  const target = await firstOutside(page, settingsSheet(page), ids.map((id) => logById(page, id)));
  expect(target, "a card outside the dialog to tap").toBeDefined();
  if (!target) return;
  const still = await settledCentre(pin(page, "Drum Tower"));

  await page.mouse.click(target.at.x, target.at.y);
  await expect(settingsSheet(page)).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(await currentPin(page), "the current log is unchanged").toBe(before);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  const after = await settledCentre(pin(page, "Drum Tower"));
  expect(Math.hypot(after.x - still.x, after.y - still.y), "the map did not pan").toBeLessThanOrEqual(2);
});

// ---- For assistive technology

// trips.md, "Settings": "It is a modal dialog, named by its title and described by its subtitle.
// Focus goes into it when it opens." timeline.md: the sizes "named Small, Medium and Large ..., the
// size in use ... told as pressed"; the name lookup's line "also describes it to assistive
// technology"; platform.md: the language in use "told as checked".
test("the sheet is a modal dialog named Settings, described by its subtitle, with focus inside and each choice told", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  const sheet = await openSettings(page, "trip");
  await expect(sheet).toHaveAttribute("aria-modal", "true");
  await expect(sheet).toHaveAccessibleName("Settings");
  await expect(sheet).toHaveAccessibleDescription(settingsWords.en.subtitle);
  await expect.poll(() => sheet.evaluate((el) => el.contains(document.activeElement)), { message: "focus is inside the sheet" }).toBe(true);

  await expect(languageGroup(page)).toHaveAccessibleName("Language");
  await expect(languageRadios(page).nth(0)).toBeChecked();
  await expect(languageRadios(page).nth(1)).not.toBeChecked();
  await expect(languageRadios(page).nth(2)).not.toBeChecked();

  if (isPhone()) {
    for (const s of SIZES) await expect(sizeItem(page, s)).toHaveAttribute("aria-pressed", s === "Medium" ? "true" : "false");
  }
  await expect(lookupRow(page)).toHaveAccessibleDescription(settingsWords.en.lookupLine);
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "true");
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "false");
});

// platform.md, "The interface language": "The group is one Tab stop".
test("the language group is one Tab stop", async ({ page }) => {
  await openList(page);
  await openSettings(page, "list");
  await languageRadios(page).nth(0).focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => languageGroup(page).evaluate((g) => g.contains(document.activeElement)), { message: "Tab leaves the group" }).toBe(false);
  await page.keyboard.press("Shift+Tab");
  await expect(languageRadios(page).nth(0)).toBeFocused();
});

// ---- Choosing in it

// platform.md, "The interface language": "the sheet stays open and is redrawn in the new language,
// with focus on the option chosen".
test("choosing 繁體中文 in the sheet redraws it in Chinese, still open, with focus on 繁體中文", async ({ page }) => {
  await openList(page);
  await openSettings(page, "list");
  await languageGroup(page).getByRole("radio", { name: "繁體中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  const sheet = settingsSheet(page, "zh");
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAccessibleDescription(settingsWords.zh.subtitle);
  const chosen = languageGroup(page, "zh").getByRole("radio", { name: "繁體中文", exact: true });
  await expect(chosen).toBeChecked();
  await expect(chosen).toBeFocused();
  await expect(closeButton(page, "zh")).toBeVisible();

  // And back from the keyboard: the arrows move, Enter chooses.
  await page.keyboard.press("ArrowUp");
  await expect(languageRadios(page).nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(settingsSheet(page, "en")).toBeVisible();
  await expect(languageGroup(page, "en").getByRole("radio", { name: "English", exact: true })).toBeFocused();
});

// platform.md: "an open trip's map is drawn again in the new language and goes back to showing the
// whole trip".
test("choosing a language on an open trip shows the whole trip again", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await dragMap(page, 0, 400);
  await dragMap(page, 0, 400);
  await expect.poll(async () => (await Promise.all(beijingPlaces.map((p) => inView(page, p)))).every(Boolean), { message: "moved away from some place" }).toBe(false);

  await openSettings(page, "trip");
  await languageGroup(page).getByRole("radio", { name: "繁體中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  await closeSettings(page);
  for (const p of beijingPlaces) await expect.poll(() => inView(page, p), { message: `${p} in view`, timeout: 10_000 }).toBe(true);
});

// trips.md, "Settings": "'Settings…' never waits: it is offered while logs are chosen, a form is open
// or work runs."
test("Settings… is offered while logs are chosen, and a choice there leaves them chosen", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await startMerging(page);
  await tick(page, "palace");
  await openMenu(page, "trip");
  await expect(settingsItem(page)).toBeEnabled();
  await settingsItem(page).click();
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await closeSettings(page);
  await expect(bar(page)).toBeVisible();
  await expect(logById(page, "palace").getByRole("checkbox")).toBeChecked();
});

test("Settings… is offered while a log's edit form is open, and the form keeps what was typed", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  const form = await openEdit(page, "palace", "Forbidden City");
  await descriptionField(form).fill("Worth keeping");
  await openMenu(page, "trip");
  await expect(settingsItem(page)).toBeEnabled();
  await settingsItem(page).click();
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await closeSettings(page);
  await expect(descriptionField(form)).toHaveValue("Worth keeping");
});

test("Settings… is offered while work runs", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await startHeldExport(page);
  await openMenu(page, "trip");
  await expect(settingsItem(page)).toBeEnabled();
  await settingsItem(page).click();
  await expect(settingsSheet(page)).toBeVisible();
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
});

// timeline.md, "Looking up names automatically": "offered from the list and on the device's own
// trips": a choice from the list is the one a trip then has.
test("the name lookup chosen from the list is the one a trip shows", async ({ page }) => {
  await openList(page);
  await openSettings(page, "list");
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await closeSettings(page);
  await openFromList(page, "Kyoto weekend");
  await openSettings(page, "trip");
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await expect(lookupChoice(page, "On")).toHaveAttribute("aria-pressed", "false");
});

// timeline.md, "Looking up names automatically": in Chinese the buttons "show 開啟 and 關閉 and are
// named 開啟自動查詢 and 關閉自動查詢 for assistive technology".
test("in Chinese the name lookup's buttons are named in full, so Off is not a second 關閉", async ({ page }) => {
  await seed(page, four);
  await page.goto(inChinese("/"));
  await expect(rows(page)).toHaveCount(4);
  const sheet = await openSettings(page, "list", "zh");
  const off = sheet.getByRole("button", { name: "關閉自動查詢", exact: true });
  await expect(off).toHaveText("關閉");
  await expect(sheet.getByRole("button", { name: "開啟自動查詢", exact: true })).toHaveText("開啟");
  await off.click();
  await expect(off).toHaveAttribute("aria-pressed", "true");
  await expect(closeButton(page, "zh")).toHaveCount(1);
});
