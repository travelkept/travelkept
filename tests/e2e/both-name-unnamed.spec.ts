import { expect, test, type Locator, type Page } from "@playwright/test";
import { preview } from "./add-place-helpers";
import { backToTrip, editButton, onPhone, openTodo, todoButton, todoHeading } from "./edit-helpers";
import { createTrip, expectAddingWaits, fixturePaths, importFiles } from "./import-helpers";
import { centre, goOffline } from "./map-helpers";
import { dragBy } from "./pick-helpers";
import { type Candidate, answerPoi, poiCalls, lane, corner, alley, shanghai, openShanghai, savedPlace, card, namePlaces, placeRows, rowAt, laneRow, lookUpAgain, typeAName, candidateButtons, leftLine, pinStarting, noneFound, assistantButton, sheet, sheetButton, leavesTitle, copied, noList, leavingBox, boxText, answerBox, checkButton, openSheet, toTrip, installSaveControl, reply, startCheck } from "./name-unnamed-shared";

// Every place with no name on the to-do list, and naming places with an assistant:
// - spec/features/photo-import.md, "Placing photos" (with no candidates the place is on the list;
//   places left unnamed offline or by a failure too), "After import" (the summary counts every new
//   place left unnamed; "places with no name" on the list; the mark of a log at a place to name is
//   worked out from the place), "Dealing with the to-do list" ("No place": a picked point is a new
//   place with no name, owed a lookup; "Name places": rows with and without candidates, "Type a
//   name", the group's "Name places with an assistant") and "Naming places with an assistant";
//   looking up names itself, its status line and its schedule, are in both-lookup-names.spec.ts;
// - spec/features/map.md, "Finding points with an assistant" (the sheet this shares), "What is
//   sent", "Editing a place" (an empty name leaves the place on the list);
// - spec/features/timeline.md, "Reviewing imported logs" (the "to do" mark).
// The rules with many cases (the rows, the list's text, reading an answer, applying names) are in
// src/domain/place-names.test.ts; the import's counts in tests/run-import.test.ts.
//
// What the screens are expected to offer, by role and name, so the implementation follows them
// (beside what tests/e2e/both-place-names.spec.ts and both-places-to-find.spec.ts list):
// - a "Name places · N" row without candidates says "No nearby place found" and has the button
//   "Type a name", and no "Look up again"; a row owed a lookup says what looking up says of it
//   ("Waiting for network" offline), as both-lookup-names.spec.ts lists;
// - the group has a button "Name places with an assistant", which opens a dialog of that name: a
//   list of the places (list items, each with its coordinates and first visit's date and time),
//   the box "Everything that leaves the app" and the privacy line, the buttons "Copy list and
//   instructions", "I already have an answer or a file" and "Close"; then the answer box (a text
//   box whose name holds "answer" or "reply"), "Choose a file…" and "Check N names"; the check
//   shows "1 of N", the place's coordinates, "Day N · HH:MM", "Name: <name>", the kind when given,
//   "Source: <source>", "Assistant sure" or "Assistant unsure", "Accept" and "Skip", and the map's
//   preview marker (an image named "Place being added"); the last step says "Done. N places
//   named. M still to name." ("1 place named"), with "Close".
//
// The fake points of interest are those of both-place-names.spec.ts, on window.pointsOfInterest
// in the development server's e2e mode, given up on after 3 seconds.
test.use({ timezoneId: "Asia/Shanghai" });
const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };
const cornerRow = (page: Page) => rowAt(page, "16:05");
const alleyRow = (page: Page) => rowAt(page, "11:10");
const privacyLine =
  "Whoever runs the assistant you paste this into (Anthropic, OpenAI or Google) sees exactly this: where each place is, to about 10 metres, and when you were there. Nothing else from the trip: no photos, no names you wrote, not the trip's name.";

