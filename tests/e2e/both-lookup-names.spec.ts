import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { backToTrip, openTodo, todoButton } from "./edit-helpers";
import { chooseImport, fixturePaths } from "./import-helpers";
import { goOffline } from "./map-helpers";
import { brokenFailure, busyFailure, busyLine, carried, expectAsks, failedLine, foundNote, lookAgainNow, lookUpAgain, namePlaces, offlineLine, poiAsks, poiFromStart, setPoi, shownBackground, statusLine, typeAName, type Candidate, type PointAnswer, type PoiSetup } from "./poi-helpers";
import { tianzifang, dapuqiao, shikumen, xintiandi, tripOf, stops, lane, corner, alley, market, quiet, cleared, bund, walk, owed, walkAnswers, twelve, twelveAnswers, openTrip, card, rowAt, laneRow, cornerRow, alleyRow, quietRow, clearedRow, stopRow, candidateButtons, dapuqiaoButton, savedPlaces, savedPlace, expectWaiting, expectOffered, expectNotLooking, expectNoMoreAsks } from "./lookup-names-shared";

// Looking up names on the to-do list, and what an import says when the service is busy:
// - spec/features/photo-import.md, "Dealing with the to-do list", "Name places": the rows'
//   words, "Looking up names" (the places owed a lookup, asked about all at once and applied by
//   the import's rule, each ask's answer saved at once, one lookup at a time applied to the trip as
//   it is when the answer comes), "When it looks" (when the trip opens and when the device comes
//   back online; again after 1, 3, 10 and every 10 minutes while the trip is open; waiting while
//   an import runs) and "One status line" (looking, busy, not answering, failed, partly done,
//   offline; "Look again now"; none in the demo). The app names no place on its own ("Placing
//   photos"), so no lookup shows the note "Found names …" or counts names found on the line;
// - spec/features/photo-import.md, "Placing photos" and "After import" (a busy service or one that
//   does not answer is a line of the summary, not an error; the places it left are owed a lookup);
// - spec/features/map.md, "What is sent", "A busy service" and "Asking for many places at once";
// - spec/trip-format.md, "trip.json" (`lookUp: true` on a place owed a lookup);
// - spec/principles.md: working offline, and nothing silently dropped.
// The rules with many cases are in src/ui/lookup-schedule.test.ts (the delays, the countdown and
// the line's words), src/providers/points-of-interest.test.ts (one ask for many places),
// tests/run-import.test.ts (an import's asks of 5) and src/storage/trip-file.test.ts (the mark).
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - at the top of the "Name places · N" group, an element with role "status" holding the line:
//   "Looking up names for 3 places…" (a grey bar with a spinner), "The place-lookup service is
//   busy, looking again in 0:59", "The place-lookup service didn't answer, looking again in 0:59",
//   "Couldn't look up names, looking again in 0:59" (the to-do button's orange), "No network, will
//   look again when connected"; while waiting
//   it holds the button "Look again now"; no line when nothing is going on;
// - a row owed a lookup says "Looking up", "Waiting" or "Waiting for network" by the line; a row
//   without candidates and owed none says "No nearby place found"; no row has "Look up again";
// - a non-busy failure is an alert holding "something went wrong with the map service", with
//   "View details".
//
// The fake points of interest are reached as tests/e2e/poi-helpers.ts says. The page's clock is
// Playwright's where the minutes matter: it runs on by itself, and `fastForward` jumps it.
// The device is set to English, so names asked for in the device's language would be told apart from
// the places' own (spec/features/map.md, "Points of interest need no key").
test.use({ timezoneId: "Asia/Shanghai", locale: "en-US" });
const marketRow = (page: Page) => rowAt(page, "12:00");
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

/** The colours the to-do button is drawn in: its background and its border. */
const todoOranges = async (page: Page) => {
  const button = todoButton(page);
  return [await shownBackground(button), await button.evaluate((el) => getComputedStyle(el).borderTopColor)];
};
/** The colours a status line is drawn in: what shows behind it and its borders. */
const lineColours = async (line: Locator) => [
  await shownBackground(line),
  ...(await line.evaluate((el) => {
    const style = getComputedStyle(el);
    return [
      ...(parseFloat(style.borderTopWidth) > 0 ? [style.borderTopColor] : []),
      ...(parseFloat(style.borderLeftWidth) > 0 ? [style.borderLeftColor] : []),
    ];
  })),
];

const mapError = "something went wrong with the map service";

/**
 * Counts every alert holding `text` that the page ever shows, from before the app loads: a notice
 * that went and came back, or was replaced by a new one, counts again. Call before the page loads.
 */
