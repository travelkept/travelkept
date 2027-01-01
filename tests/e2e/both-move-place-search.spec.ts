import { expect, test, type Page } from "@playwright/test";
import { answerSearches, failSearches, kyotoAndTokyo, searchCalls, type FakeResult, type Stored } from "./add-place-helpers";
import { openTrip, saved } from "./add-place-shared";
import { logById } from "./card-helpers";
import { choice, choices, chooser, dateField, formPlace, okButton, openEdit, pickBar, pickPoint, pickPointAt, placeButton, renameButton, renameInput, save, saveButton, shot } from "./edit-helpers";
import { bareMapPoint, goOffline, pin } from "./map-helpers";
import { answerWhatIsAt, coordinates, unnamedPin } from "./pick-helpers";

// Searching for the place to move a log to: spec/features/timeline.md, "Editing a log",
// "Searching for the place to move to"; spec/features/map.md, "Editing a place", "By name", "What a
// map app shares, and coordinates", "The same place is not added twice". The "Choose a place"
// dialog of a log's edit form has "Add a place"'s field at its top (add-place-helpers.ts gives its
// label and how the fake search is told what to answer); each suggestion is an option showing its
// name and its line, as there. The rule of which place a suggestion is has its many cases in
// src/domain/edit.test.ts, "placeForCandidate". The trip is add-place-helpers.ts's kyotoAndTokyo:
// Temple, Garden and Shrine on Day 1 in Kyoto, Tokyo Tower on Day 2. The log edited is Temple's.
test.use({ timezoneId: "Asia/Tokyo" });

const field = (page: Page) => chooser(page).getByLabel("Name, link or coordinates");
/** A suggestion in "Choose a place", told apart from the trip's places by its words. */
const suggestion = (page: Page, text: string | RegExp) => chooser(page).getByRole("option").filter({ hasText: text });
/** 35.0116, 135.7681 as the app shows it, to however many decimals. */
const thePoint = /35\.01\d*, 135\.76\d*/;
const noPointButton = (page: Page) => chooser(page).getByRole("button", { name: "Add without a point" });

/** Pastes `text` into the dialog's field from the clipboard, as a user would. */
async function pasteIntoChooser(page: Page, text: string): Promise<void> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await field(page).fill("");
  await field(page).focus();
  await page.keyboard.press("ControlOrMeta+V");
}

/** Opens Temple's edit form and its "Choose a place". Returns where the form is. */
async function openChooser(page: Page, stored: Stored = kyotoAndTokyo) {
  await openTrip(page, stored);
  const form = await openEdit(page, "temple", "Temple");
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
  return form;
}

/** Kinkaku-ji, about 5 km from every place of the trip. */
const kinkakuji: FakeResult = { id: "osm:W1000001", name: "Kinkaku-ji", line: "金閣寺町, 北区, 京都市, 日本", lat: 35.0394, lng: 135.7292 };

/** The trip with a provider's identifier on Garden. */
const gardenKnown: Stored = { ...kyotoAndTokyo, places: kyotoAndTokyo.places.map((p) => (p.id === "garden" ? { ...p, providerId: "osm:W2000002" } : p)) };
/** What the search finds with Garden's identifier: the same place, about 400 m from where the trip has it. */
const gardenFound: FakeResult = { id: "osm:W2000002", name: "Kyoto Garden", line: "左京区, 京都市, 日本", lat: 35.1035, lng: 135.8015 };

