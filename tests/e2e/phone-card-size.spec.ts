import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { logById } from "./card-helpers";
import { descriptionField, openEdit } from "./edit-helpers";
import { beijingTrip, groupCard, hideStops, moreButton, openGroupTrip, palaceGroup, renameGroup, showStops } from "./group-helpers";
import { addControl } from "./import-helpers";
import { openLongTrip } from "./long-trip-helpers";
import { centre, dragMap, expectInView, mapArea, pin, settledCentre, zoomOutToSee } from "./map-helpers";
import { allCheckboxes, bar, beijingTrip as beijingMerges, checkbox, choose, mergeButton, mergeTrip, menuItem, openMergeTrip, shot, startMerging, tick, tripMenu } from "./merge-helpers";

// The size of the phone's cards (spec/features/timeline.md, "Layout", "On a phone", "Card size";
// "A group in the timeline", "Its card"; spec/features/map.md, "Map and timeline together").
//
// What the screens are expected to offer, by role and name:
// - the trip menu ("Trip menu") holds one row, a group named "Card size" with a visible label of
//   the same words and the buttons "Small", "Medium" and "Large" (showing S, M and L), after the
//   location history items and before "Rename trip"; the one in use has aria-pressed="true", the
//   others "false". A tap leaves the menu open. The demo's menu (the one with "Camera clocks…")
//   holds the row too;
// - a log's card ([data-log-id]) measures, border included, 220 × 210 at Large, about 147 × 140 at
//   Medium and about 110 × 105 at Small; a group's card ([data-group-id]) and an expanded group's
//   stops measure the same;
// - a choice that could not be kept shows an alert "Couldn't keep the card size on this device"
//   with "View details" revealing the error.
// Where the app keeps the choice is its own: these tests read it back only by reloading and by
// opening another trip.
test.use({ timezoneId: "Asia/Shanghai" });

type Size = "Small" | "Medium" | "Large";
const sizes: Record<Size, { width: number; height: number }> = {
  Large: { width: 220, height: 210 },
  Medium: { width: 147, height: 140 },
  Small: { width: 110, height: 105 },
};
const SIZES: Size[] = ["Small", "Medium", "Large"];

const sizeRow = (page: Page) => page.getByRole("group", { name: "Card size", exact: true });
const sizeItem = (page: Page, size: Size) => sizeRow(page).getByRole("button", { name: size, exact: true });
const row = (page: Page) => page.getByRole("region", { name: "Logs by day" });

async function box(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on screen");
  return b;
}

/** Closes the open trip menu. */
async function closeMenu(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(sizeRow(page)).toBeHidden();
}

/** Opens the trip menu, chooses a size and closes it. */
async function chooseSize(page: Page, size: Size): Promise<void> {
  await tripMenu(page).click();
  await sizeItem(page, size).click();
  await closeMenu(page);
}

/** Opens the trip menu, checks which size it marks as in use, and closes it. */
async function expectMarked(page: Page, size: Size): Promise<void> {
  await tripMenu(page).click();
  for (const s of SIZES) await expect(sizeItem(page, s), s).toHaveAttribute("aria-pressed", s === size ? "true" : "false");
  await closeMenu(page);
}

/**
 * The card measures the size, border included, within 3 px: its own size in the layout, since the
 * current card is drawn a little larger ("The current card is lifted", both-card-lift.spec.ts).
 */
async function expectSize(card: Locator, size: Size, what = "the card"): Promise<void> {
  const want = sizes[size];
  await expect
    .poll(async () => {
      const b = await card.evaluate((el: HTMLElement) => ({ width: el.offsetWidth, height: el.offsetHeight }));
      return Math.abs(b.width - want.width) <= 3 && Math.abs(b.height - want.height) <= 3 ? "fits" : `${b.width.toFixed(0)} × ${b.height.toFixed(0)}`;
    }, { message: `${what} is ${size}, ${String(want.width)} × ${String(want.height)}` })
    .toBe("fits");
}

/** Whether `inner` lies wholly inside `outer`, give or take a pixel. */
async function expectInside(inner: Locator, outer: Locator, what: string): Promise<void> {
  const [i, o] = [await box(inner), await box(outer)];
  expect(i.x, `${what}: left edge`).toBeGreaterThanOrEqual(o.x - 1);
  expect(i.y, `${what}: top edge`).toBeGreaterThanOrEqual(o.y - 1);
  expect(i.x + i.width, `${what}: right edge`).toBeLessThanOrEqual(o.x + o.width + 1);
  expect(i.y + i.height, `${what}: bottom edge`).toBeLessThanOrEqual(o.y + o.height + 1);
}

