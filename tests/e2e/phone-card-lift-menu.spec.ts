import { expect, test } from "@playwright/test";
import { beijingTrip, groupCard, moreButton, openGroupTrip, palaceGroup } from "./group-helpers";
import { tripMenu } from "./merge-helpers";

// A group's "⋯" menu at Small and Medium floats just above the row, out of the card. A card that
// is transformed, as the lifted one is (spec/features/timeline.md, "The current card is lifted"),
// holds such a menu to itself and clips it, which a visibility check alone does not notice; so the
// card is not lifted while its menu is open, and is lifted again once it closes.
test.use({ timezoneId: "Asia/Shanghai" });

for (const size of ["Small", "Medium"] as const) {
  test(`at ${size} the current group card is not lifted while its menu is open above the row`, async ({ page }) => {
    await openGroupTrip(page, beijingTrip([palaceGroup]));
    // Made current before the size changes: the new size then keeps it current, in the middle.
    const card = groupCard(page, "Forbidden City");
    await card.evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" }); });
    await expect(card).toHaveAttribute("aria-current", "true");
    await tripMenu(page).click();
    await page.getByRole("group", { name: "Card size", exact: true }).getByRole("button", { name: size, exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(card).toHaveClass(/\blifted\b/);

    await moreButton(card).click();
    const rename = card.getByRole("button", { name: "Rename", exact: true });
    await expect(rename).toBeVisible();
    // What is drawn at the item's middle is the item, above the card.
    await expect.poll(() => rename.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const own = el.closest("[data-group-id]")?.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) && own !== undefined && b.bottom <= own.top;
    })).toBe(true);
    await expect.poll(() => card.evaluate((el) => { const st = getComputedStyle(el); return [st.transform, st.boxShadow]; }), { message: "not lifted while the menu is open: neither enlarged nor shadowed" }).toEqual(["none", "none"]);

    await page.keyboard.press("Escape");
    await expect(rename).toBeHidden();
    await expect.poll(() => card.evaluate((el) => getComputedStyle(el).transform), { message: "lifted again once it closes" }).not.toBe("none");
  });
}