// "Move opens 'Choose a place', which offers, top to bottom, the search field of 'Add a place',
// then 'Pick a point on the map' and the trip's places"; "The field does not take focus when the
// dialog opens"; "sends nothing until the user types".
test("offers the search field above 'Pick a point on the map' and the places, unfocused, searching nothing until typed in", async ({ page }) => {
  await openChooser(page);
  await answerSearches(page, [kinkakuji]);

  await expect(field(page)).toBeVisible();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await expect(choice(page, "Garden")).toBeVisible();
  const [fieldBox, pickBox, placeBox] = [await field(page).boundingBox(), await pickPoint(page).boundingBox(), await choices(page).first().boundingBox()];
  if (!fieldBox || !pickBox || !placeBox) throw new Error("the field, Pick a point or a place is not on screen");
  expect(fieldBox.y + fieldBox.height, "the field is above Pick a point on the map").toBeLessThanOrEqual(pickBox.y);
  expect(pickBox.y + pickBox.height, "Pick a point on the map is above the places").toBeLessThanOrEqual(placeBox.y);
  await expect(field(page)).not.toBeFocused();

  await page.waitForTimeout(1000);
  expect(await searchCalls(page), "nothing is searched before the user types").toEqual([]);

  await field(page).fill("Kinkaku");
  await expect(suggestion(page, kinkakuji.line)).toContainText("Kinkaku-ji");
  expect((await searchCalls(page)).map((c) => c.text)).toEqual(["Kinkaku"]);
});

// "Picking a suggestion moves the log there ... Otherwise it is a new place, made on Save, named as
// the result ... a search result's place takes its provider identifier and the source `search`";
// "The dialog closes and the form shows the place's name."
test("moves the log to a new place found by name, saved with the result's name and identifier", async ({ page }) => {
  const form = await openChooser(page);
  await answerSearches(page, [kinkakuji]);

  await field(page).fill("Kinkaku-ji");
  await expect(suggestion(page, kinkakuji.line)).toContainText("Kinkaku-ji");
  await shot(page, "move-place-search.png");
  await suggestion(page, kinkakuji.line).click();

  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Kinkaku-ji");
  await expect(saveButton(form)).toBeVisible();
  await shot(page, "move-place-search-chosen.png");
  await save(form);

  await expect(logById(page, "temple").first()).toContainText("Kinkaku-ji");
  await expect(pin(page, "Kinkaku-ji")).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.length).toBe(kyotoAndTokyo.places.length + 1);
  const trip = await saved(page);
  const place = trip.places.find((p) => p.name === "Kinkaku-ji");
  expect(place).toEqual({ id: expect.any(String), lat: kinkakuji.lat, lng: kinkakuji.lng, name: "Kinkaku-ji", providerId: kinkakuji.id, source: "search" });
  expect(trip.logs.find((l) => l.id === "temple")?.placeId).toBe(place?.id);
});

// "named as the result or the shared link names it and editable with Rename before Save"
test("a new place from a suggestion can be renamed before Save, keeping its identifier", async ({ page }) => {
  const form = await openChooser(page);
  await answerSearches(page, [kinkakuji]);
  await field(page).fill("Kinkaku-ji");
  await suggestion(page, kinkakuji.line).click();
  await expect(chooser(page)).toHaveCount(0);

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("Kinkaku-ji");
  await expect(form.getByText(/\(1 log\)/)).toBeVisible();
  await renameInput(form).fill("Golden Pavilion");
  await okButton(form).click();
  await expect(formPlace(form)).toContainText("Golden Pavilion");
  await save(form);

  await expect(pin(page, "Golden Pavilion")).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.some((p) => p.name === "Golden Pavilion")).toBe(true);
  const place = (await saved(page)).places.find((p) => p.name === "Golden Pavilion");
  expect(place).toMatchObject({ providerId: kinkakuji.id, source: "search" });
});

// "biased around the places of the day the log is on (as saved, not as the form's date may have
// it)": Temple's day is Day 1 in Kyoto, even with the form's date moved to Day 2, in Tokyo.
test("searches around the places of the log's day as saved", async ({ page }) => {
  const form = await openChooser(page);
  await answerSearches(page, [kinkakuji]);
  await page.keyboard.press("Escape");
  await expect(chooser(page)).toHaveCount(0);
  await dateField(form).fill("2026-10-23");
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();

  await field(page).fill("Kinkaku-ji");
  await expect(suggestion(page, kinkakuji.line)).toBeVisible();

  const calls = await searchCalls(page);
  expect(calls).toHaveLength(1);
  const bias = calls[0]?.options.bias;
  if (!bias) throw new Error("the search was not biased");
  // Within Day 1's places: Temple (35.0, 135.7), Garden (35.1, 135.8), Shrine (35.05, 135.9).
  expect(bias.lat).toBeGreaterThanOrEqual(34.99);
  expect(bias.lat).toBeLessThanOrEqual(35.11);
  expect(bias.lng).toBeGreaterThanOrEqual(135.69);
  expect(bias.lng).toBeLessThanOrEqual(135.91);
});

