import { expect, test } from "@playwright/test";

// spec/implementation-guidelines.md, "Errors": anything that fails once the app is up is shown, not swallowed.
test("shows an error raised while the app runs, and lets it be dismissed", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-day]").first()).toBeVisible();
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("photo decoder crashed");
    });
  });

  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Something went wrong: Error: photo decoder crashed");
  await page.screenshot({ path: test.info().outputPath("runtime-error.png"), animations: "disabled" });
  // It must not cover the timeline: on a desktop it sits over the map, right of the list.
  const list = await page.getByRole("region", { name: "Logs by day" }).boundingBox();
  const box = await notice.boundingBox();
  if (test.info().project.name === "desktop") {
    if (!list || !box) throw new Error("list or notice not on screen");
    expect(box.x).toBeGreaterThanOrEqual(list.x + list.width);
  }
  await notice.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice).toHaveCount(0);
});
