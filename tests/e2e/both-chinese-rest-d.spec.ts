import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { expectFits, expectNoEnglish, inChinese, pageLanguage } from "./language-helpers";
import { importFromMenu } from "./location-history-shared";
import { shot } from "./pick-helpers";
import { openChina, settledModel, shareModel, textsOfRole } from "./share-helpers";
import { four, rows, seed, writeZip } from "./trip-list-shared";

// Errors, and what the app words from the values of its rules, on a Chinese screen
// (spec/platform.md, "The interface language"). An error's details, and the reason a browser or
// service gives on its line, stay as they came, so each scan leaves the details out and lets that
// reason through.

const notice = (page: Page) => page.getByRole("alert").filter({ has: page.getByRole("button", { name: /^(查看詳情|隱藏詳情)$/ }) });

/** The notice holds `line`, its buttons in Chinese, with nothing else in English, and fits. */
async function expectChineseNotice(page: Page, line: string, allow: string[] = []): Promise<void> {
  await expect(notice(page).locator(".error-summary")).toHaveText(line);
  await expect(notice(page).getByRole("button", { name: "複製錯誤" })).toBeVisible();
  await expectNoEnglish(page, { allow, skip: [".error-details"] }, notice(page));
  await expectFits(notice(page), "the notice");
}

test.describe("on a device set to zh-TW", () => {
  test.use({ locale: "zh-TW" });

  test("opens in Chinese on Automatic", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "新增行程", exact: true })).toBeVisible();
    expect(await pageLanguage(page)).toBe("zh-Hant-TW");
  });
});

test.describe("on a device set to zh-CN", () => {
  test.use({ locale: "zh-CN" });

  test("opens in English on Automatic", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "New trip", exact: true })).toBeVisible();
    expect(await pageLanguage(page)).toBe("en");
  });
});

test("an error raised while the app runs is said in Chinese, its details and copy button too", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(inChinese("/?demo"));
  await expect(page.locator("[data-day]").first()).toBeVisible();
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("photo decoder crashed");
    });
  });

  const reason = "Error: photo decoder crashed";
  await expectChineseNotice(page, `發生錯誤：${reason}`, [reason]);
  await expect(notice(page).getByRole("button", { name: "關閉" })).toBeVisible();
  await shot(page, "zh-d-runtime-error.png");

  await notice(page).getByRole("button", { name: "查看詳情" }).click();
  // The details are as they came: the error, its stack, and the "Time:" and "Browser:" lines.
  const details = notice(page).locator(".error-details");
  await expect(details).toContainText("發生錯誤");
  await expect(details).toContainText(reason);
  await expect(details).toContainText("Time: ");
  await expect(details).toContainText("Browser: ");
  await shot(page, "zh-d-runtime-error-details.png");

  await notice(page).getByRole("button", { name: "複製錯誤" }).click();
  await expect(notice(page).getByRole("button", { name: "已複製" })).toBeVisible();
  await notice(page).getByRole("button", { name: "關閉" }).click();
  await expect(notice(page)).toHaveCount(0);
});

async function importZip(page: Page, path: string): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "匯入行程" }).click();
  await (await chooser).setFiles(path);
}

test("a zip that is not an exported trip is refused in Chinese, the details keeping the English", async ({ page }) => {
  await seed(page, four);
  await page.goto(inChinese());
  await expect(rows(page)).toHaveCount(4);
  const path = test.info().outputPath("loose.zip");
  writeFileSync(path, zipSync({ "trip-1/trip.json": strToU8("{}"), "readme.txt": strToU8("hello") }));

  await importZip(page, path);

  await expectChineseNotice(page, "無法匯入行程：「readme.txt」在行程的資料夾之外", ["readme.txt"]);
  await shot(page, "zh-d-import-refused.png");
  await notice(page).getByRole("button", { name: "查看詳情" }).click();
  await expect(notice(page).locator(".error-details")).toContainText('"readme.txt" is outside the trip\'s folder');
});

test("a zip of two folders names both in Chinese", async ({ page }) => {
  await seed(page, four);
  await page.goto(inChinese());
  await expect(rows(page)).toHaveCount(4);
  const path = test.info().outputPath("two.zip");
  writeFileSync(path, zipSync({ "one/trip.json": strToU8("{}"), "two/trip.json": strToU8("{}") }));

  await importZip(page, path);

  await expectChineseNotice(page, "無法匯入行程：zip 中有 2 個資料夾（「one」、「two」），匯出的行程只有一個行程資料夾", ["zip", "one", "two"]);
});

test("a trip saved by a newer version says so in Chinese", async ({ page }) => {
  await page.goto(inChinese());
  await expect(page.getByRole("heading", { name: "新增行程", exact: true })).toBeVisible();
  const path = writeZip("newer.zip", "newer", { json: { schemaVersion: 99, trip: { id: "newer", name: "Newer", homeZone: "Asia/Tokyo" }, places: [], logs: [], photos: [] } });

  await importZip(page, path);

  await expect(notice(page).locator(".error-summary")).toContainText("匯出的行程是用較新版本的應用程式儲存的。請更新應用程式後再開啟");
});

test("a file that is not a location history is refused in Chinese", async ({ page }) => {
  await seed(page, four);
  // The trip menu is worked in English, by the helper the location history tests share.
  await page.goto("/");
  await rows(page).filter({ hasText: "Kyoto weekend" }).getByText("Kyoto weekend", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kyoto weekend", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Trip menu" }).click();
  await page.getByRole("button", { name: "Language", exact: true }).or(page.getByRole("menuitem", { name: "Language", exact: true })).click();
  await page.getByRole("radio", { name: "繁體中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "行程選單" }).click();
  await page.getByText(/^匯入位置歷程…$/).click();
  await (await chooser).setFiles({ name: "empty.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from("") });

  await expectChineseNotice(page, "無法匯入位置歷程：這個檔案不是本應用程式能讀取的位置歷程：檔案是空的");
  await shot(page, "zh-d-history-refused.png");
  await notice(page).getByRole("button", { name: "查看詳情" }).click();
  await expect(notice(page).locator(".error-details")).toContainText("Error: This file is not a location history this app can read: it is empty");
});

test("the same refusal in English reads as the error does", async ({ page }) => {
  await seed(page, four);
  await page.goto("/");
  await rows(page).filter({ hasText: "Kyoto weekend" }).getByText("Kyoto weekend", { exact: true }).click();
  await importFromMenu(page, { name: "empty.gpx", text: "" });
  await expect(page.getByRole("alert").locator(".error-summary")).toHaveText("Couldn't import the location history: Error: This file is not a location history this app can read: it is empty");
});

// spec/features/sharing.md: the image writes its own words and dates in the interface language.
test("the shared image writes its dates and count of stops in Chinese", async ({ page }) => {
  await openChina(page);
  await page.goto(inChinese(page.url()));
  // The dialog is worked by its structure, since only what the image writes is checked here.
  await page.locator("header").getByRole("button", { name: "分享", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".share-tools button").first().click();
  await dialog.locator("button.primary").click();
  await settledModel(page);

  await expect.poll(async () => (await textsOfRole(page, "summary")).join()).toMatch(/\d+月\d+日.*\d+ 個停留點$/);
  expect((await shareModel(page))?.texts.map((t) => t.text).join(" ")).not.toMatch(/\bstops\b/);
  await shot(page, "zh-d-share-image.png");
});