// "a result with the provider identifier of a place the trip has is that place ... so the trip
// never holds one place twice".
test("moves the log to the trip's own place when the result has its identifier, making no new place", async ({ page }) => {
  const form = await openChooser(page, gardenKnown);
  await answerSearches(page, [gardenFound]);

  await field(page).fill("Kyoto Garden");
  await suggestion(page, gardenFound.line).click();

  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Garden");
  await save(form);

  await expect.poll(async () => (await saved(page)).logs.find((l) => l.id === "temple")?.placeId).toBe("garden");
  const trip = await saved(page);
  expect(trip.places).toHaveLength(gardenKnown.places.length);
  expect(trip.places.find((p) => p.id === "garden")).toMatchObject({ name: "Garden", lat: 35.1, lng: 135.8 });
});

// "a pair of coordinates typed or pasted, are read on the device and offered as a suggestion ...
// here even a pasted point waits to be picked"; "A result with no name (bare coordinates ...) makes
// an unnamed place, shown by its coordinates".
test("offers pasted coordinates as a suggestion without choosing them, and makes an unnamed place there", async ({ page }) => {
  const form = await openChooser(page);
  await answerSearches(page, [kinkakuji]);
  await answerWhatIsAt(page, undefined);

  await pasteIntoChooser(page, "35.0116, 135.7681");

  await expect(suggestion(page, thePoint)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(chooser(page), "a pasted point waits to be picked").toBeVisible();
  expect(await searchCalls(page), "coordinates are read on the device, not searched").toEqual([]);

  await suggestion(page, thePoint).click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText(thePoint);
  await save(form);

  await expect(unnamedPin(page)).toHaveCount(1);
  await expect.poll(async () => (await saved(page)).places.length).toBe(kyotoAndTokyo.places.length + 1);
  const trip = await saved(page);
  const placeId = trip.logs.find((l) => l.id === "temple")?.placeId;
  const place = trip.places.find((p) => p.id === placeId);
  // "A result with no name ... makes an unnamed place ... looked up as a picked point is."
  expect(place).toMatchObject({ lat: 35.0116, lng: 135.7681, source: "manual", lookUp: true });
  expect(place).not.toHaveProperty("name");
  expect(place).not.toHaveProperty("providerId");
});

test("offers typed coordinates as a suggestion, as pasted ones", async ({ page }) => {
  const form = await openChooser(page);
  await answerSearches(page, [kinkakuji]);

  await field(page).pressSequentially("35.0116, 135.7681");

  await expect(suggestion(page, thePoint)).toBeVisible();
  await expect(chooser(page)).toBeVisible();
  await suggestion(page, thePoint).click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText(thePoint);
});

// "What a map app shares ... offered as a suggestion"; "named as ... the shared link names it";
// "one read from a link or coordinates the source `manual`".
test("offers a Google Maps link's place by its name, and makes a hand-placed place of that name", async ({ page }) => {
  const link = "https://www.google.com/maps/place/Nishiki+Market/@35.005,135.764,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d35.0050!4d135.7649";
  const form = await openChooser(page);
  await answerSearches(page, [kinkakuji]);

  await pasteIntoChooser(page, link);

  await expect(suggestion(page, "Nishiki Market")).toBeVisible();
  await expect(chooser(page)).toBeVisible();
  await suggestion(page, "Nishiki Market").click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Nishiki Market");
  await save(form);

  await expect(logById(page, "temple").first()).toContainText("Nishiki Market");
  await expect.poll(async () => (await saved(page)).places.some((p) => p.name === "Nishiki Market")).toBe(true);
  const place = (await saved(page)).places.find((p) => p.name === "Nishiki Market");
  expect(place).toEqual({ id: expect.any(String), lat: 35.005, lng: 135.7649, name: "Nishiki Market", source: "manual" });
});

// "a search that finds nothing ... say[s] so as there. 'Add without a point' is not offered: a log
// is moved to a place, not to a name to find."
test("says nothing was found, offering no 'Add without a point'", async ({ page }) => {
  await openChooser(page);
  await answerSearches(page, []);

  await field(page).fill("Nowhere at all");

  await expect(chooser(page)).toContainText(/nothing found/i);
  await expect(suggestion(page, /./)).toHaveCount(0);
  await expect(noPointButton(page)).toHaveCount(0);
});

// "a search that ... fails ... say[s] so as there" (map.md, "By name": "A search that fails is an
// error, shown as one").
test("shows a failed search as an error", async ({ page }) => {
  await openChooser(page);
  await failSearches(page, "Photon answered 503 (test)");

  await field(page).fill("Kinkaku-ji");

  await expect(page.getByRole("alert")).toContainText("Couldn't search");
  await expect(chooser(page)).not.toContainText(/nothing found/i);
});

// "being offline say[s] so as there" (map.md, "By name": "Searching needs the network").
test("offline, says searching needs the network and still offers coordinates", async ({ page, context }) => {
  await openTrip(page);
  await goOffline(page, context);
  const form = await openEdit(page, "temple", "Temple");
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
  await answerSearches(page, [kinkakuji]);

  await field(page).fill("Kinkaku-ji");
  await expect(chooser(page)).toContainText(/network/i);
  await page.waitForTimeout(1000);
  expect(await searchCalls(page)).toEqual([]);

  await field(page).fill("35.0116, 135.7681");
  await expect(suggestion(page, thePoint)).toBeVisible();
});

// "A link that cannot be read ... say[s] so as there" (map.md, "What a map app shares": "the field
// warns that the link cannot be read here").
test("warns that a bare short link cannot be read here", async ({ page, context }) => {
  await context.route("https://maps.app.goo.gl/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>Google Maps (test)</p>" }));
  await openChooser(page);
  await answerSearches(page, [kinkakuji]);

  await pasteIntoChooser(page, "https://maps.app.goo.gl/C8V9dHyUJfCiH6eG7");

  await expect(chooser(page).getByRole("alert")).toContainText(/can.t be read here/i);
  expect(await searchCalls(page)).toEqual([]);
});