/** Whether `a` comes before `b` in the page. */
async function comesBefore(a: Locator, b: Locator): Promise<boolean> {
  const other = await b.elementHandle();
  return a.evaluate((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, other);
}

/** Scrolls the row so the card is in its middle, and waits for it to settle. */
async function toMiddle(page: Page, id: string): Promise<void> {
  await logById(page, id).evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" }); });
  await page.waitForTimeout(800);
}

/** How far the card's middle is from the middle of the screen, across. */
async function offMiddle(page: Page, card: Locator): Promise<number> {
  const b = await box(card);
  const width = page.viewportSize()?.width ?? 0;
  return Math.abs(b.x + b.width / 2 - width / 2);
}

// ---- Which size, and what it measures

test("a device that never chose shows Medium cards, marked in the trip menu", async ({ page }) => {
  await openLongTrip(page);
  await expectSize(logById(page, "l0"), "Medium");
  await tripMenu(page).click();
  await expect(sizeItem(page, "Medium")).toHaveAttribute("aria-pressed", "true");
  await expect(sizeItem(page, "Small")).toHaveAttribute("aria-pressed", "false");
  await expect(sizeItem(page, "Large")).toHaveAttribute("aria-pressed", "false");
  await shot(page, "card-size-menu.png");
});

// "after the location history items and before 'Rename trip'".
test("the trip menu holds the card size row after the location history items, with only the name lookup row between it and Rename trip", async ({ page }) => {
  await openLongTrip(page);
  await tripMenu(page).click();
  const history = page.getByRole("button", { name: /^Import location history(…|\.\.\.)$/ });
  const rename = menuItem(page, "Rename trip");
  await expect(rename).toBeVisible();
  await expect(sizeRow(page).getByText("Card size", { exact: true })).toBeVisible();
  await expect(sizeRow(page).getByRole("button")).toHaveText(["S", "M", "L"]);
  expect(await comesBefore(history, sizeRow(page)), "after the location history items").toBe(true);
  expect(await comesBefore(sizeItem(page, "Small"), sizeItem(page, "Medium")), "Small before Medium").toBe(true);
  expect(await comesBefore(sizeItem(page, "Medium"), sizeItem(page, "Large")), "Medium before Large").toBe(true);
  // The row "Look up names automatically" comes after it (timeline.md, "Card size"), and nothing
  // else of the menu sits between the row and Rename trip.
  const between = await sizeItem(page, "Large").evaluate((large, renameEl) => {
    let n = 0;
    for (const b of document.querySelectorAll("button")) {
      const after = (large.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      const before = (b.compareDocumentPosition(renameEl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      if (after && before && b.checkVisibility() && !b.closest('[role="group"]')?.textContent.startsWith("Look up names automatically")) n += 1;
    }
    return n;
  }, await rename.elementHandle());
  expect(between, "no other item between the card size row and Rename trip").toBe(0);
});

// "A tap changes the cards at once; the menu stays open ... and closes as any menu does".
test("the menu stays open after a size is tapped, and closes on Escape", async ({ page }) => {
  await openLongTrip(page);
  await tripMenu(page).click();
  await sizeItem(page, "Small").click();
  await expectSize(logById(page, "l0"), "Small");
  await expect(sizeItem(page, "Small")).toHaveAttribute("aria-pressed", "true");
  await expect(menuItem(page, "Rename trip")).toBeVisible();
  await shot(page, "card-size-menu-small.png");
  await page.keyboard.press("Escape");
  await expect(sizeRow(page)).toBeHidden();
});

for (const size of SIZES) {
  test(`${size} cards: a log's card, a group's card and an expanded group's stops all take the size`, async ({ page }) => {
    await openGroupTrip(page, beijingTrip([palaceGroup]));
    if (size !== "Medium") await chooseSize(page, size);
    await expectMarked(page, size);
    await expectSize(logById(page, "gate"), size, "a log's card");
    const group = groupCard(page, "Forbidden City");
    await expectSize(group, size, "the group's card");
    await showStops(group).click();
    await expect(hideStops(group)).toBeVisible();
    for (const stop of ["a", "hall", "tea", "d"]) await expectSize(logById(page, stop), size, `the stop ${stop}'s card`);
    await expectSize(logById(page, "jingshan"), size, "a log's card after the group");
    await shot(page, `card-size-${size.toLowerCase()}.png`);
  });
}

test("the size chosen is kept after a reload and in another trip", async ({ page }) => {
  await openLongTrip(page);
  await chooseSize(page, "Small");
  await expectSize(logById(page, "l0"), "Small");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Long trip" })).toBeVisible();
  await expectSize(logById(page, "l0"), "Small");
  await expectMarked(page, "Small");

  // Another trip on the same device.
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await expectSize(logById(page, "gate"), "Small");
  await expectSize(groupCard(page, "Forbidden City"), "Small", "the group's card");
  await expectMarked(page, "Small");

  // Changed there, it is the size back in the first trip too.
  await chooseSize(page, "Large");
  await page.goto("/?trip=long-trip");
  await expect(page.getByRole("heading", { name: "Long trip" })).toBeVisible();
  await expectSize(logById(page, "l0"), "Large");
});

// ---- The map gets the space

test("the row is lower at a smaller size, and the + and the attribution stay just above it", async ({ page }) => {
  await openMergeTrip(page, beijingMerges);
  const tops: Partial<Record<Size, number>> = {};
  await tripMenu(page).click();
  for (const size of ["Large", "Medium", "Small"] as const) {
    await sizeItem(page, size).click();
    await expectSize(logById(page, "palace"), size);
    await page.waitForTimeout(300);
    const strip = await box(row(page));
    tops[size] = strip.y;
    for (const [what, el] of [["the +", addControl(page)], ["the attribution", page.getByLabel("Toggle attribution")]] as const) {
      const b = await box(el);
      const gap = strip.y - (b.y + b.height);
      // Within the +'s 12px of the cards' top: the room the row leaves below its cards for the
      // lifted one ("The current card is lifted") must not raise what floats above them.
      expect(gap, `${what} just above the cards at ${size}`).toBeLessThanOrEqual(14);
      expect(gap, `${what} not under the cards at ${size}`).toBeGreaterThanOrEqual(0);
    }
  }
  expect(tops.Medium ?? 0, "the row starts lower at Medium than at Large").toBeGreaterThan((tops.Large ?? 0) + 30);
  expect(tops.Small ?? 0, "the row starts lower at Small than at Medium").toBeGreaterThan((tops.Medium ?? 0) + 15);
});

// map.md: "When the map's space changes (... the phone's card size changes) ... While the map still
// shows every place (nothing flown to, nothing moved by hand), it refits every place".
test("with every place shown, the map refits to the space the cards leave", async ({ page }) => {
  // Quanjude is the trip's southernmost place, so the lowest pin when every place is fitted.
  await openMergeTrip(page, beijingMerges);
  const lowest = pin(page, "Quanjude");
  await tripMenu(page).click();
  await sizeItem(page, "Large").click();
  const atLarge = await settledCentre(lowest);
  const rowAtLarge = await box(row(page));
  expect(atLarge.y, "above the cards at Large").toBeLessThan(rowAtLarge.y);

  await sizeItem(page, "Small").click();
  const atSmall = await settledCentre(lowest);
  const rowAtSmall = await box(row(page));
  expect(atSmall.y, "the lowest place moves down into the space the cards gave up").toBeGreaterThan(atLarge.y + 20);
  expect(atSmall.y, "still above the cards at Small").toBeLessThan(rowAtSmall.y);
  for (const place of ["Forbidden City", "Wangfujing", "Nanluoguxiang", "Drum Tower"]) await expect(pin(page, place)).toBeVisible();
});

// map.md: "otherwise it stays where it is".
test("after the map is moved by hand, changing the size leaves it where it is", async ({ page }) => {
  await openMergeTrip(page, beijingMerges);
  await dragMap(page, 0, -60);
  const marker = pin(page, "Forbidden City");
  const before = await settledCentre(marker);
  await chooseSize(page, "Small");
  await expectSize(logById(page, "palace"), "Small");
  const after = await settledCentre(marker);
  expect(Math.abs(after.x - before.x), "not moved across").toBeLessThanOrEqual(2);
  expect(Math.abs(after.y - before.y), "not moved up or down").toBeLessThanOrEqual(2);
});

// "The current log stays current and its card stays in the middle of the row."
test("the current log stays current and its card stays in the middle of the row after a size change", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l20");
  await expect(pin(page, "Stop 20")).toHaveAttribute("aria-current", "location");
  // Records every place the map marks current from now on.
  await mapArea(page).evaluate((map) => {
    const seen: string[] = [];
    Object.assign(window, { currentSeen: seen });
    new MutationObserver(() => {
      for (const el of map.querySelectorAll("[aria-current='location']")) seen.push(el.getAttribute("aria-label") ?? "");
    }).observe(map, { attributes: true, subtree: true, attributeFilter: ["aria-current"] });
  });

  await tripMenu(page).click();
  for (const size of ["Small", "Large", "Medium"] as const) {
    await sizeItem(page, size).click();
    await expectSize(logById(page, "l20"), size);
    await page.waitForTimeout(1000);
    expect(await offMiddle(page, logById(page, "l20")), `the card in the middle at ${size}`).toBeLessThanOrEqual(20);
    await expect(pin(page, "Stop 20")).toHaveAttribute("aria-current", "location");
  }
  const seen = await page.evaluate(() => (window as unknown as { currentSeen: string[] }).currentSeen);
  expect(seen.filter((name) => name !== "Stop 20"), "no other place was made current").toEqual([]);
});

// map.md: "When the map's space changes (...) the current log's place stays in view."
test("a current place low on the map stays in view above the cards when they grow", async ({ page }) => {
  await openLongTrip(page);
  // Flown to the log first: after a size change only a finger, a wheel or a key moves the current log.
  await toMiddle(page, "l20");
  const marker = pin(page, "Stop 20");
  await expect(marker).toHaveAttribute("aria-current", "location");
  await chooseSize(page, "Small");
  await expectSize(logById(page, "l20"), "Small");
  // Pulled down to just above the small cards, where large ones would cover it.
  const flown = await settledCentre(marker);
  await dragMap(page, 0, (await box(row(page))).y - 30 - flown.y);
  const low = await settledCentre(marker);

  await chooseSize(page, "Large");
  await expectSize(logById(page, "l20"), "Large");
  expect(low.y, "the place was where the large cards now are").toBeGreaterThan((await box(row(page))).y);
  await settledCentre(marker);
  await expectInView(page, "Stop 20");
  expect((await centre(marker)).y, "above the cards").toBeLessThan((await box(row(page))).y);
});

// ---- It changes nothing in the trip

/** Every file in the browser's file storage, by path, as base64, read straight from it. */
function deviceFiles(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const files: Record<string, string> = {};
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of (dir as Dir).entries()) {
        if (handle instanceof FileSystemDirectoryHandle) await walk(handle, `${prefix}${name}/`);
        else {
          let binary = "";
          for (const b of new Uint8Array(await (await handle.getFile()).arrayBuffer())) binary += String.fromCharCode(b);
          files[`${prefix}${name}`] = btoa(binary);
        }
      }
    };
    await walk(await navigator.storage.getDirectory(), "");
    return files;
  });
}

