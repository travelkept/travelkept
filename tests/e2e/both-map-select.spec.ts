import { expect, test } from "@playwright/test";

// Selecting a place on the map while a log is open moves everything to it: the open log, the
// list's current card and the pin's highlight (spec/features/timeline.md, "Map and timeline together").
test("selecting a pin while a log is open opens that place's log", async ({ page }) => {
  await page.goto("/?demo");
  await page.locator('[data-log-id="nara"]').click();
  await expect(page.getByRole("heading", { name: "Nara Park", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Waimea Bay", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Waimea Bay", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Waimea Bay", exact: true })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("button", { name: "Nara Park", exact: true })).not.toHaveAttribute("aria-current", "location");
  await page.screenshot({ path: test.info().outputPath("pin-select.png"), animations: "disabled" });
});
