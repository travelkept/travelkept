import { expect, test, type Page } from "@playwright/test";
import { answerSearches, kiyomizu, openAddPlace, panel, placeField, searchCalls, suggestion } from "./add-place-helpers";
import { backToTrip, noPlace, openEdit, openEditTrip, openTodo, pickBar, pickPoint, pickPointAt, placeButton, saveButton, renameButton, saved, todoButton, todoHeading } from "./edit-helpers";
import { estimatedRow, beijing, nameRow, palace } from "./estimated-names-shared";
import { chooseImport, createTrip, fixturePaths, importFiles, savedTrip } from "./import-helpers";
import { gpxFile, importFromMenu, result, spotE } from "./location-history-shared";
import { bund, lane, alley, market, quiet, cleared, owed, walk, walkAnswers, twelve, twelveAnswers, stops, tianzifang, tripOf, laneRow, alleyRow, quietRow, cornerRow, clearedRow, stopRow, candidateButtons, savedPlaces, savedPlace, expectNoMoreAsks, openTrip } from "./lookup-names-shared";
import { bareMapPoint, goOffline } from "./map-helpers";
import { openSettings } from "./settings-helpers";
import { startPicking, tapAt, whatIsAtCalls } from "./pick-helpers";
import { storedTripJson } from "./share-helpers";
import { closeSheet, expectLookup, keepTrip, lookupChoice, namingWasSeen, notKept, offLine, openWhileOff, reopen, setLookup, settingsTrip, watchNaming } from "./name-lookup-setting-shared";
import { shanghaiTrip, lane as shanghaiLane, laneRow as shanghaiLaneRow, noNameNeeded, undo, removedNote, openForm, todoBox, savedPlace as shanghaiPlace } from "./no-name-needed-shared";
import { brokenFailure, shownBackground, busyFailure, carried, expectAsks, lookAgainNow, lookUpAgain, namePlaces, placeRows, poiAsks, poiFromStart, releasePoiAnswers, statusLine } from "./poi-helpers";
import { nearbyButton } from "./rename-helpers-shared";

// What turning off "Look up names automatically" in Settings does, and the words it uses. The
// decision (the plan, PR A and its revisions 1 and 2): every lookup of place names the app makes on
// its own stops; the user's own actions stay.
// - spec/features/photo-import.md, "Choosing photos" (no "Naming places…" while it is Off),
//   "Placing photos", "Otherwise a new place" (new places saved unnamed, owed no lookup), "After
//   import" (the summary line "Place names weren't looked up: turned off in Settings."),
//   "Name places": the row words ("No suggested names" for a row without candidates, owed or not),
//   "Looking up names" (points picked on the map and Undo of "No name needed" while Off), "When it
//   looks" (nothing on opening, on coming back online or after a busy answer while Off; places made
//   while Off are only looked up when the user asks, even once it is On again; turning it On fires
//   nothing), "One status line" (none while Off, but what the user's own "Look up again" came to,
//   with no countdown), "Look up again" (offered while Off even while places are owed; one attempt,
//   no retries), "Estimated place", "Naming from the row" (the same words);
// - spec/features/location-history.md, "What the app does" and "The result" (the same as an import);
// - spec/features/timeline.md, "Looking up names automatically" (the row, kept on the device; a
//   choice that could not be kept; offered from the list too), "Editing a log" (the "To do" box's words and its "Look up again");
// - spec/features/map.md, "What is sent" (while Off nothing is sent for the names of new places;
//   a search and "Nearby places" still send what they did);
// - spec/principles.md, "Offline first" (Off is checked before the network, and nothing waits for it).
//
// The surface, from the plan:
// - the Settings row "Look up names automatically" with "On" and "Off" (settings-helpers.ts)
//   (src/ui/name-lookup-setting.ts, useNameLookupSetting, held for the session and read before the
//   device's storage; src/storage readNameLookup/saveNameLookup under "travelkept.nameLookup");
// - NamingDeps gains `lookUpAutomatically?: () => boolean`, read at each ask, and NamingOutcome
//   gains `off?: true` (src/ui/run-import.ts);
// - the summary line "Place names weren't looked up: turned off in Settings.";
// - a failed save's alert "Couldn't keep this setting on this device: names will be looked up
//   automatically again next time the app opens.", the choice holding until the app opens again.
// The rest of the screens is as name-lookup-setting-shared.ts, tests/e2e/both-lookup-names.spec.ts
// and tests/e2e/both-look-up-again.spec.ts say. Rules with many cases are in
// tests/run-import.test.ts, tests/run-history-import.test.ts, src/ui/naming-lines.test.ts,
// src/ui/name-state.test.ts and src/storage/name-lookup-setting.test.ts.
test.use({ timezoneId: "Asia/Shanghai", locale: "en-US" });