/** Exports the trip from the trip menu and gives the archive's files by path, as base64. */
async function exportedFiles(page: Page): Promise<Record<string, string>> {
  await tripMenu(page).click();
  const download = page.waitForEvent("download");
  await page.getByText("Export trip", { exact: true }).click();
  const saved = await download;
  const path = test.info().outputPath(`${String(Date.now())}-${saved.suggestedFilename()}`);
  await saved.saveAs(path);
  const entries = unzipSync(new Uint8Array(readFileSync(path)));
  return Object.fromEntries(Object.entries(entries).filter(([name]) => !name.endsWith("/")).map(([name, bytes]) => [name, Buffer.from(bytes).toString("base64")]));
}

// "The choice is kept on this device ... and is never synced or exported".
test("choosing a size writes nothing in the trip's folder and nothing in an export", async ({ page }) => {
  await openMergeTrip(page, beijingMerges);
  await page.waitForTimeout(1000);
  const folderBefore = await deviceFiles(page);
  const exportBefore = await exportedFiles(page);
  expect(Object.keys(exportBefore).some((name) => name.endsWith("trip.json")), "the export holds trip.json").toBe(true);

  await tripMenu(page).click();
  await sizeItem(page, "Small").click();
  await expectSize(logById(page, "palace"), "Small");
  await sizeItem(page, "Large").click();
  await expectSize(logById(page, "palace"), "Large");
  await closeMenu(page);
  await page.waitForTimeout(1000);

  expect(await deviceFiles(page), "the trip's folder is as it was").toEqual(folderBefore);
  expect(await exportedFiles(page), "the export is as it was").toEqual(exportBefore);
});

