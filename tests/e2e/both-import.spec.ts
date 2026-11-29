import { expect, test, type Locator, type Page } from "@playwright/test";
import { card, clock, count, createTrip, createTripAndImport, fixture, fixtureBytes, fixturePaths, imported, importFiles, spots, tripName } from "./import-helpers";

// Importing the fixture set (tests/fixtures/photos/manifest.json) through the file picker, as a
// user would: spec/features/photo-import.md, "After import", "When something fails", "Duplicates".
// The trip's home zone is the device's, Asia/Taipei, the zone of the fixtures.
test.use({ timezoneId: "Asia/Taipei" });

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const onList = imported.filter((f) => (f.todo ?? []).length > 0);
const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;
/** Paths to select for the named fixtures only. */
const pathsOf = (...files: string[]) => fixturePaths().filter((p) => files.some((f) => p.endsWith(`/${f}`)));
/** Paths of the fixtures placed from their own coordinates. */
const placedPaths = () => pathsOf(...imported.filter((f) => f.outcome === "placed").map((f) => f.file));

/** The block a to-do group heading belongs to: its nearest ancestor holding list items. */
const group = (todo: Locator, heading: string) =>
  todo.getByRole("heading", { name: heading, exact: true }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem");

/** The to-do list: the block under the "To do" heading that holds its "Back to the trip" button. */
const todoList = (page: Page) =>
  page.getByRole("heading", { name: "To do", exact: true }).locator("xpath=ancestor::*[.//button[@aria-label='Back to the trip' or normalize-space()='Back to the trip']][1]");

test("says what the import did, in a summary that opens by itself", async ({ page }) => {
  const progress = await createTripAndImport(page);

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName(`${String(imported.length)} photos imported`);
  await expect(dialog).toContainText(`${String(count("placed"))} on the map`);
  await expect(dialog).toContainText(`${String(count("estimated"))} estimated`);
  await expect(dialog).toContainText(`${String(count("to-place"))} not placed`);
  // One duplicate in the fixture set: singular wording.
  await expect(dialog).toContainText("1 was already in this trip");
  await expect(dialog).toContainText("Placed where the adjacent photos were");
  // The explanation must hold for every reason a photo is left: not only "no location".
  await expect(dialog).toContainText("Please check the to-do list for more details");
  await expect(dialog).not.toContainText("nothing nearby in time");
  await expect(dialog.getByRole("button", { name: `Open to-do list (${String(onList.length)})` })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
  // Progress counts every file selected.
  expect(progress.length).toBeGreaterThan(0);
  expect(progress.every((p) => p.endsWith(` of ${String(fixturePaths().length)}`))).toBe(true);
  await page.screenshot({ path: test.info().outputPath("summary.png"), animations: "disabled" });

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});

// "Platform limits": stripped coordinates are told apart from missing ones, with what to do.
test("says when the phone removed photo locations, suggesting a computer", async ({ page }) => {
  await createTripAndImport(page);

  const note = summary(page).getByText(/^Location was removed from/);
  await expect(note).toBeVisible();
  await expect(note).toContainText(/computer|desktop/);
});

test("says nothing about removed locations when no photo had its location removed", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, placedPaths());

  await expect(summary(page)).toContainText(`${String(placedPaths().length)} on the map`);
  await expect(summary(page)).not.toContainText("Location was removed");
});

// "When something fails": a photo that cannot be read does not stop the import and is named.
test("names the photos it could not import and why, importing the rest", async ({ page }) => {
  await createTripAndImport(page);

  const dialog = summary(page);
  await expect(dialog).toContainText("Not imported:");
  const tiff = fixture("unsupported.tiff");
  const damaged = fixture("damaged.jpg");
  await expect(dialog).toContainText(tiff.file);
  await expect(dialog).toContainText("format not supported yet");
  // A HEIC is told by its signature, and named as such.
  await expect(dialog.getByRole("listitem").filter({ hasText: "unsupported.heic" })).toContainText("HEIC, a format not supported yet");
  await expect(dialog).toContainText(damaged.file);
  await expect(dialog).toContainText("could not be read");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("[data-log-id]")).toHaveCount(imported.length);
});

