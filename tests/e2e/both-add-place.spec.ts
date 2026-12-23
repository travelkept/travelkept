import { expect, test, type Page } from "@playwright/test";
import {
  addButton, answerSearchFor, answerSearches, failSearches, holdWrites, installWriteGate, kiyomizu, kyotoAndTokyo, openAddPlace, osakaKiyomizu, panel, pasteIntoField, placeField, preview,
  releaseWrites, searchAndPick, searchCalls, suggestion, withPlace, type Stored,
} from "./add-place-helpers";
import { fixturePaths, importFiles, savedTrip } from "./import-helpers";
import { apart, dragMap, expectInView, goOffline, inView, isPhone, makeCurrent, mapArea, openStoredTrip, pin, settledCentre } from "./map-helpers";

// Adding a place by name, from what a map app shares, or from coordinates: spec/features/map.md,
// "Adding a place" (the confirm step, the same place not added twice, nothing created until the
// user confirms), "By name", "What a map app shares, and coordinates", "Map and timeline together"
// (the preview), "Map provider" ("What is sent"); spec/concepts.md, "Time"; spec/platform.md,
// "Working offline" and "Never cutting off work". Search is the fake the e2e mode selects
// (add-place-helpers.ts says how it is reached); the rules with many cases are in
// src/domain/map-links.test.ts, search-bias.test.ts and add-place.test.ts.
//
// The device's clock is in Los Angeles, the trip in Japan, so a time read in the device's zone
// instead of the place's shows a different day. The clock stands still at 14:30 on 22 October 2026
// in Japan (Day 1), and timers still run.
test.use({ timezoneId: "America/Los_Angeles" });

const duringTrip = new Date("2026-10-22T05:30:00Z");

async function openTrip(page: Page, stored: Stored = kyotoAndTokyo, now: Date = duringTrip): Promise<void> {
  await page.clock.setFixedTime(now);
  await openStoredTrip(page, stored);
}

const cardOf = (page: Page, name: string) => page.locator("[data-log-id]").filter({ hasText: name });

/** The saved trip's places and logs, read straight from the browser's file storage. */
const saved = async (page: Page) => (await savedTrip(page)).tripJson;

/**
 * The new log is current the way each layout shows it (spec/features/timeline.md, "Following the
 * map"): its pin holds the halo, and its card is in view; on a desktop the card is marked current,
 * on a phone it is the middle card of the row.
 */
async function expectCurrent(page: Page, name: string): Promise<void> {
  await expect(pin(page, name)).toHaveAttribute("aria-current", "location");
  const card = cardOf(page, name);
  await expect(card).toBeInViewport();
  if (!isPhone()) {
    await expect(card).toHaveAttribute("aria-current", "true");
    return;
  }
  const row = page.getByRole("region", { name: "Logs by day" });
  await expect.poll(async () => {
    const [c, r] = [await card.boundingBox(), await row.boundingBox()];
    if (!c || !r) return Infinity;
    return Math.abs(c.x + c.width / 2 - (r.x + r.width / 2)) / c.width;
  }, { message: `${name}'s card is the middle one` }).toBeLessThan(0.5);
}

/** Whether the preview marker is where a user can see it: in the map and the window, clear of the panel. */
async function previewClear(page: Page): Promise<boolean> {
  const [p, map, sheet] = [await preview(page).boundingBox(), await mapArea(page).boundingBox(), await panel(page).boundingBox()];
  const viewport = page.viewportSize();
  if (!p || !map || !viewport) return false;
  const inside = p.x >= Math.max(map.x, 0) && p.y >= Math.max(map.y, 0)
    && p.x + p.width <= Math.min(map.x + map.width, viewport.width) && p.y + p.height <= Math.min(map.y + map.height, viewport.height);
  const covered = !!sheet && p.x < sheet.x + sheet.width && sheet.x < p.x + p.width && p.y < sheet.y + sheet.height && sheet.y < p.y + p.height;
  return inside && !covered;
}

/**
 * Whether the preview is the topmost thing at its own centre, so no pin or anything else hides it:
 * it is there "so a point read wrong is seen before it is added".
 */