// ---- It never waits

test("a size can be chosen while logs are chosen, and the choice stays", async ({ page }) => {
  await openMergeTrip(page, beijingMerges);
  await startMerging(page);
  await tick(page, "palace");
  await tick(page, "wfj");

  await chooseSize(page, "Small");
  await expectSize(logById(page, "palace"), "Small");
  await expect(checkbox(page, "palace")).toBeChecked();
  await expect(checkbox(page, "wfj")).toBeChecked();
  await expect(checkbox(page, "duck")).not.toBeChecked();
  await expect(allCheckboxes(page)).toHaveCount(beijingMerges.logs.length);
  await expect(mergeButton(page)).toHaveText("Merge 2 logs");
  // The checkbox is still within its card at Small.
  await expectInside(checkbox(page, "palace"), logById(page, "palace"), "the checkbox");
  await shot(page, "card-size-choosing.png");
});

test("a size can be chosen while a log's edit form is open, and the form keeps what was typed", async ({ page }) => {
  await openMergeTrip(page, beijingMerges);
  const form = await openEdit(page, "palace", "Forbidden City");
  await descriptionField(form).fill("Worth keeping");

  await chooseSize(page, "Small");
  await expectSize(logById(page, "palace"), "Small");
  await expect(descriptionField(form)).toBeVisible();
  await expect(descriptionField(form)).toHaveValue("Worth keeping");
});