// implementation-guidelines.md, "Errors": the full error is one click away.
test("shows why a damaged photo could not be read when asked", async ({ page }) => {
  await createTripAndImport(page);

  const dialog = summary(page);
  await expect(dialog.getByRole("button", { name: "View details" })).toHaveCount(1);
  await dialog.getByRole("button", { name: "View details" }).click();
  await expect(dialog.getByRole("button", { name: "Copy error" })).toBeVisible();
  // The error itself, as the browser raised it ("SomethingError: what went wrong"), is on screen.
  const details = dialog.getByText(/Couldn't read damaged\.jpg/).filter({ hasText: /\b\w*(Error|Exception)\b/ });
  await expect(details).toBeVisible();
  await expect(details).toContainText(/\b\w*(Error|Exception)\b:? \S/);
});

// "When something fails": saving that fails stops the import and shows the error; trip.json is
// written last, so the trip as saved is unchanged.
test("shows the error when saving the import fails, and keeps the trip as it was", async ({ page }) => {
  // Writing trip.json fails once the test says so, as a full disk would.
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && (window as unknown as { failSaving?: boolean }).failSaving === true) {
        return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      }
      return create.call(this, options);
    };
  });
  await createTrip(page);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));

  await page.getByRole("button", { name: "Add to this trip" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Import photos", { exact: true }).click();
  await (await chooser).setFiles(fixturePaths());

  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Couldn't save the imported photos", { timeout: 30_000 });
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await page.screenshot({ path: test.info().outputPath("save-error.png"), animations: "disabled" });
  await expect(summary(page)).toHaveCount(0);

  // After a reload (which writes normally again) the trip has none of the photos.
  await page.reload();
  await expect(page.getByRole("heading", { name: tripName })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to this trip" })).toBeVisible();
  await expect(page.locator("[data-log-id]")).toHaveCount(0);
});

test("fixtures that should fail really cannot be decoded by this browser", async ({ page }) => {
  await page.goto("/");
  const decodes = (file: string) =>
    page.evaluate(async (bytes) => {
      try {
        (await createImageBitmap(new Blob([new Uint8Array(bytes)]))).close();
        return true;
      } catch {
        return false;
      }
    }, [...fixtureBytes(file)]);

  expect(await decodes("unsupported.tiff")).toBe(false);
  expect(await decodes("unsupported.heic")).toBe(false);
  expect(await decodes("damaged.jpg")).toBe(false);
  expect(await decodes("gps-and-zone.jpg")).toBe(true);
});

// "After import", "Marks in the timeline"; timeline.md, "Reviewing imported logs".
test("marks estimated logs and logs on the to-do list, and only those", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(page.locator("[data-log-id]")).toHaveCount(imported.length);
  for (const f of imported) {
    const c = card(page, clock(f));
    await expect(c).toHaveCount(1);
    if (f.outcome === "estimated") await expect(c).toContainText("Estimated");
    else await expect(c).not.toContainText("Estimated");
    if ((f.todo ?? []).length > 0) await expect(c).toContainText("To do");
    else await expect(c).not.toContainText("To do");
  }
  await page.screenshot({ path: test.info().outputPath("marks.png"), animations: "disabled" });
  await card(page, clock(fixture("no-gps-moved.jpg"))).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("marks-todo.png"), animations: "disabled" });
});

// "After import": an import that places photos an earlier import left on the to-do list says so.
test("says how many photos from earlier imports it placed by estimate, and marks them", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, pathsOf("no-gps.jpg"));
  await expect(summary(page)).toContainText("1 not placed");
  await expect(summary(page)).not.toContainText("placed by estimate");
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(card(page, clock(fixture("no-gps.jpg")))).toContainText("To do");

  // Its neighbours, at one place 40 minutes apart.
  await importFiles(page, pathsOf("gps-and-zone.jpg", "gps-no-zone.jpg"));
  await expect(summary(page)).toHaveAccessibleName("2 photos imported");
  await expect(summary(page)).toContainText("1 earlier photo placed by estimate");
  await expect(summary(page)).not.toContainText("1 earlier photos");
  await summary(page).getByRole("button", { name: "Close" }).click();

  const earlier = card(page, clock(fixture("no-gps.jpg")));
  await expect(earlier).toContainText("Estimated");
  await expect(earlier).not.toContainText("To do");
  await expect(earlier).toContainText(unnamed(spots.A));
  await expect(page.getByRole("button", { name: /^To do · / })).toHaveCount(0);
});