const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });
const noneSuggested = "No suggested names";

/** Closes an import's summary and, if it opened the to-do list, the list too. */
async function closeSummary(page: Page): Promise<void> {
  await summary(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(summary(page)).toHaveCount(0);
  await expect(todoHeading(page).or(todoButton(page)).first()).toBeVisible();
  if (await todoHeading(page).isVisible()) await backToTrip(page);
  await expect(todoButton(page)).toBeVisible();
}

/** A row that says no names are suggested and nothing of looking up. */
async function expectNoneSuggested(row: ReturnType<typeof laneRow>): Promise<void> {
  await expect(row).toContainText(noneSuggested);
  await expect(row).not.toContainText(/Waiting|Looking up/);
}

/**
 * The places of the trip `tripId` other than those in `known`, as saved. By the trip's folder, since
 * these tests keep a second trip and the device may list either first.
 */
const madePlaces = async (page: Page, tripId: string, known: string[]) =>
  ((await storedTripJson(page, tripId)).places as unknown as Awaited<ReturnType<typeof savedPlaces>>).filter((p) => !known.includes(p.id));

const close = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

// ---- The setting kept

// timeline.md, "Looking up names automatically": kept on this device, for every trip.
test("Off is kept after a reload and in another trip, where places owed a lookup are then not asked about", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await page.goto("/");
  await keepTrip(page, settingsTrip);
  await keepTrip(page, walk);
  await page.goto(`/?trip=${settingsTrip.trip.id}`);
  await expect(page.getByRole("heading", { name: settingsTrip.trip.name, exact: true })).toBeVisible();
  await setLookup(page, "Off");

  await page.reload();
  await expect(page.getByRole("heading", { name: settingsTrip.trip.name, exact: true })).toBeVisible();
  await expectLookup(page, "Off");

  await reopen(page, walk.trip.name);
  await expectLookup(page, "Off");
  await expectNoMoreAsks(page, 0);
  await page.waitForTimeout(1500);
  expect(await poiAsks(page), "nothing asked about the places owed a lookup").toHaveLength(0);
});

// Revision 1, item 7, and revision 2: "Off holds for this session; the error says 'Couldn't keep
// this setting on this device: names will be looked up automatically again next time the app
// opens.'"; "the test reopens a trip in the same session".
test("a choice that could not be kept is said with its error, holds when another trip is opened, and is On again once the app opens again", async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value as Storage["setItem"];
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if ((window as unknown as { failKeeping?: boolean }).failKeeping === true) throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  await poiFromStart(page, { byPoint: walkAnswers });
  await page.goto("/");
  await keepTrip(page, settingsTrip);
  await keepTrip(page, walk);
  await page.goto(`/?trip=${settingsTrip.trip.id}`);
  await expect(page.getByRole("heading", { name: settingsTrip.trip.name, exact: true })).toBeVisible();
  await page.evaluate(() => Object.assign(window, { failKeeping: true }));

  await openSettings(page, "trip");
  await lookupChoice(page, "Off").click();
  await closeSheet(page);
  const notice = page.getByRole("alert").filter({ hasText: notKept });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("The quota has been exceeded (test)");
  await expectLookup(page, "Off");

  // Another trip in the same session: still Off, so its places owed a lookup are not asked about.
  await reopen(page, walk.trip.name);
  await expectLookup(page, "Off");
  await page.waitForTimeout(1500);
  expect(await poiAsks(page), "nothing asked while it holds Off").toHaveLength(0);

  // The app opens again: nothing was kept, so it is On, and the places owed are asked about.
  await page.reload();
  await expect(page.getByRole("heading", { name: walk.trip.name, exact: true })).toBeVisible();
  const [ask] = await expectAsks(page, 1, "asked once the app opened again, On");
  expect(carried(ask, owed)).toBe(true);
  await expectLookup(page, "On");
});

