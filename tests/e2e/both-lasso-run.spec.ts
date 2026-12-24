import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { gestureHere, press } from "./delete-helpers";
import { mapArea } from "./map-helpers";
import { confirmGroup, groupButton, groupCard, groupDialog, groupsShape, hideStops, nameField, showStops } from "./group-helpers";
import { bar, barCancel, expectNotChoosing, mergeButton, shot } from "./merge-helpers";
import {
  addRefused, barLine, clearButton, drawButton, drawnLine, evening, expectDrawing, expectRinged, expectTicked, hint, inBetweenTag, innerCourt, keptLoop, loopAround,
  loopOnDay, onPhone, openLassoTrip, placePin, places, scrollTimelineBy, site, siteRun, startChoosing, startDrawing, stroke, tapCard, tripHeading, unTickRefused, drawAround,
  type LassoGroup,
} from "./lasso-helpers";

// After a loop (spec/features/timeline.md, "Drawing around places": "Ticking by hand after a
// loop", "The bar's lines", "Clear", Group acting as always, "A collapsed group any of whose stops
// a loop ticks expands", "Letting go": a line not let go is dropped, "While drawing": the width
// crossing, drawing as a layer for the back button; "Layout", the back button's layers). The trip
// and what the screens offer are in lasso-helpers.ts; the loop itself in both-lasso.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

/** Opens the trip, starts choosing and draws a loop around the Forbidden City on Day 2. */
async function loopTheSite(page: Page, groups: LassoGroup[] = []): Promise<void> {
  await openLassoTrip(page, groups);
  await startChoosing(page);
  await loopOnDay(page, 2, site);
  await expectTicked(page, siteRun);
  await expect(barLine(page, "6 logs · +2 in between")).toBeVisible();
}

// ---- Ticking by hand after a loop

test("after a loop only the run's ends change, and a tap elsewhere says why it did nothing", async ({ page }) => {
  await loopTheSite(page);

  // The last and then the first ticked card untick; the ring goes with the place's caught log.
  await tapCard(page, "north");
  await expectTicked(page, ["gate", "hall", "tea", "lunch", "garden"]);
  await expect(barLine(page, "5 logs · +2 in between")).toBeVisible();
  await expectRinged(page, [places.gate, places.hall, places.garden], [places.north]);
  await tapCard(page, "gate");
  await tapCard(page, "hall");
  await expectTicked(page, ["tea", "lunch", "garden"]);
  // A tagged log keeps its tag, and "+N" counts the tagged logs still ticked.
  await expect(inBetweenTag(page, "tea")).toBeVisible();
  await expect(barLine(page, "3 logs · +2 in between")).toBeVisible();
  await expectRinged(page, [places.garden], [places.gate, places.hall]);

  // A ticked card in the middle does not untick.
  await tapCard(page, "lunch");
  await expect(barLine(page, unTickRefused)).toBeVisible();
  await expectTicked(page, ["tea", "lunch", "garden"]);
  // The line stays while the timeline scrolls.
  await scrollTimelineBy(page, 120);
  await expect(barLine(page, unTickRefused)).toBeVisible();
  await shot(page, "lasso-refused.png");

  // A card away from the run does not tick; the line says so in place of the last.
  await tapCard(page, "dinner");
  await expect(barLine(page, addRefused)).toBeVisible();
  await expect(barLine(page, unTickRefused)).toHaveCount(0);
  await expectTicked(page, ["tea", "lunch", "garden"]);

  // The card just before the first and the one just after the last tick, without a tag; the line counts again.
  await tapCard(page, "hall");
  await expect(barLine(page, addRefused)).toHaveCount(0);
  await expectTicked(page, ["hall", "tea", "lunch", "garden"]);
  await expect(barLine(page, "4 logs · +2 in between")).toBeVisible();
  await tapCard(page, "north");
  await expectTicked(page, ["hall", "tea", "lunch", "garden", "north"]);
  await expect(inBetweenTag(page, "hall")).toHaveCount(0);
  await expect(inBetweenTag(page, "north")).toHaveCount(0);
  await expect(barLine(page, "5 logs · +2 in between")).toBeVisible();
  await tapCard(page, "jingshan");
  await expectTicked(page, ["hall", "tea", "lunch", "garden", "north", "jingshan"]);
  await expect(inBetweenTag(page, "jingshan")).toHaveCount(0);
});

// "A log added this way has no tag, and a tagged log keeps its tag": one unticked and ticked again
// by hand is a log added this way.
test("a tagged log unticked and ticked again by hand has no tag", async ({ page }) => {
  await loopTheSite(page);
  for (const id of ["north", "gate", "hall"]) await tapCard(page, id);
  await expectTicked(page, ["tea", "lunch", "garden"]);
  await tapCard(page, "tea");
  await expectTicked(page, ["lunch", "garden"]);
  await tapCard(page, "tea");
  await expectTicked(page, ["tea", "lunch", "garden"]);
  await expect(inBetweenTag(page, "tea")).toHaveCount(0);
  await expect(inBetweenTag(page, "lunch")).toBeVisible();
  await expect(barLine(page, "3 logs · +1 in between")).toBeVisible();
});

