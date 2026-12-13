import { expect, test, type Locator, type Page } from "@playwright/test";
import { addButton, answerSearches, failSearches, openAddPlace, panel, pasteIntoField, placeField, preview } from "./add-place-helpers";
import { logById, storeTrip } from "./card-helpers";
import { backToTrip, choice, chooser, editButton, onPhone, openEdit, openTodo, placeButton, save, saved, savedLog, shot, todoButton, todoHeading, type EditLog } from "./edit-helpers";
import { addControl, expectAddingWaits } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { dragBy } from "./pick-helpers";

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

const now = new Date("2026-10-21T04:00:00Z");

// ---- The trip: a day in Arashiyama with three places to find, one visited twice.

const station = { id: "station", lat: 35.0172, lng: 135.6777, name: "Arashiyama Station", source: "manual" };
const temple = { id: "temple", lat: 35.0158, lng: 135.6737, name: "Tenryu-ji", source: "manual" };
const kissa = { name: "Kissa Master", area: "Arashiyama" };

type FindLog = EditLog & { toFind?: { name: string; area?: string } };
const time = (instant: string, zone: string, zoneSource: string) => ({ instant, zone, zoneSource });
const findLog = (id: string, t: ReturnType<typeof time>, fields: Partial<FindLog> = {}): FindLog => ({ id, time: t, createdAt: "2026-10-19T00:00:00Z", ...fields });

/**
 * Kyoto finds, home zone Taipei:
 * - Day 1, Tue 20 Oct: Arashiyama Station 10:00 (+09:00); "Kissa Master" in Arashiyama, typed at
 *   12:00 in Taipei; Tenryu-ji 14:00 (+09:00);
 * - Day 2, Wed 21 Oct: "Tofu stall" with no area, typed at 10:00 in Taipei; " kissa master" in
 *   "ARASHIYAMA " at 15:00 (+09:00), holding one photo: the same row as the first;
 * - Day 3, Thu 22 Oct: "Bamboo shop" in Sagano, typed at 11:00 in Taipei.
 * Three rows to find; the to-do count is 4, one per log, the visit with a photo counting its photo.
 */
const findTrip = {
  schemaVersion: 1,
  trip: { id: "kyoto-finds", name: "Kyoto finds", homeZone: "Asia/Taipei" },
  places: [station, temple],
  logs: [
    findLog("station", time("2026-10-20T01:00:00Z", "+09:00", "metadata"), { placeId: "station" }),
    findLog("kissa", time("2026-10-20T04:00:00Z", "Asia/Taipei", "trip"), { toFind: kissa }),
    findLog("temple", time("2026-10-20T05:00:00Z", "+09:00", "metadata"), { placeId: "temple" }),
    findLog("stall", time("2026-10-21T02:00:00Z", "Asia/Taipei", "trip"), { toFind: { name: "Tofu stall" } }),
    findLog("kissa-again", time("2026-10-21T06:00:00Z", "+09:00", "metadata"), { toFind: { name: " kissa master", area: "ARASHIYAMA " } }),
    findLog("shop", time("2026-10-22T03:00:00Z", "Asia/Taipei", "trip"), { toFind: { name: "Bamboo shop", area: "Sagano" } }),
  ],
  photos: [
    { id: "p1", logId: "kissa-again", contentHash: "c0ffee".padEnd(64, "0"), time: time("2026-10-21T06:00:00Z", "+09:00", "metadata"), timeSource: "metadata", coords: { kind: "absent" } },
  ],
};

async function openFindTrip(page: Page): Promise<void> {
  await page.clock.setFixedTime(now);
  await storeTrip(page, findTrip, { p1: "no-gps.jpg" });
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

// ---- What the screens offer

const noPoint = "No point on the map";
const addWithoutPoint = (page: Page) => panel(page).getByRole("button", { name: "Add without a point", exact: true });
const cardWith = (page: Page, name: string) => page.locator("[data-log-id]").filter({ hasText: name });
/** A place's pin, by the start of its name ("Kissa Master, 2 visits"). */
const pinOf = (page: Page, name: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });

const findGroup = (page: Page) => page.getByRole("heading", { name: /^Places to find · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
const findRows = (page: Page) => findGroup(page).getByRole("listitem");
const findButton = (page: Page) => page.getByRole("button", { name: "Find points with an assistant", exact: true });
const intro = "These places have a name but no point on the map, so they are not on it yet.";

const sheet = (page: Page) => page.getByRole("dialog", { name: "Find points with an assistant", exact: true });
const sheetButton = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true });
const leavesTitle = "Everything that leaves the app";
const privacyLine =
  "Whoever runs the assistant you paste this into (Anthropic, OpenAI or Google) sees exactly this and nothing else from the trip: no photos, no coordinates, not the trip's name.";