// ---- A photo import while it is Off

// "Choosing photos": no "Naming places…"; "Otherwise a new place": not asked, not owed; "After
// import": the line, and the places counted to name; "Name places": the rows' words; "Look up
// again" offered, no status line.
test("an import while it is Off asks nothing, never says 'Naming places…', says why in its summary, and leaves its places on 'Name places' with 'Look up again'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openWhileOff(page, tripOf("import-while-off", "Import while off", [{ place: bund, hhmm: "15:00" }]));
  await watchNaming(page);

  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await expect(summary(page)).toContainText(offLine);
  await expect(summary(page)).toContainText("2 places to name · 2 photos");
  await expect(summary(page)).not.toContainText(/offline|busy|didn't answer/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await namingWasSeen(page), "never said 'Naming places…'").toBe(false);
  expect(await poiAsks(page), "nothing asked").toEqual([]);

  // Saved unnamed, with no candidates and owed no lookup.
  const made = await madePlaces(page, "import-while-off", ["bund"]);
  expect(made).toHaveLength(2);
  for (const p of made) expect([p.name, p.candidates, p.lookUp]).toEqual([undefined, undefined, undefined]);

  await closeSummary(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  for (const row of await placeRows(page).all()) await expectNoneSuggested(row);
  await expect(statusLine(page)).toHaveCount(0);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expect(lookUpAgain(namePlaces(page))).toBeEnabled();
  await expectNoMoreAsks(page, 0);
});

// "Places made while Off are never looked up automatically, even after On; only 'Look up again'"
// (revision 1, item 6); "Turning it back On fires nothing".
test("places an import made while Off are not looked up on their own once it is On again, not on reopening nor back online; 'Look up again' asks about them once", async ({ page, context }) => {
  await poiFromStart(page, { otherwise: [] });
  await openWhileOff(page, tripOf("made-while-off", "Made while off", [{ place: bund, hhmm: "15:00" }]));
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
  await closeSummary(page);
  const made = await madePlaces(page, "made-while-off", ["bund"]);
  expect(made).toHaveLength(2);

  await setLookup(page, "On");
  await expectNoMoreAsks(page, 0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Made while off", exact: true })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await poiAsks(page), "nothing asked on reopening").toHaveLength(0);

  await goOffline(page, context);
  await context.setOffline(false);
  await expectNoMoreAsks(page, 0);

  await openTodo(page);
  await lookUpAgain(namePlaces(page)).click();
  const [ask] = await expectAsks(page, 1, "asked once the user asked");
  expect(carried(ask, made)).toBe(true);
  for (const row of await placeRows(page).all()) await expectNoneSuggested(row);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expectNoMoreAsks(page, 1);
});

// ---- A location history import while it is Off

// location-history.md, "What the app does": new places named "as an import names its new places";
// "The result": "the naming of new places in the same words as an import's summary".
test("a location history import while it is Off asks nothing about the places it makes, and says why", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await createTrip(page);
  await importFiles(page, fixturePaths());
  await closeSummary(page);
  await setLookup(page, "Off");
  // What the photo import asked, while it was On, has settled.
  await page.waitForTimeout(1000);
  const before = (await poiAsks(page)).length;

  await importFromMenu(page, gpxFile());
  await expect(result(page)).toBeVisible({ timeout: 30_000 });
  await expect(result(page)).toContainText("placed from location history");
  await expect(result(page)).toContainText(offLine);
  await expect(result(page)).not.toContainText(/offline|busy|didn't answer/);
  await expectNoMoreAsks(page, before);

  const atE = (await savedTrip(page)).tripJson.places.find((p) => close(p, spotE)) as { name?: string; lookUp?: boolean } | undefined;
  expect(atE, "a new place where the history says").toBeDefined();
  expect(atE?.name).toBeUndefined();
  expect(atE?.lookUp, "owed no lookup").toBeUndefined();
});

// ---- A trip opened while it is Off

// "When it looks": nothing on opening while Off; the rows' words; "Look up again" "offered while
// Off even when places are owed and nothing is running" (the plan).
test("a trip with places owed a lookup opened while Off asks nothing, shows no status line, its rows say 'No suggested names', and 'Look up again' is offered", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openWhileOff(page, walk);
  await expectNoMoreAsks(page, 0);

  await openTodo(page);
  await expect(statusLine(page)).toHaveCount(0);
  for (const row of [laneRow(page), alleyRow(page), quietRow(page), clearedRow(page)]) await expectNoneSuggested(row);
  // A row with candidates still offers them.
  await expect(candidateButtons(cornerRow(page))).toHaveCount(2);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expect(lookUpAgain(namePlaces(page))).toBeEnabled();
  // The places stay owed, for when it is On again.
  for (const p of owed) expect((await savedPlace(page, p.id))?.lookUp, p.id).toBe(true);
  await expectNoMoreAsks(page, 0);
});

// "on coming back online" nothing starts while Off; "Turning it back On fires nothing; places
// still owed resume at the next trip open or coming back online".
test("while Off nothing is asked on coming back online; turned On it asks nothing until the trip opens again, then asks once about the places still owed", async ({ page, context }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openWhileOff(page, walk);
  await goOffline(page, context);
  await openTodo(page);
  // Offline while Off: nothing is waiting for the network.
  await expect(statusLine(page)).toHaveCount(0);
  await expect(laneRow(page)).not.toContainText("Waiting for network");
  await backToTrip(page);
  await context.setOffline(false);
  await expectNoMoreAsks(page, 0);

  await setLookup(page, "On");
  await page.waitForTimeout(1000);
  expect(await poiAsks(page), "turning it On asks nothing").toHaveLength(0);

  await reopen(page, walk.trip.name);
  const [ask] = await expectAsks(page, 1, "asked once as the trip opened again, On");
  expect(carried(ask, owed)).toBe(true);
});

// ---- Turning it Off while something runs (revision 1, item 3)

// "a running to-do lookup finishes the ask already sent (its answer is applied), asks nothing
// more"; "the status line shows nothing".
test("turned Off while a to-do lookup is out, the ask already sent is applied and nothing more is asked", async ({ page }) => {
  await poiFromStart(page, { byPoint: twelveAnswers("found"), held: true });
  await openTrip(page, twelve);
  const [first] = await expectAsks(page, 1);
  expect(first?.points).toHaveLength(5);

  // The setting never waits for work running.
  await setLookup(page, "Off");
  await releasePoiAnswers(page);

  await openTodo(page);
  // The first ask's answer is applied: the first four stops offer their teahouse.
  for (let i = 0; i < 4; i++) await expect(candidateButtons(stopRow(page, i)), `stop ${String(i + 1)}`).toHaveCount(1);
  await expect(candidateButtons(stopRow(page, 4))).toHaveCount(2);
  await expectNoMoreAsks(page, 1);
  await page.waitForTimeout(1500);
  expect(await poiAsks(page), "nothing more asked").toHaveLength(1);
  await expect(statusLine(page)).toHaveCount(0);
  for (let i = 5; i < 12; i++) await expectNoneSuggested(stopRow(page, i));
  // Not asked, so still owed.
  for (const s of stops.slice(5)) expect((await savedPlace(page, s.id))?.lookUp, s.id).toBe(true);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
});

// "a pending retry timer is cancelled; the status line shows nothing".
test("turned Off while waiting to look again after a busy service, it does not look again and the busy line goes", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(/The place-lookup service is busy, looking again in \d+:\d\d/);
  await backToTrip(page);

  await setLookup(page, "Off");
  await openTodo(page);
  await expect(statusLine(page)).toHaveCount(0);
  await expect(lookAgainNow(page)).toHaveCount(0);
  await expectNoneSuggested(laneRow(page));
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();

  await page.clock.fastForward(61_000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 1);
});