/** Whether a control is not offered: absent, hidden or disabled. */
async function expectNotOffered(control: Locator, what: string): Promise<void> {
  await expect
    .poll(async () => {
      for (const el of await control.all()) if ((await el.isVisible()) && (await el.isEnabled())) return false;
      return true;
    }, { message: `${what} is not offered` })
    .toBe(true);
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

// ---- Every unnamed place on the list

// "Name places": "One row per place that has no name, however it came to have none ... The row's
// words say which"; "a place with no name and no photos at it is not on the list"; the heading
// counts rows, the to-do count photos; "Marks in the timeline".
test("every unnamed place with photos is a row, with candidates or without, its logs marked and its photos counted once", async ({ page }) => {
  await openShanghai(page);
  for (const id of ["lane-1", "corner-1", "alley-1", "lane-2"]) await expect(card(page, id)).toContainText("To do");
  await expect(card(page, "bund-1")).not.toContainText("To do");
  await expect(card(page, "tea")).not.toContainText("To do");
  await expect(card(page, "lane-1")).toContainText("31.208, 121.464");
  await expect(todoButton(page)).toHaveText("To do · 5");

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 3", exact: true })).toBeVisible();
  await expect(placeRows(page)).toHaveCount(3);
  // In the order of their first visits; the lane once, with the photos of both its visits.
  await expect(placeRows(page).nth(0)).toContainText("14:20");
  await expect(placeRows(page).nth(1)).toContainText("16:05");
  await expect(placeRows(page).nth(2)).toContainText("11:10");
  await expect(laneRow(page).locator("img")).toHaveCount(3);
  // Each shown by its coordinates, as on its card, so rows found nothing near can be told apart.
  await expect(laneRow(page)).toContainText("31.208, 121.464");
  await expect(cornerRow(page)).toContainText("31.216, 121.456");
  await expect(alleyRow(page)).toContainText("31.224, 121.446");

  // Without candidates: no nearby place found, or type a name; the app looks up names itself, so
  // no row has "Look up again" ("Looking up names").
  await expect(laneRow(page)).toContainText(noneFound);
  await expect(lookUpAgain(laneRow(page))).toHaveCount(0);
  await expect(typeAName(laneRow(page))).toBeVisible();
  await expect(alleyRow(page)).toContainText(noneFound);
  await expect(lookUpAgain(alleyRow(page))).toHaveCount(0);
  // With candidates: as before, and nothing to look up again.
  await expect(cornerRow(page)).toContainText("Several places nearby");
  await expect(cornerRow(page)).not.toContainText(noneFound);
  await expect(candidateButtons(cornerRow(page))).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect(typeAName(cornerRow(page))).toBeVisible();
  await expect(lookUpAgain(cornerRow(page))).toHaveCount(0);

  await expect(assistantButton(page)).toBeEnabled();
  // The list's count agrees with the trip page's.
  await expect(leftLine(page)).toHaveText("5 photos left · Shanghai walk");
  await shot(page, "name-unnamed-todo.png");
});

// ---- After an import

// "Offline, nothing is asked and the new places stay unnamed; the summary says so ... Places left
// unnamed this way are on the to-do list too, where the app looks them up again"; "One status
// line": "offline: "No network, will look again when connected"; the rows say "Waiting for
// network""; "When it looks": "when the device comes back online".
test("an import offline counts its new places to name, opens the list, and the app looks them up once back online, offering what it finds", async ({ page, context }) => {
  await createTrip(page);
  await goOffline(page, context);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg", "large.jpg"]));

  const summary = page.getByRole("dialog", { name: /photos? imported$/ });
  await expect(summary).toContainText("You were offline, so new places were left unnamed");
  await expect(summary).toContainText("2 places to name · 2 photos");
  await summary.getByRole("button", { name: "Open to-do list (2)", exact: true }).click();
  await expect(todoHeading(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  await expect(namePlaces(page).getByRole("status")).toContainText("No network, will look again when connected");
  for (const row of await placeRows(page).all()) {
    await expect(row).toContainText("Waiting for network");
    await expect(lookUpAgain(row)).toHaveCount(0);
  }
  expect(await poiCalls(page)).toEqual([]);
  await shot(page, "name-unnamed-offline.png");

  await answerPoi(page, [{ ...tianzifang, name: "Ximen Station", providerId: "osm:N1001" }]);
  await context.setOffline(false);
  const offered = page.getByRole("button", { name: "Ximen Station · Attraction · 12 m", exact: true });
  await expect(offered).toHaveCount(2);
  for (const row of await placeRows(page).all()) await expect(row).toContainText("A place nearby");
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  const calls = await poiCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.points).toHaveLength(2);
  // Offered, not taken: each is named by tapping it.
  await offered.first().click();
  await expect(offered).toHaveCount(1);
  await offered.click();
  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await backToTrip(page);
  await expect(page.locator("[data-log-id]").filter({ hasText: "10:00" })).toContainText("Ximen Station");
  await expect(todoButton(page)).toHaveCount(0);
});

// "The sheet ... lists the places, each by its coordinates and its first visit's date and time, and
// shows the full text that is copied, in a box titled "Everything that leaves the app", with the
// line ..."; "The text"; "Copying is as for finding points"; map.md: "While it is open the trip waits".
test("the sheet lists each place by its point and time, shows everything that leaves the app, copies it, and the trip waits", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openShanghai(page);
  await openSheet(page);
  await expect(todoHeading(page)).toBeHidden();

  for (const assistant of [/Claude/, /ChatGPT/, /Gemini/]) await expect(sheet(page)).toContainText(assistant);
  await expect(sheet(page)).toContainText(/checked/i);
  const items = sheet(page).getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText(/31\.208\d*, 121\.464\d*/);
  await expect(items.nth(0)).toContainText(/14:20/);
  await expect(items.nth(0)).toContainText(/3 Dec|Dec 3|2026-12-03/);
  await expect(items.nth(2)).toContainText(/31\.22\d*, 121\.44\d*/);
  await expect(items.nth(2)).toContainText(/11:10/);
  await expect(items.nth(2)).toContainText(/4 Dec|Dec 4|2026-12-04/);
  await expect(sheet(page)).toContainText(leavesTitle);
  await expect(sheet(page)).toContainText(privacyLine);
  for (const name of ["Copy list and instructions", "I already have an answer or a file", "Close"]) await expect(sheetButton(page, name)).toBeVisible();

  const text = await boxText(page);
  expect(text).toMatch(/^lane \| 31\.2080, 121\.4642 \| 2026-12-03 14:20$/m);
  expect(text).toMatch(/^corner \| 31\.2155, 121\.4560 \| 2026-12-03 16:05$/m);
  expect(text).toMatch(/^alley \| 31\.2236, 121\.4458 \| 2026-12-04 11:10$/m);
  expect(text).not.toMatch(/^(bund|quiet) \|/m);
  // Nothing else from the trip: not its name, a place's name, the candidates, a note, or photos.
  for (const kept of ["Shanghai walk", "The Bund", "Jing'an Corner Café", "Changle Road Station", "Tea", "15:00", ...shanghai.photos.map((p) => p.contentHash)]) expect(text).not.toContain(kept);
  // The instructions ask for a search of the web and maps, and "not found" rather than a guess.
  for (const asked of [/JSON/, /search/i, /web/i, /map/i, /not found/i]) expect(text).toMatch(asked);
  expect(await leavingBox(page).evaluate((el) => getComputedStyle(el).userSelect)).not.toBe("none");
  await shot(page, "name-unnamed-sheet.png");

  // While it is open: no add menu or "+", no to-do list, no Edit.
  await expectAddingWaits(page);
  await expectNotOffered(page.getByRole("button", { name: /^To do · / }), "the to-do list");
  if (!onPhone()) await expectNotOffered(editButton(card(page, "bund-1")), "Edit");
  await expectNotOffered(page.getByRole("button", { name: "Edit", exact: true }), "Edit");

  await sheetButton(page, "Copy list and instructions").click();
  await expect(sheet(page)).toContainText(copied);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain(clipboard.trim());
  expect(clipboard).toMatch(/^lane \| 31\.2080, 121\.4642 \| 2026-12-03 14:20$/m);
  await expect(answerBox(page)).toBeVisible();

  await sheetButton(page, "Close").click();
  await toTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 5");
});

// "Adding the answer", "Reading an answer", "The check", "Nothing is applied until the end".
test("reads an answer wrapped in prose, checks each name at the place's own point, and names only the accepted ones", async ({ page }) => {
  await openShanghai(page);
  await openSheet(page);
  await sheetButton(page, "I already have an answer or a file").click();

  await answerBox(page).fill("Sorry, I can't search the web right now.");
  await expect(sheet(page)).toContainText(noList);
  await expect(sheet(page).getByRole("button", { name: /^Check \d+ names?$/ })).toHaveCount(0);
  // Back returns to the list.
  await sheetButton(page, "Back").click();
  await expect(sheetButton(page, "Copy list and instructions")).toBeVisible();
  await sheetButton(page, "I already have an answer or a file").click();

  // Two names found, one place not found, one answer for no place still to name.
  await answerBox(page).fill(reply);
  await expect(sheet(page)).not.toContainText(noList);
  await expect(sheet(page)).toContainText(/\b2\b[^.\n]*found/i);
  await expect(sheet(page)).toContainText(/\b1\b[^.,;\n]*not found/i);
  await expect(sheet(page)).toContainText(/\b1\b[^.,;\n]*match/i);
  await shot(page, "name-unnamed-answer.png");
  await checkButton(page, 2).click();

  // The lane: its point and first visit, the name, kind, source and sure; no nearest-place line.
  await expect(sheet(page)).toContainText("1 of 2");
  await expect(sheet(page)).toContainText(/31\.208\d*, 121\.464\d*/);
  await expect(sheet(page)).toContainText("Day 1 · 14:20");
  await expect(sheet(page)).toContainText(/Name:\s*Tianzifang/);
  await expect(sheet(page)).toContainText("Shopping lanes");
  await expect(sheet(page)).toContainText(/Source:\s*https:\/\/example\.com\/tianzifang/);
  await expect(sheet(page)).toContainText("Assistant sure");
  await expect(sheet(page)).not.toContainText(/\d (m|km) from /);
  // The red preview pin sits on the place's own marker, which stays where it is under it.
  const marker = pinStarting(page, "31.208, 121.464");
  await expect(preview(page)).toBeVisible();
  await expect(marker).toHaveCount(1);
  const offset = async () => {
    const [p, m] = [await centre(preview(page)), await centre(marker)];
    return { x: p.x - m.x, y: p.y - m.y };
  };
  const before = await offset();
  expect(Math.hypot(before.x, before.y)).toBeLessThan(30);
  await expectAddingWaits(page);
  await shot(page, "name-unnamed-check.png");
  // It does not move: the point is the user's own, from their photos.
  await dragBy(page, preview(page), 60, 0);
  await page.waitForTimeout(300);
  const after = await offset();
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(4);
  await sheetButton(page, "Accept").click();

  // The alley: kind given, no source, unsure; on Day 2.
  await expect(sheet(page)).toContainText("2 of 2");
  await expect(sheet(page)).toContainText("Day 2 · 11:10");
  await expect(sheet(page)).toContainText(/Name:\s*Wukang Road Café/);
  await expect(sheet(page)).toContainText(/Source:\s*none given/);
  // No kind given, so none is shown.
  await expect(sheet(page)).not.toContainText("Kind:");
  await expect(sheet(page)).toContainText("Assistant unsure");
  await sheetButton(page, "Skip").click();

  // One place named; the skipped one and the one not found are still to name.
  await expect(sheet(page)).toContainText("Done. 1 place named. 2 still to name.");
  await shot(page, "name-unnamed-done.png");
  await sheetButton(page, "Close").click();
  await toTrip(page);

  await expect(card(page, "lane-1")).toContainText("Tianzifang");
  await expect(card(page, "lane-2")).toContainText("Tianzifang");
  await expect(card(page, "lane-1")).not.toContainText("To do");
  await expect(pinStarting(page, "Tianzifang")).toBeVisible();
  await expect(card(page, "alley-1")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 2");
  await shot(page, "name-unnamed-trip-after.png");

  // A name the user gave: source and point kept, no candidates, no provider identifier.
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
  expect(await savedPlace(page, "lane")).toEqual({ ...lane, name: "Tianzifang" });
  expect(await savedPlace(page, "alley")).toEqual(alley);
  expect(await savedPlace(page, "corner")).toEqual(corner);

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  await expect(placeRows(page).nth(0)).toContainText("16:05");
  await expect(placeRows(page).nth(1)).toContainText("11:10");
  await backToTrip(page);
  await page.reload();
  await expect(card(page, "lane-1")).toContainText("Tianzifang");
});

// "... while the accepted points are being saved, neither Close nor Escape closes it."
test("the sheet stays open while the accepted names are being saved", async ({ page }) => {
  await installSaveControl(page);
  await openShanghai(page);
  await startCheck(page, reply, 2);
  await sheetButton(page, "Accept").click();
  await expect(sheet(page)).toContainText("2 of 2");
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await sheetButton(page, "Accept").click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await expect(sheet(page)).toBeVisible();
  const close = sheetButton(page, "Close");
  if ((await close.isVisible()) && (await close.isEnabled())) await close.click();
  await page.waitForTimeout(300);
  await expect(sheet(page)).toBeVisible();

  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
  await expect(sheet(page)).toContainText("Done. 2 places named. 1 still to name.");
  await expect.poll(async () => (await savedPlace(page, "alley"))?.name).toBe("Wukang Road Café");
  expect((await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
});