const copied = "Copied. Paste it into your assistant, then come back with its answer.";
const noList = "No list of points found in this answer.";
/** The box of everything that leaves the app. */
const leavingBox = (page: Page): Locator => {
  const s = sheet(page);
  return s.getByRole("textbox", { name: leavesTitle }).or(s.getByRole("region", { name: leavesTitle })).or(s.getByRole("group", { name: leavesTitle }));
};
const boxText = (page: Page) => leavingBox(page).evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : (el as HTMLElement).innerText));
const answerBox = (page: Page) => sheet(page).getByRole("textbox", { name: /answer|reply/i });
const checkButton = (page: Page, n: number) => sheetButton(page, `Check ${String(n)} points`);

async function openSheet(page: Page): Promise<void> {
  await openTodo(page);
  await findButton(page).click();
  await expect(sheet(page)).toBeVisible();
}

/** Back on the trip page, wherever closing the sheet led. */
async function toTrip(page: Page): Promise<void> {
  await expect(sheet(page)).toHaveCount(0);
  if (await todoHeading(page).isVisible()) await backToTrip(page);
}

/** Whether a control is not offered: absent, hidden or disabled. */
async function expectNotOffered(control: Locator, what: string): Promise<void> {
  await expect
    .poll(async () => {
      for (const el of await control.all()) if ((await el.isVisible()) && (await el.isEnabled())) return false;
      return true;
    }, { message: `${what} is not offered` })
    .toBe(true);
}

// ---- Adding a place without a point

test("adds a place a search does not find without a point: a card with no pin, on the to-do list", async ({ page }) => {
  await openFindTrip(page);
  // The card of a place to find shows its name and "No point on the map", with no "to do" mark.
  await expect(logById(page, "kissa")).toContainText("Kissa Master");
  await expect(logById(page, "kissa")).toContainText(noPoint);
  await expect(logById(page, "kissa")).not.toContainText("To do");
  await expect(pinOf(page, "Kissa Master")).toHaveCount(0);
  await expect(todoButton(page)).toHaveText("To do · 4");

  await openAddPlace(page);
  await answerSearches(page, []);
  await placeField(page).fill("Ramen Kagetsu");
  await expect(panel(page)).toContainText(/nothing found/i);
  await addWithoutPoint(page).click();

  // Like the confirm step, with no point: the name typed, an area, the date and time read in the
  // trip's home zone (Taipei), shown beside them, and nothing on the map.
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("Ramen Kagetsu");
  const area = panel(page).getByLabel("Area", { exact: true });
  await expect(area).toHaveValue("");
  await expect(area).toHaveAttribute("placeholder", "Town or district, so it can be found");
  await expect(panel(page).getByLabel("Date", { exact: true })).toHaveValue("2026-10-21");
  await expect(panel(page).getByLabel("Time", { exact: true })).toHaveValue("12:00");
  await expect(panel(page)).toContainText(/Taipei|GMT\+8|UTC\+8/);
  await expect(panel(page)).not.toContainText(/Los.Angeles|PDT|GMT-7/);
  await expect(preview(page)).toHaveCount(0);
  // "... say 'Add anyway' in the same cases" as the confirm step.
  await panel(page).getByLabel("Date", { exact: true }).fill("2026-10-25");
  await expect(panel(page).getByRole("button", { name: "Add anyway", exact: true })).toBeVisible();
  await panel(page).getByLabel("Date", { exact: true }).fill("2026-10-21");
  await expect(addButton(page)).toBeVisible();
  // The name is required.
  await panel(page).getByLabel("Name", { exact: true }).fill("");
  await expect(addButton(page)).toBeDisabled();
  await panel(page).getByLabel("Name", { exact: true }).fill("Ramen Kagetsu");
  await area.fill("Arashiyama");
  await shot(page, "places-to-find-add-step.png");
  await addButton(page).click();

  await expect(panel(page)).toHaveCount(0);
  const card = cardWith(page, "Ramen Kagetsu");
  await expect(card).toContainText(noPoint);
  await expect(card).toContainText("12:00");
  await expect(card).not.toContainText("To do");
  await expect(pinOf(page, "Ramen Kagetsu")).toHaveCount(0);
  // Each log counts as one when it has no photos.
  await expect(todoButton(page)).toHaveText("To do · 5");

  await expect.poll(async () => (await saved(page)).logs.length).toBe(findTrip.logs.length + 1);
  const trip = await saved(page);
  const added = (trip.logs as FindLog[]).find((l) => l.toFind?.name === "Ramen Kagetsu");
  // A hand-written log with a place to find and no place, mark or photos.
  expect(added).toMatchObject({ toFind: { name: "Ramen Kagetsu", area: "Arashiyama" }, time: { instant: "2026-10-21T04:00:00Z", zone: "Asia/Taipei" } });
  expect(added).not.toHaveProperty("placeId");
  expect(added).not.toHaveProperty("todo");
  expect(trip.places).toEqual(findTrip.places);
  expect(trip.photos.filter((p) => p.logId === added?.id)).toEqual([]);

  // On the to-do list: a row per place to find, the two visits to the kissa as one, in the order of
  // their first logs, each with its day, time, name, area and "No point on the map".
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Places to find · 4", exact: true })).toBeVisible();
  await expect(findGroup(page)).toContainText(intro);
  await expect(findButton(page)).toBeVisible();
  await expect(findRows(page)).toHaveCount(4);
  const names = ["Kissa Master", "Tofu stall", "Ramen Kagetsu", "Bamboo shop"];
  for (const [i, name] of names.entries()) await expect(findRows(page).nth(i)).toContainText(name);
  const first = findRows(page).nth(0);
  for (const text of ["Arashiyama", noPoint, "Day 1", "12:00"]) await expect(first).toContainText(text);
  await expect(findRows(page).nth(1)).toContainText("Day 2");
  await expect(findRows(page).nth(1)).toContainText("10:00");
  for (const row of await findRows(page).all()) await expect(row.getByRole("button", { name: "Give it a place", exact: true })).toBeVisible();
  await shot(page, "places-to-find-todo.png");

  await page.reload();
  await expect(cardWith(page, "Ramen Kagetsu")).toContainText(noPoint);
});