// ---- "Look up again" while it is Off (revision 1, item 4)

// "A 'Look up again' ... while Off: one attempt"; it asks about every unnamed place on the list
// without candidates, owed or not; answers are applied by the usual rule.
test("'Look up again' while Off asks once about every row without candidates, offers what was found, and a row that found nothing says 'No suggested names'", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openWhileOff(page, walk);
  await openTodo(page);

  await lookUpAgain(namePlaces(page)).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [lane, alley, market, quiet, cleared])).toBe(true);
  await expect(candidateButtons(laneRow(page))).toHaveCount(2);
  await expect(candidateButtons(alleyRow(page))).toHaveCount(1);
  await expectNoneSuggested(quietRow(page));
  // Answered, so owed no more; the quiet place and the cleared one still have none, so it shows again.
  await expect.poll(async () => (await savedPlace(page, "quiet"))?.lookUp).toBeUndefined();
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expectNoMoreAsks(page, 1);
});

// "Busy/failed/no answer: no countdown, no retries; the status line says what happened in plain
// words with 'Look up again' again"; "Places stay owed".
test("'Look up again' while Off that finds the service busy says so with no countdown, offers 'Look up again' again, and never looks again on its own", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openWhileOff(page, walk);
  await expectNoMoreAsks(page, 0);
  await openTodo(page);

  await lookUpAgain(namePlaces(page)).click();
  await expectAsks(page, 1);
  await expect(statusLine(page)).toContainText(/busy/);
  await expect(statusLine(page)).not.toContainText(/looking again in/);
  await expect(lookAgainNow(page)).toHaveCount(0);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  // A busy service is never an error.
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.clock.fastForward(61_000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 1);
  expect((await savedPlace(page, "lane"))?.lookUp, "still owed").toBe(true);
});

