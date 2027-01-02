import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { openFromList as openTripFromList, listHeading as tripList, tripHeading, discardDialog } from "./back-layers-shared";
import { descriptionField, editTrip, openEdit, openEditTrip, openTodo, saveButton, todoButton, todoHeading } from "./edit-helpers";
import { isPhone, pinCard } from "./map-helpers";
import { bar, beijingTrip, checkbox, openMergeTrip, tick, startMerging } from "./merge-helpers";
import { form, setZone } from "./new-trip-shared";
import { openCard, openFromList as openStoredFromList } from "./pin-card-shared";
import { closeSettings, listMenuButton, openSettings, settingsSheet, tripMenuButton } from "./settings-helpers";
import { kyoto, kyotoJson, listHeading as tripsHeading, seed } from "./trip-list-shared";
import { placeRows } from "./poi-helpers";
import { expectShown, expectList as expectTodoList, laneName, laneRow, openFromList as openShowFromList, wordsOf, escapeRe } from "./todo-show-log-shared";

// The Settings sheet and the back button (spec/features/trips.md, "Settings": "Wherever it opens (a
// trip, the list or the new-trip form), the back button closes only the sheet, as "Close" does,
// and what was under it stays as it was ...; on a trip it is the top layer for the back button and
// keeps the to-do list's step ... Its step changes no address, so a reload opens the trip, the list
// or the form with nothing open."). spec/features/timeline.md, "Layout": "Settings first, whatever
// is under it"; each layer's step goes "when it closes some other way (Close, Escape, ...; for
// Settings, a tap outside it ...), so back never lands on a step where nothing closes".
// spec/platform.md, "The Android app": "an open Settings sheet closes first, on the list and the
// new-trip form too". The phone's log sheet is in phone-settings-back.spec.ts.
test.use({ timezoneId: "Asia/Taipei" });

/** The three other ways the sheet closes: "Close", Escape and a tap outside it (a corner of the page, outside a phone's sheet and a desktop's dialog). */
const otherWays: readonly [string, (page: Page) => Promise<void>][] = [
  ["Close", closeSettings],
  ["Escape", async (page) => { await page.keyboard.press("Escape"); await expect(settingsSheet(page)).toHaveCount(0); }],
  ["a tap outside", async (page) => { await page.mouse.click(4, 4); await expect(settingsSheet(page)).toHaveCount(0); }],
];

// ---- On a trip

test("back with Settings over a trip closes only the sheet, focus on the trip menu; the next back leaves the trip", async ({ page }) => {
  await openTripFromList(page);
  const before = page.url();
  await openSettings(page, "trip");
  // "Its step changes no address."
  expect(page.url()).toBe(before);

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(tripHeading(page)).toBeVisible();
  // "A dialog opened from a menu, as "Settings" is, returns focus to that menu's ⋯ button when it
  // closes" (trips.md, "Several trips"), and back closes it "as "Close" does".
  await expect(tripMenuButton(page)).toBeFocused();
  expect(page.url()).toBe(before);

  await page.goBack();
  await expect(tripList(page)).toBeVisible();
  await expect(tripHeading(page)).toHaveCount(0);
});

// timeline.md, "Layout": a layer's step goes when it closes some other way, "so back never lands on a step where nothing closes".
for (const [way, close] of otherWays) {
  test(`Settings closed with ${way} leaves no step: one back then leaves the trip`, async ({ page }) => {
    await openTripFromList(page);
    await openSettings(page, "trip");
    await close(page);

    await page.goBack();
    await expect(tripList(page)).toBeVisible();
    await expect(tripHeading(page)).toHaveCount(0);
  });
}

// trips.md, "Settings": "a reload opens the trip ... with nothing open".
test("reloading with Settings open opens the trip with nothing open, and one back then leaves it", async ({ page }) => {
  await openTripFromList(page);
  await openSettings(page, "trip");

  await page.reload();
  await expect(tripHeading(page)).toBeVisible();
  await expect(settingsSheet(page)).toHaveCount(0);

  await page.goBack();
  await expect(tripList(page)).toBeVisible();
});