// "... whenever the field holds a name and nothing to pick was found: a search that finds nothing,
// a search that failed, offline ... A short link alone ... hold[s] no name, so it is not offered."
test("offers adding without a point after a failed search and offline, not for a short link alone", async ({ page, context }) => {
  await openFindTrip(page);
  await openAddPlace(page);
  await expect(addWithoutPoint(page)).toHaveCount(0);

  await failSearches(page, "Photon answered 503 (test)");
  await placeField(page).fill("Tofu stall");
  await expect(page.getByRole("alert")).toContainText("Couldn't search");
  await expect(addWithoutPoint(page)).toBeVisible();
  // Back returns to the field with what was typed still in it.
  await addWithoutPoint(page).click();
  await expect(panel(page).getByLabel("Area", { exact: true })).toBeVisible();
  await panel(page).getByRole("button", { name: "Back", exact: true }).click();
  await expect(placeField(page)).toHaveValue("Tofu stall");

  await pasteIntoField(page, "https://maps.app.goo.gl/C8V9dHyUJfCiH6eG7");
  await expect(panel(page).getByRole("alert")).toContainText(/can.t be read here/i);
  await expect(addWithoutPoint(page)).toHaveCount(0);

  await context.setOffline(true);
  await placeField(page).fill("Kissa Master");
  await expect(panel(page)).toContainText(/network/i);
  await expect(addWithoutPoint(page)).toBeVisible();
  await addWithoutPoint(page).click();
  await addButton(page).click();
  await expect(cardWith(page, "Kissa Master")).toHaveCount(3);
  await expect.poll(async () => (await saved(page)).logs.length).toBe(findTrip.logs.length + 1);
});

// ---- The sheet