async function watchAlerts(page: Page, text: string): Promise<void> {
  await page.addInitScript((text: string) => {
    const seen = new WeakSet<Element>();
    let shown = 0;
    const look = () => {
      for (const el of document.querySelectorAll('[role="alert"]')) {
        if (!seen.has(el) && el.textContent.includes(text)) {
          seen.add(el);
          shown += 1;
        }
      }
    };
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["role"] });
    Object.assign(window, { alertsShown: () => shown });
  }, text);
}
const alertsShown = (page: Page) => page.evaluate(() => (window as unknown as { alertsShown: () => number }).alertsShown());

interface Point {
  lat: number;
  lng: number;
}
type LosingWindow = Window & {
  networkIsGone?: boolean;
  pointsOfInterest?: { answer(found: (point: Point) => Candidate[], afterMs?: number): void; fail(error: Error | undefined): void };
};

/**
 * From now on answers as the walk's answers, after `afterMs`, until the network goes
 * (`loseNetwork`): then an ask still out fails as a fetch does when the connection drops.
 */
async function answerUntilNetworkGone(page: Page, afterMs: number): Promise<void> {
  await page.evaluate(({ answers, afterMs }) => {
    const w = window as LosingWindow;
    const fake = w.pointsOfInterest;
    if (!fake) throw new Error("No fake points of interest on window.pointsOfInterest");
    const same = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
    fake.fail(undefined);
    fake.answer((point) => {
      if (w.networkIsGone === true) throw new TypeError("Failed to fetch");
      const hit = answers.find((a) => same(a.at, point));
      return hit && "found" in hit ? hit.found : [];
    }, afterMs);
  }, { answers: walkAnswers, afterMs });
}

/** The device loses its network: the browser goes offline, and an ask still out fails. */
async function loseNetwork(page: Page, context: BrowserContext): Promise<void> {
  await goOffline(page, context);
  await page.evaluate(() => {
    (window as LosingWindow).networkIsGone = true;
  });
}

// ---- Opening a trip

// "Looking up names": "The app looks them up all at once ... applies each answer by the import's
// rule ... the candidates found become the row's ... and the app names no place on its own; with
// none the row stays, "No nearby place found"". "When it looks": "When the trip opens".
test("opening a trip asks once about every place owed a lookup, in one ask, and offers or leaves each by the import's rule, naming none", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, walk);

  const [ask] = await expectAsks(page, 1);
  // Only the places owed a lookup: not the one with candidates, the cleared name or the named one.
  expect(carried(ask, owed)).toBe(true);
  // map.md, "Points of interest need no key": each thing's own name, whatever the device's language
  // (this file runs on a device set to English).
  expect(ask?.options.names).toBe("local");

  // Answered, they are owed nothing more, whatever was found; none is named.
  await expect.poll(async () => (await savedPlace(page, "quiet"))?.lookUp).toBeUndefined();
  expect(await savedPlace(page, "lane")).toEqual({ id: "lane", lat: lane.lat, lng: lane.lng, source: "inferred", candidates: [tianzifang, dapuqiao] });
  expect(await savedPlace(page, "alley")).toEqual({ id: "alley", lat: alley.lat, lng: alley.lng, source: "manual", candidates: [shikumen] });
  expect(await savedPlace(page, "market")).toEqual({ id: "market", lat: market.lat, lng: market.lng, source: "inferred", candidates: [xintiandi, dapuqiao] });
  expect(await savedPlace(page, "quiet")).toEqual({ id: "quiet", lat: quiet.lat, lng: quiet.lng, source: "inferred" });
  expect(await savedPlace(page, "corner")).toEqual(corner);
  expect(await savedPlace(page, "cleared")).toEqual(cleared);
  await expect(card(page, "alley-log")).toContainText("31.224, 121.446");
  await expect(foundNote(page)).toHaveCount(0);

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 6", exact: true })).toBeVisible();
  await expectOffered(page);
  await expect(alleyRow(page)).toContainText("A place nearby");
  await expect(marketRow(page)).toContainText("Several places nearby");
  await expect(candidateButtons(marketRow(page))).toHaveText(["Xintiandi · Attraction · 45 m", dapuqiaoButton]);
  await expectNotLooking(quietRow(page));
  await expectNotLooking(clearedRow(page));
  // "When a lookup ends with nothing left to look up, the bar goes."
  await expect(statusLine(page)).toHaveCount(0);
  await shot(page, "lookup-offered.png");

  // A point picked by hand keeps its source when the user names it.
  await candidateButtons(alleyRow(page)).click();
  await expect(alleyRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "alley"))?.name).toBe("Shikumen House");
  expect(await savedPlace(page, "alley")).toEqual({ id: "alley", lat: alley.lat, lng: alley.lng, name: "Shikumen House", providerId: "osm:W3003", source: "manual" });
});

