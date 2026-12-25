import { expect, test, type Page } from "@playwright/test";
import { openTodo } from "./edit-helpers";
import { goOffline } from "./map-helpers";
import { busyFailure, busyLine, carried, expectAsks, foundNote, offlineLine, poiAsks, poiFromStart, setPoi, statusLine, typeAName } from "./poi-helpers";
import { tianzifang, type SavedPlace, tripOf, lane, corner, market, bund, olderWalk, toAsk, walkAnswers, openTrip, laneRow, cornerRow, marketRow, clearedRow, askedRows, candidateButtons, button, savedPlaces, savedPlace, expectNotLooking, expectNoMoreAsks } from "./look-up-again-shared";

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

/** Makes writing trip.json wait while the page has `holdSaving`, or fail while it has `failSaving`. */
async function installSaveControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    type Control = { holdSaving?: boolean; failSaving?: boolean; releaseSaving?: () => void };
    const control = window as unknown as Control;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && control.failSaving === true) throw new DOMException("The disk is full (test)", "QuotaExceededError");
      if (this.name === "trip.json" && control.holdSaving === true) {
        await new Promise<void>((resolve) => { control.releaseSaving = resolve; });
      }
      return create.call(this, options);
    };
  });
}

// "When the group has rows without candidates": a group whose rows all offer candidates has nothing to ask about.
test("a group whose every row offers candidates shows no 'Look up again'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, tripOf("corner-only", "Corner only", [{ place: corner, hhmm: "10:00" }, { place: bund, hhmm: "15:00" }]));

  await openTodo(page);
  await expect(cornerRow(page)).toContainText("Several places nearby");
  await expect(button(page)).toHaveCount(0);
});

// "and no place on the list is owed a lookup": while one is owed, the status line is there instead.
test("while a place on the list is owed a lookup, there is no 'Look up again', only the status line", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  const owedLane: SavedPlace = { ...lane, lookUp: true };
  await openTrip(page, tripOf("one-owed", "One owed", [{ place: owedLane, hhmm: "09:00" }, { place: market, hhmm: "12:00" }]));

  await expectAsks(page, 1);
  await openTodo(page);
  await expect(statusLine(page)).toContainText(busyLine(60));
  await expectNotLooking(marketRow(page));
  await expect(button(page)).toHaveCount(0);
});

// "A place with candidates is not asked about again: its row already offers them"; only unnamed
// places on the list are asked about.
test("pressing it does not ask about a row with candidates or a named place, and leaves them as they were", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  const [ask] = await expectAsks(page, 1);
  const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
  expect(ask?.points.some((p) => near(p, corner)), "the corner, with candidates, not asked about").toBe(false);
  expect(ask?.points.some((p) => near(p, bund)), "the named place not asked about").toBe(false);
  await expect(candidateButtons(laneRow(page))).toHaveText(["Tianzifang · Attraction · 12 m"]);

  await expect(candidateButtons(cornerRow(page))).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.candidates).toEqual([tianzifang]);
  expect(await savedPlace(page, "corner")).toEqual(corner);
  expect(await savedPlace(page, "bund")).toEqual(bund);
});

// "One status line": the note on the trip page is for places the lookup named, and it names none.
test("after a press that finds places to choose from, no 'Found names' note appears", async ({ page }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  await expectAsks(page, 1);
  await expect(clearedRow(page)).toContainText("A place nearby");
  await expect(statusLine(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(foundNote(page)).toHaveCount(0);
});

// "with none the row stays, "No nearby place found", no longer owed, so the button shows again."
test("when the service finds nothing, the rows stay 'No nearby place found', owed nothing, and the button shows again", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await button(page).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, toAsk)).toBe(true);
  await expect(button(page)).toBeVisible();
  await expect(button(page)).toBeEnabled();
  for (const row of askedRows(page)) await expectNotLooking(row);
  await expect(statusLine(page)).toHaveCount(0);
  await expect(foundNote(page)).toHaveCount(0);
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => toAsk.some((a) => a.id === p.id)).map((p) => p.lookUp)).toEqual([undefined, undefined, undefined]);
  await expectNoMoreAsks(page, 1);

  // The user can ask again.
  await setPoi(page, { byPoint: walkAnswers });
  await button(page).click();
  const asks = await expectAsks(page, 2);
  expect(carried(asks[1], toAsk)).toBe(true);
  await expect(candidateButtons(laneRow(page))).toHaveCount(2);
});

// "One status line": "offline, before or during an ask: "No network, will look again when
// connected"; the rows say "Waiting for network""; "When it looks": "when the device comes back
// online"; spec/principles.md, working offline: the marks are saved on the device.
test("pressing it offline saves the marks, says it will look again when connected, and looks them up back online", async ({ page, context }) => {
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await goOffline(page, context);
  await button(page).click();
  await expect(statusLine(page)).toContainText(offlineLine);
  for (const row of askedRows(page)) await expect(row).toContainText("Waiting for network");
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNoMoreAsks(page, 0);
  await expect.poll(async () => (await savedPlaces(page)).filter((p) => toAsk.some((a) => a.id === p.id)).map((p) => p.lookUp)).toEqual([true, true, true]);

  await context.setOffline(false);
  const [ask] = await expectAsks(page, 1, "asked once back online");
  expect(carried(ask, toAsk)).toBe(true);
  await expect(candidateButtons(laneRow(page))).toHaveCount(2);
  await expect(candidateButtons(clearedRow(page))).toHaveText(["Shikumen House · Museum · 9 m"]);
  await expect(foundNote(page)).toHaveCount(0);
  await expect(statusLine(page)).toHaveCount(0);
});

// "Look up again" marks them "saved with each place" before looking; a failed save is an error
// ("Couldn't save the change", as for any change) and nothing is asked.
test("when saving the marks fails, the error shows, nothing is asked and the button stays", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);

  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await button(page).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't save the change");
  await expectNoMoreAsks(page, 0);
  await expect(button(page)).toBeVisible();
  await expect(statusLine(page)).toHaveCount(0);
  for (const row of askedRows(page)) await expectNotLooking(row);
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  for (const p of toAsk) expect((await savedPlace(page, p.id))?.lookUp).toBeUndefined();
});

// "While the trip has other work running it waits, as every action does": here, the save of a
// chosen candidate.
test("while the trip saves another change, 'Look up again' waits, disabled, until it is saved", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { byPoint: walkAnswers });
  await openTrip(page, olderWalk);
  await openTodo(page);
  await expect(button(page)).toBeEnabled();

  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await candidateButtons(cornerRow(page)).filter({ hasText: "Jing'an Corner Café" }).click();
  await expect(button(page)).toBeDisabled();
  await page.waitForTimeout(500);
  await expect(button(page), "still waiting while the save is held").toBeDisabled();
  await expectNoMoreAsks(page, 0);

  // The buttons wait as soon as the save starts, which can be before it reaches trip.json and is held.
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(cornerRow(page)).toHaveCount(0);
  await expect(button(page)).toBeEnabled();
  await expect(typeAName(laneRow(page))).toBeEnabled();
});

// ---- The demo

// "The read-only view and the demo show no button." The demo trip (tests/demo-trip.ts) has an
// unnamed place without candidates.
test("the demo shows no 'Look up again' and asks nothing", async ({ page }) => {
  await poiFromStart(page, { otherwise: [tianzifang] });
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await poiAsks(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: /^Name places · \d+$/ })).toBeVisible();
  await expect(button(page)).toHaveCount(0);
  await expectNoMoreAsks(page, 0);
});
