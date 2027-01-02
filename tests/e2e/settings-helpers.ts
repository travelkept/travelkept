import { expect, type Locator, type Page } from "@playwright/test";

// Reaching the one Settings sheet and what it holds (spec/features/trips.md, "Several trips", "What
// the ⋯ menus hold" and "Settings"; spec/features/timeline.md, "Card size" and "Looking up names
// automatically"; spec/platform.md, "The interface language").
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the trip menu ("Trip menu", "行程選單"), the list's ⋯ menu and the new-trip form's ("Menu",
//   "選單") each hold a button "Settings…" ("設定…"); the trip menu has a separator (role
//   "separator") just before it;
// - "Settings…" opens a modal dialog named "Settings" ("設定"), described by its subtitle "These
//   apply to this device, for every trip." ("這些設定只套用在這台裝置，適用所有行程。"), with a
//   button "Close" ("關閉");
// - inside it, in order: a radio group "Language" ("語言") of three radios; at phone size a group
//   "Card size" ("卡片大小") of buttons "Small", "Medium" and "Large", the one in use pressed;
//   except in the demo and the read-only view, a group "Look up names automatically"
//   ("自動查詢地名") of buttons "On" and "Off", the one in use pressed, described by one line.

export type Ui = "en" | "zh";
export type Where = "list" | "trip";

export const settingsWords = {
  en: {
    item: "Settings…",
    title: "Settings",
    subtitle: "These apply to this device, for every trip.",
    close: "Close",
    language: "Language",
    cardSize: "Card size",
    lookup: "Look up names automatically",
    lookupLine: "When off, the app doesn't look up place names by itself, but it still does when you ask.",
    listMenu: "Menu",
    tripMenu: "Trip menu",
  },
  zh: {
    item: "設定…",
    title: "設定",
    subtitle: "這些設定只套用在這台裝置，適用所有行程。",
    close: "關閉",
    language: "語言",
    cardSize: "卡片大小",
    lookup: "自動查詢地名",
    lookupLine: "關閉後，應用程式不再自行查詢地名，但你要求查詢時仍會查。",
    listMenu: "選單",
    tripMenu: "行程選單",
  },
} as const;

/** The ⋯ button of the list (and of the new-trip form a device with no trip opens to). */
export const listMenuButton = (page: Page, ui: Ui = "en") => page.getByRole("button", { name: settingsWords[ui].listMenu, exact: true });

/** The ⋯ button of an open trip, the demo's included. */
export const tripMenuButton = (page: Page, ui: Ui = "en") => page.getByRole("button", { name: settingsWords[ui].tripMenu, exact: true });

const menuButton = (page: Page, where: Where, ui: Ui = "en") => (where === "list" ? listMenuButton(page, ui) : tripMenuButton(page, ui));

/** The open menu's items, whichever ⋯ menu is open. */
const openMenuItems = (page: Page) => page.locator(".trip-menu-items");

/** The item "Settings…" of the open menu. */
export const settingsItem = (page: Page, ui: Ui = "en") => page.getByRole("button", { name: settingsWords[ui].item, exact: true });

/** The Settings sheet, a bottom sheet on a phone and a dialog on a desktop, in either language. */
export const settingsSheet = (page: Page, ui?: Ui) =>
  ui === undefined
    ? page.getByRole("dialog", { name: new RegExp(`^(${settingsWords.en.title}|${settingsWords.zh.title})$`) })
    : page.getByRole("dialog", { name: settingsWords[ui].title, exact: true });

export const closeButton = (page: Page, ui: Ui = "en") => settingsSheet(page, ui).getByRole("button", { name: settingsWords[ui].close, exact: true });

/** The sheet's "Language" radio group and its radios. */
export const languageGroup = (page: Page, ui?: Ui) =>
  ui === undefined
    ? settingsSheet(page).getByRole("radiogroup", { name: new RegExp(`^(${settingsWords.en.language}|${settingsWords.zh.language})$`) })
    : settingsSheet(page).getByRole("radiogroup", { name: settingsWords[ui].language, exact: true });
export const languageRadios = (page: Page) => languageGroup(page).getByRole("radio");

export type Size = "Small" | "Medium" | "Large";
export const SIZES: Size[] = ["Small", "Medium", "Large"];

/** The sheet's "Card size" group, and one of its buttons. */
export const sizeRow = (page: Page, ui: Ui = "en") => settingsSheet(page).getByRole("group", { name: settingsWords[ui].cardSize, exact: true });
export const sizeItem = (page: Page, size: Size) => sizeRow(page).getByRole("button", { name: size, exact: true });

export type LookupChoice = "On" | "Off";

/** The sheet's "Look up names automatically" group, and one of its buttons. */
export const lookupRow = (page: Page, ui: Ui = "en") => settingsSheet(page).getByRole("group", { name: settingsWords[ui].lookup, exact: true });
export const lookupChoice = (page: Page, choice: LookupChoice) => lookupRow(page).getByRole("button", { name: choice, exact: true });

/** Opens the ⋯ menu of the list (or form) or of the trip, and waits for "Settings…" in it. */
export async function openMenu(page: Page, where: Where, ui: Ui = "en"): Promise<void> {
  await menuButton(page, where, ui).click();
  await expect(menuButton(page, where, ui)).toHaveAttribute("aria-expanded", "true");
  await expect(settingsItem(page, ui)).toBeVisible();
}

/** Opens the menu, then "Settings…", and waits for the sheet. */
export async function openSettings(page: Page, where: Where, ui: Ui = "en"): Promise<Locator> {
  await openMenu(page, where, ui);
  await settingsItem(page, ui).click();
  const sheet = settingsSheet(page, ui);
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Closes the open sheet with its Close button, in whichever language it is drawn now. */
export async function closeSettings(page: Page): Promise<void> {
  const close = settingsSheet(page).getByRole("button", { name: new RegExp(`^(${settingsWords.en.close}|${settingsWords.zh.close})$`) });
  await close.click();
  await expect(settingsSheet(page)).toHaveCount(0);
}

/** Opens Settings, chooses a card size, checks it is pressed, and closes the sheet. */
export async function chooseSize(page: Page, size: Size, where: Where = "trip"): Promise<void> {
  await openSettings(page, where);
  await sizeItem(page, size).click();
  await expect(sizeItem(page, size)).toHaveAttribute("aria-pressed", "true");
  await closeSettings(page);
}

/** Opens Settings, checks which size is pressed, and closes the sheet. */
export async function expectSizeMarked(page: Page, size: Size, where: Where = "trip"): Promise<void> {
  await openSettings(page, where);
  for (const s of SIZES) await expect(sizeItem(page, s), s).toHaveAttribute("aria-pressed", s === size ? "true" : "false");
  await closeSettings(page);
}

/** Opens Settings, chooses On or Off, checks it is pressed, and closes the sheet. */
export async function setLookupIn(page: Page, choice: LookupChoice, where: Where = "trip"): Promise<void> {
  await openSettings(page, where);
  await lookupChoice(page, choice).click();
  await expect(lookupChoice(page, choice)).toHaveAttribute("aria-pressed", "true");
  await closeSettings(page);
}

/** Opens Settings, checks which of On and Off is pressed, and closes the sheet. */
export async function expectLookupIn(page: Page, choice: LookupChoice, where: Where = "trip"): Promise<void> {
  await openSettings(page, where);
  for (const c of ["On", "Off"] as const) await expect(lookupChoice(page, c), c).toHaveAttribute("aria-pressed", c === choice ? "true" : "false");
  await closeSettings(page);
}

/**
 * The visible items of the open menu, in order, as their text: each button or link, "—" for a
 * separator, and "[group]" once for a group of choices (a menu row of settings, which the menus no
 * longer hold).
 */
export async function menuContents(page: Page): Promise<string[]> {
  return openMenuItems(page).evaluate((top) => {
    const out: string[] = [];
    const groups = new Set<Element>();
    for (const el of top.querySelectorAll("button, a, [role=separator], hr")) {
      if (!el.checkVisibility() && !el.matches("[role=separator], hr")) continue;
      const group = el.closest("[role=group], [role=radiogroup]");
      if (el.matches("[role=separator], hr")) out.push("—");
      else if (group) {
        if (!groups.has(group)) out.push("[group]");
        groups.add(group);
      } else out.push((el.getAttribute("aria-label") ?? el.textContent).replace(/\s+/g, " ").trim());
    }
    return out;
  });
}