test("the sheet shows everything that leaves the app, copies it, and the trip waits while it is open", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openFindTrip(page);
  await openSheet(page);
  // The list closes for the sheet, at both sizes.
  await expect(todoHeading(page)).toBeHidden();

  await expect(sheet(page)).toContainText(/Claude/);
  await expect(sheet(page)).toContainText(/ChatGPT/);
  await expect(sheet(page)).toContainText(/Gemini/);
  await expect(sheet(page)).toContainText(/checked on the map/i);
  for (const line of ["Kissa Master · Arashiyama", "Tofu stall", "Bamboo shop · Sagano"]) await expect(sheet(page)).toContainText(line);
  await expect(sheet(page)).toContainText(leavesTitle);
  await expect(sheet(page)).toContainText(privacyLine);
  for (const name of ["Copy list and instructions", "I already have an answer or a file", "Close"]) await expect(sheetButton(page, name)).toBeVisible();

  const text = await boxText(page);
  expect(text).toMatch(/^kissa \| Kissa Master \| Arashiyama \| 2026-10-20$/m);
  expect(text).toMatch(/^stall \| Tofu stall \|\s*\| 2026-10-21$/m);
  expect(text).toMatch(/^shop \| Bamboo shop \| Sagano \| 2026-10-22$/m);
  // Nothing else from the trip: not its name, nor its places, coordinates or photos.
  for (const kept of ["Kyoto finds", "Arashiyama Station", "Tenryu-ji", String(station.lat), "kissa-again", "c0ffee"]) expect(text).not.toContain(kept);
  // "... the box's text can always be selected."
  expect(await leavingBox(page).evaluate((el) => getComputedStyle(el).userSelect)).not.toBe("none");
  await shot(page, "places-to-find-sheet.png");

  // While it is open: no add menu or "+", no to-do list, no Edit.
  await expectAddingWaits(page);
  await expectNotOffered(page.getByRole("button", { name: /^To do · / }), "the to-do list");
  if (!onPhone()) await expectNotOffered(editButton(logById(page, "station")), "Edit");

  await sheetButton(page, "Copy list and instructions").click();
  await expect(sheet(page)).toContainText(copied);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain(clipboard.trim());
  expect(clipboard).toMatch(/^kissa \| Kissa Master \| Arashiyama \| 2026-10-20$/m);
  expect(clipboard).not.toContain("Kyoto finds");
  // Copying leads on to adding the answer.
  await expect(answerBox(page)).toBeVisible();

  await sheetButton(page, "Close").click();
  await toTrip(page);
  await expect(addControl(page)).toBeEnabled();
});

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

// ---- The answer, the check, and what it adds

const reply = `Here is what I found.

\`\`\`json
[
  {"id": "kissa", "name": "喫茶マスター", "lat": 35.015, "lng": 135.678, "found": true, "source": "https://tabelog.example/kissa", "sure": true},
  {"id": "stall", "name": null, "lat": null, "lng": null, "found": false, "source": null, "sure": false},
  {"id": "ramen-9", "name": "Ramen Kagetsu", "lat": 35.01, "lng": 135.68, "found": true, "source": "https://example.com/ramen", "sure": true},
  {"id": "shop", "lat": 35.02, "lng": 135.67, "found": true, "source": "https://maps.example/bamboo", "sure": false}
]
\`\`\`

The bamboo shop's point is my best guess.`;

async function startCheck(page: Page, answer: string, points: number): Promise<void> {
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();
  await answerBox(page).fill(answer);
  await checkButton(page, points).click();
  await expect(sheet(page)).toContainText(`1 of ${String(points)}`);
}

