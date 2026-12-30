import { expect, test, type Page } from "@playwright/test";
import { preview } from "./add-place-helpers";
import { logById } from "./card-helpers";
import { backToTrip, choice, chooser, openTodo, saved, savedLog, todoButton } from "./edit-helpers";
import { holdReads, installReadGate, releaseReads } from "./import-helpers";
import { dragBy } from "./pick-helpers";
import { kissa, type FindLog, findTrip, openFindTrip, noPoint, pinOf, findGroup, findRows, sheet, sheetButton, copied, leavingBox, checkButton, openSheet, toTrip, installSaveControl, reply, startCheck } from "./places-to-find-shared";
import { sheetButton as exportButton } from "./share-helpers";

// Places without a point: spec/features/map.md, "Places without a point" ("Adding a place without
// a point", "Finding points with an assistant"); spec/features/timeline.md, "Logs in the
// timeline", "Editing a log" (Place), "Reviewing imported logs", the phone's "+";
// spec/features/photo-import.md, "After import" (counts and marks), "Dealing with the to-do list"
// ("Places to find"); spec/concepts.md, "Invariants"; spec/trip-format.md, "trip.json" (`toFind`,
// a found point is `manual`). The rules with many cases (grouping, the list's text, reading an
// answer, applying it) are in src/domain/places-to-find.test.ts; the file format in
// src/storage/trip-file.test.ts.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - "Add a place"'s field step offers a button "Add without a point" when the field holds a name
//   and nothing to pick was found. It opens a step in the same dialog with the fields "Name",
//   "Area" (placeholder "Town or district, so it can be found"), "Date" and "Time", the zone beside
//   them, and the buttons "Add" (or "Add anyway"), "Back" and "Cancel";
// - a log with a place to find shows its name where a place's name would be, with "No point on
//   the map", on its card, in its sheet (a dialog named by that name on a phone) and on its edit
//   form's place button;
// - the to-do list has a group whose heading is "Places to find · N" and whose rows are list
//   items, each with a button "Give it a place"; the group has a button "Find points with an
//   assistant";
// - that button opens a dialog named "Find points with an assistant". It holds the box
//   "Everything that leaves the app" (a read-only text box, or a region or group, named by that
//   title), and the buttons "Copy list and instructions", "I already have an answer or a file" and
//   "Close". Adding the answer is a text box whose name holds "answer" (or "reply"), read as it is
//   filled, and a button "Choose a file…" that opens the device's file picker; then "Check N
//   points". The check shows "1 of N", "Found: <name>", "Source: <source>", "Assistant sure" or
//   "Assistant unsure", "<distance> from <place>", and the buttons "Accept" and "Skip"; the map
//   shows the preview marker of "Add a place" (an image named "Place being added").
//
// The device's clock is in Los Angeles, the trip in Kyoto, its home zone Taipei: a time read in the
// wrong one of the three shows another hour or day. The clock stands still at 12:00 on 21 October
// 2026 in Taipei (13:00 in Kyoto), within the trip, and timers still run.
test.use({ timezoneId: "America/Los_Angeles" });

/** Makes the browser fail to read a chosen file named `name`, as a file on a removed card would. */
async function installUnreadableFile(page: Page, name: string): Promise<void> {
  await page.addInitScript((unreadableName) => {
    const unreadable = (b: unknown) => b instanceof File && b.name === unreadableName;
    const failure = () => new DOMException("The file could not be read (test)", "NotReadableError");
    const blob = Blob.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const method of ["text", "arrayBuffer", "bytes"]) {
      const original = blob[method];
      if (typeof original !== "function") continue;
      blob[method] = function (this: Blob, ...args: unknown[]) {
        return unreadable(this) ? Promise.reject(failure()) : original.apply(this, args);
      };
    }
    const reader = FileReader.prototype as unknown as Record<string, (...args: unknown[]) => void>;
    for (const method of ["readAsText", "readAsArrayBuffer", "readAsDataURL", "readAsBinaryString"]) {
      const original = reader[method];
      if (typeof original !== "function") continue;
      reader[method] = function (this: FileReader, ...args: unknown[]) {
        if (!unreadable(args[0])) {
          original.apply(this, args);
          return;
        }
        setTimeout(() => this.dispatchEvent(new ProgressEvent("error")));
      };
    }
  }, name);
}

