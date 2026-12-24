import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { startChoosingAt } from "./delete-helpers";
import { onPhone } from "./edit-helpers";
import { beijingTrip, confirmGroup, groupButton, groupCard, groupDialog, nameField, openGroupTrip, zoomToStops } from "./group-helpers";
import { tick } from "./merge-helpers";

// spec/features/timeline.md, "Making a group", "After": "its first stop is current unless a stop of
// it already was". As the stops give way to the card the list gets shorter, and the scroll that
// makes once took the current log to a card outside the group.
test.use({ timezoneId: "Asia/Shanghai" });

test("a stop that was current stays current when its logs are grouped", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await startChoosingAt(page, "a");
  await tick(page, "c");
  // A phone's card in the middle of the row is current; a desktop's card is not made so by ticking.
  if (onPhone()) await logById(page, "c").evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  const pin = page.locator(".pin.current");
  const current = onPhone() ? "39.917, 116.397" : "Tiananmen";
  await expect(pin).toHaveAttribute("aria-label", current);
  await groupButton(page).click();
  const dialog = groupDialog(page, 3);
  await nameField(dialog).fill("Palace");
  await confirmGroup(dialog).click();

  await expect(groupCard(page, "Palace")).toBeFocused();
  // Long enough for the row's own scrolling to have been heard.
  await page.waitForTimeout(500);
  await zoomToStops(page, "Palace");
  await expect(pin).toHaveAttribute("aria-label", onPhone() ? current : "39.913, 116.397");
});