// timeline.md, "Editing a log": "Escape cancels, or closes the form's own dialog first when one is open".
test("Escape in the field closes only the dialog, leaving the form open", async ({ page }) => {
  const form = await openChooser(page);
  await field(page).focus();
  await field(page).fill("Kin");

  await page.keyboard.press("Escape");

  await expect(chooser(page)).toHaveCount(0);
  await expect(saveButton(form)).toBeVisible();
  await expect(formPlace(form)).toContainText("Temple");
});

// "text typed in it does not name a point then picked on the map, which stays unnamed as any picked
// point."
test("text typed in the field does not name a point then picked on the map", async ({ page }) => {
  const form = await openChooser(page);
  await answerSearches(page, [kinkakuji]);
  await answerWhatIsAt(page, undefined);
  await field(page).fill("Kinkaku-ji");
  await expect(suggestion(page, kinkakuji.line)).toBeVisible();

  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await pickPointAt(page, await bareMapPoint(page));

  await expect(formPlace(form)).toContainText(coordinates);
  await expect(formPlace(form)).not.toContainText("Kinkaku");
  await save(form);

  await expect(unnamedPin(page)).toHaveCount(1);
  await expect.poll(async () => (await saved(page)).places.length).toBe(kyotoAndTokyo.places.length + 1);
  const trip = await saved(page);
  const place = trip.places.find((p) => p.id === trip.logs.find((l) => l.id === "temple")?.placeId);
  expect(place).toMatchObject({ source: "manual" });
  expect(place).not.toHaveProperty("name");
});
