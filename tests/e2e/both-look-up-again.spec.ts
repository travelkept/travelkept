import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { openTodo } from "./edit-helpers";
import { busyFailure, busyLine, carried, expectAsks, lookAgainNow, lookUpAgain, namePlaces, placeRows, poiFromStart, statusLine } from "./poi-helpers";
import { boxesNow } from "./layout-helpers";
import { tianzifang, dapuqiao, shikumen, xintiandi, lane, corner, market, cleared, bund, olderWalk, toAsk, walkAnswers, openTrip, laneRow, cornerRow, marketRow, clearedRow, askedRows, candidateButtons, button, savedPlaces, savedPlace, expectNotLooking, expectNoMoreAsks } from "./look-up-again-shared";

// "Look up again" on the to-do list:
// - spec/features/photo-import.md, "Dealing with the to-do list", "Name places": "Without
//   candidates ... The user can have such rows looked up again ("Look up again")"; "Look up
//   again" (shown when the group has rows without candidates and no place on the list is owed a
//   lookup, at the top of the group where the status line would be; asks about every unnamed
//   place on the list with no candidates, however it came to have none; marks them owed, saved;
//   looks them up as "Look again now" does; answers applied by the usual rule; not in the demo;
//   waits while the trip has other work running); "Looking up names", "When it looks" and "One
//   status line" (what the lookup it starts says and does);
// - spec/trip-format.md, "trip.json" (`lookUp: true`, "including one the user asked to look up
//   again");
// - spec/principles.md: working offline, and nothing silently dropped.
// The rule of which places it marks is in src/domain/place-names.test.ts
// ("placesToLookUpAgain and markToLookUpAgain").
//
// What the screen is expected to offer, by role and name: a button "Look up again" in the "Name
// places · N" group, above its rows (and above "Name places with an assistant"), disabled while the
// trip has other work running. The rest is as tests/e2e/both-lookup-names.spec.ts says: the status
// line (role "status") at the top of the group, the rows' "Looking up", "Waiting", "Waiting for
// network" and "No nearby place found", and no "Found names" note, since the app names no
// place on its own.
//
// The trips here are as one saved before the mark existed: their unnamed places carry no `lookUp`
// and no candidates, so opening them asks nothing.
test.use({ timezoneId: "Asia/Shanghai" });
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

// ---- When it shows

// "Places saved before the mark existed carry none and are not looked up by the app on its own";
// "Look up again": "When the group has rows without candidates and no place on the list is owed a
// lookup, a "Look up again" button sits at the top of the group, where the status line would be."
test("a trip saved before the mark asks nothing as it opens, and 'Look up again' sits at the top of 'Name places'", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);

  await expectNoMoreAsks(page, 0);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  await expect(button(page)).toBeVisible();
  await expect(button(page)).toBeEnabled();
  await expect(statusLine(page)).toHaveCount(0);
  for (const row of askedRows(page)) {
    await expectNotLooking(row);
    // On the group, not on a row.
    await expect(lookUpAgain(row)).toHaveCount(0);
  }

  // At the top of the group: above its rows and above "Name places with an assistant".
  const assistant = namePlaces(page).getByRole("button", { name: "Name places with an assistant", exact: true });
  await expect(assistant).toBeVisible();
  // Read together, so a list still scrolling cannot move one between the reads.
  const [top, firstRow, assistantBox] = await boxesNow(button(page), placeRows(page).first(), assistant);
  expect(top?.y ?? Infinity, "above the rows").toBeLessThan(firstRow?.y ?? -Infinity);
  expect(top?.y ?? Infinity, "above the assistant's button").toBeLessThan(assistantBox?.y ?? -Infinity);

  // Opening asked nothing, and marked nothing.
  for (const p of toAsk) expect((await savedPlace(page, p.id))?.lookUp).toBeUndefined();
  await button(page).scrollIntoViewIfNeeded();
  await shot(page, "look-up-again-button.png");
});

// ---- Pressing it

