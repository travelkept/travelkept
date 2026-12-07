import { expect, test } from "@playwright/test";
import { logById, titleButton } from "./card-helpers";
import { isPhone, pin } from "./map-helpers";

// Selecting a place on the map moves everything to it: on a phone the open log, on a desktop the
// list's current card, and the pin's highlight (spec/features/map.md, "Map and timeline together";
// spec/features/timeline.md, "Layout").
test("selecting a pin moves the open log or the current card to that place", async ({ page }) => {
  await page.goto("/?demo");
  if (isPhone()) {
    await logById(page, "nara").click();
    await expect(page.getByRole("heading", { name: "Nara Park", exact: true })).toBeVisible();
  } else {
    await titleButton(logById(page, "nara"), "Nara Park").click();
    await expect(logById(page, "nara")).toHaveAttribute("aria-current", "true");
  }

  await pin(page, "Waimea Bay").click();

  if (isPhone()) await expect(page.getByRole("heading", { name: "Waimea Bay", exact: true })).toBeVisible();
  else await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await expect(pin(page, "Nara Park")).not.toHaveAttribute("aria-current", "location");
  await page.screenshot({ path: test.info().outputPath("pin-select.png"), animations: "disabled" });
});