async function previewOnTop(page: Page): Promise<boolean> {
  const box = await preview(page).boundingBox();
  if (!box) return false;
  return preview(page).evaluate((el, at) => {
    const top = document.elementFromPoint(at.x, at.y);
    return top !== null && (top === el || el.contains(top));
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
}

// ---- By name

test("adds a place found by name: its log becomes current, on the map, and is saved", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu, osakaKiyomizu]);

  await placeField(page).fill("清水寺");
  // "Each suggestion shows the place's name and a line placing it (street, town, country)."
  await expect(suggestion(page, "京都市")).toContainText("清水寺");
  await expect(suggestion(page, "大阪市")).toContainText("清水寺");
  await page.screenshot({ path: test.info().outputPath("add-place-search.png"), animations: "disabled" });

  await suggestion(page, "京都市").click();
  await expect(panel(page)).toContainText("音羽道, 京都市, 日本");
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("清水寺");
  await expect(preview(page)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("add-place-confirm.png"), animations: "disabled" });

  await addButton(page).click();

  await expect(panel(page)).toHaveCount(0);
  await expectCurrent(page, "清水寺");
  await expectInView(page, "清水寺");
  await expect.poll(async () => (await saved(page)).logs.length).toBe(5);
  const trip = await saved(page);
  const place = trip.places.find((p) => p.name === "清水寺");
  // "The place keeps only what it needs: the coordinates ..., its name and the provider's identifier ... Its source is search."
  expect(place).toEqual({ id: expect.any(String), lat: kiyomizu.lat, lng: kiyomizu.lng, name: "清水寺", providerId: "osm:W336641107", source: "search" });
  // "The log is written by hand: it has no photos and no to-do mark."
  const log = trip.logs.find((l) => l.placeId === place?.id);
  expect(log).toMatchObject({ time: { instant: "2026-10-22T05:30:00Z", zone: "Asia/Tokyo" } });
  expect(log).not.toHaveProperty("todo");

  await page.reload();
  await expect(pin(page, "清水寺")).toBeVisible();
  await expect(cardOf(page, "清水寺")).toHaveCount(1);
});

// "Suggestions come ... after a short pause, so a search is not sent for every letter."
test("searches after a pause in typing, not for every letter", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);

  await placeField(page).pressSequentially("Kiyomizu", { delay: 40 });
  await expect(suggestion(page, "京都市")).toBeVisible();
  await page.waitForTimeout(1000);

  const calls = await searchCalls(page);
  expect(calls.length).toBeLessThan(3);
  expect(calls.at(-1)?.text).toBe("Kiyomizu");
});

// "Only the latest search's answer is shown."
test("shows only the latest search's answer, not an older one that answers later", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await answerSearchFor(page, "清水", [osakaKiyomizu], 1500);

  await placeField(page).fill("清水");
  await expect.poll(async () => (await searchCalls(page)).map((c) => c.text)).toContain("清水");
  await placeField(page).fill("清水寺");

  await expect(suggestion(page, "京都市")).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(suggestion(page, "大阪市")).toHaveCount(0);
  await expect(suggestion(page, "京都市")).toBeVisible();
});

// "Back on the confirm step returns to the field with what was typed or pasted still in it and its
// suggestions shown again, so another result can be picked."
test("goes back from the confirm step to the suggestions, to pick another", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu, osakaKiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");
  await expect(preview(page)).toBeVisible();

  await panel(page).getByRole("button", { name: "Back" }).click();

  await expect(placeField(page)).toHaveValue("清水寺");
  await expect(placeField(page)).toBeFocused();
  await expect(suggestion(page, "京都市")).toBeVisible();
  await expect(suggestion(page, "大阪市")).toBeVisible();
  await expect(preview(page)).toHaveCount(0);

  await suggestion(page, "大阪市").click();
  await addButton(page).click();

  await expect.poll(async () => (await saved(page)).places.some((p) => p.name === "清水寺")).toBe(true);
  expect((await saved(page)).places.find((p) => p.name === "清水寺")).toMatchObject({ lat: osakaKiyomizu.lat, lng: osakaKiyomizu.lng, providerId: osakaKiyomizu.id });
});

// "... a pasted point is then offered as a suggestion rather than going straight back to the confirm step."
test("goes back from a pasted link's confirm step to the link, offered as a suggestion", async ({ page }) => {
  const link = "https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7826289,17z/data=!3m1!4b1!8m2!3d34.9948561!4d135.7850392";
  await openTrip(page);
  await openAddPlace(page);
  await pasteIntoField(page, link);
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("Kiyomizu-dera");

  await panel(page).getByRole("button", { name: "Back" }).click();

  await expect(placeField(page)).toHaveValue(link);
  const offered = panel(page).getByRole("option").filter({ hasText: "Kiyomizu-dera" });
  await expect(offered).toBeVisible();
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveCount(0);
  await expect(preview(page)).toHaveCount(0);

  await offered.click();
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("Kiyomizu-dera");
});