// "Marks in the timeline": the current log's pin shows the estimate; the pin is a place that holds
// both kinds of log (spot A: no-gps.jpg estimated, gps-and-zone.jpg placed from its coordinates).
test("rings the current pin dashed while its log is estimated, solid while placed", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const currentPin = page.locator('button[aria-current="location"]');

  await card(page, clock(fixture("no-gps.jpg"))).click();
  await expect(currentPin).toHaveAccessibleName(unnamed(spots.A));
  await expect(currentPin).toHaveCSS("border-top-style", "dashed");
  // Opening a log narrows the map on a desktop; wait for the pins to move into it before the shot.
  await expect.poll(async () => {
    const [pin, map] = [await currentPin.boundingBox(), await page.locator(".map").boundingBox()];
    return !!pin && !!map && pin.x >= map.x && pin.x + pin.width <= map.x + map.width;
  }).toBe(true);
  await page.screenshot({ path: test.info().outputPath("estimated-pin.png"), animations: "disabled" });
  await page.keyboard.press("Escape");

  await card(page, clock(fixture("gps-and-zone.jpg"))).click();
  await expect(currentPin).toHaveAccessibleName(unnamed(spots.A));
  await expect(currentPin).toHaveCSS("border-top-style", "solid");
});

// "After import": a new place with no name shows its coordinates; an estimated log is at its neighbours' place.
test("shows the unnamed places photos were put at by their coordinates", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(card(page, clock(fixture("gps-and-zone.jpg")))).toContainText(unnamed(spots.A));
  await expect(card(page, clock(fixture("no-gps.jpg")))).toContainText(unnamed(spots.A));
  await expect(card(page, clock(fixture("large.jpg")))).toContainText(unnamed(spots.B));
});

test("lists what needs a look, grouped by reason, in time order, with the reason in words", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: `Open to-do list (${String(onList.length)})` }).click();

  const todo = todoList(page);
  await expect(todo).toBeVisible();
  // Fixtures on the list, by time: 15:00 no location, 20:00 stripped, 21:00 no metadata.
  const noPlace = group(todo, "No place · 3");
  await expect(noPlace).toHaveCount(3);
  await expect(noPlace.nth(0)).toContainText("15:00");
  await expect(noPlace.nth(0)).toContainText("No location");
  await expect(noPlace.nth(1)).toContainText("20:00");
  await expect(noPlace.nth(1)).toContainText("Location removed by the phone");
  await expect(noPlace.nth(2)).toContainText("21:00");
  await expect(noPlace.nth(2)).toContainText("No location");
  const timeWrong = group(todo, "Time may be wrong · 1");
  await expect(timeWrong).toHaveCount(1);
  await expect(timeWrong.nth(0)).toContainText("21:00");
  await expect(timeWrong.nth(0)).toContainText("No time in the photo, so the time the file was saved is used");
  for (const row of [...(await noPlace.all()), ...(await timeWrong.all())]) {
    await expect(row).toContainText("Day 1 · Thu 1 Oct");
    // The photo is shown large enough to recognise, not as a thumbnail badge.
    expect(await photoSize(row)).toBeGreaterThanOrEqual(64);
  }
  await page.screenshot({ path: test.info().outputPath("todo-list.png"), animations: "disabled" });

  // On a desktop the list sits beside the map.
  if (test.info().project.name === "desktop") {
    const listBox = await todo.boundingBox();
    const mapBox = await page.getByLabel("Map", { exact: true }).boundingBox();
    if (!listBox || !mapBox) throw new Error("to-do list or map is not on screen");
    expect(listBox.x + listBox.width).toBeLessThanOrEqual(mapBox.x + 1);
  }

  await todo.getByRole("button", { name: "Back to the trip" }).click();
  await expect(page.getByRole("heading", { name: "To do", exact: true })).toHaveCount(0);
});

test("opens the to-do list from the trip page at any time", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: `To do · ${String(onList.length)}` }).click();
  await expect(todoList(page)).toBeVisible();
  await expect(group(todoList(page), "No place · 3")).toHaveCount(3);
});

