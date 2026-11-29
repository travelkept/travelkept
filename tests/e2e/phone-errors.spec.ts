import { expect, test } from "@playwright/test";

// spec/implementation-guidelines.md, "Errors": anything that fails once the app is up is shown, not swallowed.
test("shows an error raised while the app runs, and lets it be dismissed", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("[data-day]").first()).toBeVisible();
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("photo decoder crashed");
    });
  });

  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Something went wrong: Error: photo decoder crashed");
  await page.screenshot({ path: test.info().outputPath("runtime-error.png"), animations: "disabled" });
  await notice.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice).toHaveCount(0);
});