test("the bar while choosing stays just above the cards at every size", async ({ page }) => {
  await openMergeTrip(page, beijingMerges);
  await startMerging(page);
  await tripMenu(page).click();
  for (const size of ["Large", "Medium", "Small"] as const) {
    await sizeItem(page, size).click();
    await expectSize(logById(page, "palace"), size);
    await page.waitForTimeout(300);
    const [strip, b] = [await box(row(page)), await box(bar(page))];
    const gap = strip.y - (b.y + b.height);
    expect(gap, `the bar just above the cards at ${size}`).toBeLessThan(40);
    expect(gap, `the bar not under the cards at ${size}`).toBeGreaterThanOrEqual(0);
  }
});

// "at Small and Medium the row leaves blank space before its first card and after its last, so
// either end card can reach the middle and become current by scrolling."
test("at Small scrolling the row to either end makes the first or last log current", async ({ page }) => {
  await openLongTrip(page);
  await toMiddle(page, "l20");
  await expect(logById(page, "l20")).toHaveClass(/\bcurrent\b/);
  await chooseSize(page, "Small");
  await expectSize(logById(page, "l20"), "Small");
  await row(page).hover();

  await page.mouse.wheel(-100_000, 0);
  await expect(logById(page, "l0")).toHaveClass(/\bcurrent\b/);
  await expect(pin(page, "Stop 0")).toHaveAttribute("aria-current", "location");

  await page.mouse.wheel(100_000, 0);
  await expect(logById(page, "l39")).toHaveClass(/\bcurrent\b/);
  await expect(pin(page, "Stop 39")).toHaveAttribute("aria-current", "location");
});

// ---- When it cannot be kept

// "a choice that could not be kept still applies until the trip is closed, with the error
// 'Couldn't keep the card size on this device' and its details"; "where the device keeps nothing
// it is Medium each time the app opens".
test("a size that could not be kept is reported, still applies, and is Medium again once reopened", async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value as Storage["setItem"];
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if ((window as unknown as { failKeeping?: boolean }).failKeeping === true) throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  await openLongTrip(page);
  await page.evaluate(() => Object.assign(window, { failKeeping: true }));

  // The menu is closed first: a tap outside an open menu only closes it.
  await chooseSize(page, "Small");
  const notice = page.getByRole("alert").filter({ hasText: "Couldn't keep the card size on this device" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The quota has been exceeded (test)");
  await expectSize(logById(page, "l0"), "Small");
  await expectMarked(page, "Small");
  await shot(page, "card-size-not-kept.png");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Long trip" })).toBeVisible();
  await expectSize(logById(page, "l0"), "Medium");
});

// "until the trip is closed": closed by its back button, with no reload.
test("a size that could not be kept is Medium again when the trip is closed and reopened", async ({ page }) => {
  await openLongTrip(page);
  await page.goto("/");
  const openTrip = () => page.getByRole("listitem").filter({ hasText: "Long trip" }).getByText("Long trip", { exact: true }).click();
  await openTrip();
  await expect(logById(page, "l0")).toBeVisible();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError"); };
  });
  await chooseSize(page, "Small");
  await expectSize(logById(page, "l0"), "Small");

  await page.getByRole("button", { name: "Back to trips" }).click();
  await openTrip();
  await expectSize(logById(page, "l0"), "Medium");
  await expectMarked(page, "Medium");
});