// "A long press and a right click do as a tap."
test("after a loop a long press or a right click does as a tap", async ({ page }) => {
  await loopTheSite(page);
  await press(page, logById(page, "north"), gestureHere());
  await expectTicked(page, ["gate", "hall", "tea", "lunch", "garden"]);
  await press(page, logById(page, "dinner"), gestureHere());
  await expect(barLine(page, addRefused)).toBeVisible();
  await expectTicked(page, ["gate", "hall", "tea", "lunch", "garden"]);
  await press(page, logById(page, "north"), gestureHere());
  await expectTicked(page, siteRun);
});

// "When the last ticked log is unticked, the loop and its rings go and ticking is as before a loop."
test("unticking the whole run takes the loop and its rings away, and ticking is free again", async ({ page }) => {
  await loopTheSite(page);
  for (const id of ["north", "garden", "gate", "hall", "tea", "lunch"]) await tapCard(page, id);
  await expectTicked(page, []);
  await expect(keptLoop(page)).toHaveCount(0);
  await expectRinged(page, [], site);
  // Ticking as before a loop: cards far apart, on different days.
  await tapCard(page, "h1");
  await tapCard(page, "dinner");
  await expectTicked(page, ["h1", "dinner"]);
  await expect(barLine(page, addRefused)).toHaveCount(0);
});

// ---- A collapsed group

// "A collapsed group any of whose stops a loop ticks expands, as a tap on its card does while choosing."
test("a loop that ticks a collapsed group's stops expands the group", async ({ page }) => {
  await openLassoTrip(page, [innerCourt]);
  await startChoosing(page);
  await expect(showStops(groupCard(page, innerCourt.name))).toBeVisible();
  await expect(logById(page, "garden")).toBeHidden();
  // Its places show inside one marker, which a loop catches as it does places with their own pins.
  await expect(mapArea(page).getByRole("button", { name: `${innerCourt.name}, 2 stops`, exact: true })).toBeVisible();
  await expect(placePin(page, places.garden)).toHaveCount(0);
  await loopOnDay(page, 2, site);
  await expect(hideStops(groupCard(page, innerCourt.name))).toBeVisible();
  await expect(logById(page, "garden")).toBeVisible();
  await expectTicked(page, siteRun);
});

// "A tap on a collapsed group's card expands the group and ticks nothing".
test("after a loop a tap on the collapsed group's card next to the run expands it and ticks nothing", async ({ page }) => {
  await loopTheSite(page, [evening]);
  const card = groupCard(page, evening.name);
  await expect(showStops(card)).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await card.getByText(evening.name).first().click();
  await expect(hideStops(card)).toBeVisible();
  await expect(logById(page, "jingshan")).toBeVisible();
  await expectTicked(page, siteRun);
  await expect(barLine(page, "6 logs · +2 in between")).toBeVisible();
  // Its first stop is now the card just after the run.
  await tapCard(page, "jingshan");
  await expectTicked(page, [...siteRun, "jingshan"]);
});

// "A tap on a collapsed group's card expands the group and ticks nothing", wherever it is.
test("after a loop a tap on a collapsed group's card far from the run expands it, ticks nothing and ends a refusal's line", async ({ page }) => {
  const firstEvening: LassoGroup = { id: "grp-first", name: "First evening", logs: ["square", "h1"] };
  await loopTheSite(page, [firstEvening]);
  await tapCard(page, "dinner");
  await expect(barLine(page, addRefused)).toBeVisible();
  const card = groupCard(page, firstEvening.name);
  await card.scrollIntoViewIfNeeded();
  await card.getByText(firstEvening.name).first().click();
  await expect(hideStops(card)).toBeVisible();
  await expect(logById(page, "h1")).toBeVisible();
  await expect(barLine(page, addRefused)).toHaveCount(0);
  await expect(barLine(page, "6 logs · +2 in between")).toBeVisible();
  await expectTicked(page, siteRun);
});

// ---- The bar's lines

// "The line about the loop ... comes first; why Merge waits and why Group waits follow, each on its own line."
test("the bar shows the loop's count first, then why Merge waits", async ({ page }) => {
  await loopTheSite(page);
  // The tea break, written by hand, has no photos, so Merge waits.
  await expect(bar(page)).toContainText(/Tea break at 10:10 has no photos/);
  const text = await bar(page).innerText();
  expect(text.indexOf("6 logs · +2 in between")).toBeGreaterThanOrEqual(0);
  expect(text.indexOf("6 logs · +2 in between"), "the loop's line comes first").toBeLessThan(text.indexOf("Tea break at 10:10"));
  await expect(mergeButton(page)).toBeDisabled();
});