test("'Look up again' while Off that gets no answer says so with no countdown and offers 'Look up again' again", async ({ page }) => {
  // Slower than the 3 seconds the fake is waited for: no answer.
  await poiFromStart(page, { otherwise: [], afterMs: 4500 });
  await openWhileOff(page, walk);
  await openTodo(page);

  await lookUpAgain(namePlaces(page)).click();
  await expectAsks(page, 1);
  await expect(statusLine(page)).toContainText(/didn't answer/, { timeout: 10_000 });
  await expect(statusLine(page)).not.toContainText(/looking again in/);
  await expect(lookAgainNow(page)).toHaveCount(0);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// "Offline: 'No network', with 'Look up again'; nothing starts by itself on coming back online."
test("'Look up again' while Off and offline asks nothing, says 'No network' with 'Look up again', and nothing starts back online", async ({ page, context }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openWhileOff(page, walk);
  await goOffline(page, context);
  await openTodo(page);

  await lookUpAgain(namePlaces(page)).click();
  await expect(statusLine(page)).toContainText("No network");
  await expect(statusLine(page)).not.toContainText("will look again");
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expectNoMoreAsks(page, 0);

  await context.setOffline(false);
  await expect(statusLine(page), "'No network' goes back online").toHaveCount(0);
  await expectNoMoreAsks(page, 0);
  await page.waitForTimeout(1000);
  expect(await poiAsks(page), "nothing back online").toHaveLength(0);

  await lookUpAgain(namePlaces(page)).click();
  await expectAsks(page, 1, "asked when the user asked again");
});

// ---- What the app marks owed on its own while it is Off (revision 1, item 5)

// "a place picked on the map saved without a name ... NOT marked owed while Off".
test("a point picked on the map for a row with no place while Off is saved owed no lookup, asked about neither now nor on reopening", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openEditTrip(page);
  await setLookup(page, "Off");
  const before = (await poiAsks(page)).length;

  await openTodo(page);
  await noPlace(page).getByRole("listitem").filter({ hasText: "15:20" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await pickPointAt(page, await bareMapPoint(page));

  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  const placeOf = async () => {
    const trip = await saved(page);
    const placeId = trip.logs.find((l) => l.id === "late")?.placeId;
    return (trip.places as { id: string; source: string; name?: string; lookUp?: boolean }[]).find((p) => p.id === placeId);
  };
  await expect.poll(async () => (await placeOf())?.source).toBe("manual");
  expect((await placeOf())?.lookUp, "owed no lookup").toBeUndefined();
  await expectNoneSuggested(placeRows(page).first());
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expectNoMoreAsks(page, before);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Taipei edits", exact: true })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await poiAsks(page), "nothing asked on reopening").toHaveLength(0);
});

// "Undo of 'No name needed' restores the place as it was, owed mark included, and nothing is asked
// while Off"; once On, the place still owed is asked about at the next open.
test("the note's Undo of 'No name needed' while Off puts back the owed mark and asks nothing; On and reopened, it is asked about", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  const trip = shanghaiTrip({ places: { lane: { lookUp: true } } });
  await openWhileOff(page, trip);
  await expectNoMoreAsks(page, 0);
  await openTodo(page);

  await noNameNeeded(shanghaiLaneRow(page)).click();
  await expect(shanghaiLaneRow(page)).toHaveCount(0);
  await undo(removedNote(page)).click();
  await expect(shanghaiLaneRow(page)).toBeVisible();
  await expect.poll(async () => shanghaiPlace(page, "lane")).toEqual({ ...shanghaiLane, lookUp: true });
  await expectNoMoreAsks(page, 0);
  await expectNoneSuggested(shanghaiLaneRow(page));

  await backToTrip(page);
  await setLookup(page, "On");
  await expectNoMoreAsks(page, 0);
  await reopen(page, trip.trip.name);
  const [ask] = await expectAsks(page, 1, "asked as the trip opened again, On");
  expect(carried(ask, [shanghaiLane])).toBe(true);
});

// ---- The same words everywhere (revision 1, items 1 and 9)

// photo-import.md, "Estimated place", "Naming from the row": the row "says what its 'Name places'
// row says about the name".
test("while Off, an owed place's Estimated place row and its Name places row both say 'No suggested names', not waiting", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openWhileOff(page, beijing({ palace: { id: "palace", lat: palace.lat, lng: palace.lng, source: "inferred", lookUp: true } }));
  await expectNoMoreAsks(page, 0);
  await openTodo(page);
  await expectNoneSuggested(estimatedRow(page, "10:00"));
  await expectNoneSuggested(nameRow(page, "10:00"));
});

// timeline.md, "Editing a log", the "To do" box: its words, and "Look up again" "shown when the
// list's own would be", which while Off is even while places are owed; it "asks about this one place".
test("while Off, a log's 'To do' box at an owed place says 'No suggested names' and offers 'Look up again', which asks about that one place", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: shanghaiLane, found: [tianzifang] }] });
  await openWhileOff(page, shanghaiTrip({ places: { lane: { lookUp: true }, alley: { lookUp: true } } }));
  await expectNoMoreAsks(page, 0);
  const box = todoBox(await openForm(page, "lane-1"));
  await expect(box).toContainText(noneSuggested);
  await expect(box).not.toContainText(/Waiting|Looking up/);
  await expect(lookUpAgain(box)).toBeVisible();

  await lookUpAgain(box).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [shanghaiLane])).toBe(true);
  await expect(box.getByRole("button", { name: "Tianzifang · Attraction · 12 m", exact: true })).toBeVisible();
  await expectNoMoreAsks(page, 1);
});