// "... read in the place's own zone (from its coordinates ...), with the zone shown beside them.
// They start at now when now falls within the trip."
test("starts the date and time at now, read in the place's zone, with the zone shown", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await expect(panel(page).getByLabel("Date", { exact: true })).toHaveValue("2026-10-22");
  await expect(panel(page).getByLabel("Time", { exact: true })).toHaveValue("14:30");
  await expect(panel(page)).toContainText(/Tokyo|GMT\+9|UTC\+9|JST/);
  await expect(panel(page)).not.toContainText(/Los.Angeles|PDT|GMT-7/);
  // Within the trip, nothing to warn of.
  await expect(addButton(page)).toBeVisible();
});

test("adds the log at the date and time chosen, on its day", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await panel(page).getByLabel("Date", { exact: true }).fill("2026-10-23");
  await panel(page).getByLabel("Time", { exact: true }).fill("16:45");
  await addButton(page).click();

  await expect(cardOf(page, "清水寺")).toContainText("16:45");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 2"]);
  await expect.poll(async () => (await saved(page)).logs.find((l) => l.placeId !== undefined && !kyotoAndTokyo.logs.some((k) => k.id === l.id))?.time.instant)
    .toBe("2026-10-23T07:45:00Z");
});

// "... otherwise, as when adding a place after coming home, one minute after the current log ends."
test("starts just after the current log when now is after the trip", async ({ page }) => {
  await openTrip(page, kyotoAndTokyo, new Date("2026-10-30T03:00:00Z"));
  await makeCurrent(page, "shrine");
  await expect(pin(page, "Shrine")).toHaveAttribute("aria-current", "location");
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await expect(panel(page).getByLabel("Date", { exact: true })).toHaveValue("2026-10-22");
  await expect(panel(page).getByLabel("Time", { exact: true })).toHaveValue("12:01");
  await addButton(page).click();

  await expect(cardOf(page, "清水寺")).toContainText("12:01");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 2"]);
});

// "When the chosen time falls outside the trip, the step says how (so many days after its last
// day, so a new day is added at the end ...) and Add becomes Add anyway."
test("warns of a time after the trip's last day, and adds it anyway as a new day", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await panel(page).getByLabel("Date", { exact: true }).fill("2026-10-25");
  await expect(panel(page)).toContainText(/2 days after/i);
  await expect(addButton(page)).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Add anyway" }).click();

  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 2", "Day 4"]);
});

// "... or before Day 1, so the days are numbered again from it."
test("warns of a time before Day 1, and numbers the days again from it", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await panel(page).getByLabel("Date", { exact: true }).fill("2026-10-20");
  await expect(panel(page)).toContainText(/before Day 1/i);
  await panel(page).getByRole("button", { name: "Add anyway" }).click();

  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 3", "Day 4"]);
});

// "A search that finds nothing says so, and that a full map link or coordinates can place what
// search does not know."
test("says when a search finds nothing, pointing to a map link or coordinates", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, []);

  await placeField(page).fill("Nowhere at all");

  await expect(panel(page)).toContainText(/nothing found/i);
  // An ordinary note, not a warning: the search worked and found nothing.
  await expect(warning(page)).toHaveCount(0);
  await expect(panel(page)).toContainText(/link/i);
  await expect(panel(page)).toContainText(/coordinates/i);
  await expect(panel(page).getByRole("option")).toHaveCount(0);
});

// "A search that fails is an error, shown as one, with its details one tap away."
test("shows a failed search as an error, with its details", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await failSearches(page, "Photon answered 503 (test)");

  await placeField(page).fill("清水寺");

  const notice = page.getByRole("alert");
  await expect(notice).toContainText("Couldn't search");
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("Photon answered 503 (test)");
  await expect(panel(page).getByRole("option")).toHaveCount(0);
  await expect(panel(page)).not.toContainText(/nothing found/i);
});

// "Searching needs the network. Offline, the field says so and still reads what a map app shares
// and coordinates." spec/platform.md, "Working offline".
test("offline, says searching needs the network and still adds a place from a link", async ({ page, context }) => {
  await openTrip(page);
  await goOffline(page, context);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);

  await placeField(page).fill("清水寺");
  await expect(panel(page)).toContainText(/network/i);
  await page.waitForTimeout(1000);
  expect(await searchCalls(page)).toEqual([]);

  await pasteIntoField(page, "https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7826289,17z/data=!3m1!4b1!8m2!3d34.9948561!4d135.7850392");
  await addButton(page).click();

  await expect(pin(page, "Kiyomizu-dera")).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.some((p) => p.name === "Kiyomizu-dera")).toBe(true);
});