// ---- The demo, and what a small card keeps

test("the demo offers the sizes in its menu, beside Camera clocks", async ({ page }) => {
  await page.goto("/?demo");
  const first = page.locator("[data-log-id]").first();
  await expect(first).toBeVisible();
  await tripMenu(page).click();
  await expect(page.getByText(/^Camera clocks(…|\.\.\.)$/)).toBeVisible();
  for (const s of SIZES) await expect(sizeItem(page, s)).toHaveAttribute("aria-pressed", s === "Medium" ? "true" : "false");
  await closeMenu(page);
  await expectSize(first, "Medium");

  await chooseSize(page, "Small");
  await expectSize(first, "Small");
  await expectMarked(page, "Small");
});

// "a group's card keeps its chevron and its '⋯', each with a 44 px touch target, its name on its
// own line above them at Small".
test("at Small a group's card keeps a working chevron and ⋯, under its name", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await chooseSize(page, "Small");
  const group = groupCard(page, "Forbidden City");
  await expectSize(group, "Small", "the group's card");
  // In the middle of the row, so both its buttons are on screen.
  await group.evaluate((el) => { el.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" }); });
  await page.waitForTimeout(800);

  const chevron = showStops(group);
  const more = moreButton(group);
  for (const [what, button] of [["the chevron", chevron], ["the ⋯", more]] as const) {
    await expect(button, what).toBeVisible();
    // A 44 px touch target: a tap 20 px from its middle, either way, still lands on it.
    const reached = await button.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2];
      return [[-20, 0], [20, 0], [0, -20], [0, 20]].every(([dx = 0, dy = 0]) => {
        const hit = document.elementFromPoint(cx + dx, cy + dy);
        return hit !== null && (hit === el || el.contains(hit));
      });
    });
    expect(reached, `${what} has a 44 px touch target`).toBe(true);
  }
  const name = await box(group.getByText("Forbidden City", { exact: false }).first());
  const top = Math.min((await box(chevron)).y, (await box(more)).y);
  expect(name.y + name.height, "the name is on its own line above the chevron and ⋯").toBeLessThanOrEqual(top + 1);
  await shot(page, "card-size-small-group.png");

  await chevron.click();
  await expect(hideStops(group)).toBeVisible();
  await expect(logById(page, "hall")).toBeVisible();
  await hideStops(group).click();
  await expect(showStops(group)).toBeVisible();
  await expect(logById(page, "hall")).toHaveCount(0);

  await more.click();
  await expect(renameGroup(page)).toBeVisible();
  await page.keyboard.press("Escape");
});

// "A card keeps all it shows at every size: ... time, date shift, photo count, marks".
test("at Small a log's card keeps its marks and counts inside it", async ({ page }) => {
  await openMergeTrip(page, mergeTrip);
  await chooseSize(page, "Small");
  await expectSize(logById(page, "y11"), "Small");
  const checks: [string, string | RegExp][] = [
    ["y11", "1 of 2 estimated"],
    ["y11", "2 photos"],
    ["y11", "11:00 – 11:10"],
    ["y15", "set by you"],
    ["lost", "To do"],
    ["find", "No point on the map"],
  ];
  for (const [id, words] of checks) {
    const card = logById(page, id);
    await card.scrollIntoViewIfNeeded();
    const mark = card.getByText(words).first();
    await expect(mark, `${id}: ${String(words)}`).toBeVisible();
    await expectInside(mark, card, `${id}: ${String(words)}`);
  }
});

/** How many lines of text the element is tall, roughly: a line is about 1.2 times its font. */
const lines = (text: Locator) => text.evaluate((el) => Math.round(el.getBoundingClientRect().height / (parseFloat(getComputedStyle(el).fontSize) * 1.2)));

