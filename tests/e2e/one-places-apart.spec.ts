import { expect, test, type Browser, type Page } from "@playwright/test";
import { backToTrip, openTodo, todoButton } from "./edit-helpers";
import { ana, answerNext, guardGoogle } from "./sign-in-shared";
import { attachDrive, closePanel, secondDevice, sharedDrive, signInAndUpload, SYNC_MS, syncNow, type SharedDrive } from "./sync-shared";
import { cardAt, cards, checkHeading, checkRows, keepApart, pairJson, pairPhotos, pairWords, cafeName, samePlace, samePlaceDialog, stationName } from "./places-apart-shared";
import { openFromList, row, seed, storedJson } from "./trip-list-shared";

// Places to check and sync, the same at either size: spec/features/photo-import.md, "Places to
// check": "Whether a row was dealt with is part of the trip, so it syncs (sync.md, "Conflicts"):
// Keep apart is an edit of the place kept apart, as a rename is". Two browser contexts on one shared
// fake Drive are two devices of one account (sync-shared.ts).
test.use({ timezoneId: "Asia/Tokyo", locale: "en-US" });

guardGoogle();

type Places = { id: string; name?: string; apartFrom?: string }[];
type Logs = { id: string; placeId?: string }[];
type Photos = { id: string; logId: string }[];
const stationOf = (places: Places) => places.find((p) => p.id === "station");

/** Drive's copy of the trip's places. */
async function drivePlaces(shared: SharedDrive): Promise<Places> {
  const text = await shared.drive.read("arashiyama/trip.json")?.text();
  return text === undefined ? [] : (JSON.parse(text) as { places: Places }).places;
}

/** Syncs `page` again and again, as the device would by itself, until `check` holds. */
const untilSynced = (page: Page, check: () => Promise<unknown>) =>
  expect.poll(async () => {
    await syncNow(page);
    return check();
  }, { timeout: SYNC_MS, intervals: [500, 1000, 2000] });

/** The pair's trip on `page` uploaded to a shared Drive, and a second device of the account holding it. */
async function twoDevices(page: Page, browser: Browser): Promise<{ shared: SharedDrive; b: Page }> {
  const shared = sharedDrive();
  await attachDrive(page.context(), shared);
  await seed(page, { arashiyama: { json: pairJson, photos: pairPhotos } });
  await signInAndUpload(page, ana);
  await closePanel(page);
  const b = await secondDevice(browser, shared);
  await b.goto("/");
  await answerNext(b, { kind: "granted", email: ana });
  await b.getByRole("link", { name: "Sign in with Google" }).or(b.getByRole("button", { name: "Sign in with Google" })).click();
  await expect(row(b, "Arashiyama")).toBeVisible({ timeout: SYNC_MS });
  return { shared, b };
}

test("Keep apart on one device takes the row off the list on the other at its next sync", async ({ page, browser }) => {
  const { shared, b } = await twoDevices(page, browser);

  // Both devices show the pair to check: the station's one photo is all the list counts.
  await openFromList(b, "Arashiyama");
  await expect(todoButton(b)).toHaveText("To do · 1");
  await openTodo(b);
  await expect(checkRows(b).first()).toContainText(pairWords(cafeName, stationName));
  await openFromList(page, "Arashiyama");
  await expect(todoButton(page)).toHaveText("To do · 1");
  await openTodo(page);
  await expect(checkRows(page).first()).toContainText(pairWords(cafeName, stationName));

  await keepApart(checkRows(page).first()).click();
  await expect(checkHeading(page)).toHaveCount(0);
  await expect.poll(async () => stationOf(await drivePlaces(shared))?.apartFrom, { timeout: SYNC_MS }).toBeUndefined();
  expect(await drivePlaces(shared)).toHaveLength(2);

  await untilSynced(b, async () => stationOf((await storedJson(b, "arashiyama")).places as Places)?.apartFrom).toBeUndefined();
  await expect(checkHeading(b)).toHaveCount(0, { timeout: SYNC_MS });
  expect((await storedJson(b, "arashiyama")).places as Places).toHaveLength(2);
  await b.context().close();
});

// "Same place ... saved at once: one place, the name chosen kept, the logs joined"; "Whether a row was
// dealt with is part of the trip, so it syncs": the other device ends with the one place too.
test("Same place on one device leaves the other, after its sync, one place with the kept name, the logs joined and nothing to check", async ({ page, browser }) => {
  const { shared, b } = await twoDevices(page, browser);
  await openFromList(b, "Arashiyama");
  await openTodo(b);
  await expect(checkRows(b).first()).toContainText(pairWords(cafeName, stationName));

  await openFromList(page, "Arashiyama");
  await openTodo(page);
  await samePlace(checkRows(page).first()).click();
  // The café, the earlier place, is the name chosen.
  await samePlaceDialog(page).getByRole("button", { name: "Same place", exact: true }).click();
  await expect(checkHeading(page)).toHaveCount(0);
  await expect.poll(async () => (await drivePlaces(shared)).length, { timeout: SYNC_MS }).toBe(1);

  await untilSynced(b, async () => ((await storedJson(b, "arashiyama")).places as Places).length).toBe(1);
  const stored = await storedJson(b, "arashiyama");
  const places = stored.places as Places;
  expect(places[0]?.name).toBe(cafeName);
  expect(places[0]?.apartFrom).toBeUndefined();
  // Every photo on one log, at the one place.
  const logs = stored.logs as Logs;
  expect(logs).toHaveLength(1);
  expect(logs[0]?.placeId).toBe(places[0]?.id);
  expect((stored.photos as Photos).map((p) => p.logId)).toEqual([logs[0]?.id, logs[0]?.id, logs[0]?.id]);
  await expect(checkHeading(b)).toHaveCount(0, { timeout: SYNC_MS });
  await backToTrip(b);
  await expect(cards(b)).toHaveCount(1);
  await expect(cardAt(b, "10:20")).toContainText("10:20 – 16:57");
  await expect(cardAt(b, "10:20")).toContainText(cafeName);
  await b.context().close();
});