// "It asks about every unnamed place on the list that has no candidates, however it came to have
// none: never asked, answered with nothing found, a name the user cleared ... It marks them as
// owed a lookup ... and looks them up as "Look again now" does"; "Looking up names": "The app looks
// them up all at once ... in as few asks of the service as it can"; "Because the user asked, each
// answer is applied by the usual rule: the candidates become the row's choices"; the app names no
// place on its own. "One status line": "while looking: "Looking up names for 3 places…"".
test("pressing it asks once about every row without candidates, and offers each its choices, one place within 30 m included, naming none", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers, afterMs: 1500 });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  await expect(statusLine(page)).toContainText("Looking up names for 3 places…");
  for (const row of askedRows(page)) await expect(row).toContainText("Looking up");
  await expect(cornerRow(page)).not.toContainText("Looking up");
  await expect(button(page)).toHaveCount(0);
  await shot(page, "look-up-again-looking.png");

  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, toAsk), "one ask carrying every place without candidates").toBe(true);

  // Every row stays and offers what was found: the cleared place its one close place too.
  await expect(laneRow(page)).toContainText("Several places nearby");
  await expect(candidateButtons(laneRow(page))).toHaveText(["Tianzifang · Attraction · 12 m", "Dapuqiao Station · Station · 64 m"]);
  await expect(clearedRow(page)).toContainText("A place nearby");
  await expect(clearedRow(page)).not.toContainText("not close enough");
  await expect(candidateButtons(clearedRow(page))).toHaveText(["Shikumen House · Museum · 9 m"]);
  await expect(marketRow(page)).toContainText("Several places nearby");
  await expect(candidateButtons(marketRow(page))).toHaveText(["Xintiandi · Attraction · 45 m", "Dapuqiao Station · Station · 64 m"]);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  // Every row offers candidates: nothing left to look up again, and no line.
  await expect(button(page)).toHaveCount(0);
  await expect(statusLine(page)).toHaveCount(0);
  await expectNoMoreAsks(page, 1);

  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang, dapuqiao]);
  expect(await savedPlace(page, "lane")).toEqual({ id: "lane", lat: lane.lat, lng: lane.lng, source: "inferred", candidates: [tianzifang, dapuqiao] });
  expect(await savedPlace(page, "cleared")).toEqual({ id: "cleared", lat: cleared.lat, lng: cleared.lng, source: "search", candidates: [shikumen] });
  expect(await savedPlace(page, "market")).toEqual({ id: "market", lat: market.lat, lng: market.lng, source: "inferred", candidates: [xintiandi, dapuqiao] });

  // Tapping the one offered names the place, which keeps its source.
  await candidateButtons(clearedRow(page)).click();
  await expect(clearedRow(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "cleared"))?.name).toBe("Shikumen House");
  expect(await savedPlace(page, "cleared")).toEqual({ id: "cleared", lat: cleared.lat, lng: cleared.lng, name: "Shikumen House", providerId: "osm:W3003", source: "search" });
});

// "looks them up as "Look again now" does: the same asks, status line, waits while busy and looks
// again on the same schedule, the rows saying what looking up says about them"; "One status line":
// "busy ... "The place-lookup service is busy, looking again in 0:59" ... with "Look again now";
// the rows say "Waiting""; "It marks them as owed a lookup, saved with each place";
// spec/trip-format.md: `lookUp: true` "including one the user asked to look up again".
test("a busy service after pressing shows the busy line and rows 'Waiting', keeps the marks across a reload, and looks again after a minute", async ({ page }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openTrip(page, olderWalk);
  await expectNoMoreAsks(page, 0);
  await openTodo(page);

  await button(page).click();
  const [first] = await expectAsks(page, 1);
  expect(carried(first, toAsk)).toBe(true);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(lookAgainNow(page)).toBeVisible();
  for (const row of askedRows(page)) {
    await expect(row).toContainText("Waiting");
    await expect(row).not.toContainText("Waiting for network");
  }
  await expect(cornerRow(page)).not.toContainText("Waiting");
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await shot(page, "look-up-again-busy.png");

  // Saved with each place; the others untouched.
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => toAsk.some((a) => a.id === p.id)).map((p) => p.lookUp)).toEqual([true, true, true]);
  expect(await savedPlace(page, "corner")).toEqual(corner);
  expect(await savedPlace(page, "bund")).toEqual(bund);

  // On the same schedule: again after a minute.
  await page.clock.fastForward(55_000);
  await expectNoMoreAsks(page, 1);
  await page.clock.fastForward(6_000);
  const asks = await expectAsks(page, 2, "asked again after a minute");
  expect(carried(asks[1], toAsk)).toBe(true);

  // The marks survive a reload: the trip looks them up as it opens, and shows no button.
  await page.reload();
  await expect(logById(page, "lane-log")).toBeVisible();
  const [reopened] = await expectAsks(page, 1, "asked once as the trip opened again");
  expect(carried(reopened, toAsk)).toBe(true);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expect(button(page)).toHaveCount(0);
});
