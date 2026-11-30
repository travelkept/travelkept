import { expect, test } from "@playwright/test";

// Selecting a pin scrolls the timeline to that place's first log (spec/features/timeline.md,
// "Following the map"). The selection holds while the timeline scrolls there: the highlight goes
// straight to the selected pin, never through the logs scrolled past, and stays when the log
// cannot reach the top of the list.
test("selecting a pin highlights only that pin while the timeline scrolls to it", async ({ page }) => {
  await page.goto("/?demo");
  const waimea = page.getByRole("button", { name: "Waimea Bay", exact: true });
  await expect(waimea).toBeVisible();

  // Every place that is highlighted from the click on, in order.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { highlighted: string[] }).highlighted = seen;
    new MutationObserver(() => {
      const name = document.querySelector('[aria-current="location"]')?.getAttribute("aria-label");
      if (name && seen[seen.length - 1] !== name) seen.push(name);
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
  });

  await waimea.click();
  await expect(waimea).toHaveAttribute("aria-current", "location");
  // Long enough for the smooth scroll to finish and any late scroll event to arrive.
  await page.waitForTimeout(1500);

  await expect(waimea).toHaveAttribute("aria-current", "location");
  expect(await page.evaluate(() => (window as unknown as { highlighted: string[] }).highlighted)).toEqual(["Waimea Bay"]);
  await page.screenshot({ path: test.info().outputPath("pin-select-holds.png"), animations: "disabled" });
});