// ---- Looking

// "looking: a grey bar with a spinner, "Looking up names for 3 places…"; those rows say "Looking
// up""; "Only one lookup runs at a time, and it is applied to the trip as it is when the answer
// comes, so the user's edits meanwhile stand; while it saves, the trip's other actions wait".
test("while it looks, the line says how many places it looks up names for and their rows say 'Looking up'; an edit made meanwhile stands", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  const oranges = await todoOranges(page);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  // Answers take a moment now, so the test can look while the ask is out.
  await setPoi(page, { byPoint: walkAnswers, afterMs: 2500 });
  await lookAgainNow(page).click();
  // The user names the corner while the ask is out: the list does not wait for an ask.
  await candidateButtons(cornerRow(page)).filter({ hasText: "Jing'an Corner Café" }).click();
  await expect(cornerRow(page)).toHaveCount(0);

  await expect(statusLine(page)).toContainText("Looking up names for 4 places…");
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expect(row).toContainText("Looking up");
  await expect(clearedRow(page)).not.toContainText("Looking up");
  // A grey bar, not the busy one's orange.
  for (const colour of await lineColours(statusLine(page))) expect(oranges).not.toContain(colour);
  await shot(page, "lookup-looking.png");

  await expect(candidateButtons(laneRow(page))).toHaveCount(2, { timeout: 10_000 });
  await expectOffered(page);
  await expect(statusLine(page)).toHaveCount(0);
  expect((await poiAsks(page)).length).toBe(2);
  // Both stand: the user's name for the corner, and the candidates the answer brought.
  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang, dapuqiao]);
  expect(await savedPlace(page, "corner")).toMatchObject({ name: "Jing'an Corner Café", providerId: "osm:N2001" });
  expect((await savedPlace(page, "corner"))?.candidates).toBeUndefined();
  await backToTrip(page);
  await expect(card(page, "corner-log")).toContainText("Jing'an Corner Café");
  await expect(card(page, "lane-log")).toContainText("31.208, 121.464");
});

// ---- A busy service

// "busy, before anything was found: an orange bar, the to-do button's orange, "The place-lookup
// service is busy, looking again in 0:59", counting down each second, with "Look again now"; the
// rows say "Waiting""; "A busy service ... is never shown as an error"; "When it looks": "again
// after 1 minute, then 3, then 10, then every 10 minutes".
test("a busy service shows the orange line counting down, rows 'Waiting', no error, and asks again after 1, 3, 10 and 10 minutes", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  const [first] = await expectAsks(page, 1);
  expect(carried(first, owed)).toBe(true);
  const oranges = await todoOranges(page);

  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expectWaiting(row);
  await expectNotLooking(clearedRow(page));
  await expect(cornerRow(page)).toContainText("Several places nearby");
  await expect(cornerRow(page)).not.toContainText("Waiting");
  await expect(lookUpAgain(namePlaces(page))).toHaveCount(0);
  await expect(typeAName(laneRow(page))).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  // The to-do button's orange.
  expect((await lineColours(statusLine(page))).some((c) => oranges.includes(c)), "the busy line is in the to-do button's orange").toBe(true);
  await shot(page, "lookup-busy.png");

  // Counting down each second.
  await page.clock.fastForward(30_000);
  await expect(statusLine(page)).toContainText(busyLine(30));
  await page.clock.fastForward(25_000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(6_000);
  const asks = await expectAsks(page, 2, "asked again after a minute");
  expect(carried(asks[1], owed)).toBe(true);

  // Then 3 minutes.
  await expect(statusLine(page)).toContainText(busyLine(180));
  await page.clock.fastForward(170_000);
  await expectNoMoreAsks(page, 2);
  await page.clock.fastForward(11_000);
  await expectAsks(page, 3, "asked again after 3 more minutes");

  // Then 10, and every 10 after.
  await expect(statusLine(page)).toContainText(busyLine(600));
  await page.clock.fastForward(590_000);
  await expectNoMoreAsks(page, 3);
  await page.clock.fastForward(11_000);
  await expectAsks(page, 4, "asked again after 10 more minutes");
  await expect(statusLine(page)).toContainText(busyLine(600));
  await page.clock.fastForward(590_000);
  await expectNoMoreAsks(page, 4);
  await page.clock.fastForward(11_000);
  await expectAsks(page, 5, "asked again after 10 more minutes again");
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Still owed, as saved.
  for (const p of owed) expect((await savedPlace(page, p.id))?.lookUp).toBe(true);
});

