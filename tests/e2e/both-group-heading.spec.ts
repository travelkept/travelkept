import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { onPhone } from "./edit-helpers";
import {
  beijingTrip, dayHeading, groupCard, headingChevron, headingMore, hideStops, openGroupTrip, palaceGroup, phoneGroupHeading, renameGroup, secondLine, showStops,
  ungroupButton,
} from "./group-helpers";
import { boxesNow } from "./layout-helpers";
import { shot } from "./merge-helpers";

// The day headings and the expanded group's name by them (spec/features/timeline.md, "Days":
// a heading shows the day number and the date and nothing else; "Layout", the phone's divider;
// "A group in the timeline": "Expanding", "The expanded group's name"). The trip is
// group-helpers.ts's beijingTrip: Day 1, Sat 5 Dec, gate (Tiananmen, 10:30), then the palace group
// "Forbidden City" over a, hall, c, tea, shop and d (11:18–13:27), then jingshan (15:00); Day 2, Sun
// 6 Dec, heaven (Temple of Heaven). The read-only view's part is in both-group-demo.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const palace = (page: Page) => groupCard(page, "Forbidden City");
const row = (page: Page) => page.getByRole("region", { name: "Logs by day" });

/** Opens the palace trip with its group and expands the group from its card. */
async function openExpanded(page: Page): Promise<void> {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await showStops(palace(page)).click();
  await expect(hideStops(palace(page))).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
  // On a desktop the line shows only "while any stop of an expanded group is in view"; the card
  // with every photo pushes the stops below the list's fold, so bring one up.
  if (!onPhone()) await logById(page, "hall").scrollIntoViewIfNeeded();
}

/** The log whose card is nearest the middle of the phone's row. */
const middleOfRow = (page: Page) =>
  row(page).evaluate((strip) => {
    const box = strip.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    let nearest = "";
    let best = Infinity;
    for (const card of strip.querySelectorAll("[data-log-id], [data-group-id]")) {
      const b = card.getBoundingClientRect();
      const d = Math.abs(b.left + b.width / 2 - middle);
      if (d < best) [best, nearest] = [d, card.getAttribute("data-log-id") ?? `group:${card.getAttribute("data-group-id") ?? ""}`];
    }
    return nearest;
  });

/** Scrolls the phone's row until the card is the one nearest its middle. */
async function toMiddle(page: Page, card: Locator, id: string): Promise<void> {
  await card.evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  await expect.poll(() => middleOfRow(page), { message: `${id} is in the middle of the row`, timeout: 10_000 }).toBe(id);
  await page.waitForTimeout(300);
}

/** The chevron there is no longer shown: no visible chevron outside a group's card. */
const expectNoLabel = (page: Page) => expect(headingChevron(page).filter({ visible: true })).toHaveCount(0);

/** Whether a finger anywhere within 21 px of the control's middle, across and up and down, lands on it. */
const touchTargetIsFull = (control: Locator) =>
  control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    return [[0, 0], [-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx = 0, dy = 0]) => {
      const hit = document.elementFromPoint(x + dx, y + dy);
      return hit !== null && (hit === el || el.contains(hit));
    });
  });

/** Which way a chevron points as drawn (as both-group-more.spec.ts reads it): a glyph, or its stroke. */
const pointing = (button: Locator) =>
  button.evaluate((el) => {
    const glyphs: [string, string][] = [["▸", "right"], ["▶", "right"], ["◂", "left"], ["◀", "left"], ["▾", "down"], ["▼", "down"], ["▴", "up"], ["▲", "up"]];
    for (const [g, way] of glyphs) if (el.textContent.includes(g)) return way;
    const path = el.querySelector("path, polyline");
    if (!(path instanceof SVGGeometryElement)) return "none";
    const m = path.getScreenCTM();
    if (!m) return "none";
    const onScreen = (t: number) => path.getPointAtLength(t).matrixTransform(m);
    const total = path.getTotalLength();
    const [start, mid, end] = [onScreen(0), onScreen(total / 2), onScreen(total)];
    const dx = mid.x - (start.x + end.x) / 2;
    const dy = mid.y - (start.y + end.y) / 2;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
    return dy > 0 ? "down" : "up";
  });

// ---- Days

// "A day heading shows the day number and the date, 'Day 5 Wed 16 Dec', on a phone and on a
// desktop, and nothing else": not the day's first place, nor a summary of its places.
test("a day heading shows only its number and date, with no place", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*$/);
  await expect(dayHeading(page, 2)).toHaveText(/^\s*Day 2\s*Sun 6 Dec\s*$/);
  await expect(dayHeading(page, 1)).not.toContainText("Tiananmen");
  await expect(dayHeading(page, 2)).not.toContainText("Temple of Heaven");
});

// "An expanded group's name follows it only while the group's stops are in view".
test("a collapsed group adds nothing to its day's heading", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expect(palace(page)).toBeVisible();
  if (onPhone()) await toMiddle(page, palace(page), "group:grp-palace");
  await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*$/);
  await expectNoLabel(page);
});