// ---- The user's own lookups stay (map.md, "What is sent"; the plan: "the user's own actions stay")

test("while Off, a search in 'Add a place' still searches, and 'Nearby places' in a log's form still asks", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openEditTrip(page);
  await setLookup(page, "Off");
  const before = (await poiAsks(page)).length;

  await openAddPlace(page);
  await answerSearches(page, [kiyomizu]);
  await placeField(page).fill("Kiyomizu");
  await expect(suggestion(page, "京都市")).toBeVisible();
  expect((await searchCalls(page)).length).toBeGreaterThan(0);
  await panel(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(panel(page)).toHaveCount(0);

  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await nearbyButton(form).click();
  await expectAsks(page, before + 1, "Nearby places asked once");
  await expect(form.getByRole("button", { name: "Tianzifang · Attraction · 12 m", exact: true })).toBeVisible();
});

// ---- Turned On again with places still owed

// "Look up again": offered when no lookup is running or due, "as after ... turned On".
test("turned On with places still owed, 'Look up again' is offered and asks about them once", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openWhileOff(page, walk);
  await setLookup(page, "On");
  await expectNoMoreAsks(page, 0);

  await openTodo(page);
  await expect(statusLine(page)).toHaveCount(0);
  await lookUpAgain(namePlaces(page)).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [lane, alley, market, quiet, cleared])).toBe(true);
  await expectNoMoreAsks(page, 1);
});