// "failed for another reason, before anything was found: the same bar, "Couldn't look up names,
// looking again in 0:59", and the error once, in plain words"; map.md, "A busy service": "with the
// service's status code at most".
test("another failure shows 'Couldn't look up names' counting down, and the error once, in plain words", async ({ page }) => {
  await page.clock.install();
  await watchAlerts(page, mapError);
  await poiFromStart(page, { fail: brokenFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);

  const notice = page.getByRole("alert").filter({ hasText: "something went wrong with the map service" });
  await expect(notice).toHaveCount(1);
  await notice.getByRole("button", { name: "View details" }).click();
  await expect(notice).toContainText("Overpass answered 500");
  await openTodo(page);
  await expect(statusLine(page)).toContainText(failedLine(60));
  await expectWaiting(laneRow(page));
  await shot(page, "lookup-failed.png");
  const dismiss = notice.getByRole("button", { name: "Dismiss" });
  const dismissable = (await dismiss.count()) > 0;
  if (dismissable) await dismiss.click();

  // Failing again a minute later, it is not said again.
  await page.clock.fastForward(61_000);
  await expectAsks(page, 2);
  await expect(statusLine(page)).toContainText(failedLine(180));
  await page.waitForTimeout(500);
  await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(dismissable ? 0 : 1);
  // Once in all: not shown again, nor replaced by a notice of its own, across both failures.
  expect(await alertsShown(page), "the error was shown once across both failures").toBe(1);
  // Nor on a third.
  await page.clock.fastForward(181_000);
  await expectAsks(page, 3);
  await page.waitForTimeout(500);
  expect(await alertsShown(page), "the error was shown once across three failures").toBe(1);
});

// ---- Partly done

// map.md, "Asking for many places at once": "up to 5 places in one ask ... each ask's answer is
// applied as it comes". Nothing is named, so the line says what stopped the rest.
test("when a later ask is busy, what the earlier asks found is offered and only the rest wait", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { byPoint: twelveAnswers("busy") });
  await openTrip(page, twelve);

  const asks = await expectAsks(page, 3);
  expect(asks.map((a) => a.points.length)).toEqual([5, 5, 2]);
  expect(carried(asks[0], stops.slice(0, 5))).toBe(true);
  expect(carried(asks[1], stops.slice(5, 10))).toBe(true);
  expect(carried(asks[2], stops.slice(10))).toBe(true);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Name places · 12", exact: true })).toBeVisible();
  for (let i = 0; i < 4; i++) await expect(candidateButtons(stopRow(page, i))).toHaveText([`Stop ${String(i + 1)} Teahouse · Café · 8 m`]);
  await expect(stopRow(page, 4)).toContainText("Several places nearby");
  for (let i = 5; i < 10; i++) await expectNotLooking(stopRow(page, i));
  for (const i of [10, 11]) await expectWaiting(stopRow(page, i));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "lookup-partly-done.png");

  // A minute on the service answers: the rest are offered theirs.
  await setPoi(page, { byPoint: twelveAnswers("found") });
  await page.clock.fastForward(61_000);
  const later = await expectAsks(page, 4);
  expect(carried(later[3], stops.slice(10))).toBe(true);
  for (const i of [10, 11]) await expect(candidateButtons(stopRow(page, i))).toHaveText([`Stop ${String(i + 1)} Teahouse · Café · 8 m`]);
  await expect(statusLine(page)).toHaveCount(0);
  await expect(foundNote(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Name places · 12", exact: true })).toBeVisible();
});