// ---- The expanded group's name, on a phone

// "while the card nearest the middle of the row is the group's card or one of its stops, the
// heading of that day, which stays at the row's left edge, reads '● Day 5 Wed 16 Dec · 故宫博物院 ◂ ⋯'".
// Where "the left edge" is matches phone-day-heading.spec.ts, as the heading does not jump.
test("on a phone, with a stop in the middle of the row, the day's heading stays at the left edge and names the group", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openExpanded(page);
  await toMiddle(page, logById(page, "hall"), "hall");

  const label = phoneGroupHeading(page);
  await expect(label).toBeVisible();
  await expect(label).toBeInViewport();
  await expect(label).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*·\s*Forbidden City[\s◂◀⋯…]*$/);
  await expect(headingChevron(page)).toHaveCount(1);
  await expect(label.getByRole("button", { name: "Hide stops", exact: true })).toBeVisible();
  await expect(label.getByRole("button", { name: "More for Forbidden City", exact: true })).toBeVisible();
  await expect.poll(() => pointing(headingChevron(page))).toBe("left");

  const [labelBox, rowBox] = await boxesNow(label, row(page));
  if (!labelBox || !rowBox) throw new Error("the heading or the row is not on screen");
  expect(labelBox.x, "at the row's left edge").toBeGreaterThanOrEqual(rowBox.x - 1);
  expect(labelBox.x, "at the row's left edge").toBeLessThan(rowBox.x + 40);
  await shot(page, "group-heading-phone.png");
});

// "the same height and font as any day heading, the name in the heading's font at weight 600, then
// the chevron ... and the group's '⋯' menu, each a small icon with a touch target of 44 px".
test("on a phone, the heading with the group's name keeps a day heading's height and font, and its buttons have full touch targets", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openExpanded(page);
  await toMiddle(page, logById(page, "c"), "c");
  const label = phoneGroupHeading(page);
  await expect(label).toBeVisible();

  const [labelBox, plainBox] = await boxesNow(label, dayHeading(page, 2));
  if (!labelBox || !plainBox) throw new Error("a heading is not rendered");
  expect(Math.abs(labelBox.height - plainBox.height), "the same height as Day 2's plain heading").toBeLessThanOrEqual(1);

  const font = (where: Locator) => where.evaluate((el) => { const s = getComputedStyle(el); return { size: s.fontSize, family: s.fontFamily, weight: s.fontWeight }; });
  const name = label.getByText("Forbidden City", { exact: false }).last();
  const dayFont = await font(label.locator("[data-day]"));
  const nameFont = await font(name);
  expect(nameFont.size, "the name in the heading's size").toBe(dayFont.size);
  expect(nameFont.family, "the name in the heading's font").toBe(dayFont.family);
  expect(nameFont.weight, "the name at weight 600").toBe("600");
  expect(dayFont.size, "the same font as a plain heading").toBe((await font(dayHeading(page, 2).locator("[data-day]"))).size);

  expect(await touchTargetIsFull(label.getByRole("button", { name: "Hide stops", exact: true })), "the chevron's touch target is 44 px").toBe(true);
  expect(await touchTargetIsFull(label.getByRole("button", { name: "More for Forbidden City", exact: true })), "the ⋯'s touch target is 44 px").toBe(true);
});

// "while the card nearest the middle of the row is the group's card ...".
test("on a phone, with the group's own card in the middle of the row, the heading names the group", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openExpanded(page);
  await toMiddle(page, logById(page, "d"), "d");
  await toMiddle(page, palace(page), "group:grp-palace");
  await expect(phoneGroupHeading(page)).toBeVisible();
  await expect(phoneGroupHeading(page)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*·\s*Forbidden City/);
});

// "When the middle of the row moves off the group, the heading is a plain day heading again."
test("on a phone, the heading is plain again when the middle of the row moves off the group, either way", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openExpanded(page);
  await toMiddle(page, logById(page, "hall"), "hall");
  await expect(phoneGroupHeading(page)).toBeVisible();

  await toMiddle(page, logById(page, "jingshan"), "jingshan");
  await expectNoLabel(page);
  await expect(dayHeading(page, 1)).not.toContainText("Forbidden City");
  await expect(logById(page, "hall")).toHaveCount(1);
  await expect(hideStops(palace(page))).toHaveCount(1);

  await toMiddle(page, logById(page, "tea"), "tea");
  await expect(phoneGroupHeading(page)).toBeVisible();

  await toMiddle(page, logById(page, "gate"), "gate");
  await expectNoLabel(page);
  await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*$/);
});

// "then the chevron that pulls the stops back".
test("on a phone, the chevron in the heading collapses the group and the heading is plain again", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openExpanded(page);
  await toMiddle(page, logById(page, "c"), "c");
  await expect(phoneGroupHeading(page)).toBeVisible();
  await phoneGroupHeading(page).getByRole("button", { name: "Hide stops", exact: true }).click();
  await expect(showStops(palace(page))).toBeVisible();
  await expect(logById(page, "hall")).toBeHidden();
  await expectNoLabel(page);
  await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*$/);
});