test("the count reads without 'in between' when no ticked log has the tag", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await loopOnDay(page, 2, [places.garden, places.north]);
  await expectTicked(page, ["garden", "north"]);
  await expect(barLine(page, "2 logs")).toBeVisible();
});

// ---- Clear

test("Clear unticks everything, removes the loop and its rings, and choosing goes on", async ({ page }) => {
  await loopTheSite(page);
  await tapCard(page, "lunch");
  await expect(barLine(page, unTickRefused)).toBeVisible();
  await clearButton(page).click();
  await expectTicked(page, []);
  await expect(keptLoop(page)).toHaveCount(0);
  await expectRinged(page, [], site);
  await expect(barLine(page, unTickRefused)).toHaveCount(0);
  await expect(inBetweenTag(page, "tea")).toHaveCount(0);
  await expect(mergeButton(page)).toBeVisible();
  await expect(drawButton(page)).toBeVisible();
  // Ticking is as before a loop.
  await tapCard(page, "h1");
  await tapCard(page, "beihai");
  await expectTicked(page, ["h1", "beihai"]);
});

// "Choosing without a loop is as described above ('Choosing logs'), with Clear added."
test("Clear is offered once any log is ticked, without a loop too", async ({ page }) => {
  await openLassoTrip(page);
  await startChoosing(page);
  await expect(clearButton(page).and(page.locator(":enabled"))).toHaveCount(0);
  await tapCard(page, "h1");
  await tapCard(page, "dinner");
  await expect(clearButton(page)).toBeEnabled();
  await clearButton(page).click();
  await expectTicked(page, []);
  await expect(mergeButton(page)).toBeVisible();
});

test("a refusal's line goes with the next loop", async ({ page }) => {
  await loopTheSite(page);
  await tapCard(page, "dinner");
  await expect(barLine(page, addRefused)).toBeVisible();
  await startDrawing(page);
  await drawAround(page, [places.garden, places.north]);
  await expectTicked(page, ["garden", "north"]);
  await expect(barLine(page, addRefused)).toHaveCount(0);
});

// ---- Acting on the ticked logs, and ending

test("Group after a loop opens its dialog for the run and makes the usual group", async ({ page }) => {
  await loopTheSite(page);
  await groupButton(page).click();
  const dialog = groupDialog(page, 6);
  await expect(dialog).toBeVisible();
  await nameField(dialog).fill("Palace morning");
  await confirmGroup(dialog).click();
  await expect(dialog).toHaveCount(0);
  await expectNotChoosing(page);
  await expect(keptLoop(page)).toHaveCount(0);
  await expect.poll(() => groupsShape(page)).toEqual([{ name: "Palace morning", logs: [...siteRun].sort() }]);
});

test("Cancel after a loop ends choosing, and the loop and its rings go", async ({ page }) => {
  await loopTheSite(page);
  await barCancel(page).click();
  await expectNotChoosing(page);
  await expect(keptLoop(page)).toHaveCount(0);
  await expectRinged(page, [], site);
  await expect(drawButton(page)).toHaveCount(0);
});

// "Drawing is a layer for the back button: when it stops any other way, its step goes, so after a
// loop that caught logs one back ends choosing."
test("one back after a loop that caught logs ends choosing", async ({ page }) => {
  await loopTheSite(page);
  await page.goBack();
  await expectNotChoosing(page);
  await expect(tripHeading(page)).toBeVisible();
  await expect(keptLoop(page)).toHaveCount(0);
});

// ---- Drawing stopping with a line not let go: "A line not yet let go when drawing stops (Escape,
// back, the width crossing) is dropped"; "When the window's width crosses between the
// arrangements, drawing stops."

for (const way of ["Escape", "back", "the width crossing"] as const) {
  test(`${way} while a line is being drawn stops drawing and drops the line, keeping what is ticked`, async ({ page }) => {
    await openLassoTrip(page);
    await startChoosing(page);
    await tapCard(page, "h2");
    await loopOnDay(page, 2, site);
    await expectTicked(page, siteRun);
    const earlier = await keptLoop(page).boundingBox();
    await startDrawing(page);
    const loop = await loopAround(page, [places.snacks, places.quanjude]);
    const letGo = await stroke(page, loop.slice(0, Math.ceil(loop.length * 0.75)), { release: false });
    await expect(drawnLine(page)).toHaveCount(1);

    if (way === "Escape") await page.keyboard.press("Escape");
    else if (way === "back") await page.goBack();
    else if (onPhone()) await page.setViewportSize({ width: 1280, height: 800 });
    else await page.setViewportSize({ width: 412, height: 839 });

    await expect(drawnLine(page)).toHaveCount(0);
    await expect(hint(page)).toHaveCount(0);
    await expectDrawing(page, false);
    await letGo();
    await page.waitForTimeout(400);
    await expectTicked(page, siteRun);
    await expect(keptLoop(page)).toHaveCount(1);
    if (way !== "the width crossing") expect(await keptLoop(page).boundingBox()).toEqual(earlier);
    await expect(mergeButton(page)).toBeVisible();
  });
}