// "By name": "Names come in the place's own language ... whatever the device's language ... The
// search service is always asked for the place's own names explicitly". On a device set to English,
// so a search asked in the device's language would be told apart.
test.describe("on a device set to English", () => {
  test.use({ locale: "en-US" });

  test("asks search for the places' own names, and shows them as found", async ({ page }) => {
    await openTrip(page);
    expect(await page.evaluate(() => navigator.language)).toBe("en-US");
    await openAddPlace(page);
    await answerSearches(page, [kiyomizu]);
    await placeField(page).fill("Kiyomizu");
    await expect(suggestion(page, "京都市")).toContainText("清水寺");
    await expect(suggestion(page, "京都市")).toContainText("音羽道, 京都市, 日本");
    const calls = await searchCalls(page);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.options.names).toBe("local");
  });
});

// "... around the places of the current log's day"; "What is sent": that point.
test("biases the search around the current day's places", async ({ page }) => {
  await openTrip(page);

  await makeCurrent(page, "tower");
  await expect(pin(page, "Tokyo Tower")).toHaveAttribute("aria-current", "location");
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await placeField(page).fill("清水寺");
  await expect(suggestion(page, "京都市")).toBeVisible();
  let call = (await searchCalls(page)).at(-1);
  expect(call?.options.bias?.lat).toBeCloseTo(35.6586, 2);
  expect(call?.options.bias?.lng).toBeCloseTo(139.7454, 2);
  await panel(page).getByRole("button", { name: "Cancel" }).click();

  await makeCurrent(page, "temple");
  await expect(pin(page, "Temple")).toHaveAttribute("aria-current", "location");
  await openAddPlace(page);
  await placeField(page).fill("清水");
  await expect(suggestion(page, "京都市")).toBeVisible();
  call = (await searchCalls(page)).at(-1);
  // The middle of Day 1's Temple, Garden and Shrine, not of the whole trip.
  expect(Math.abs((call?.options.bias?.lat ?? 0) - 35.05)).toBeLessThan(0.06);
  expect(Math.abs((call?.options.bias?.lng ?? 0) - 135.8)).toBeLessThan(0.11);
});

// ---- What a map app shares, and coordinates: read on the device, never sent to search.

test("adds a place at a full Google Maps link's point, with its name", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);

  await pasteIntoField(page, "https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7826289,17z/data=!3m1!4b1!4m6!3m5!1s0x600108d44d9c3f3f:0x7a0d8a6f3e9a0a7b!8m2!3d34.9948561!4d135.7850392");
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("Kiyomizu-dera");
  await addButton(page).click();

  await expectCurrent(page, "Kiyomizu-dera");
  await expect.poll(async () => (await saved(page)).places.find((p) => p.name === "Kiyomizu-dera")).toEqual({
    id: expect.any(String),
    lat: 34.9948561,
    lng: 135.7850392,
    name: "Kiyomizu-dera",
    source: "manual",
  });
  expect(await searchCalls(page)).toEqual([]);
});

// "Amap shares its place's name, a kind, its address and a short link ... The name is read from
// the text and searched for; the address is shown on the confirm step but not searched."
test("searches the name Amap shares, never its link, and shows the address it shares", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [{ id: "osm:W1001", name: "亚朵S酒店", line: "北三环西路, 海淀区, 中国", lat: 39.9613, lng: 116.3046 }]);

  await pasteIntoField(page, "北京中关村理工大学亚朵S酒店\n高档型\n紫竹园街道北三环西路甲66-1号\nhttps://surl.amap.com/cID0bto14dkD");
  await suggestion(page, "海淀区").click();

  await expect(panel(page)).toContainText("紫竹园街道北三环西路甲66-1号");
  const calls = await searchCalls(page);
  expect(calls.length).toBeGreaterThan(0);
  // The name only, never the address or the kind: as shared, and in Traditional characters too
  // ("By name", "Traditional and Simplified Chinese find the same place").
  for (const call of calls) {
    expect(["北京中关村理工大学亚朵S酒店", "北京中關村理工大學亞朵S酒店"]).toContain(call.text);
  }
});

// "... the links a short one leads to (wb.amap.com/?p=<id>,<lat>,<lng>,<name>,<address>) ...
// Amap's coordinates inside mainland China ... are converted on the way in."
test("adds a place at an Amap link's point, converted to GPS coordinates", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);

  await pasteIntoField(page, "https://wb.amap.com/?p=B0LUX5II8T%2C39.96257160087946%2C116.31069615483283%2C%E5%8C%97%E4%BA%AC%E4%B8%AD%E5%85%B3%E6%9D%91%E7%90%86%E5%B7%A5%E5%A4%A7%E5%AD%A6%E4%BA%9A%E6%9C%B5S%E9%85%92%E5%BA%97%2C%E7%B4%AB%E7%AB%B9%E5%9B%AD%E8%A1%97%E9%81%93%E5%8C%97%E4%B8%89%E7%8E%AF%E8%A5%BF%E8%B7%AF%E7%94%B266-1%E5%8F%B7");
  await expect(panel(page)).toContainText("紫竹园街道北三环西路甲66-1号");
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("北京中关村理工大学亚朵S酒店");
  await addButton(page).click();

  await expect(pin(page, "北京中关村理工大学亚朵S酒店")).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.find((p) => p.name === "北京中关村理工大学亚朵S酒店")?.source).toBe("manual");
  const place = (await saved(page)).places.find((p) => p.name === "北京中关村理工大学亚朵S酒店");
  expect(place?.lat).toBeCloseTo(39.9613, 3);
  expect(place?.lng).toBeCloseTo(116.3046, 3);
  expect(await searchCalls(page)).toEqual([]);
});