// "failed for another reason ...: ... and the error once", when an earlier ask did answer.
test("when a later ask fails otherwise, the line says it couldn't look up names, what was found is offered, and the error is said once", async ({ page }) => {
  await page.clock.install();
  await watchAlerts(page, mapError);
  const broken = twelveAnswers("busy").map((a): PointAnswer => ("fails" in a ? { at: a.at, fails: brokenFailure } : a));
  await poiFromStart(page, { byPoint: broken });
  await openTrip(page, twelve);
  await expectAsks(page, 3);

  await openTodo(page);
  await expect(statusLine(page)).toContainText(failedLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  for (let i = 0; i < 4; i++) await expect(candidateButtons(stopRow(page, i))).toHaveCount(1);
  for (const i of [10, 11]) await expectWaiting(stopRow(page, i));
  await expect(page.getByRole("alert").filter({ hasText: mapError })).toHaveCount(1);
  await shot(page, "lookup-partly-done-failed.png");

  // Failing again a minute later, the error is not said again.
  await page.clock.fastForward(61_000);
  await expectAsks(page, 4);
  await expect(statusLine(page)).toContainText(failedLine(180));
  await page.waitForTimeout(500);
  expect(await alertsShown(page), "the error was shown once across both lookups").toBe(1);
});

// ---- Offline

// "offline: "No network, will look again when connected"; the rows say "Waiting for network"";
// "When it looks": "when the device comes back online, once"; spec/principles.md, working offline.
test("offline, the line says it will look again when connected and rows wait for a network; back online it asks once", async ({ page, context }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  await goOffline(page, context);
  await page.clock.fastForward(61_000);
  await expect(statusLine(page)).toContainText(offlineLine);
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expect(row).toContainText("Waiting for network");
  await expectNotLooking(clearedRow(page));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNoMoreAsks(page, 1);
  await shot(page, "lookup-offline.png");
  // Offline it never asks, however long it waits.
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 1);

  await setPoi(page, { byPoint: walkAnswers });
  await context.setOffline(false);
  const asks = await expectAsks(page, 2, "asked once back online");
  expect(carried(asks[1], owed)).toBe(true);
  await expect(statusLine(page)).toHaveCount(0);
  await expectOffered(page);
  await expect(foundNote(page)).toHaveCount(0);
  // Nothing left to look up: the schedule has ended.
  await page.clock.fastForward(11 * 60_000);
  await expectNoMoreAsks(page, 2);
});

// "offline, before or during an ask: "No network, will look again when connected"; the rows say
// "Waiting for network". A network lost during an ask is not an error"; "When it looks": "when the
// device comes back online, once".
test("a network lost while an ask is out shows the offline line, rows waiting for a network, and no error; back online it asks once", async ({ page, context }) => {
  await watchAlerts(page, mapError);
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, walk);
  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));

  await answerUntilNetworkGone(page, 2500);
  await lookAgainNow(page).click();
  await expect(statusLine(page)).toContainText("Looking up names for 4 places…");
  await loseNetwork(page, context);

  await expect(statusLine(page)).toContainText(offlineLine, { timeout: 10_000 });
  await expect(statusLine(page)).not.toContainText(/Couldn't look up names|busy|didn't answer/);
  for (const row of [laneRow(page), alleyRow(page), marketRow(page), quietRow(page)]) await expect(row).toContainText("Waiting for network");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await alertsShown(page), "a lost network is not an error").toBe(0);
  await expectNoMoreAsks(page, 2);
  for (const p of owed) expect((await savedPlace(page, p.id))?.lookUp).toBe(true);
  await shot(page, "lookup-network-lost.png");

  await setPoi(page, { byPoint: walkAnswers });
  await context.setOffline(false);
  const asks = await expectAsks(page, 3, "asked once back online");
  expect(carried(asks[2], owed)).toBe(true);
  await expectOffered(page);
  await expectNoMoreAsks(page, 3);
});

// ---- After an import

// "Placing photos": "An ask that fails, is busy or does not answer leaves its places ...
// unnamed"; "After import": "when the service was busy or did not answer, a line, not an error:
// "The place-lookup service is busy, so the app will look again for the places left to name"
// ("didn't answer" in place of "is busy")"; trip-format.md: those places carry `lookUp: true`.
for (const [kind, setup, line] of [
  ["busy", { fail: busyFailure }, "The place-lookup service is busy, so the app will look again for the places left to name"],
  ["not answering", { otherwise: [tianzifang], afterMs: 60_000 }, "The place-lookup service didn't answer, so the app will look again for the places left to name"],
] as const satisfies readonly (readonly [string, PoiSetup, string])[]) {
  test(`an import whose lookup is ${kind} says so in a line, not an error, and its new places are owed a lookup`, async ({ page }) => {
    await poiFromStart(page, setup);
    await openTrip(page, tripOf("import-here", "Import here", [{ place: bund, hhmm: "15:00" }]));
    await chooseImport(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

    const summary = page.getByRole("dialog", { name: /photos? imported$/ });
    await expect(summary).toBeVisible({ timeout: 30_000 });
    await expect(summary).toContainText(line);
    await expect(summary).toContainText("2 places to name · 2 photos");
    await expect(summary).not.toContainText("Couldn't look up");
    await expect(summary.getByRole("button", { name: "View details" })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await shot(page, `lookup-import-${kind.replace(" ", "-")}.png`);
    const made = (await savedPlaces(page)).filter((p) => p.id !== "bund");
    expect(made).toHaveLength(2);
    for (const p of made) expect(p.lookUp).toBe(true);
  });
}
