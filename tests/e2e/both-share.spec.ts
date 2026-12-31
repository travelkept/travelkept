import { expect, test, type Locator, type Page } from "@playwright/test";
import { cityFromStart, logBox, openShare, openTaiwan, photoBox, preview, settledModel, shareButton, shareLogs, shareModel, stepOne, stepTwo } from "./share-helpers";

// Sharing a trip as an image, at phone and desktop sizes (spec/features/sharing.md, written in this
// change from the PR 6 plan, as the user approved it): the Share button at the top right of the
// trip screen; step 1 "Choose what to share", logs by day with their photos; step 2 "Layout" with a
// live preview of A Postcard, D Trip route and C Collage, a layout that doesn't fit disabled with
// its reason, and the options (as the PR 7 plan changes them: the route needs 2 logs with a place,
// the collage 3 photos and has no count, the place starts at Exact name for a route, no Map).
// Groups, the postcard's photo, the route and the collage after PR 7 are in both-share-groups,
// both-share-postcard, both-share-route and both-share-collage.spec.ts. What is shared, saved and looked up, the same at either size, is in
// one-share.spec.ts; the rules with many cases in src/domain/share-*.test.ts.
test.use({ timezoneId: "Asia/Taipei" });

/** A screenshot once the image is ready, so it shows the buttons as a user can use them. */
async function shot(page: Page, name: string): Promise<void> {
  const ready = page.getByRole("dialog").getByRole("button", { name: /^(Share|Download)$/ });
  if (await ready.count()) await expect(ready.first()).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
}

test.beforeEach(async ({ page }) => {
  await cityFromStart(page);
  await openTaiwan(page);
});

/** Picks 4:5 and expects the preview drawn at it, the layout model too. */
async function expectPreviewAt45(page: Page, dialog: Locator) {
  await dialog.getByRole("radio", { name: "4:5", exact: true }).click();
  await expect(preview(dialog)).toBeVisible();
  await expect.poll(async () => {
    const box = await preview(dialog).boundingBox();
    return box ? box.height / box.width : 0;
  }).toBeCloseTo(1.25, 1);
  await expect.poll(async () => {
    const model = await shareModel(page);
    return model ? model.height / model.width : 0;
  }).toBeCloseTo(1.25, 2);
}

test("offers Share at the top right of the trip screen", async ({ page }) => {
  const button = shareButton(page);
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport ? box.x + box.width / 2 : 0).toBeGreaterThan((viewport?.width ?? 0) / 2);
  expect(box?.y ?? Infinity).toBeLessThan(120);
  await shot(page, "share-button.png");
});

