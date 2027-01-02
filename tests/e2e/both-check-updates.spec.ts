import { expect, test, type Page } from "@playwright/test";
import { en } from "../../src/ui/words/en";
import { zhHant } from "../../src/ui/words/zh-hant";
import { shownVersion } from "../version-line";
import { expectNoEnglish, inChinese } from "./language-helpers";
import { openSettings, type Ui } from "./settings-helpers";
import { four, rows, seed } from "./trip-list-shared";

// spec/platform.md, "Working offline", "Check for updates" (the user's decision, January 2027):
// the Settings sheet offers it at its foot, just above the version, and it runs the update check
// at once. A new version brings the usual notice, none says "You're on the latest version", and a
// check that fails says so with the error one tap away. While it checks, the button says so and
// cannot be pressed again. The development server has no copy to update, so the tests say what
// the check finds.

type Answer = "latest" | "found" | "fail";
const languages = [
  { name: "English", ui: "en", address: "/", words: en, suffix: "" },
  { name: "Chinese", ui: "zh", address: inChinese("/"), words: zhHant, suffix: "-zh" },
] as const;

async function openList(page: Page, address: string, answer: Answer, ms = 0): Promise<void> {
  await seed(page, four);
  await page.goto(address);
  await expect(rows(page)).toHaveCount(4);
  await page.evaluate(([a, t]) => { Object.assign(window, { updateAnswer: a, updateCheckMs: t }); }, [answer, ms] as const);
}

const checkButton = (page: Page, label: string) => page.getByRole("dialog").getByRole("button", { name: label, exact: true });

async function chooseCheck(page: Page, ui: Ui, words: typeof en): Promise<void> {
  await openSettings(page, "list", ui);
  const button = checkButton(page, words.update.check);
  // Just above the version at the sheet's foot.
  const below = await page.getByRole("dialog").getByText(`TravelKept ${shownVersion}`, { exact: true }).boundingBox();
  const box = await button.boundingBox();
  expect(box && below && box.y + box.height <= below.y + 1, "the button sits just above the version").toBe(true);
  await button.click();
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

for (const { name, ui, address, words, suffix } of languages) {
  test.describe(`in ${name}`, () => {
    test("no new version: a short line names the version", async ({ page }) => {
      await openList(page, address, "latest");
      await chooseCheck(page, ui, words);

      const note = page.getByRole("dialog").getByRole("status").filter({ hasText: words.update.latest(shownVersion) });
      await expect(note).toBeVisible();
      if (suffix) await expectNoEnglish(page, {}, note);
      await expect(page.getByText(words.update.ready, { exact: true })).toHaveCount(0);
      await shot(page, `check-latest${suffix}.png`);
    });

    test("a new version: the usual notice with Reload appears", async ({ page }) => {
      await openList(page, address, "found");
      await chooseCheck(page, ui, words);

      const notice = page.getByRole("status").filter({ hasText: words.update.ready });
      await expect(notice).toBeVisible();
      await expect(notice.getByRole("button", { name: words.update.reload, exact: true })).toBeEnabled();
      if (suffix) await expectNoEnglish(page, {}, notice);
      await expect(page.getByText(words.update.latest(shownVersion), { exact: true })).toHaveCount(0);
      await shot(page, `check-found${suffix}.png`);
    });

    test("a check that fails says to check the connection, with the error one tap away", async ({ page }) => {
      await openList(page, address, "fail");
      await chooseCheck(page, ui, words);

      const alert = page.getByRole("alert").filter({ hasText: words.update.failed });
      await expect(alert).toBeVisible();
      await shot(page, `check-failed${suffix}.png`);
      await alert.getByRole("button", { name: words.errors.viewDetails }).click();
      await expect(alert.locator(".error-details")).toContainText("Couldn't check for updates");
      await expect(alert.locator(".error-details")).toContainText("Failed to update a ServiceWorker");
    });

    test("while it checks, the button says so and cannot be pressed again", async ({ page }) => {
      await openList(page, address, "latest", 3000);
      await chooseCheck(page, ui, words);

      const working = checkButton(page, words.update.checking);
      await expect(working).toBeDisabled();
      await expect(checkButton(page, words.update.check)).toHaveCount(0);
      if (suffix) await expectNoEnglish(page, {}, page.getByRole("dialog").locator(".settings-foot"));
      await shot(page, `check-checking${suffix}.png`);

      await expect(page.getByRole("dialog").getByRole("status").filter({ hasText: words.update.latest(shownVersion) })).toBeVisible({ timeout: 10_000 });
      await expect(checkButton(page, words.update.check)).toBeEnabled();
    });
  });
}

test("the menus themselves offer no check: it is in the Settings sheet only", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.locator(".app-menu").getByRole("button", { name: en.update.check })).toHaveCount(0);
});
