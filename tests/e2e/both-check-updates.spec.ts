import { expect, test, type Page } from "@playwright/test";
import { en } from "../../src/ui/words/en";
import { zhHant } from "../../src/ui/words/zh-hant";
import { shownVersion } from "../version-line";
import { expectNoEnglish, inChinese } from "./language-helpers";
import { four, rows, seed } from "./trip-list-shared";

// spec/platform.md, "Working offline", "Check for updates" (the user's decision, January 2027):
// the trip list's menu offers it just above the version, and it runs the update check at once. A
// new version brings the usual notice, none says "You're on the latest version", and a check that
// fails says so with the error one tap away. While it checks, the item says so and cannot be chosen
// again. The development server has no copy to update, so the tests say what the check finds.

type Answer = "latest" | "found" | "fail";
const languages = [
  { name: "English", address: "/", words: en, suffix: "" },
  { name: "Chinese", address: inChinese("/"), words: zhHant, suffix: "-zh" },
] as const;

async function openList(page: Page, address: string, answer: Answer, ms = 0): Promise<void> {
  await seed(page, four);
  await page.goto(address);
  await expect(rows(page)).toHaveCount(4);
  await page.evaluate(([a, t]) => { Object.assign(window, { updateAnswer: a, updateCheckMs: t }); }, [answer, ms] as const);
}

const menuButton = (page: Page, words: typeof en) => page.getByRole("button", { name: words.menu.button, exact: true });
const checkItem = (page: Page, label: string) => page.locator(".app-menu").getByRole("button", { name: label, exact: true });

async function chooseCheck(page: Page, words: typeof en): Promise<void> {
  await menuButton(page, words).click();
  const item = checkItem(page, words.update.check);
  // Just above the version at the menu's foot.
  const below = await page.locator(".app-menu .menu-footer").boundingBox();
  const box = await item.boundingBox();
  expect(box && below && box.y + box.height <= below.y + 1, "the item sits just above the version").toBe(true);
  await item.click();
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

for (const { name, address, words, suffix } of languages) {
  test.describe(`in ${name}`, () => {
    test("no new version: a short message names the version", async ({ page }) => {
      await openList(page, address, "latest");
      await chooseCheck(page, words);

      const note = page.getByRole("status").filter({ hasText: words.update.latest(shownVersion) });
      await expect(note).toBeVisible();
      if (suffix) await expectNoEnglish(page, {}, note);
      await expect(page.getByText(words.update.ready, { exact: true })).toHaveCount(0);
      await shot(page, `check-latest${suffix}.png`);
      await note.getByRole("button", { name: words.update.ok, exact: true }).click();
      await expect(note).toHaveCount(0);
    });

    test("a new version: the usual notice with Reload appears", async ({ page }) => {
      await openList(page, address, "found");
      await chooseCheck(page, words);

      const notice = page.getByRole("status").filter({ hasText: words.update.ready });
      await expect(notice).toBeVisible();
      await expect(notice.getByRole("button", { name: words.update.reload, exact: true })).toBeEnabled();
      if (suffix) await expectNoEnglish(page, {}, notice);
      await expect(page.getByText(words.update.latest(shownVersion), { exact: true })).toHaveCount(0);
      await shot(page, `check-found${suffix}.png`);
    });

    test("a check that fails says to check the connection, with the error one tap away", async ({ page }) => {
      await openList(page, address, "fail");
      await chooseCheck(page, words);

      const alert = page.getByRole("alert").filter({ hasText: words.update.failed });
      await expect(alert).toBeVisible();
      await shot(page, `check-failed${suffix}.png`);
      await alert.getByRole("button", { name: "View details" }).click();
      await expect(alert.locator(".error-details")).toContainText("Couldn't check for updates");
      await expect(alert.locator(".error-details")).toContainText("Failed to update a ServiceWorker");
    });

    test("while it checks, the item says so and cannot be chosen again", async ({ page }) => {
      await openList(page, address, "latest", 3000);
      await chooseCheck(page, words);

      await menuButton(page, words).click();
      const working = checkItem(page, words.update.checking);
      await expect(working).toBeDisabled();
      if (suffix) await expectNoEnglish(page, {}, page.locator(".app-menu"));
      await expect(checkItem(page, words.update.check)).toHaveCount(0);
      await shot(page, `check-checking${suffix}.png`);

      await expect(page.getByRole("status").filter({ hasText: words.update.latest(shownVersion) })).toBeVisible({ timeout: 10_000 });
      await expect(checkItem(page, words.update.check)).toBeEnabled();
    });
  });
}

test("the first screen, before any trip, offers the check in its menu too", async ({ page }) => {
  await page.goto("/");
  await menuButton(page, en).click();
  await expect(checkItem(page, en.update.check)).toBeVisible();
});