test("reads an answer wrapped in prose, checks each point on the map, and adds only the accepted ones", async ({ page }) => {
  await openFindTrip(page);
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();

  await answerBox(page).fill("Sorry, I can't browse the web right now.");
  await expect(sheet(page)).toContainText(noList);
  await expect(sheet(page).getByRole("button", { name: /^Check \d+ points?$/ })).toHaveCount(0);

  // Two points found, one place not found, one answer for no place still to find.
  await answerBox(page).fill(reply);
  await expect(sheet(page)).not.toContainText(noList);
  await expect(sheet(page)).toContainText(/\b2\b[^.\n]*found/i);
  await expect(sheet(page)).toContainText(/\b1\b[^.,;\n]*not found/i);
  await expect(sheet(page)).toContainText(/\b1\b[^.,;\n]*match/i);
  await shot(page, "places-to-find-answer.png");
  await checkButton(page, 2).click();

  // The first point: the place, what the answer found, its source, sure, and the nearest place.
  await expect(sheet(page)).toContainText("1 of 2");
  await expect(sheet(page)).toContainText("Kissa Master");
  await expect(sheet(page)).toContainText("Arashiyama");
  await expect(sheet(page)).toContainText(/Found:\s*喫茶マスター/);
  await expect(sheet(page)).toContainText(/Source:\s*https:\/\/tabelog\.example\/kissa/);
  await expect(sheet(page)).toContainText("Assistant sure");
  await expect(sheet(page)).toContainText(/\d[\d,.]* (m|km) from Arashiyama Station/);
  await expect(preview(page)).toBeVisible();
  await expectAddingWaits(page);
  await shot(page, "places-to-find-check.png");
  await sheetButton(page, "Accept").click();

  // The second: no name given, unsure, nearest to the temple.
  await expect(sheet(page)).toContainText("2 of 2");
  await expect(sheet(page)).toContainText("Bamboo shop");
  await expect(sheet(page)).toContainText(/Found:\s*no name given/);
  await expect(sheet(page)).toContainText("Assistant unsure");
  await expect(sheet(page)).toContainText(/(m|km) from Tenryu-ji/);
  await sheetButton(page, "Skip").click();

  // One place added; the skipped one and the one not found are still to find.
  await expect(sheet(page)).toContainText(/\b1\b[^.\n]*added/i);
  await expect(sheet(page)).toContainText(/\b2\b[^.\n]*still to find/i);
  await shot(page, "places-to-find-done.png");
  await sheetButton(page, "Close").click();
  await toTrip(page);

  // The row's two visits are at the new place, on the map; the first keeps 12:00 as typed, now in Kyoto.
  await expect(pinOf(page, "Kissa Master")).toBeVisible();
  await expect(logById(page, "kissa")).not.toContainText(noPoint);
  await expect(logById(page, "kissa")).toContainText("12:00");
  await expect(logById(page, "kissa-again")).toContainText("Kissa Master");
  await expect(logById(page, "shop")).toContainText(noPoint);
  await expect(logById(page, "stall")).toContainText(noPoint);
  await expect(todoButton(page)).toHaveText("To do · 2");
  await shot(page, "places-to-find-trip-after.png");

  await expect.poll(async () => (await saved(page)).places.length).toBe(findTrip.places.length + 1);
  const trip = await saved(page);
  const place = trip.places.find((p) => p.name === "Kissa Master");
  // A new hand-placed place with the row's name and no area.
  expect(place).toEqual({ id: expect.any(String), lat: expect.closeTo(35.015, 5), lng: expect.closeTo(135.678, 5), name: "Kissa Master", source: "manual" });
  for (const id of ["kissa", "kissa-again"]) {
    const log = (await savedLog(page, id)) as FindLog | undefined;
    expect(log).toMatchObject({ placeId: place?.id, placeSetByUser: true });
    expect(log).not.toHaveProperty("toFind");
  }
  // A time typed in the trip's home zone keeps its clock, read in the zone at the new point; a
  // photo's time is kept as it was.
  expect((await savedLog(page, "kissa"))?.time).toEqual({ instant: "2026-10-20T03:00:00Z", zone: "Asia/Tokyo", zoneSource: "coordinates" });
  expect((await savedLog(page, "kissa-again"))?.time).toEqual(findTrip.logs.find((l) => l.id === "kissa-again")?.time);
  for (const id of ["stall", "shop"]) expect(((await savedLog(page, id)) as FindLog | undefined)?.toFind).toBeDefined();

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Places to find · 2", exact: true })).toBeVisible();
  await expect(findRows(page).nth(0)).toContainText("Tofu stall");
  await expect(findRows(page).nth(1)).toContainText("Bamboo shop");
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
  await openFindTrip(page);
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();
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

test("the edit form shows the place to find, and giving the log a place there takes it off the list", async ({ page }) => {
  await openFindTrip(page);
  const form = await openEdit(page, "stall", "Tofu stall");
  await expect(placeButton(form)).toContainText("Tofu stall");
  await expect(placeButton(form)).toContainText(noPoint);
  await placeButton(form).click();
  await choice(page, "Arashiyama Station").click();
  await save(form);

  await expect(logById(page, "stall")).toContainText("Arashiyama Station");
  await expect(logById(page, "stall")).not.toContainText(noPoint);
  await expect.poll(async () => (await savedLog(page, "stall"))?.placeId).toBe("station");
  expect(await savedLog(page, "stall")).not.toHaveProperty("toFind");
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Places to find · 2", exact: true })).toBeVisible();
  await expect(findGroup(page)).not.toContainText("Tofu stall");
});

// ---- The demo

// "In the read-only view and the demo, the group shows for reading, without its button."
test("the demo shows its places to find for reading, with nothing to do about them", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await expect(page.locator("[data-log-id]").filter({ hasText: noPoint }).first()).toBeVisible();
  await openTodo(page);
  await expect(page.getByRole("heading", { name: /^Places to find · \d+$/ })).toBeVisible();
  await expect(findRows(page).first()).toContainText(noPoint);
  await expect(findButton(page)).toHaveCount(0);
  await expect(findGroup(page).getByRole("button", { name: "Give it a place", exact: true })).toHaveCount(0);
});
