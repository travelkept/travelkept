import { expect, test, type Page } from "@playwright/test";
import { openLongTrip } from "./long-trip-helpers";
import { chooseSize, SIZES, type Size } from "./settings-helpers";

// The row of cards on a tablet held upright, as an iPad in portrait, about 820 px wide: narrower than
// the breakpoint, so it shows the phone's row (spec/features/timeline.md, "Layout", "On a phone").
// Each day's box holds its heading and its cards, and the next day starts after them. The user's
// report, January 2027: in Safari on an iPad the cards ran over one another and the day headings ran
// ahead of their cards. WebKit works out how wide a day is from each card's own width, not its flex
// basis, so a card needs a width of its own; the tests check the row as Chromium draws it, and that
// each card keeps its width with the flex basis set aside, as WebKit measures the days.
test.use({ viewport: { width: 820, height: 1180 } });

interface Box { id: string; left: number; right: number }

/** Each day in the row: its box, its heading, and its cards, left to right. */
async function days(page: Page): Promise<{ day: Box; head: Box; cards: Box[] }[]> {
  return page.locator(".strip .day").evaluateAll((sections) => sections.map((s) => {
    const box = (el: Element, id: string) => { const r = el.getBoundingClientRect(); return { id, left: r.left, right: r.right }; };
    const cards = [...s.querySelectorAll<HTMLElement>(":scope .cards > .card, :scope .cards > .group-card")].map((c) => box(c, c.dataset.logId ?? c.dataset.groupId ?? "card"));
    return { day: box(s, `day ${s.getAttribute("data-day-number") ?? "?"}`), head: box(s.querySelector(".day-head") ?? s, "head"), cards };
  }));
}

/** Every day holds its cards, whole and side by side, and starts after the day before ends. */
async function expectDaysHoldTheirCards(page: Page): Promise<void> {
  const all = await days(page);
  expect(all.length, "the row has several days").toBeGreaterThan(2);
  for (const [i, { day, head, cards }] of all.entries()) {
    const last = cards.at(-1);
    if (!last) throw new Error(`${day.id} has no cards`);
    expect(day.right, `${day.id}'s box reaches past its last card`).toBeGreaterThanOrEqual(last.right - 1);
    expect(head.left, `${day.id}'s heading starts at its own day`).toBeGreaterThanOrEqual(day.left - 1);
    cards.forEach((card, k) => {
      const before = cards[k - 1];
      if (before) expect(card.left, `${card.id} starts after ${before.id}`).toBeGreaterThanOrEqual(before.right);
    });
    const next = all[i + 1];
    if (next) expect(next.day.left, `${next.day.id} starts after ${day.id}'s last card`).toBeGreaterThanOrEqual(last.right);
  }
}

for (const size of SIZES) {
  test.describe(`${size} cards`, () => {
    async function open(page: Page, s: Size): Promise<void> {
      await openLongTrip(page);
      await expect(page.locator(".strip .day")).not.toHaveCount(0);
      if (s !== "Medium") await chooseSize(page, s);
    }

    test("each day holds its heading and its cards, and the next day starts after them", async ({ page }) => {
      await open(page, size);
      await expectDaysHoldTheirCards(page);

      // Scrolled along by hand to a later day, the row still lines up, with the day's cards beside
      // its heading, and the card in the middle is the current one.
      const row = await page.locator(".strip").boundingBox();
      if (!row) throw new Error("the row is not drawn");
      await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
      // Brought near a later day, then moved the last bit by the wheel, as a hand would: the app
      // takes the row's position as the user's once they have scrolled it themselves.
      await page.locator('[data-log-id="l32"]').evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
      await page.waitForTimeout(300);
      await page.mouse.wheel(60, 0);
      await expect(page.locator(".strip .card.current")).toHaveAttribute("data-log-id", /^l3[2-4]$/, { timeout: 5000 });
      await page.waitForTimeout(600);
      await expectDaysHoldTheirCards(page);
      await page.screenshot({ path: test.info().outputPath(`tablet-row-${size.toLowerCase()}.png`), animations: "disabled" });
    });

    test("each card is as wide on its own as in the row, as WebKit needs to measure a day", async ({ page }) => {
      await open(page, size);
      const widths = () => page.locator(".strip .card, .strip .group-card").evaluateAll((cards) => cards.map((c) => Math.round(c.getBoundingClientRect().width * 10) / 10));
      const inRow = await widths();
      // WebKit sizes each day from its cards' own widths and leaves their flex basis out; with the
      // basis set aside, a card must keep the width it has in the row, or the days would be
      // narrower than their cards there.
      await page.addStyleTag({ content: ".strip .card, .strip .group-card { flex-basis: auto !important; transition: none !important; }" });
      expect(await widths()).toEqual(inRow);
      await expectDaysHoldTheirCards(page);
    });
  });
}