// "its title (on one line at Small, up to two at Medium)", a group's name as a log's title.
test("a long title or group name takes one line at Small and two at Medium", async ({ page }) => {
  const title = "Breakfast of soy milk and fried dough sticks in a quiet old hutong courtyard";
  const name = "The Forbidden City and the whole of the Palace Museum grounds";
  const trip = beijingTrip([{ ...palaceGroup, name }]);
  await openGroupTrip(page, { ...trip, logs: trip.logs.map((l) => (l.id === "gate" ? { ...l, title } : l)) });
  const texts = [logById(page, "gate").getByText(title), groupCard(page, name).getByText(name, { exact: true })];
  for (const text of texts) await expect.poll(() => lines(text), { message: "at Medium" }).toBe(2);
  await shot(page, "card-size-long-medium.png");

  await chooseSize(page, "Small");
  for (const text of texts) await expect.poll(() => lines(text), { message: "at Small" }).toBe(1);
});

test("at Small a log's card keeps its date shift inside it", async ({ page }) => {
  await page.goto("/?demo");
  await chooseSize(page, "Small");
  const card = logById(page, "arrive");
  await expectSize(card, "Small");
  await card.scrollIntoViewIfNeeded();
  const shift = card.getByText("Wed 21 Oct · -1");
  await expect(shift).toBeVisible();
  await expectInside(shift, card, "the date shift");
});

test("at Small a group's card keeps its time range and counts inside it", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await chooseSize(page, "Small");
  const group = groupCard(page, "Forbidden City");
  await expectSize(group, "Small", "the group's card");
  await group.scrollIntoViewIfNeeded();
  for (const words of ["11:18–13:27", "6 stops · 9 photos"]) {
    const text = group.getByText(words, { exact: true });
    await expect(text, words).toBeVisible();
    await expectInside(text, group, words);
    expect(await text.evaluate((el) => el.scrollWidth - el.clientWidth), `${words}: not cut short`).toBeLessThanOrEqual(0);
  }
});

// The bar while choosing floats over the map just above the cards; at every size the places the
// map shows stay clear of it, by the bar's own height, so each pin can still be tapped. A size
// changed just before choosing starts counts too (the CI report and the lasso report, December 2026).
async function pinsUnderBar(page: Page): Promise<string> {
  const b = await bar(page).boundingBox();
  if (!b) return "no bar";
  const under: string[] = [];
  for (const p of await mapArea(page).locator(".pin").all()) {
    const q = await p.boundingBox();
    if (q && q.y + q.height > b.y && q.y < b.y + b.height && q.x + q.width > b.x && q.x < b.x + b.width) under.push((await p.getAttribute("aria-label")) ?? "?");
  }
  return under.join(", ");
}

for (const size of SIZES) {
  test(`after choosing ${size}, starting to choose keeps every pin clear of the choosing bar`, async ({ page }) => {
    await openMergeTrip(page);
    await chooseSize(page, size === "Medium" ? "Large" : "Medium");
    await chooseSize(page, size);
    await choose(page, "y10");
    await expect(bar(page)).toBeVisible();
    // Ticking scrolls the row to Yu Garden, which centres the map on it and can leave the teahouse
    // off the map; zoomed out until it shows.
    await zoomOutToSee(page, "Teahouse");

    await expect.poll(() => pinsUnderBar(page)).toBe("");
    await pin(page, "Yu Garden, 6 visits").click({ trial: true, timeout: 2000 });
    await pin(page, "Teahouse").click({ trial: true, timeout: 2000 });
  });
}

for (const size of SIZES) {
  test(`a size changed to ${size} while choosing keeps every pin clear of the choosing bar`, async ({ page }) => {
    await openMergeTrip(page);
    await choose(page, "y10");
    await expect(bar(page)).toBeVisible();
    // Ticking scrolls the row to Yu Garden, which centres the map on it and can leave the teahouse
    // off the map; zoomed out until it shows.
    await zoomOutToSee(page, "Teahouse");
    await chooseSize(page, size === "Medium" ? "Large" : "Medium");
    await chooseSize(page, size);

    await expect.poll(() => pinsUnderBar(page)).toBe("");
    await pin(page, "Yu Garden, 6 visits").click({ trial: true, timeout: 2000 });
    await pin(page, "Teahouse").click({ trial: true, timeout: 2000 });
  });
}