// timeline.md, "Choosing logs": "Cancel, Escape and back end choosing"; Settings is above it: "Settings first, whatever is under it".
test("back with Settings open while logs are chosen closes only the sheet, and the logs stay chosen", async ({ page }) => {
  await openMergeTrip(page, beijingTrip);
  await openStoredFromList(page, beijingTrip.trip.name);
  await startMerging(page);
  await tick(page, "palace");
  await openSettings(page, "trip");

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(bar(page)).toBeVisible();
  await expect(checkbox(page, "palace")).toBeChecked();
  await expect(page.getByRole("heading", { name: beijingTrip.trip.name, exact: true })).toBeVisible();
});

// trips.md, "Settings": "what was under it stays as it was", an open form with what was typed in it.
test("back with Settings over an edit form closes only the sheet, and the form keeps what was typed", async ({ page }) => {
  await openTripFromList(page);
  const editing = await openEdit(page, "morning", "Temple");
  await descriptionField(editing).fill("Typed before Settings");
  await openSettings(page, "trip");

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(saveButton(editing)).toBeVisible();
  await expect(descriptionField(editing)).toHaveValue("Typed before Settings");
  await expect(tripHeading(page)).toBeVisible();

  // The form's own step is still there: the next back asks, as back on a changed form does
  // (timeline.md, "Editing a log").
  await page.goBack();
  await expect(discardDialog(page)).toBeVisible();
});

// map.md, "Map and timeline together": the card "is the top layer while it is open, but for
// Settings, which opens over it without closing it and closes first on back".
test("Settings opens over a pin's card without closing it; back closes Settings, then the card", async ({ page }) => {
  await openEditTrip(page);
  await openStoredFromList(page, editTrip.trip.name);
  await openCard(page, "Temple, 2 visits", "Temple");
  await openSettings(page, "trip");
  await expect(pinCard(page, "Temple")).toBeVisible();

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(pinCard(page, "Temple")).toBeVisible();

  await page.goBack();
  await expect(pinCard(page, "Temple")).toHaveCount(0);
  await expect(tripHeading(page)).toBeVisible();

  await page.goBack();
  await expect(tripList(page)).toBeVisible();
});

// trips.md, "Settings": "on a trip it is the top layer for the back button and keeps the to-do
// list's step"; timeline.md, "Layout": "The list closes but keeps its step, under everything
// opened from there: ..., Settings, each closing first on back as usual."
test.describe("the to-do list's kept step", () => {
  async function showLane(page: Page): Promise<void> {
    await openShowFromList(page);
    await openTodo(page);
    await (await wordsOf(laneRow(page))).click();
    await expectShown(page, "lane-1", new RegExp(`^${escapeRe(laneName)}`));
  }

  test("is kept through Settings closed with Close: back then returns to the list", async ({ page }) => {
    await showLane(page);
    await openSettings(page, "trip");
    await closeSettings(page);
    await expect(todoButton(page)).toBeVisible();

    await page.goBack();
    await expectTodoList(page);
  });

  test("lies under Settings: back closes Settings, and the next back returns to the list", async ({ page }) => {
    await showLane(page);
    await openSettings(page, "trip");

    await page.goBack();
    await expect(settingsSheet(page)).toHaveCount(0);
    await expect(todoHeading(page)).toHaveCount(0);
    await expect(logById(page, "lane-1")).toBeVisible();

    await page.goBack();
    await expectTodoList(page);
  });
});

// timeline.md, "Layout": "Settings first, whatever is under it", the open to-do list included.
test("back with Settings over the open to-do list closes only Settings, and the list stays", async ({ page }) => {
  test.skip(isPhone(), "a phone's to-do list covers the trip menu");
  await openShowFromList(page);
  await openTodo(page);
  await openSettings(page, "trip");

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expectTodoList(page);

  await page.goBack();
  await expect(todoHeading(page)).toHaveCount(0);
});

// trips.md, "Settings": "Wherever it opens (a trip, ...)", the demo's trip too.
test("in the demo, back with Settings open closes only the sheet and stays in the demo", async ({ page }) => {
  await page.goto("/");
  await page.goto("/?demo");
  await expect(tripMenuButton(page)).toBeVisible();
  await openSettings(page, "trip");

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]demo\b/);
  await expect(tripMenuButton(page)).toBeVisible();
  await expect(tripMenuButton(page)).toBeFocused();
});

