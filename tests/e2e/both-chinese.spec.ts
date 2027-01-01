import { expect, test, type Locator, type Page } from "@playwright/test";
import { zhHant } from "../../src/ui/words/zh-hant";
import { expectFits, expectNoEnglish, inChinese, pageLanguage } from "./language-helpers";
import { openLongTrip } from "./long-trip-helpers";
import { isPhone } from "./map-helpers";
import { shot } from "./pick-helpers";
import { four, rows, seed } from "./trip-list-shared";

// The interface in Traditional Chinese (spec/platform.md, "The interface language"), asked for
// with "?lang=zh-TW" in the address while not every screen has its Chinese. This part covers the
// trip list, the new-trip form, a new trip's empty panel, a trip's header, cards and map, its
// trip menu, a log's sheet (phone) and card (desktop), and the photo viewer. On each, no word of
// the app's own is left in English, in what is shown or in the names given for assistive
// technology (language-helpers.ts says what is let through), the page is marked zh-Hant-TW, and
// the words fit where they are drawn.
//
// The screens are reached by their structure, not their English names, since those names are
// what changes.
test.use({ timezoneId: "Asia/Taipei" });

/** The trip names in trip-list-shared.ts's `four`: the user's own words. */
const fourNames = ["Lisbon", "Kyoto weekend", "Taipei day", "Oslo"];

/** The long trip's own words (long-trip-helpers.ts): its name and its places' names. */
const longTripWords = { allow: ["Long trip", /Stop \d+/g] };

/** The demo's Honolulu arrival (tests/demo-trip.ts): its place's name and its note. */
const arriveWords = { allow: ["Honolulu Airport", "Landed the evening before we left Tokyo."] };

/** The open trip's header: its back button, name, days and log count, Share and trip menu. */
const tripBar = (page: Page) => page.locator("header.trip-bar");
const tripMenuButton = (page: Page) => tripBar(page).locator(".trip-menu-button");
const arrive = (page: Page) => page.locator('[data-log-id="arrive"]');
const photoViewer = (page: Page) => page.getByRole("dialog", { name: "Honolulu Airport", exact: true }).and(page.locator(".viewer"));

async function expectChinesePage(page: Page): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
}

/** Seeds the four trips of trip-list-shared.ts and opens the list in Chinese. */
async function openListInChinese(page: Page): Promise<void> {
  await seed(page, four);
  await page.goto(inChinese("/"));
  await expect(rows(page)).toHaveCount(4);
}

/** Writes the long trip and opens it in Chinese, waiting for its photos to fill in. */
async function openLongTripInChinese(page: Page): Promise<void> {
  await openLongTrip(page);
  await page.goto(inChinese("/?trip=long-trip"));
  await expect(page.getByRole("heading", { name: "Long trip", exact: true })).toBeVisible();
  const first = page.locator('[data-log-id="l0"]');
  await expect(first).toBeVisible();
  // Photos fill in after the trip opens; the desktop card shows its first photo large.
  if (!isPhone()) await expect(first.locator('img.large-photo[src^="blob:"]')).toBeVisible();
  await expect(first).toContainText("08:00 – 08:10");
}

/** Opens the demo in Chinese and the Honolulu arrival's sheet (phone), or finds its card (desktop). */
async function openArrive(page: Page): Promise<Locator> {
  await page.goto(inChinese("/?demo"));
  await expect(arrive(page)).toBeVisible();
  if (!isPhone()) return arrive(page);
  await arrive(page).click();
  const sheet = page.getByRole("dialog", { name: "Honolulu Airport", exact: true }).and(page.locator(".sheet"));
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("1 / 4");
  return sheet;
}