// "A place read from a link or coordinates has the link's name when it carries one"; a new place's
// name "may be left empty, in which case the place shows its coordinates."
test("adds an unnamed place from coordinates, shown by its coordinates", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);

  await pasteIntoField(page, "34.9671, 135.7727");
  await expect(panel(page)).toContainText(/34\.967\d*, 135\.772?\d*/);
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("");
  await addButton(page).click();

  await expect(mapArea(page).getByRole("button", { name: /34\.967\d*, 135\.77\d*/ })).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.find((p) => p.lat === 34.9671)).toEqual({ id: expect.any(String), lat: 34.9671, lng: 135.7727, source: "manual" });
  expect(await searchCalls(page)).toEqual([]);
});

/** What the panel warns of: something pasted that cannot be read, set apart from its ordinary notes. */
const warning = (page: Page) => panel(page).getByRole("alert");

// "A short link ... Otherwise the field warns that the link cannot be read here. On a desktop it
// offers to open the link in a new tab and says to copy the full link from the address bar once
// the map has loaded, and paste it back. On a phone ... it says to type the place's name instead."
test("warns that a bare short link cannot be read here, and how to get a full one, searching nothing", async ({ page, context }) => {
  const short = "https://maps.app.goo.gl/C8V9dHyUJfCiH6eG7";
  // The short link opens on a stand-in page, so the test reaches no network.
  await context.route("https://maps.app.goo.gl/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>Google Maps (test)</p>" }));
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);

  await pasteIntoField(page, short);

  await expect(warning(page)).toContainText(/can.t be read here/i);
  const open = panel(page).getByRole("link", { name: "Open link" });
  if (isPhone()) {
    await expect(warning(page)).toContainText(/type the place.s name/i);
    await expect(open).toHaveCount(0);
  } else {
    await expect(warning(page)).toContainText(/address bar/i);
    await expect(warning(page)).toContainText(/paste/i);
    await expect(open).toHaveAttribute("href", short);
    await expect(open).toHaveAttribute("target", "_blank");
    await expect(open).toHaveAttribute("rel", /\bnoopener\b.*\bnoreferrer\b|\bnoreferrer\b.*\bnoopener\b/);
  }
  await page.screenshot({ path: test.info().outputPath("add-place-short-link.png"), animations: "disabled" });
  if (!isPhone()) {
    const tab = context.waitForEvent("page");
    await open.click();
    expect((await tab).url()).toBe(short);
    await expect(panel(page)).toBeVisible();
  }
  await page.waitForTimeout(1000);
  expect(await searchCalls(page)).toEqual([]);
  await expect(addButton(page)).toHaveCount(0);
});

// "A link with no point in it (... a Google search or directions link) is not guessed at: the field
// says the link has no position in it, and to open the place itself and copy its link."
for (const [what, link] of [
  ["a Google search link", "https://www.google.com/maps/search/ramen/@35.0116,135.7681,15z"],
  ["an expanded Google share link with no point", "https://www.google.com/maps/place/Japan,+%E3%80%92616-8382+Kyoto,+Ukyo+Ward,+Sagatenryuji+Suminokuracho,+7-19+%E3%83%9E%E3%83%AB%E3%82%B7%E3%82%A7%E3%81%99%E3%81%BF%E3%81%AE%E3%81%8F%E3%82%89/data=!4m2!3m1!1s0x600107001b59f951:0xa701c3c7e89be00f!18m1!1e1?utm_source=mstt_1&entry=gps"],
] as const) {
  test(`says ${what} has no position in it, searching nothing`, async ({ page }) => {
    await openTrip(page);
    await openAddPlace(page);
    await answerSearches(page, [kiyomizu]);

    await pasteIntoField(page, link);

    await expect(warning(page)).toContainText(/no position/i);
    await expect(panel(page)).toContainText(/open the place/i);
    await page.waitForTimeout(1000);
    expect(await searchCalls(page)).toEqual([]);
    await expect(addButton(page)).toHaveCount(0);
  });
}

