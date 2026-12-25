import { expect, test } from "@playwright/test";
import { addButton, answerSearchFor, answerSearches, failSearches, kiyomizu, kyotoAndTokyo, openAddPlace, osakaKiyomizu, panel, placeField, preview, searchAndPick, searchCalls, suggestion, withPlace } from "./add-place-helpers";
import { makeCurrent, pin } from "./map-helpers";
import { openTrip, cardOf, saved, warning } from "./add-place-shared";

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