test("shows the trip list in Chinese, with each trip's days written the Chinese way, and every row fitting", async ({ page }) => {
  await openListInChinese(page);

  await expectChinesePage(page);
  // platform.md: "with the year in the trip list ... '2026年10月22日 – 23日'".
  await expect(rows(page).filter({ hasText: "Kyoto weekend" })).toContainText("2026年10月20日 – 24日");
  await expect(rows(page).filter({ hasText: "Taipei day" })).toContainText("2026年3月5日");
  await expect(rows(page).filter({ hasText: "Oslo" })).toContainText("2025年6月10日");
  // A trip with no logs says so in Chinese too; its name stays as the user wrote it.
  await expect(rows(page).filter({ hasText: "Lisbon" })).toContainText(zhHant.list.noLogs);
  await expectNoEnglish(page, { allow: fourNames });
  await expectFits(rows(page), "the list's rows");
  await expectFits(page.locator("header.trip-list-head"), "the list's header");
  await shot(page, "zh-trip-list.png");
});

// trips.md, "Several trips": "With none, the app opens to the new-trip form."
test("opens a device with no trip on the new-trip form in Chinese, its zones keeping their standard names", async ({ page }) => {
  await page.goto(inChinese("/"));
  const name = page.getByRole("textbox").first();
  await expect(name).toBeVisible();

  await expectChinesePage(page);
  // platform.md: time zones keep their standard names ("Asia/Taipei").
  await expect(page.getByRole("combobox").first()).toContainText("Asia/Taipei");
  // "Sign in with Google" is on this form: Google is a company's name, the same in Chinese.
  await expectNoEnglish(page, { allow: ["Google"] });
  await expectFits(page.locator("form"), "the new-trip form");
  await shot(page, "zh-new-trip.png");
});