// "A link the app does not read ... alone, the field says the app reads links from Google Maps and
// Amap, and coordinates."
test("says which links it reads when given a link from another site, searching nothing", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);

  await pasteIntoField(page, "https://www.openstreetmap.org/#map=17/35.01470/135.67800");

  await expect(warning(page)).toContainText(/Google Maps and Amap/);
  await expect(panel(page)).toContainText(/coordinates/i);
  await expect(panel(page)).not.toContainText(/no position/i);
  await page.waitForTimeout(1000);
  expect(await searchCalls(page)).toEqual([]);
  await expect(addButton(page)).toHaveCount(0);
});

// "A pair that cannot be a point on Earth ... says so, and says latitude comes first."
test("says a pair that cannot be a point on Earth is not one, and that latitude comes first", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);

  await pasteIntoField(page, "135.7727, 34.9671");

  await expect(warning(page)).toContainText(/latitude/i);
  await expect(panel(page)).toContainText(/first/i);
  await expect(addButton(page)).toHaveCount(0);
});

// ---- The same place is not added twice.

// "... a point within a few metres (25 m) of one of the trip's places uses the nearest ... The
// confirm step then shows that place's name and, for a match by distance only, offers Add as a new place."
test("uses a place of the trip within 25 m, showing its name", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);

  await expect(pin(page, "Temple")).toHaveAttribute("aria-current", "location");
  await pasteIntoField(page, "35.0001, 135.7");
  await expect(panel(page)).toContainText("Temple");
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveCount(0);
  // The preview sits on the current place's pin, and is drawn above it.
  await expect.poll(() => previewOnTop(page), { message: "the preview is drawn above the current pin" }).toBe(true);
  await expect(panel(page).getByRole("button", { name: "Add as a new place" })).toBeVisible();
  await addButton(page).click();

  await expect(panel(page)).toHaveCount(0);
  await expect.poll(async () => (await saved(page)).logs.length).toBe(5);
  const trip = await saved(page);
  expect(trip.places).toHaveLength(4);
  expect(trip.logs.filter((l) => l.placeId === "temple")).toHaveLength(2);
  await expect(mapArea(page).getByRole("button", { name: /^35\.000, 135\.700/ })).toHaveCount(0);
});

// "... choosing it shows the name field, as for any new place, before Add."
test("adds a new place beside one within 25 m when asked, named, leaving two markers", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);

  await pasteIntoField(page, "35.0001, 135.7");
  await panel(page).getByRole("button", { name: "Add as a new place" }).click();

  const name = panel(page).getByLabel("Name", { exact: true });
  await expect(name).toHaveValue("");
  await expect.poll(async () => (await saved(page)).places.length, { message: "nothing is saved before Add" }).toBe(4);
  await name.fill("Shop next door");
  await addButton(page).click();

  await expect(panel(page)).toHaveCount(0);
  await expect.poll(async () => (await saved(page)).places.length).toBe(5);
  expect((await saved(page)).places.find((p) => p.lat === 35.0001)).toMatchObject({ name: "Shop next door", source: "manual" });
  await expect(pin(page, "Temple")).toBeVisible();
  await expect(pin(page, "Shop next door")).toBeVisible();
});

// "A result with the provider identifier of a place the trip has uses that place", with no offer.
test("uses the trip's place with the same provider identifier, with no offer of a new one", async ({ page }) => {
  await openTrip(page, withPlace({ id: "kiyomizu", lat: 34.9952, lng: 135.7856, name: "Kiyomizu-dera", source: "search", providerId: "osm:W336641107" }));
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await expect(panel(page)).toContainText("Kiyomizu-dera");
  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Add as a new place" })).toHaveCount(0);
  await addButton(page).click();

  await expect.poll(async () => (await saved(page)).logs.length).toBe(6);
  const trip = await saved(page);
  expect(trip.places).toHaveLength(5);
  expect(trip.logs.filter((l) => l.placeId === "kiyomizu")).toHaveLength(2);
  await expect(pin(page, "清水寺")).toHaveCount(0);
});

