import { expect, test, type Locator } from "@playwright/test";
import { openAddPlace, panel } from "./add-place-helpers";
import { isMarkedShown, logById, mainPhoto, thumbnails, titleButton, viewer } from "./card-helpers";
import { descriptionField, openEdit, openTodo } from "./edit-helpers";
import {
  bar,
  cards,
  checkbox,
  choose,
  expectMenuItemOffered,
  expectMenuItemWaits,
  mergeButton,
  selectLogsItem,
  mergeWith,
  openMergeTrip,
  startHeldExport,
  startMerging,
  tripMenu,
} from "./merge-helpers";

// Merging logs on a desktop (spec/features/timeline.md, "Merging logs", "Choosing"): a click on a
// card ticks it "instead of ... making it current"; "A desktop card's photo controls (the main
// photo, previous and next, the thumbnails) work as usual, and the photo viewer opens". The trip
// and what the screens offer are in merge-helpers.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test("clicking a card's title ticks it without making it current", async ({ page }) => {
  await openMergeTrip(page);
  await expect(logById(page, "y12")).not.toHaveAttribute("aria-current", "true");
  await startMerging(page);

  await titleButton(logById(page, "y12"), "Yu Garden").or(logById(page, "y12").getByText("Yu Garden", { exact: true })).first().click();
  await expect(checkbox(page, "y12")).toBeChecked();
  await expect(logById(page, "y12")).not.toHaveAttribute("aria-current", "true");
});

const previous = (card: Locator) => card.getByRole("button", { name: /^Previous( photo)?$/ });
const next = (card: Locator) => card.getByRole("button", { name: /^Next( photo)?$/ });

test("a card's thumbnails and previous and next work as usual while choosing and tick nothing", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y11");
  const card = logById(page, "y10");
  await thumbnails(card).nth(1).click();

  await expect.poll(() => isMarkedShown(thumbnails(card).nth(1))).toBe(true);
  await expect(mainPhoto(card)).toHaveAccessibleName(/^Photo 2 of 2/);
  await expect(checkbox(page, "y10")).not.toBeChecked();

  await previous(card).click();
  await expect(mainPhoto(card)).toHaveAccessibleName(/^Photo 1 of 2/);
  await expect(checkbox(page, "y10")).not.toBeChecked();
  await next(card).click();
  await expect(mainPhoto(card)).toHaveAccessibleName(/^Photo 2 of 2/);
  await expect(checkbox(page, "y10")).not.toBeChecked();
  await expect(checkbox(page, "y11")).toBeChecked();
});

test("the photo viewer opens while choosing, and Escape closes it, not the choosing", async ({ page }) => {
  await openMergeTrip(page);
  await choose(page, "y11");
  await mainPhoto(logById(page, "y10")).click();
  await expect(viewer(page, "Yu Garden")).toBeVisible();
  await expect(checkbox(page, "y10")).not.toBeChecked();

  await page.keyboard.press("Escape");
  await expect(viewer(page, "Yu Garden")).toHaveCount(0);
  await expect(checkbox(page, "y11")).toBeChecked();
  await expect(mergeButton(page)).toBeVisible();
});

// "A bar shows 'Merge N logs' and Cancel, ... on a desktop at the foot of the list": it stays at
// the foot of the list's column, in view, wherever the list is scrolled, and covers no card's end.
test("the bar stays at the foot of the list, below the cards, as the list scrolls", async ({ page }) => {
  await openMergeTrip(page);
  await startMerging(page);
  const height = page.viewportSize()?.height ?? 0;
  const footOf = async () => {
    const shown = await bar(page).boundingBox();
    if (!shown) throw new Error("the bar is not on screen");
    return shown;
  };
  const first = await logById(page, "note").boundingBox();
  const atTop = await footOf();
  if (!first) throw new Error("not on screen");
  // In the list's column, at the bottom of the window.
  expect(atTop.x).toBeLessThan(first.x + first.width);
  expect(atTop.x + atTop.width).toBeGreaterThan(first.x);
  expect(atTop.y + atTop.height).toBeGreaterThan(height - 40);
  expect(atTop.y + atTop.height).toBeLessThanOrEqual(height + 1);
  // Nothing lies over it: the point at its button's middle is the button's.
  const onTop = (target: Locator) =>
    target.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit !== null && (el === hit || el.contains(hit));
    });
  expect(await onTop(mergeButton(page))).toBe(true);

  // Scrolled to the end, it stays where it was, and the last card ends above it.
  // The list's own scrolling, to its very end.
  const last = cards(page).last();
  await last.evaluate((el) => {
    for (let x: Element | null = el.parentElement; x; x = x.parentElement) {
      if (x.scrollHeight > x.clientHeight && ["auto", "scroll"].includes(getComputedStyle(x).overflowY)) {
        x.scrollTop = x.scrollHeight;
        return;
      }
    }
    window.scrollTo(0, document.body.scrollHeight);
  });
  await expect.poll(async () => Math.round((await footOf()).y)).toBe(Math.round(atTop.y));
  await expect(mergeButton(page)).toBeInViewport();
  expect(await onTop(mergeButton(page))).toBe(true);
  const lastBox = await last.boundingBox();
  if (!lastBox) throw new Error("the last card is not on screen");
  expect(lastBox.y + lastBox.height).toBeLessThanOrEqual((await footOf()).y + 1);
});

// ---- When the entries wait (desktop, where the trip menu stays in reach).

// "'Merge with…' waits ... while the trip has work running".
test("'Merge with…' waits while an export runs", async ({ page }) => {
  await openMergeTrip(page);
  const form = await openEdit(page, "y11", "Yu Garden");
  await expect(mergeWith(form)).toBeEnabled();
  await startHeldExport(page);
  await expect(mergeWith(form)).toBeDisabled();
  await expect(descriptionField(form)).toBeVisible();
});

// "'Select logs…' waits while ... 'Add a place' ... is open".
test("'Select logs…' waits while 'Add a place' is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, selectLogsItem(page));
  await openAddPlace(page);
  await tripMenu(page).click();
  // Looked at with "Add a place" still open: the menu's item waits.
  await expect(panel(page)).toBeVisible();
  await expect.poll(async () => (await selectLogsItem(page).count()) === 0 || (await selectLogsItem(page).isDisabled())).toBe(true);
});

// "'Select logs…' waits while ... 'Find points with an assistant' is open".
test("'Select logs…' waits while 'Find points with an assistant' is open", async ({ page }) => {
  await openMergeTrip(page);
  await expectMenuItemOffered(page, selectLogsItem(page));
  await openTodo(page);
  await page.getByRole("button", { name: "Find points with an assistant", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Find points with an assistant", exact: true });
  await expect(sheet).toBeVisible();
  await expectMenuItemWaits(page, selectLogsItem(page));
});