// "Where the browser cannot copy, or copying fails, it says to select the text in the box and copy it."
test("says to select the text in the box when copying fails", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
  });
  await openFindTrip(page);
  await openSheet(page);
  await sheetButton(page, "Copy list and instructions").click();
  await expect(sheet(page)).toContainText(/select the text/i);
  await expect(sheet(page)).not.toContainText(copied);
  await expect(leavingBox(page)).toBeVisible();
});

test("says to select the text in the box where the browser has no clipboard", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => undefined });
  });
  await openFindTrip(page);
  await openSheet(page);
  const copy = sheetButton(page, "Copy list and instructions");
  if ((await copy.isVisible()) && (await copy.isEnabled())) await copy.click();
  await expect(sheet(page)).toContainText(/select the text/i);
  await expect(sheet(page)).not.toContainText(copied);
  await expect(leavingBox(page)).toBeVisible();
});

// "Closing the sheet during the check applies nothing."
test("closing the sheet during the check applies nothing, even a point already accepted", async ({ page }) => {
  await openFindTrip(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await sheetButton(page, "Close").click();
  await toTrip(page);

  await expect(preview(page)).toHaveCount(0);
  await expect(pinOf(page, "Kissa Master")).toHaveCount(0);
  await expect(logById(page, "kissa")).toContainText(noPoint);
  await page.waitForTimeout(500);
  const trip = await saved(page);
  expect(trip.places).toEqual(findTrip.places);
  expect(trip.logs).toEqual(findTrip.logs);
  await expect(todoButton(page)).toHaveText("To do · 4");
});

// "... a save that fails says so and leaves the trip as it was saved."
test("a save of the accepted points that fails says so and leaves the trip as it was saved", async ({ page }) => {
  await installSaveControl(page);
  await openFindTrip(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await sheetButton(page, "Accept").click();

  const notice = page.getByRole("alert").filter({ hasText: /couldn.t/i });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  await page.reload();
  await expect(logById(page, "kissa")).toContainText(noPoint);
  await expect(pinOf(page, "Kissa Master")).toHaveCount(0);
  const trip = await saved(page);
  expect(trip.places).toEqual(findTrip.places);
  expect(trip.logs).toEqual(findTrip.logs);
});

// "Checking waits while the trip has work running": here an export, started from the trip menu
// while the check is open, its reading of the trip's files held.
test("checking waits while the trip has work running", async ({ page }) => {
  await installReadGate(page);
  await openFindTrip(page);
  await startCheck(page, reply, 2);
  await expect(sheetButton(page, "Accept")).toBeEnabled();

  await page.getByRole("button", { name: "Trip menu" }).click();
  // The trip menu opens over the sheet, so its items can be chosen (spec/features/trips.md, "Menus").
  await page.getByText("Export trip", { exact: true }).click({ timeout: 5000 });
  await holdReads(page);
  await exportButton(page, "Export").click();
  await expect(sheetButton(page, "Accept")).toBeDisabled();
  await expect(sheetButton(page, "Skip")).toBeDisabled();
  await releaseReads(page);
  // Building the file is the work; a sheet with its file ready holds none.
  await expect(exportButton(page, "Save")).toBeVisible({ timeout: 30_000 });
  await expect(sheetButton(page, "Accept")).toBeEnabled();
  await expect(sheetButton(page, "Skip")).toBeEnabled();
});

// "Google Takeout's saved places are a GeoJSON feature collection ... its title is
// properties.Title or properties.location.name ... A point at 0, 0 is none ... Its source reads
// 'Google Maps saved places', and it carries no sure or unsure tag." The pin can be dragged to put
// the point exactly.
test("reads Google Takeout's saved places from a file, matched by title, and keeps a point moved by hand", async ({ page }) => {
  const feature = (lng: number, lat: number, properties: Record<string, unknown>) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] }, properties });
  const takeout = {
    type: "FeatureCollection",
    features: [
      feature(135.6712, 35.0189, { Title: "Tofu stall", "Google Maps URL": "http://maps.google.com/?cid=1" }),
      feature(135.6721, 35.0201, { date: "2026-11-01T00:00:00Z", google_maps_url: "http://maps.google.com/?cid=2", location: { name: "bamboo shop", address: "Sagano, Kyoto" } }),
      feature(0, 0, { location: { name: "Kissa Master" } }),
      feature(139.7, 35.6, { Title: "Somewhere else" }),
    ],
  };
  await installUnreadableFile(page, "Unreadable.json");
  await openFindTrip(page);
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();
  // "A file that cannot be read says 'That file couldn't be read.'"
  const first = page.waitForEvent("filechooser");
  await sheet(page).getByRole("button", { name: /^Choose a file(…|\.\.\.)$/ }).click();
  await (await first).setFiles({ name: "Unreadable.json", mimeType: "application/json", buffer: Buffer.from("[]") });
  await expect(sheet(page)).toContainText("That file couldn't be read.");

  const picker = page.waitForEvent("filechooser");
  await sheet(page).getByRole("button", { name: /^Choose a file(…|\.\.\.)$/ }).click();
  const chosen = await picker;
  expect(await chosen.element().getAttribute("accept")).toMatch(/\.geojson/);
  await chosen.setFiles({ name: "Saved Places.geojson", mimeType: "application/geo+json", buffer: Buffer.from(JSON.stringify(takeout)) });
  await checkButton(page, 2).click();

  await expect(sheet(page)).toContainText("1 of 2");
  await expect(sheet(page)).toContainText(/Source:\s*Google Maps saved places/);
  await expect(sheet(page)).not.toContainText(/Assistant (sure|unsure)/);
  const firstIsStall = /Found:\s*Tofu stall/.test((await sheet(page).textContent()) ?? "");
  await expect(sheet(page)).toContainText(firstIsStall ? /Found:\s*Tofu stall/ : /Found:\s*bamboo shop/);
  // Moved by hand east of where the file put it.
  await expect(preview(page)).toBeVisible();
  await dragBy(page, preview(page), 50, 0);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await expect(sheet(page)).not.toContainText(/Assistant (sure|unsure)/);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText(/\b2\b[^.\n]*added/i);
  await expect(sheet(page)).toContainText(/\b1\b[^.\n]*still to find/i);
  await sheetButton(page, "Close").click();
  await toTrip(page);

  await expect(pinOf(page, "Tofu stall")).toBeVisible();
  await expect(pinOf(page, "Bamboo shop")).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.length).toBe(findTrip.places.length + 2);
  const places = (await saved(page)).places;
  const stall = places.find((p) => p.name === "Tofu stall");
  const shop = places.find((p) => p.name === "Bamboo shop");
  expect(stall).toMatchObject({ source: "manual" });
  expect(shop).toMatchObject({ source: "manual" });
  const [moved, kept, file] = firstIsStall ? [stall, shop, { lng: 135.6712 }] : [shop, stall, { lng: 135.6721 }];
  expect(moved?.lng).toBeGreaterThan(file.lng);
  expect(kept).toMatchObject({ lat: expect.closeTo(firstIsStall ? 35.0201 : 35.0189, 5), lng: expect.closeTo(firstIsStall ? 135.6721 : 135.6712, 5) });
  expect(((await savedLog(page, "kissa")) as FindLog | undefined)?.toFind).toEqual(kissa);
});

// ---- Giving a place by hand

test("'Give it a place' on a row places every log of the row and takes the row off the list", async ({ page }) => {
  await openFindTrip(page);
  await openTodo(page);
  await findRows(page).filter({ hasText: "Kissa Master" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(chooser(page)).toBeVisible();
  await choice(page, "Tenryu-ji").click();

  await expect(page.getByRole("heading", { name: "Places to find · 2", exact: true })).toBeVisible();
  await expect(findGroup(page)).not.toContainText("Kissa Master");
  await expect.poll(async () => (await savedLog(page, "kissa"))?.placeId).toBe("temple");
  for (const id of ["kissa", "kissa-again"]) {
    const log = (await savedLog(page, id)) as FindLog | undefined;
    expect(log).toMatchObject({ placeId: "temple", placeSetByUser: true });
    expect(log).not.toHaveProperty("toFind");
  }
  await backToTrip(page);
  await expect(logById(page, "kissa")).toContainText("Tenryu-ji");
  await expect(logById(page, "kissa")).not.toContainText(noPoint);
  await expect(todoButton(page)).toHaveText("To do · 2");
});