// "... unless both have provider identifiers and they differ, which makes them two places."
test("adds a shop within 25 m of a hotel as its own place, without asking", async ({ page }) => {
  await openTrip(page, withPlace({ id: "hotel", lat: 35.0037, lng: 135.7788, name: "Hotel Gion", source: "search", providerId: "osm:N100" }));
  await openAddPlace(page);
  await answerSearches(page, [{ id: "osm:N200", name: "Coffee Gion", line: "四条通, 京都市, 日本", lat: 35.00375, lng: 135.7788 }]);
  await searchAndPick(page, "Coffee", "四条通");

  await expect(panel(page).getByLabel("Name", { exact: true })).toHaveValue("Coffee Gion");
  await expect(panel(page)).not.toContainText("Hotel Gion");
  await expect(panel(page).getByRole("button", { name: "Add as a new place" })).toHaveCount(0);
  await addButton(page).click();

  await expect(pin(page, "Coffee Gion")).toBeVisible();
  await expect(pin(page, "Hotel Gion")).toBeVisible();
  await expect.poll(async () => (await saved(page)).places.length).toBe(6);
});

// ---- The preview: "a marker on the map behind, which pans to it clear of the panel ... and goes
// with the step; the map stays where the preview left it."

/** Fukuoka, well west of the opening view of Kyoto and Tokyo. */
const fukuoka = "33.5902, 130.4017";

test("pans to a place outside the view, clear of the panel, and leaves the map there on Cancel", async ({ page }) => {
  await openTrip(page);
  const opening = await settledCentre(pin(page, "Temple"));
  await openAddPlace(page);

  await pasteIntoField(page, fukuoka);

  await expect(preview(page)).toBeVisible();
  await expect.poll(() => previewClear(page), { message: "the preview is in view, clear of the panel", timeout: 10_000 }).toBe(true);
  const before = await settledCentre(pin(page, "Temple"));
  expect(Math.hypot(before.x - opening.x, before.y - opening.y), "the map moved to the preview").toBeGreaterThan(40);

  await panel(page).getByRole("button", { name: "Cancel" }).click();

  await expect(preview(page)).toHaveCount(0);
  const after = await settledCentre(pin(page, "Temple"));
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
});

test("removes the preview once the place is added", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");
  await expect(preview(page)).toBeVisible();

  await addButton(page).click();

  await expect(pin(page, "清水寺")).toBeVisible();
  await expect(preview(page)).toHaveCount(0);
});

// "The plain drawing shown without WebGL shows the preview too."
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("previews the place on the plain drawing too", async ({ page }) => {
    await openTrip(page);
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    await openAddPlace(page);

    await pasteIntoField(page, fukuoka);

    await expect(preview(page)).toBeVisible();
    await expect.poll(() => previewClear(page), { message: "the preview is in view, clear of the panel", timeout: 10_000 }).toBe(true);
  await expect.poll(() => previewOnTop(page), { message: "the preview is drawn above every pin" }).toBe(true);
  });
});

// ---- spec/features/map.md, "Map and timeline together": "When a place is added by Adding a place,
// the map refits every place only while it still shows every place; once the user, or a preview,
// has moved it, it stays where it is. An import frames what it placed instead"
// (spec/features/photo-import.md, "After import"). The import's place is in Taipei; the frame's
// other cases are in both-import-frame.spec.ts.

const taipeiPin = "25.033, 121.500";

async function importTaipeiPhoto(page: Page): Promise<void> {
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();
}

test("keeps the zoom of a map moved by hand when Adding a place adds one", async ({ page }) => {
  await openTrip(page);
  await dragMap(page, -80, 40);
  await openAddPlace(page);

  // Fukuoka is outside the box of the trip's places: a refit to every place would zoom out.
  await pasteIntoField(page, fukuoka);
  await expect(preview(page)).toBeVisible();
  await settledCentre(pin(page, "Temple"));
  const spread = await apart(page, "Temple", "Tokyo Tower");
  await addButton(page).click();

  await expect(panel(page)).toHaveCount(0);
  await expect(mapArea(page).getByRole("button", { name: /^33\.590, 130\.40/ })).toBeVisible();
  await settledCentre(pin(page, "Temple"));
  expect((await apart(page, "Temple", "Tokyo Tower")) / spread, "the zoom is kept").toBeCloseTo(1, 2);
});

test("frames an import's own place, not every place, when the map still showed every place", async ({ page }) => {
  await openTrip(page);

  await importTaipeiPhoto(page);

  await expectInView(page, taipeiPin);
  await settledCentre(pin(page, taipeiPin));
  expect(await inView(page, "Tokyo Tower"), "the rest of the trip is left out of the frame").toBe(false);
});

test("frames an import's own place even when the map was moved by hand", async ({ page }) => {
  await openTrip(page);
  await dragMap(page, -80, 40);
  await settledCentre(pin(page, "Temple"));

  await importTaipeiPhoto(page);

  await expectInView(page, taipeiPin);
  await settledCentre(pin(page, taipeiPin));
  expect(await inView(page, "Temple"), "the map no longer shows where it was moved to").toBe(false);
});

// ---- Saving: "Nothing is created until the user confirms ... Adding is work the update notice
// waits for; a save that fails says so and leaves the trip as it was saved."

