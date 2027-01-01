import { expect, test, type Locator, type Page } from "@playwright/test";
import { contextMenus, gestureHere, press, watchContextMenus } from "./delete-helpers";
import { onPhone } from "./edit-helpers";
import { anyViewer, closeViewer, dayHeading, headingChevron, hideStops, largePhoto, moreButton, openGroup, phoneGroupHeading, secondLine, showStops, viewerCount } from "./group-helpers";
import { allCheckboxes, mergeButton, shot } from "./merge-helpers";
import { todaiji } from "./group-demo-shared";
import { makeCurrent, mapArea, pin, settledCentre, untilStill } from "./map-helpers";
import { tapAt } from "./pick-helpers";
const stop = (page: Page, title: string) => page.locator("[data-log-id]").filter({ hasText: title });

test("the demo's group shows collapsed, expands to its stops and collapses", async ({ page }) => {
  await page.goto("/?demo");
  const card = todaiji(page);
  await expect(card).toBeVisible();
  await expect(card).toContainText(/2 stops · \d+ photos/);
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeHidden();
  await showStops(card).click();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeVisible();
  await expect(stop(page, "Tōdai-ji Great Buddha Hall")).toBeVisible();
  // "no changing a group".
  await expect(moreButton(card)).toHaveCount(0);
  await shot(page, "group-demo-expanded.png");
  await hideStops(page).click();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeHidden();
});

// "The expanded group's name": "In the read-only view and the demo neither has a '⋯'"; the chevron
// by the heading still collapses the group, as expanding works as usual.
test("the demo's expanded group is named by its day heading with a chevron and no ⋯", async ({ page }) => {
  await page.goto("/?demo");
  await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Tue 20 Oct\s*$/);
  await showStops(todaiji(page)).click();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeVisible();
  if (onPhone()) await stop(page, "Tōdai-ji Great Buddha Hall").evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest" }); });
  else await stop(page, "Tōdai-ji Nandaimon").scrollIntoViewIfNeeded();
  const label = onPhone() ? phoneGroupHeading(page) : secondLine(page, "Tōdai-ji");
  await expect(label).toBeVisible();
  await expect(label).toHaveText(onPhone() ? /^\s*Day 1\s*Tue 20 Oct\s*·\s*Tōdai-ji[\s◂◀]*$/ : /^\s*Tōdai-ji · 11:00–\d\d:\d\d[\s▴▲]*$/);
  await expect(page.getByRole("button", { name: /^More for / })).toHaveCount(0);
  await headingChevron(page).click();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeHidden();
  await expect(headingChevron(page).filter({ visible: true })).toHaveCount(0);
});

