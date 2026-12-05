import { expect, test } from "@playwright/test";
import { apart, expectInView, opacity, pin } from "./map-helpers";

// spec/features/timeline.md, "Layout": opening a log on a phone raises a sheet, and a strip of map
// stays above it showing the log's place. "Following the map": scrolling the story moves the pin.

test("shows the open log's place in the strip of map above its sheet", async ({ page }) => {
  await page.goto("/?demo");
  await page.locator('[data-log-id="arrive"]').click();
  await expect(page.getByRole("dialog", { name: "Honolulu Airport" })).toBeVisible();

  await expect(pin(page, "Honolulu Airport")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Honolulu Airport");
  await page.screenshot({ path: test.info().outputPath("map-sheet.png"), animations: "disabled" });
});

test("scrolling the row to another log flies the map there and dims the rest", async ({ page }) => {
  await page.goto("/?demo");
  const row = page.getByRole("region", { name: "Logs by day" });
  const box = await row.boundingBox();
  if (!box) throw new Error("The timeline is not on screen");

  // Scrolled by hand to the far end: the last log, Waimea Bay, becomes current.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(5000, 0);

  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await expectInView(page, "Waimea Bay");
  await expect.poll(() => apart(page, "Waimea Bay", "Waikiki Beach")).toBeGreaterThan(200);
  await expect.poll(() => opacity(pin(page, "Nara Park"))).toBeLessThan(1);
  await expect.poll(() => opacity(pin(page, "Waikiki Beach"))).toBeLessThan(1);
});