test("adds nothing on Cancel", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await panel(page).getByRole("button", { name: "Cancel" }).click();

  await expect(panel(page)).toHaveCount(0);
  await expect(pin(page, "清水寺")).toHaveCount(0);
  await page.reload();
  await expect(pin(page, "Temple")).toBeVisible();
  await expect(pin(page, "清水寺")).toHaveCount(0);
  const trip = await saved(page);
  expect(trip.places).toHaveLength(4);
  expect(trip.logs).toHaveLength(4);
});

// spec/platform.md, "Never cutting off work": Reload waits for "a place being added ... (the
// saving, not the open Add a place panel)".
test("holds Reload while the place is being saved, not while the panel is open", async ({ page }) => {
  await installWriteGate(page);
  await openTrip(page);
  await page.goto(`/?update-ready&trip=${kyotoAndTokyo.trip.id}`);
  await expect(page.getByRole("heading", { name: kyotoAndTokyo.trip.name })).toBeVisible();
  const reload = page.getByRole("button", { name: "Reload", exact: true });
  await expect(reload).toBeEnabled();
  await page.getByRole("button", { name: "Add to this trip" }).click();
  await expect(page.getByRole("button", { name: "Add a place" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("add-menu.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");
  await expect(reload).toBeEnabled();

  await holdWrites(page);
  await addButton(page).click();

  await expect(reload).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath("add-place-reload-held.png"), animations: "disabled" });
  await expect(page.getByText("A new version is ready").locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reload' or @aria-label='Reload']][1]")).toContainText(/finish/i);
  await releaseWrites(page);
  await expect(reload).toBeEnabled();
  await expect.poll(async () => (await saved(page)).logs.length).toBe(5);
});

test("says so when saving the place fails, and keeps the trip as it was saved", async ({ page }) => {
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
  await openTrip(page);
  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await searchAndPick(page, "清水寺", "京都市");

  await addButton(page).click();

  const notice = page.getByRole("alert");
  await expect(notice).toContainText(/couldn.t/i);
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The disk is full (test)");
  await page.reload();
  await expect(pin(page, "Temple")).toBeVisible();
  await expect(pin(page, "清水寺")).toHaveCount(0);
  expect((await saved(page)).logs).toHaveLength(4);
});

// "It is not offered in the read-only view or the demo, which have nowhere to save."
test("is not offered in the demo", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-day]").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to this trip" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add a place" })).toHaveCount(0);
});

// spec/concepts.md, "Time": "A wall-clock time the clock showed twice ... is the earlier of the two;
// one it skipped ... is read as the same time an hour later"; map.md: the step reads the date and
// time "as a photo's is". New York's clocks change on 8 March and 1 November 2026.
test("reads a time the clocks skipped or showed twice as a photo's time is read", async ({ page }) => {
  await openTrip(page, { trip: { id: "nyc", name: "New York", homeZone: "America/New_York" }, places: [], logs: [] });

  await openAddPlace(page);
  await pasteIntoField(page, "40.758, -73.9855");
  await panel(page).getByLabel("Name", { exact: true }).fill("Times Square");
  await panel(page).getByLabel("Date", { exact: true }).fill("2026-11-01");
  await panel(page).getByLabel("Time", { exact: true }).fill("01:30");
  await expect(panel(page)).toContainText(/New.York|EDT|EST|GMT-[45]/);
  await addButton(page).click();
  await expect(pin(page, "Times Square")).toBeVisible();

  await openAddPlace(page);
  await pasteIntoField(page, "40.7484, -73.9857");
  await panel(page).getByLabel("Name", { exact: true }).fill("Empire State Building");
  await panel(page).getByLabel("Date", { exact: true }).fill("2026-03-08");
  await panel(page).getByLabel("Time", { exact: true }).fill("02:30");
  await panel(page).getByRole("button", { name: /^Add( anyway)?$/ }).click();
  await expect(pin(page, "Empire State Building")).toBeVisible();

  await expect.poll(async () => (await saved(page)).logs.length).toBe(2);
  const trip = await saved(page);
  const timeAt = (name: string) => trip.logs.find((l) => l.placeId === trip.places.find((p) => p.name === name)?.id)?.time;
  // 01:30 shown twice: the earlier, still on daylight time (UTC-4).
  expect(timeAt("Times Square")).toMatchObject({ instant: "2026-11-01T05:30:00Z", zone: "America/New_York" });
  // 02:30 skipped: 03:30 daylight time (UTC-4).
  expect(timeAt("Empire State Building")).toMatchObject({ instant: "2026-03-08T07:30:00Z", zone: "America/New_York" });
});
