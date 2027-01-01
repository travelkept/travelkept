import { expect, test, type Page } from "@playwright/test";
import { answerSearches, searchCalls, type FakeResult } from "./add-place-helpers";
import { backToTrip, chooser, editTrip, noPlace, openEditTrip, openTodo, pickPoint, saved, savedLog, shot } from "./edit-helpers";
import { findGroup, findRows, openFindTrip, type FindLog } from "./places-to-find-shared";
import { card, rows } from "./todo-actions-shared";

// The to-do list's "Give it a place" with the search field: spec/features/photo-import.md,
// "Dealing with the to-do list", "No place" ("Choose a place": the search field of the edit form's
// Move at its top ... a suggestion ... saves at once like the rest"), and timeline.md, "Editing a
// log", "Searching for the place to move to", whose rules it follows. The trip is edit-helpers.ts's
// editTrip, in Taipei, with two rows with no place (15:00 – 15:04, the burst log, and 15:20); the
// search is the fake the e2e mode selects (add-place-helpers.ts).
test.use({ timezoneId: "Asia/Taipei" });

const field = (page: Page) => chooser(page).getByLabel("Name, link or coordinates");
const suggestion = (page: Page, text: string | RegExp) => chooser(page).getByRole("option").filter({ hasText: text });
const burstRow = (page: Page) => rows(noPlace(page)).filter({ hasText: "15:00 – 15:04" });

/** Longshan Temple, a few kilometres from every place of the trip. */
const longshan: FakeResult = { id: "osm:W3000003", name: "Longshan Temple", line: "廣州街, 萬華區, 臺北市, 臺灣", lat: 25.0372, lng: 121.53 };

async function openGiveItAPlace(page: Page): Promise<void> {
  await openEditTrip(page);
  await openTodo(page);
  await burstRow(page).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(chooser(page)).toBeVisible();
}

test("'Give it a place' opens 'Choose a place' with the search field above the map and the places, sending nothing until typing", async ({ page }) => {
  await openGiveItAPlace(page);
  await expect(field(page)).toBeVisible();
  await expect(field(page)).not.toBeFocused();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  const fieldBox = await field(page).boundingBox();
  const pickBox = await pickPoint(page).boundingBox();
  if (!fieldBox || !pickBox) throw new Error("the field and 'Pick a point on the map' are on screen");
  expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(pickBox.y);

  await answerSearches(page, [longshan]);
  await page.waitForTimeout(1000);
  expect(await searchCalls(page), "nothing is sent until the user types").toEqual([]);
  await field(page).fill("Longshan");
  await expect(suggestion(page, longshan.line)).toBeVisible();
  const calls = await searchCalls(page);
  expect(calls).toHaveLength(1);
  // Biased around the row's first log's day: the trip's places, all near 25.03–25.1, 121.5–121.6.
  const bias = calls[0]?.options.bias;
  if (!bias) throw new Error("the search was not biased");
  expect(bias.lat).toBeGreaterThan(25);
  expect(bias.lat).toBeLessThan(25.11);
  await shot(page, "todo-place-search.png");
});

test("a search result saves at once: the log is at a new place with the result's name, off the list", async ({ page }) => {
  await openGiveItAPlace(page);
  await answerSearches(page, [longshan]);
  await field(page).fill("Longshan");
  await suggestion(page, longshan.line).click();

  await expect(chooser(page)).toHaveCount(0);
  await expect(rows(noPlace(page))).toHaveCount(1);
  await expect(rows(noPlace(page)).first()).toContainText("15:20");
  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const trip = await saved(page);
  const place = trip.places.find((p) => p.name === "Longshan Temple");
  expect(place).toMatchObject({ lat: longshan.lat, lng: longshan.lng, providerId: longshan.id, source: "search" });
  const log = await savedLog(page, "burst");
  expect(log?.placeId).toBe(place?.id);
  expect(log).toMatchObject({ placeSetByUser: true });
  expect(log?.todo ?? []).toEqual([]);

  await backToTrip(page);
  await expect(card(page, "burst")).toContainText("Longshan Temple");
});

// "a suggestion from the search field is a place of the trip or a new one by the rules of that Move":
// Garden has no provider identifier, so a result about 10 m from it is Garden.
test("a result a few metres from a place the trip has places the log there, making no new place", async ({ page }) => {
  await openGiveItAPlace(page);
  await answerSearches(page, [{ id: "osm:W4000004", name: "Garden gate", line: "士林區, 臺北市, 臺灣", lat: 25.0667, lng: 121.5001 }]);
  await field(page).fill("Garden gate");
  await suggestion(page, "士林區").click();

  await expect(chooser(page)).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "burst"))?.placeId).toBe("garden");
  expect((await saved(page)).places).toHaveLength(editTrip.places.length);
});

test("pasted coordinates are offered, not chosen; picking them saves a new unnamed place to be looked up", async ({ page }) => {
  await openGiveItAPlace(page);
  await answerSearches(page, [longshan]);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("25.0421, 121.5080"));
  await field(page).focus();
  await page.keyboard.press("ControlOrMeta+V");

  const point = suggestion(page, /25\.04\d*, 121\.50\d*/);
  await expect(point).toBeVisible();
  await page.waitForTimeout(500);
  await expect(chooser(page), "a pasted point waits to be picked").toBeVisible();
  expect(await searchCalls(page)).toEqual([]);
  await point.click();

  await expect(chooser(page)).toHaveCount(0);
  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const trip = await saved(page);
  const place = trip.places.find((p) => p.id === trip.logs.find((l) => l.id === "burst")?.placeId);
  expect(place).toMatchObject({ lat: 25.0421, lng: 121.508, source: "manual", lookUp: true });
  expect(place).not.toHaveProperty("name");
});

// map.md, "Places without a point": a place to find's row offers "Give it a place" "as the 'No place'
// group's rows do ... the choice applies to every log of the row and drops their place to find".
test("a search result on a place to find's row gives every log of the row the new place and drops its place to find", async ({ page }) => {
  await openFindTrip(page);
  await openTodo(page);
  await findRows(page).filter({ hasText: "Kissa Master" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(chooser(page)).toBeVisible();
  const kissaFound: FakeResult = { id: "osm:N5000005", name: "Kissa Master", line: "中京区, 京都市, 日本", lat: 34.99, lng: 135.62 };
  await answerSearches(page, [kissaFound]);
  await field(page).fill("Kissa Master");
  await suggestion(page, kissaFound.line).click();

  await expect(chooser(page)).toHaveCount(0);
  await expect(findGroup(page)).not.toContainText("Kissa Master");
  await expect.poll(async () => (await saved(page)).places.some((p) => p.name === "Kissa Master")).toBe(true);
  const place = (await saved(page)).places.find((p) => p.name === "Kissa Master");
  expect(place).toMatchObject({ providerId: kissaFound.id, source: "search" });
  for (const id of ["kissa", "kissa-again"]) {
    const log = (await savedLog(page, id)) as FindLog | undefined;
    expect(log).toMatchObject({ placeId: place?.id, placeSetByUser: true });
    expect(log).not.toHaveProperty("toFind");
  }
});