test("creates a trip in Chinese and lands on its empty panel in Chinese, the name kept as typed", async ({ page }) => {
  await page.goto(inChinese("/"));
  await page.getByRole("textbox").first().fill("Taipei day");
  await page.locator('form button[type="submit"]').click();

  await expect(page.getByRole("heading", { name: "Taipei day", exact: true })).toBeVisible();
  // The empty trip's panel and the map's empty message (timeline.md, "Adding to a trip").
  await expect(page.locator(".map-empty")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  await expectChinesePage(page);
  await expectNoEnglish(page, { allow: ["Taipei day"] });
  await expectFits(tripBar(page), "the trip header");
  await shot(page, "zh-empty-trip.png");
});

test("shows a trip's header, days, cards and map controls in Chinese, everything fitting", async ({ page }) => {
  await openLongTripInChinese(page);

  await expectChinesePage(page);
  // platform.md: "a trip's days on a phone's header ... '10月22日 – 23日'"; a desktop's header
  // gives the weekdays, as a date does: "12月31日 週四".
  if (isPhone()) await expect(tripBar(page)).toContainText("12月1日 – 5日");
  else await expect(tripBar(page)).toContainText(/12月1日 週二.*12月5日 週六/);
  // Each day is headed with its date the Chinese way; times are on the 24-hour clock in both.
  await expect(page.locator(".strip")).toContainText("12月1日 週二");
  await expect(page.locator('[data-log-id="l39"]')).toContainText("18:30 – 18:40");
  await expectNoEnglish(page, longTripWords);
  await expectFits(tripBar(page), "the trip header");
  await expectFits(page.locator("[data-log-id]"), "the cards");
  await shot(page, "zh-trip.png");
});

test("opens the trip menu in Chinese, every item fitting", async ({ page }) => {
  await openLongTripInChinese(page);

  await tripMenuButton(page).click();
  await expect(tripMenuButton(page)).toHaveAttribute("aria-expanded", "true");
  const items = tripBar(page).locator(".trip-menu-items");
  await expect(items).toBeVisible();

  await expectChinesePage(page);
  await expectNoEnglish(page, longTripWords);
  await expectFits(items, "the trip menu");
  await shot(page, "zh-trip-menu.png");
});

// timeline.md, "Layout": a log opens in a sheet on a phone; a desktop shows it as a card. The
// demo's Honolulu arrival is on the day before its day's date, marked "-1 day".
test("shows a log in Chinese, its date shift included: the sheet on a phone, the card on a desktop", async ({ page }) => {
  const log = await openArrive(page);

  await expectChinesePage(page);
  if (isPhone()) await expect(log).toContainText("10月21日 週三");
  await expect(log).toContainText("23:00");
  // The shift written out: on the phone's sheet in the catalogue's words ("-1 day" in English,
  // phone-trip.spec.ts); on a desktop's card as the card marks it, the date the Chinese way
  // ("Wed 21 Oct · -1" in English, desktop-cards.spec.ts).
  await expect(log.locator(".shift")).toHaveText(isPhone() ? zhHant.card.shiftDays("-1") : "10月21日 週三 · -1");
  // The note is the user's own words, shown as written.
  await expect(log).toContainText("Landed the evening before we left Tokyo.");
  await expectNoEnglish(page, arriveWords, log);
  await expectFits(log, isPhone() ? "the sheet" : "the card");
  // The whole card in view on a desktop, as the sheet is on a phone.
  if (!isPhone()) {
    await log.evaluate((el) => { el.scrollIntoView({ block: "center", inline: "center" }); });
    // Its photo drawn, not its name standing in while it loads.
    await expect.poll(() => log.locator("img.large-photo").first().evaluate((img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0)).toBe(true);
  }
  await shot(page, isPhone() ? "zh-sheet.png" : "zh-log-card.png");
});

test("shows the photo viewer in Chinese", async ({ page }) => {
  const log = await openArrive(page);
  await log.locator("img.large-photo").first().click();

  const shown = photoViewer(page);
  await expect(shown).toBeVisible();
  await expect(shown).toContainText("10月21日 週三");
  await expect(shown).toContainText("1 / 4");
  await expect(shown).toContainText("23:00");
  await expectChinesePage(page);
  await expectNoEnglish(page, arriveWords, shown);
  // On a phone the viewer grows out of the sheet; its head is measured once it has opened.
  await expect(async () => { await expectFits(shown.locator(".viewer-head"), "the viewer's head"); }).toPass();
  await shot(page, "zh-viewer.png");
});

// platform.md: "?lang=zh-TW ... is kept for the rest of that visit in that tab".
test("keeps Chinese for the visit: after a reload, at an address without it, and in a trip opened from the list", async ({ page }) => {
  await openListInChinese(page);
  await expectChinesePage(page);

  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await expectChinesePage(page);
  await expectNoEnglish(page, { allow: fourNames });

  await page.goto("/");
  await expect(rows(page)).toHaveCount(4);
  await expectChinesePage(page);
  await expect(rows(page).filter({ hasText: "Kyoto weekend" })).toContainText("2026年10月20日 – 24日");

  await rows(page).filter({ hasText: "Kyoto weekend" }).getByText("Kyoto weekend", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();
  await expectChinesePage(page);
  await expect(tripBar(page)).toContainText("10月20日");
  await expectNoEnglish(page, { allow: ["Kyoto weekend"] }, tripBar(page));
});

// platform.md: "?lang=en goes back."
test("goes back to English with ?lang=en, and stays English for the visit", async ({ page }) => {
  await openListInChinese(page);
  await expectChinesePage(page);

  await page.goto("/?lang=en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(rows(page).filter({ hasText: "Kyoto weekend" })).toContainText("20 – 24 Oct 2026");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  expect(await pageLanguage(page)).toBe("en");
});

// platform.md: "A device set to Chinese still gets English meanwhile."
test.describe("on a device set to Chinese for Taiwan", () => {
  test.use({ locale: "zh-TW" });

  test("still shows English while Chinese is asked for only in the address", async ({ page }) => {
    await seed(page, four);
    await page.goto("/");

    expect(await page.evaluate(() => navigator.languages[0])).toBe("zh-TW");
    await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(rows(page).filter({ hasText: "Kyoto weekend" })).toContainText("20 – 24 Oct 2026");
  });
});