test("a long press or right click on the demo's group starts no choosing and offers no Group", async ({ page }) => {
  await page.goto("/?demo");
  await expect(todaiji(page)).toBeVisible();
  await watchContextMenus(page);
  await press(page, todaiji(page), gestureHere());
  await page.waitForTimeout(600);
  await expect(allCheckboxes(page)).toHaveCount(0);
  await expect(mergeButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Group", exact: true })).toHaveCount(0);
  if (!onPhone()) expect(await contextMenus(page), "the browser's own right click").toEqual([false]);
});

test("the demo's group opens, and its large photo opens the viewer across its photos", async ({ page }) => {
  await page.goto("/?demo");
  const card = todaiji(page);
  await expect(card).toBeVisible();
  const open = await openGroup(page, card, "Tōdai-ji", /^Tōdai-ji · \d\d:\d\d–\d\d:\d\d$/);
  // No edit control on an open group.
  await expect(open.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await largePhoto(open).first().click();
  await expect(anyViewer(page)).toBeVisible();
  if (onPhone()) await expect(viewerCount(page)).toHaveText(/^Tōdai-ji (Nandaimon|Great Buddha Hall) · \d\d:\d\d · 1 \/ \d+$/);
  else await expect(anyViewer(page)).toHaveAccessibleName("Tōdai-ji");
  await closeViewer(page).click();
  await expect(anyViewer(page)).toHaveCount(0);
});

// "Selecting a group's marker opens the group ... and the map frames its stops' places"; the
// group's marker is drawn above place pins, so a pin on it never takes a tap meant for it (the
// user's decision, December 2026). Opening the demo shows the whole trip, Nara to Hawaii, where
// Nara Park's pin lies on Tōdai-ji's marker. The current log's pin is the one exception, drawn in
// front (the user's decision, January 2027), and the demo opens on Nara Park's log: the Taiyaki
// stall, a log without a place, is made current first, which leaves the map where it is.
test("a tap on the demo's group marker opens the group and frames its stops, though a pin lies there", async ({ page }) => {
  await page.goto("/?demo");
  const marker = mapArea(page).getByRole("button", { name: "Tōdai-ji, 2 stops", exact: true });
  await expect(marker).toBeVisible();
  await makeCurrent(page, "taiyaki");
  await expect(mapArea(page).locator('[aria-current="location"]')).toHaveCount(0);
  await untilStill(page);
  const box = await marker.boundingBox();
  if (!box) throw new Error("the group's marker has no box");
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // Nara Park and Uji lie north to south of each other: their pins give the zoom before.
  const before = await zoomBetween(pin(page, "Nara Park"), 34.685, pin(page, "Uji"), 34.889);
  await shot(page, "group-demo-marker-before.png");

  // Tapped as a user does, a finger on a phone and the mouse on a desktop, where it shows.
  await tapAt(page, middle);

  await expect(todaiji(page)).toHaveAttribute("aria-current", "true");
  // Its card expands to its stops, the first one's card scrolled to; the map shows the stops.
  await expect(hideStops(todaiji(page))).toBeVisible();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeVisible();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeInViewport();
  await expect(marker).toHaveCount(0);
  for (const name of ["Tōdai-ji Nandaimon", "Tōdai-ji Great Buddha Hall"]) await expect(pin(page, name)).toBeVisible();
  const after = await zoomBetween(pin(page, "Tōdai-ji Nandaimon"), 34.686, pin(page, "Tōdai-ji Great Buddha Hall"), 34.689);
  expect(after, "the map zoomed in on the group's stops").toBeGreaterThan(before + 5);
  // Not Nara Park's card, as when its pin took the tap.
  await expect(mapArea(page).getByText(/^Day \d+ · /)).toHaveCount(0);
  await shot(page, "group-demo-marker-opened.png");
});

// "A tap on the tag opens the group as the marker does": under the demo's tag, from the whole trip,
// lies only the map.
test("a tap on the demo's group tag opens the group, expanded, and frames its stops", async ({ page }) => {
  await page.goto("/?demo");
  const label = mapArea(page).getByText("Tōdai-ji · 2", { exact: true });
  await expect(label).toBeVisible();
  const box = await label.boundingBox();
  if (!box) throw new Error("the group's tag has no box");

  await tapAt(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });

  await expect(todaiji(page)).toHaveAttribute("aria-current", "true");
  await expect(hideStops(todaiji(page))).toBeVisible();
  await expect(stop(page, "Tōdai-ji Nandaimon")).toBeInViewport();
  await expect(mapArea(page).getByRole("button", { name: "Tōdai-ji, 2 stops", exact: true })).toHaveCount(0);
  for (const name of ["Tōdai-ji Nandaimon", "Tōdai-ji Great Buddha Hall"]) await expect(pin(page, name)).toBeVisible();
  await shot(page, "group-demo-tag-opened.png");
});

/** The map's zoom, from the screen distance between the pins of two places north and south of each other. */
async function zoomBetween(a: Locator, latA: number, b: Locator, latB: number): Promise<number> {
  const mercatorY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
  const [p, q] = [await settledCentre(a), await settledCentre(b)];
  return Math.log2(Math.abs(p.y - q.y) / (512 * Math.abs(mercatorY(latA) - mercatorY(latB))));
}