test("keeps the imported logs, places and marks after a reload", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  await page.reload();

  await expect(page.locator("[data-log-id]")).toHaveCount(imported.length);
  await expect(card(page, clock(fixture("no-gps.jpg")))).toContainText("Estimated");
  await expect(card(page, clock(fixture("no-gps.jpg")))).toContainText(unnamed(spots.A));
  await expect(card(page, clock(fixture("gps-zeroed.jpg")))).toContainText("To do");
  await expect(card(page, clock(fixture("gps-and-zone.jpg")))).toHaveCSS("background-image", /^url\("blob:/);
  await expect(page.getByRole("button", { name: `To do · ${String(onList.length)}` })).toBeVisible();
});

// "Duplicates": importing the same photos twice creates one log, not two.
test("adds nothing when the same photos are imported again, and says they were already there", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await importFiles(page, fixturePaths());

  const dialog = summary(page);
  await expect(dialog).toHaveAccessibleName("0 photos imported");
  await expect(dialog).toContainText(`${String(imported.length + count("duplicate"))} were already in this trip`);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("[data-log-id]")).toHaveCount(imported.length);
});

test("offers no to-do list when nothing needs a look", async ({ page }) => {
  await createTrip(page);
  const placed = fixturePaths().filter((p) => imported.some((f) => f.outcome === "placed" && p.endsWith(`/${f.file}`)));
  await importFiles(page, placed);

  await expect(summary(page)).not.toContainText("Open to-do list");
  await summary(page).getByRole("button", { name: "Close" }).click();
  await expect(page.locator("[data-log-id]")).toHaveCount(placed.length);
  await expect(page.getByRole("button", { name: /^To do · / })).toHaveCount(0);
});

/** The smaller side, in pixels, of the largest photo shown in `row`. */
function photoSize(row: Locator): Promise<number> {
  return row.evaluate((el) => {
    const shown = [el, ...el.querySelectorAll("*")].filter(
      (e) => (e instanceof HTMLImageElement && e.src.startsWith("blob:")) || getComputedStyle(e).backgroundImage.includes("blob:"),
    );
    return Math.max(0, ...shown.map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height)));
  });
}

// Counts read as English, and a trip of one day names that day once.
test("says 1 photo, not 1 photos, and a one-day trip's date once", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  await expect(page.locator(".trip-bar span")).toHaveText(/^Thu 1 Oct · \d+ logs$/);
  await expect(page.locator(".photo-count").first()).toHaveText("1 photo");
  await expect(page.getByText(/\b1 photos\b/)).toHaveCount(0);
});

// Guards the marks against another rule sharing their class name, as the to-do list's once did.
test("draws the To do mark as the same small badge as the Estimated one", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();

  const todo = page.getByText("To do", { exact: true }).first();
  const estimated = page.getByText("Estimated", { exact: true }).first();
  await expect(todo).toHaveCSS("padding", "3px 8px");
  const height = async (l: Locator) => (await l.boundingBox())?.height;
  expect(await height(todo)).toBe(await height(estimated));
});

// Nothing the trip page floats over the map or a card may hide what it covers.
test("keeps pins clear of the map's buttons and marks clear of card titles", async ({ page }) => {
  await createTripAndImport(page);
  await summary(page).getByRole("button", { name: "Close" }).click();
  const overlap = (a: { x: number; y: number; width: number; height: number } | null, b: typeof a) =>
    !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  const buttons = [page.getByRole("button", { name: /^To do · / }), page.getByRole("button", { name: "Add to this trip" })];
  for (const pin of await page.locator(".map .pin").all()) {
    for (const button of buttons) expect(overlap(await pin.boundingBox(), await button.boundingBox())).toBe(false);
  }

  // With a log open the desktop list is at its narrowest and the map refits: pins stay inside it and clear of its buttons.
  await card(page, clock(fixture("no-gps.jpg"))).click();
  const map = page.locator(".map");
  await expect.poll(async () => {
    const box = await map.boundingBox();
    for (const pin of await page.locator(".map .pin").all()) {
      const p = await pin.boundingBox();
      if (!box || !p || p.x < box.x || p.x + p.width > box.x + box.width) return false;
      for (const button of buttons) if (overlap(p, await button.boundingBox())) return false;
    }
    return true;
  }).toBe(true);
  for (const c of await page.locator("[data-log-id]").all()) {
    const mark = c.locator(".mark");
    if ((await mark.count()) === 0) continue;
    expect(overlap(await mark.first().boundingBox(), await c.locator(".card-title").boundingBox())).toBe(false);
  }
});