test("chooses what to share from logs grouped by day, by log or by photo, with a count", async ({ page }) => {
  const dialog = await openShare(page);
  // The timeline's day headings.
  await expect(dialog.getByRole("heading", { name: "Day 1 Thu 22 Oct" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Day 2 Fri 23 Oct" })).toBeAttached();
  // Nothing ticked at the start, so nothing to go on with.
  await expect(logBox(dialog, "Taipei 101")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeDisabled();

  // The row ticks the log with its photos.
  await logBox(dialog, "Taipei 101").click();
  await expect(logBox(dialog, "Taipei 101")).toBeChecked();
  await expect(photoBox(dialog, 1, "Taipei 101")).toBeChecked();
  await expect(photoBox(dialog, 2, "Taipei 101")).toBeChecked();
  await expect(dialog.getByText("1 log · 2 photos")).toBeVisible();

  // A photo ticks itself and its log.
  await photoBox(dialog, 1, "Night snacks").click();
  await expect(logBox(dialog, "Night snacks")).toBeChecked();
  await expect(photoBox(dialog, 2, "Night snacks")).not.toBeChecked();
  await expect(dialog.getByText("2 logs · 3 photos")).toBeVisible();

  // A photo with no copy here is shown dimmed and can't be ticked.
  await expect(photoBox(dialog, 3, "Night snacks")).toBeDisabled();
  await expect(dialog.getByText("Not on this device")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeEnabled();
  await shot(page, "share-choose.png");

  // Unticking a log's last photo unticks the log.
  await photoBox(dialog, 1, "Night snacks").click();
  await expect(logBox(dialog, "Night snacks")).not.toBeChecked();
  await expect(dialog.getByText("1 log · 2 photos")).toBeVisible();
});

test("ticks everything with Select all and nothing with Clear", async ({ page }) => {
  const dialog = await openShare(page);
  await dialog.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(dialog.getByText("6 logs · 8 photos")).toBeVisible();
  await expect(logBox(dialog, "Note")).toBeChecked();
  await shot(page, "share-select-all.png");

  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(logBox(dialog, "Taipei 101")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
});

test("shows one log as a postcard, chosen at first, previewed at 4:5", async ({ page }) => {
  const dialog = await shareLogs(page, "Taipei 101");
  await expect(dialog.getByRole("radio", { name: "Postcard", exact: true })).toBeChecked();
  await expectPreviewAt45(page, dialog);
  expect((await settledModel(page)).photos).toHaveLength(1);
  await shot(page, "share-postcard.png");
});

test("shows two logs as a trip route, chosen at first, previewed at 4:5", async ({ page }) => {
  const dialog = await shareLogs(page, "Taipei 101", "Pier-2 Art Center");
  await expect(dialog.getByRole("radio", { name: "Trip route", exact: true })).toBeChecked();
  await expectPreviewAt45(page, dialog);
  await expect.poll(async () => (await shareModel(page))?.route?.dots.map((d) => d.number)).toEqual([1, 2]);
  await shot(page, "share-route.png");
});

test("shows many photos as a collage when chosen, previewed at 4:5", async ({ page }) => {
  const one = await openShare(page);
  await one.getByRole("button", { name: "Select all", exact: true }).click();
  await one.getByRole("button", { name: "Next", exact: true }).click();
  const dialog = stepTwo(page);
  // Logs with places: a trip route at first.
  await expect(dialog.getByRole("radio", { name: "Trip route", exact: true })).toBeChecked();
  await dialog.getByRole("radio", { name: "Collage", exact: true }).click();
  await expect(dialog.getByRole("radio", { name: "Collage", exact: true })).toBeChecked();
  await expectPreviewAt45(page, dialog);
  // Every photo here, 8, with no count to choose.
  await expect(dialog.getByRole("radio", { name: "6", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await shareModel(page))?.photos.length).toBe(8);
  await dialog.getByRole("textbox", { name: "Caption" }).fill("Two days in Taiwan");
  await expect.poll(async () => (await shareModel(page))?.texts.map((t) => t.text)).toContain("Two days in Taiwan");
  await shot(page, "share-collage.png");
});

test("offers the options, starting with the exact name for a route, title and mark on, light, and no Map", async ({ page }) => {
  const dialog = await shareLogs(page, "Taipei 101", "Pier-2 Art Center");
  for (const name of ["1:1", "4:5", "9:16", "City only", "Exact name", "Hidden", "Light", "Dark"]) await expect(dialog.getByRole("radio", { name, exact: true })).toBeAttached();
  await expect(dialog.getByRole("radio", { name: "Exact name", exact: true })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Light", exact: true })).toBeChecked();
  for (const name of ["Trip title", "TravelKept mark"]) await expect(dialog.getByRole("checkbox", { name, exact: true })).toBeChecked();
  // The drawing is the route: no Map toggle.
  await expect(dialog.getByRole("checkbox", { name: "Map", exact: true })).toHaveCount(0);

  await dialog.getByRole("radio", { name: "Dark", exact: true }).click();
  await expect.poll(async () => (await shareModel(page))?.theme).toBe("dark");
  await dialog.getByRole("radio", { name: "9:16", exact: true }).click();
  await expect.poll(async () => {
    const box = await preview(dialog).boundingBox();
    return box ? box.height / box.width : 0;
  }).toBeCloseTo(16 / 9, 1);
  await shot(page, "share-options-dark.png");

  await dialog.getByRole("checkbox", { name: "Trip title", exact: true }).click();
  await expect.poll(async () => (await shareModel(page))?.texts.map((t) => t.text)).not.toContain("Taiwan");
});

// "Time (single log only)".
test("offers the time for one log only", async ({ page }) => {
  const one = await shareLogs(page, "Taipei 101");
  await expect(one.getByRole("checkbox", { name: "Time", exact: true })).toBeChecked();
  await expect.poll(async () => (await shareModel(page))?.texts.map((t) => t.text).join("\n")).toMatch(/\b0?9:00\b/);
  await one.getByRole("button", { name: "Back", exact: true }).click();
  const back = stepOne(page);
  await logBox(back, "Beitou Hot Spring").click();
  await back.getByRole("button", { name: "Next", exact: true }).click();
  // Hidden or disabled: either way not offered.
  await expect(stepTwo(page).getByRole("checkbox", { name: "Time", exact: true, disabled: false })).toHaveCount(0);
  await expect.poll(async () => (await shareModel(page))?.texts.map((t) => t.text).join("\n")).not.toMatch(/\d:\d\d/);
});

test("disables a layout that doesn't fit, with its reason", async ({ page }) => {
  const dialog = await shareLogs(page, "Taipei 101");
  const route = dialog.getByRole("radio", { name: "Trip route", exact: true });
  const collage = dialog.getByRole("radio", { name: "Collage", exact: true });
  await expect(route).toBeDisabled();
  await expect(collage).toBeDisabled();
  await expect(dialog.getByText("Needs 2 logs with a place")).toBeVisible();
  await expect(dialog.getByText(/3 photos/i)).toBeVisible();
  await shot(page, "share-layout-disabled.png");
});

test("goes back to step 1 with what was ticked kept", async ({ page }) => {
  const two = await shareLogs(page, "Taipei 101");
  await two.getByRole("button", { name: "Back", exact: true }).click();
  const one = stepOne(page);
  await expect(one).toBeVisible();
  await expect(logBox(one, "Taipei 101")).toBeChecked();
  await expect(one.getByText("1 log · 2 photos")).toBeVisible();
});

test("shows a log at an unnamed place with no place, in exact mode, never its coordinates", async ({ page }) => {
  const one = await openShare(page);
  // Only the unnamed point's log, ticked through its one photo whatever its row is called.
  await one.getByRole("checkbox", { name: /^Photo 1 of 25\.04/ }).click();
  await one.getByRole("button", { name: "Next", exact: true }).click();
  const two = stepTwo(page);
  await expect(two.getByRole("radio", { name: "Postcard", exact: true })).toBeChecked();
  await two.getByRole("radio", { name: "Exact name", exact: true }).click();
  await expect.poll(async () => (await settledModel(page)).texts.some((t) => t.role === "date")).toBe(true);
  const texts = (await settledModel(page)).texts;
  expect(texts.filter((t) => t.role === "place")).toEqual([]);
  expect(texts.map((t) => t.text).join("\n")).not.toMatch(/\d[.,]\d|25\.04|121\.50/);
  await shot(page, "share-exact-unnamed.png");
});