// "and the group's '⋯' menu": the card's menu, Rename and Ungroup.
test("on a phone, the heading's ⋯ menu offers Rename and Ungroup, and Ungroup ungroups", async ({ page }) => {
  test.skip(!onPhone(), "the row of cards is a phone's");
  await openExpanded(page);
  await toMiddle(page, logById(page, "c"), "c");
  await expect(phoneGroupHeading(page)).toBeVisible();
  await phoneGroupHeading(page).getByRole("button", { name: "More for Forbidden City", exact: true }).click();
  await expect(renameGroup(page)).toBeVisible();
  await expect(ungroupButton(page)).toBeVisible();
  await ungroupButton(page).click();
  await expect(palace(page)).toHaveCount(0);
  await expectNoLabel(page);
});

// ---- The expanded group's name, on a desktop

// "On a desktop, while any stop of an expanded group is in view, a second line under the day
// heading ... reads '故宫博物院 · 11:18–13:27 ▴ ⋯'".
test("on a desktop, a second line under the day heading names the expanded group with its time", async ({ page }) => {
  test.skip(onPhone(), "the list is a desktop's");
  await openExpanded(page);
  const line = secondLine(page, "Forbidden City");
  await expect(line).toBeVisible();
  await expect(line).toHaveText(/^\s*Forbidden City · 11:18–13:27[\s▴▲⋯…]*$/);
  await expect(line.getByRole("button", { name: "Hide stops", exact: true })).toBeVisible();
  await expect(line.getByRole("button", { name: "More for Forbidden City", exact: true })).toBeVisible();
  await expect.poll(() => pointing(headingChevron(page))).toBe("up");
  await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*$/);

  const [lineBox, headBox] = await boxesNow(line, dayHeading(page, 1));
  if (!lineBox || !headBox) throw new Error("the line or the heading is not on screen");
  expect(lineBox.y, "under the day heading").toBeGreaterThanOrEqual(headBox.y + headBox.height - 1);
  await shot(page, "group-heading-desktop.png");
});

// "a second line under the day heading, which stays in view as the heading does".
test("on a desktop, the second line stays in view while the stops scroll under it", async ({ page }) => {
  test.skip(onPhone(), "the list is a desktop's");
  await openExpanded(page);
  await row(page).evaluate((el) => {
    const stop = el.querySelector('[data-log-id="c"]');
    if (stop) el.scrollTop += stop.getBoundingClientRect().top - el.getBoundingClientRect().top - 20;
  });
  await page.waitForTimeout(300);
  await expect(logById(page, "gate")).not.toBeInViewport();
  const line = secondLine(page, "Forbidden City");
  await expect(line).toBeInViewport();
  const [lineBox, listBox] = await boxesNow(line, row(page));
  if (!lineBox || !listBox) throw new Error("the line or the list is not on screen");
  expect(lineBox.y, "at the top of the list").toBeGreaterThanOrEqual(listBox.y - 1);
  expect(lineBox.y, "at the top of the list").toBeLessThan(listBox.y + 120);
});

// "its chevron collapsing the group"; the line is gone when collapsed.
test("on a desktop, the second line's chevron collapses the group and the line is gone", async ({ page }) => {
  test.skip(onPhone(), "the list is a desktop's");
  await openExpanded(page);
  await expect(secondLine(page, "Forbidden City")).toBeVisible();
  await secondLine(page, "Forbidden City").getByRole("button", { name: "Hide stops", exact: true }).click();
  await expect(showStops(palace(page))).toBeVisible();
  await expect(logById(page, "hall")).toBeHidden();
  await expectNoLabel(page);
});

// "while any stop of an expanded group is in view": scrolled away, the line is gone.
test("on a desktop, the second line is gone when the group's stops are scrolled out of view", async ({ page }) => {
  test.skip(onPhone(), "the list is a desktop's");
  await openExpanded(page);
  await expect(secondLine(page, "Forbidden City")).toBeVisible();
  await row(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(300);
  for (const id of ["a", "hall", "c", "tea", "shop", "d"]) await expect(logById(page, id), `${id} is scrolled away`).not.toBeInViewport();
  await expect(hideStops(palace(page))).toHaveCount(1);
  await expectNoLabel(page);
});

// "and its '⋯' the group's menu".
test("on a desktop, the second line's ⋯ menu offers Rename and Ungroup, and Ungroup ungroups", async ({ page }) => {
  test.skip(onPhone(), "the list is a desktop's");
  await openExpanded(page);
  await expect(secondLine(page, "Forbidden City")).toBeVisible();
  await expect(headingMore(page, "Forbidden City")).toHaveCount(1);
  await secondLine(page, "Forbidden City").getByRole("button", { name: "More for Forbidden City", exact: true }).click();
  await expect(renameGroup(page)).toBeVisible();
  await expect(ungroupButton(page)).toBeVisible();
  await ungroupButton(page).click();
  await expect(palace(page)).toHaveCount(0);
  await expectNoLabel(page);
});