// timeline.md, "Editing a log": the box's "Look up again" asks about its one place, On as Off.
test("turned On with places still owed, a log's 'To do' box offers 'Look up again', which asks about that one place", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: shanghaiLane, found: [tianzifang] }] });
  await openWhileOff(page, shanghaiTrip({ places: { lane: { lookUp: true }, alley: { lookUp: true } } }));
  await setLookup(page, "On");
  const box = todoBox(await openForm(page, "lane-1"));

  await lookUpAgain(box).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [shanghaiLane])).toBe(true);
  await expect(box.getByRole("button", { name: "Tianzifang · Attraction · 12 m", exact: true })).toBeVisible();
  await expectNoMoreAsks(page, 1);
});

// "When it looks": one the user asked about and got no answer for "stays owed, so the app looks it
// up on its own once it is On".
test("a place asked about with 'Look up again' while Off and offline is looked up on its own once On and reopened", async ({ page, context }) => {
  await poiFromStart(page, { otherwise: [] });
  const trip = shanghaiTrip();
  await openWhileOff(page, trip);
  await goOffline(page, context);
  await openTodo(page);
  await lookUpAgain(namePlaces(page)).click();
  await expect(statusLine(page)).toContainText("No network");
  await context.setOffline(false);
  await backToTrip(page);
  await setLookup(page, "On");
  await expectNoMoreAsks(page, 0);

  await reopen(page, trip.trip.name);
  const [ask] = await expectAsks(page, 1, "asked once as the trip opened again");
  expect(ask?.points.length).toBeGreaterThan(0);
  await expectNoMoreAsks(page, 1);
});

// ---- The ask already sent comes back without an answer after it was turned Off

for (const how of ["busy", "offline"] as const) {
  test(`turned Off while a to-do lookup is out that comes back ${how}, there is no line, no error and no retry`, async ({ page, context }) => {
    await page.clock.install();
    const fails = how === "busy" ? busyFailure : brokenFailure;
    await poiFromStart(page, { byPoint: [{ at: lane, fails }], held: true });
    await openTrip(page, walk);
    await expectAsks(page, 1);
    await setLookup(page, "Off");
    if (how === "offline") await goOffline(page, context);
    await releasePoiAnswers(page);

    await openTodo(page);
    await expect(lookUpAgain(namePlaces(page))).toBeVisible();
    await expect(statusLine(page)).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    if (how === "offline") await context.setOffline(false);
    await page.clock.fastForward(11 * 60_000);
    await expectNoMoreAsks(page, 1);
  });
}

