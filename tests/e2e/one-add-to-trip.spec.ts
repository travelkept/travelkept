import { expect, test, type Locator } from "@playwright/test";
import { addButton, answerSearches, kiyomizu, panel, searchAndPick } from "./add-place-helpers";
import { addControl, chooseImport, createTrip, emptyAddPlace, emptyImport, emptyPanel, fixturePaths } from "./import-helpers";
import { pin } from "./map-helpers";
import { emptyKyoto, openTrip, summary, mapHint } from "./add-to-trip-shared";

// Adding to a trip: spec/features/timeline.md, "Layout", "Adding to a trip"; the pickers of
// spec/features/photo-import.md, "Choosing photos"; spec/features/map.md, "Adding a place" and
// "Adding a place on the map"; spec/features/trips.md, "Menus". What exists at one size only (the
// phone's "+" and its panel along the bottom, the desktop's Add button in the title bar) is in
// phone-add-to-trip.spec.ts and desktop-add-to-trip.spec.ts. The names the screens are expected to
// offer are listed in import-helpers.ts.
//
// As in both-add-place.spec.ts, the clock stands still at 14:30 on 22 October 2026 in Japan for the
// stored trips; the fixtures' trip is created in the device's zone, Asia/Taipei.
test.use({ timezoneId: "Asia/Taipei" });

/** Whether the focus is on `within` or inside it. */
const focusInside = (within: Locator) => within.evaluate((el) => el.contains(document.activeElement));

/** Something that waits is disabled, or is not on screen at all. */
async function expectWaitingOrGone(control: Locator, what: string): Promise<void> {
  await expect
    .poll(async () => (await control.count()) === 0 || !(await control.isVisible()) || (await control.isDisabled()), { message: `${what} waits` })
    .toBe(true);
}

// "While the trip is empty nothing else on screen offers adding, so there is one place to start."
test("offers no add control while the trip is empty: the panel is the one place to start", async ({ page }) => {
  await createTrip(page);
  await expect(emptyPanel(page)).toBeVisible();

  await expect(addControl(page)).toBeHidden();
  await expect(page.getByText("Import photos", { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Add a place", exact: true })).toHaveCount(0);
});

// photo-import.md, "Choosing photos": "'Import photos' opens the device's picker for photos, several at once."
test("opens a picker for photos only, several at once, from the empty trip's Import photos", async ({ page }) => {
  await createTrip(page);
  await expect(emptyImport(page)).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  await emptyImport(page).click();
  const picker = await chooser;

  expect(picker.isMultiple()).toBe(true);
  const input = picker.element();
  // Photos only: every type it accepts is an image, and it is not a folder picker.
  const accept = (await input.getAttribute("accept")) ?? "";
  expect(accept, "the picker accepts only images").not.toBe("");
  for (const type of accept.split(",").map((t) => t.trim())) expect(type, `accepted type ${type}`).toMatch(/^(image\/|\.(jpe?g|png|webp|gif|avif|bmp|heic|heif|tiff?)$)/i);
  expect(await input.evaluate((el) => (el as HTMLInputElement).webkitdirectory)).toBe(false);
});

test("opens the same picker, for photos only, from Import photos in the add menu", async ({ page }) => {
  await openTrip(page);
  await addControl(page).click();

  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Import photos", { exact: true }).click();
  const picker = await chooser;

  expect(picker.isMultiple()).toBe(true);
  const accept = (await picker.element().getAttribute("accept")) ?? "";
  expect(accept).not.toBe("");
  for (const type of accept.split(",").map((t) => t.trim())) expect(type).toMatch(/^(image\/|\.(jpe?g|png|webp|gif|avif|bmp|heic|heif|tiff?)$)/i);
  expect(await picker.element().evaluate((el) => (el as HTMLInputElement).webkitdirectory)).toBe(false);
});

test("replaces the empty panel with the add control once a place is added by hand", async ({ page }) => {
  await openTrip(page, emptyKyoto);
  await expect(emptyPanel(page)).toBeVisible();

  await emptyAddPlace(page).click();
  await expect(panel(page)).toBeVisible();
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");
  await addButton(page).click();

  await expect(panel(page)).toHaveCount(0);
  await expect(pin(page, "清水寺")).toBeVisible();
  await expect(emptyPanel(page)).toHaveCount(0);
  await expect(mapHint(page)).toHaveCount(0);
  await expect(addControl(page)).toBeVisible();
});

// "Choosing from the menu moves focus to what the choice opened: the 'Add a place' panel ..."
test("moves the focus into the Add a place panel when it is chosen from the add menu", async ({ page }) => {
  await openTrip(page);

  await addControl(page).click();
  await page.getByRole("button", { name: "Add a place", exact: true }).click();

  await expect(panel(page)).toBeVisible();
  await expect.poll(() => focusInside(panel(page)), { message: "the focus is in the panel" }).toBe(true);
});

// "... or the import's summary once the import ends, since the button it was opened from is hidden or waits."
test("moves the focus to the import's summary when an import chosen from the add menu ends", async ({ page }) => {
  await openTrip(page);

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => focusInside(summary(page)), { message: "the focus is in the summary" }).toBe(true);
});

test("moves the focus to the import's summary when an import from the empty trip's Import photos ends", async ({ page }) => {
  await createTrip(page);

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg"]));

  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => focusInside(summary(page)), { message: "the focus is in the summary" }).toBe(true);
});

test("keeps the empty trip's Import photos and Add a place by hand waiting while Add a place is open", async ({ page }) => {
  await openTrip(page, emptyKyoto);
  await expect(emptyAddPlace(page)).toBeVisible();

  await emptyAddPlace(page).click();
  await expect(panel(page)).toBeVisible();

  await expectWaitingOrGone(emptyImport(page), "Import photos");
  await expectWaitingOrGone(emptyAddPlace(page), "Add a place by hand");
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(emptyImport(page)).toBeEnabled();
  await expect(emptyAddPlace(page)).toBeEnabled();
});