// timeline.md, "Layout": "The demo's list has the same step"; trips.md, "Settings": it "keeps the to-do list's step".
test("in the demo, the to-do list's kept step lies under Settings: back closes Settings, the next back returns to the list", async ({ page }) => {
  await page.goto("/");
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);
  const row = placeRows(page).filter({ hasText: "15:50" });
  await (await wordsOf(row)).click();
  await expectShown(page, "back-street", /^\d+\.\d{3}, \d+\.\d{3}/);
  await openSettings(page, "trip");

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(todoHeading(page)).toHaveCount(0);

  await page.goBack();
  await expectTodoList(page);
});

// ---- On the list and the new-trip form

/** The list, reached after the demo, so back from the list itself opens the demo. */
async function listAfterDemo(page: Page): Promise<void> {
  await page.goto("/?demo");
  await expect(tripMenuButton(page)).toBeVisible();
  await seed(page, { kyoto });
  await expect(tripsHeading(page)).toBeVisible();
}

// trips.md, "Settings": on the list "the back button closes only the sheet, as "Close" does, and what was under it stays as it was".
test("back with Settings over the list closes only the sheet; the list stays, at the same address", async ({ page }) => {
  await listAfterDemo(page);
  const before = page.url();
  await openSettings(page, "list");
  expect(page.url()).toBe(before);

  await page.goBack();
  await expect(settingsSheet(page)).toHaveCount(0);
  await expect(tripsHeading(page)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: kyotoJson.trip.name })).toBeVisible();
  await expect(listMenuButton(page)).toBeFocused();
  expect(page.url()).toBe(before);

  // What back did before Settings was opened.
  await page.goBack();
  await expect(page).toHaveURL(/[?&]demo\b/);
  await expect(tripMenuButton(page)).toBeVisible();
});

for (const [way, close] of otherWays) {
  test(`Settings closed with ${way} on the list leaves no step: one back does what it did before`, async ({ page }) => {
    await listAfterDemo(page);
    await openSettings(page, "list");
    await close(page);

    await page.goBack();
    await expect(page).toHaveURL(/[?&]demo\b/);
    await expect(tripMenuButton(page)).toBeVisible();
  });
}

// trips.md, "Settings": "a reload opens ... the list ... with nothing open".
test("reloading the list with Settings open opens the list with nothing open", async ({ page }) => {
  await listAfterDemo(page);
  await openSettings(page, "list");

  await page.reload();
  await expect(tripsHeading(page)).toBeVisible();
  await expect(settingsSheet(page)).toHaveCount(0);
});

test.describe("the new-trip form of a device with no trip", () => {
  /** The form, reached after the demo, with a name typed and a zone chosen. */
  async function filledForm(page: Page): Promise<void> {
    await page.goto("/?demo");
    await expect(tripMenuButton(page)).toBeVisible();
    await page.goto("/");
    await form(page).name.fill("Lisbon spring");
    await setZone(form(page).zone, "Europe/Lisbon");
  }

  async function expectFormKept(page: Page): Promise<void> {
    await expect(form(page).name).toHaveValue("Lisbon spring");
    await expect(form(page).zone).toHaveValue("Europe/Lisbon");
  }

  // trips.md, "Settings": "what was under it stays as it was", the form with what was typed in it.
  test("back with Settings open closes only the sheet, and the form keeps its name and zone", async ({ page }) => {
    await filledForm(page);
    await openSettings(page, "list");

    await page.goBack();
    await expect(settingsSheet(page)).toHaveCount(0);
    await expectFormKept(page);
    await expect(listMenuButton(page)).toBeFocused();

    // What back did before Settings was opened.
    await page.goBack();
    await expect(page).toHaveURL(/[?&]demo\b/);
  });

  test("Settings closed with Close leaves the form as it was and no step: one back does what it did before", async ({ page }) => {
    await filledForm(page);
    await openSettings(page, "list");
    await closeSettings(page);
    await expectFormKept(page);

    await page.goBack();
    await expect(page).toHaveURL(/[?&]demo\b/);
  });

  // trips.md, "Settings": "a reload opens ... the form with nothing open".
  test("reloading with Settings open opens the form with nothing open", async ({ page }) => {
    await filledForm(page);
    await openSettings(page, "list");

    await page.reload();
    await expect(form(page).name).toBeVisible();
    await expect(settingsSheet(page)).toHaveCount(0);
  });
});