test("'Look up again' while Off that fails for another reason says so in the bar with no countdown, the error once, and offers 'Look up again' again", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: brokenFailure });
  await openWhileOff(page, walk);
  await openTodo(page);

  await lookUpAgain(namePlaces(page)).click();
  await expectAsks(page, 1);
  await expect(statusLine(page)).toHaveText("Couldn't look up names");
  expect(await shownBackground(statusLine(page))).not.toBe("transparent");
  await expect(lookAgainNow(page)).toHaveCount(0);
  await expect(lookUpAgain(namePlaces(page))).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(1);
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 1);
  await expect(page.getByRole("alert")).toHaveCount(1);
});

// ---- Places placed by hand while Off, and what still asks

const savedPlaceOf = async (page: Page, logId: string) => {
  const trip = await saved(page);
  const placeId = trip.logs.find((l) => l.id === logId)?.placeId;
  return (trip.places as { id: string; source: string; name?: string; lookUp?: boolean }[]).find((p) => p.id === placeId);
};

test("a log moved to a point picked in its edit form while Off is at a place owed no lookup, and nothing is asked", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openEditTrip(page);
  await setLookup(page, "Off");
  const before = (await poiAsks(page)).length;
  const was = await savedPlaceOf(page, "morning");

  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await pickPoint(page).click();
  await pickPointAt(page, await bareMapPoint(page));
  await saveButton(form).click();

  await expect.poll(async () => (await savedPlaceOf(page, "morning"))?.id).not.toBe(was?.id);
  const made = await savedPlaceOf(page, "morning");
  expect([made?.source, made?.name, made?.lookUp]).toEqual(["manual", undefined, undefined]);
  await expectNoMoreAsks(page, before);
});

// map.md, "What is sent": "what is there" at a point picked still runs, as part of the picking.
test("while Off, 'Add a place' at a picked point still asks what is there, and the place added unnamed is owed no lookup", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openEditTrip(page);
  await setLookup(page, "Off");
  const before = (await poiAsks(page)).length;
  const known = (await saved(page)).places.length;

  await openAddPlace(page);
  await startPicking(page);
  await tapAt(page, await bareMapPoint(page));
  await expect.poll(async () => (await whatIsAtCalls(page)).length, { message: "what is there was asked" }).toBe(1);
  await panel(page).getByRole("button", { name: "Add", exact: true }).click();

  await expect.poll(async () => (await saved(page)).places.length).toBe(known + 1);
  const made = (await saved(page)).places.at(-1) as { source: string; name?: string; lookUp?: boolean };
  expect([made.source, made.name, made.lookUp]).toEqual(["manual", undefined, undefined]);
  await expectNoMoreAsks(page, before);
});

// ---- The setting itself

test("a choice of On that could not be kept is said in the shorter words", async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")?.value as Storage["setItem"];
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if ((window as unknown as { failKeeping?: boolean }).failKeeping === true) throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  await openEditTrip(page);
  await setLookup(page, "Off");
  await page.evaluate(() => Object.assign(window, { failKeeping: true }));
  await setLookup(page, "On");

  const notice = page.getByRole("alert").filter({ hasText: "Couldn't keep this setting on this device" });
  await expect(notice).toBeVisible();
  await expect(notice).not.toContainText("next time the app opens");
});

// timeline.md, "Looking up names automatically": "It changes nothing in the trip, so it never waits."
test("the setting can be changed while an import is naming places", async ({ page }) => {
  await poiFromStart(page, { otherwise: [], held: true });
  await page.goto("/");
  await createTrip(page);
  await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));
  await expect(page.getByText("Naming places…")).toBeVisible();

  await openSettings(page, "trip");
  await expect(lookupChoice(page, "Off")).toBeEnabled();
  await lookupChoice(page, "Off").click();
  await expect(lookupChoice(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Naming places…")).toBeVisible();
  await closeSheet(page);
  await releasePoiAnswers(page);
  await expect(summary(page)).toBeVisible({ timeout: 30_000 });
});
