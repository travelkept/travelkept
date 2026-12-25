import { expect, test, type Locator, type Page } from "@playwright/test";
import { boxNameInput, cancelButton, descriptionField, formPlace, nameInBox, namesHint, okButton, onPhone, openTodo, placeButton, renameButton, saveButton, shot, todoButton } from "./edit-helpers";
import { busyFailure, expectAsks, placeRows, poiFromStart, shownBackground } from "./poi-helpers";
import { boxesNow } from "./layout-helpers";
import { at, dec4, stamp, tianzifang, lane, corner, alley, shanghaiTrip, openShanghai, savedPlace, formOf, openForm, todoBox, chips, chip, lookUpAgainIn, openInMaps, seeAll, titleField, discardDialog, laneRow, expectListShowing, expectBareTrip, header, nameInput } from "./todo-in-edit-shared";

// The "To do" box in a log's edit form:
// - spec/features/timeline.md, "Editing a log", "To do": a box in the orange of the to-do list's
//   status line, in place of the place field, shown while the log, as saved, has no title of its
//   own and holds photos at a place on "Name places", and the form has neither changed the log's
//   place nor renamed it. It holds, in order: the header "Name this place · <coordinates>"; the
//   place's state in its row's words ("Several places nearby", "A place nearby, not close enough
//   to be sure", with candidates as buttons; "No nearby place found"; "Looking up", "Waiting",
//   "Waiting for network" while owed); a text input "Type a name" with OK and the hint "Names it
//   in every log there (N logs)"; a row of "Open in maps" and "Look up again" (shown when the
//   list's would be and the place has no candidates); at its foot "See all to do (N)", which
//   closes the form (asking first when it has changes) and opens the list, with a step of its own.
//   Choosing a candidate names the place at once, apart from Save and Cancel. "Type a name" names
//   it in the form, applied on Save; the box then stays gone. Candidates and "Look up again" wait
//   while the trip has work running. A candidate's name is not one of the form's changes;
// - spec/features/timeline.md, "Editing a log", "Place": while the box shows, Move is a quiet link
//   "Move to another place" under it; otherwise the field shows the name or coordinates with
//   Rename and Move;
// - spec/features/timeline.md, "Editing a log", "One form is open at a time" (except the form's own
//   "See all to do"); "Layout" (closing the form any way other than back takes the list's step);
// - spec/features/photo-import.md, "Name places" ("In the edit form", "Look up again": when the
//   marks cannot be saved, the error says so, nothing is asked and the button stays).
// The state words' every case is in src/ui/name-state.test.ts; marking one place in
// src/domain/place-names.test.ts ("limited to some places").
//
// What the form is expected to offer, by role and name: a region or group labelled "To do"; in
// it, candidate buttons named as in the list ("Jing'an Corner Café · Café · 14 m"), a text input
// "Type a name" with a button "OK", a button "Look up again", a link "Open in maps", and a button
// "See all to do (N)"; under it, a button or link "Move to another place". The field and the
// Rename input are as edit-helpers.ts says.
test.use({ timezoneId: "Asia/Shanghai" });
const cornerRow = (page: Page) => placeRows(page).filter({ hasText: "16:05" });

/** The colours a block is drawn in: what shows behind it and its borders. */
const colours = async (where: Locator) => [
  await shownBackground(where),
  ...(await where.evaluate((el) => {
    const style = getComputedStyle(el);
    return [
      ...(parseFloat(style.borderTopWidth) > 0 ? [style.borderTopColor] : []),
      ...(parseFloat(style.borderLeftWidth) > 0 ? [style.borderLeftColor] : []),
    ];
  })),
];

// ---- What the box shows

test("a log at a place with candidates shows the To do box in the place field's place, with its row's words and candidates", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const todoOrange = [await shownBackground(todoButton(page)), await todoButton(page).evaluate((el) => getComputedStyle(el).borderTopColor)];
  const form = await openForm(page, "corner-1");

  const box = todoBox(form);
  await expect(box).toBeVisible();
  await expect(box).toContainText("Several places nearby");
  await expect(chips(box)).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect(openInMaps(box)).toBeVisible();
  await expect(seeAll(box)).toHaveText("See all to do (6)");
  // With candidates there is nothing to look up again.
  await expect(lookUpAgainIn(box)).toHaveCount(0);
  await expect(boxNameInput(form)).toBeVisible();

  // In the field's place: no field, no Rename or Move beside it; "Move to another place" under the box.
  await expect(renameButton(form)).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Move", exact: true })).toHaveCount(0);
  await expect(placeButton(form)).toHaveText("Move to another place");
  // Both measured in one frame, as the card may still be scrolling into view.
  const gap = await form.evaluate((el) => {
    const boxEl = el.querySelector('[aria-label="To do"]');
    const move = [...el.querySelectorAll("button")].find((b) => b.textContent === "Move to another place");
    return (move?.getBoundingClientRect().top ?? -Infinity) - (boxEl?.getBoundingClientRect().bottom ?? Infinity);
  });
  expect(gap, "Move to another place is under the box").toBeGreaterThanOrEqual(-0.5);
  // A quiet link: regular weight and smaller than the page's text, as "See all to do" is.
  const quiet = await placeButton(form).evaluate((el) => {
    const style = getComputedStyle(el);
    return { weight: Number(style.fontWeight), size: parseFloat(style.fontSize), bodySize: parseFloat(getComputedStyle(document.body).fontSize) };
  });
  expect(quiet.weight, "regular weight").toBeLessThanOrEqual(400);
  expect(quiet.size, "smaller than the page's text").toBeLessThan(quiet.bodySize);
  // In the orange of the to-do list's status line, the to-do button's.
  expect((await colours(box)).some((c) => todoOrange.includes(c)), "drawn in the to-do button's orange").toBe(true);

  await box.scrollIntoViewIfNeeded();
  await shot(page, "todo-in-edit-box.png");
});

test("a place without candidates says no nearby place found, with 'Look up again' and 'Open in maps'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await expect(box).toContainText("No nearby place found");
  await expect(chips(box)).toHaveCount(0);
  await expect(lookUpAgainIn(box)).toBeVisible();
  await expect(lookUpAgainIn(box)).toBeEnabled();
  await expect(openInMaps(box)).toBeVisible();
  await box.scrollIntoViewIfNeeded();
  await shot(page, "todo-in-edit-box-none-found.png");
});

// "or, while a lookup is owed, what looking up says about it"; "Look up again ... shown when the
// list's own would be (no place on the list is owed a lookup, so none is on its way)".
test("while a place on the list is owed a lookup, the box says what looking up says and offers no 'Look up again'", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openShanghai(page, shanghaiTrip({ alley: { ...alley, lookUp: true } }));
  await expectAsks(page, 1);

  const owedBox = todoBox(await openForm(page, "alley-1"));
  await expect(owedBox).toContainText("Waiting");
  await expect(owedBox).not.toContainText("Waiting for network");
  await expect(lookUpAgainIn(owedBox)).toHaveCount(0);
  await cancelButton(formOf(page, "alley-1")).click();
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();

  // The lane is owed nothing: no nearby place found, but nothing to press while the alley is on its way.
  const laneBox = todoBox(await openForm(page, "lane-1"));
  await expect(laneBox).toContainText("No nearby place found");
  await expect(laneBox).not.toContainText(/Waiting|Looking up/);
  await expect(lookUpAgainIn(laneBox)).toHaveCount(0);
});

// ---- When it is not shown

// "holds photos at a place on "Name places"": "lane-note" is written by hand at the lane, which is on
// the list through lane-1 and lane-2, and holds no photos.
test("the box is not shown for a titled log, a log at a named place, or a log without photos: the field shows with Move", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page, shanghaiTrip({ logs: [{ id: "lane-note", time: at(dec4, "16:00"), createdAt: stamp, placeId: "lane", description: "Bought tea" }] }));
  await openTodo(page);
  await expect(laneRow(page), "the lane is on the list").toBeVisible();
  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expectBareTrip(page);
  for (const id of ["noodles", "bund-1", "tea", "lane-note"]) {
    const form = await openForm(page, id);
    await expect(formPlace(form), id).toBeVisible();
    await expect(placeButton(form), id).toHaveText("Move");
    await expect(todoBox(form), id).toHaveCount(0);
    await cancelButton(form).click();
    await expect(saveButton(form)).toHaveCount(0);
    if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();
  }
});

// ---- Choosing a candidate

// "Choosing a candidate names the place at once, as in the list, apart from the form's Save and
// Cancel: the box goes, and the place shows its new name"; "Cancel keeps it". "Title": the
// placeholder is the title the log has without one of its own.
test("choosing a candidate names the place at once; the box goes, the field and placeholder show the name with Rename and Move, and Cancel keeps it", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");

  await chip(todoBox(form), "Jing'an Corner Café").click();
  await expect(todoBox(form)).toHaveCount(0);
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await expect(formPlace(form)).toContainText("Jing'an Corner Café");
  await expect(titleField(form)).toHaveAttribute("placeholder", "Jing'an Corner Café");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
  await expect.poll(async () => (await savedPlace(page, "corner"))?.name, "saved at once").toBe("Jing'an Corner Café");
  expect(await savedPlace(page, "corner")).toEqual({ id: "corner", lat: corner.lat, lng: corner.lng, name: "Jing'an Corner Café", providerId: "osm:N2001", source: "inferred" });

  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  expect((await savedPlace(page, "corner"))?.name, "Cancel keeps the name").toBe("Jing'an Corner Café");
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(todoButton(page)).toHaveText("To do · 5");
  await openTodo(page);
  await expect(cornerRow(page)).toHaveCount(0);
});

test("'Look up again' that finds one place within 30 m offers it, and choosing it names the place", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: lane, found: [tianzifang] }] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");

  await lookUpAgainIn(todoBox(form)).click();
  await expectAsks(page, 1);
  await expect(todoBox(form)).toContainText("A place nearby");
  await expect(chips(todoBox(form))).toHaveText(["Tianzifang · Attraction · 12 m"]);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
  await todoBox(form).scrollIntoViewIfNeeded();
  await shot(page, "place-section-one-close.png");

  await chip(todoBox(form), "Tianzifang").click();
  await expect(todoBox(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Tianzifang");
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
});

// ---- See all to do

// "at its foot, "See all to do (N)", N being the trip page's to-do count, which closes the form and
// opens the to-do list ... the list it opens has a step of its own, so one back from it shows the map."
test("'See all to do' on an unchanged form closes it and opens the list; one back then shows the map", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await expect(todoButton(page)).toHaveText("To do · 6");
  const form = await openForm(page, "lane-1");

  await seeAll(todoBox(form)).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expectListShowing(page);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  await shot(page, "todo-in-edit-see-all.png");

  await page.goBack();
  await expectBareTrip(page);
});

// ---- The box in the field's place: its header, "Type a name", and its order

/** Whether `a` comes before `b` in the page. */
const precedes = async (a: Locator, b: Locator) =>
  a.evaluate((x, y) => (x.compareDocumentPosition(y as Node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, await b.elementHandle());
/** `a` ends above where `b` starts. */
async function expectAbove(a: Locator, b: Locator, what: string): Promise<void> {
  const [ra, rb] = await boxesNow(a, b);
  if (!ra || !rb) throw new Error("not on screen");
  expect(ra.y + ra.height, what).toBeLessThanOrEqual(rb.y + 1);
}
/** `a` and `b` share a line. */
async function expectSameRow(a: Locator, b: Locator, what: string): Promise<void> {
  const [ra, rb] = await boxesNow(a, b);
  if (!ra || !rb) throw new Error("not on screen");
  expect(ra.y < rb.y + rb.height && rb.y < ra.y + ra.height, what).toBe(true);
}

// "It holds, in order": the header; the state and the candidates; "Type a name" with OK, and under
// it the hint; a row of "Open in maps" and "Look up again"; at its foot "See all to do (N)".
test("the box holds, in order, the header, the state, 'Type a name' with OK and its hint, 'Open in maps' and 'Look up again' in a row, and 'See all to do'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));
  const state = box.getByText("No nearby place found", { exact: true });
  const input = nameInput(box);
  const ok = okButton(box);
  const hint = box.getByText(namesHint(3), { exact: true });
  const order: [string, Locator][] = [
    ["header", header(box)], ["state", state], ["Type a name", input], ["OK", ok], ["hint", hint], ["Open in maps", openInMaps(box)], ["Look up again", lookUpAgainIn(box)], ["See all to do", seeAll(box)],
  ];
  for (const [name, el] of order) await expect(el, name).toBeVisible();
  for (const [i, [after, b]] of order.entries()) {
    const previous = order[i - 1];
    if (!previous) continue;
    const [before, a] = previous;
    expect(await precedes(a, b), `${before} before ${after}`).toBe(true);
  }
  await expectAbove(header(box), state, "the header above the state");
  await expectAbove(state, input, "the state above 'Type a name'");
  await expectSameRow(input, ok, "OK beside 'Type a name'");
  await expectAbove(input, hint, "the hint under 'Type a name'");
  await expectAbove(hint, openInMaps(box), "the smaller buttons under the hint");
  await expectSameRow(openInMaps(box), lookUpAgainIn(box), "'Open in maps' and 'Look up again' in one row");
  await expectAbove(openInMaps(box), seeAll(box), "'See all to do' at the foot");
  await expectAbove(lookUpAgainIn(box), seeAll(box), "'See all to do' at the foot");
});

test("with candidates, the box holds the header, the state, the candidates, then 'Type a name'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "corner-1"));
  const state = box.getByText("Several places nearby", { exact: true });
  expect(await precedes(header(box), state), "header before the state").toBe(true);
  expect(await precedes(state, chips(box).first()), "the state before the candidates").toBe(true);
  expect(await precedes(chips(box).last(), nameInput(box)), "the candidates before 'Type a name'").toBe(true);
  expect(await precedes(nameInput(box), openInMaps(box)), "'Type a name' before 'Open in maps'").toBe(true);
  await expectAbove(header(box), chips(box).first(), "the header above the candidates");
  await expectAbove(chips(box).last(), nameInput(box), "the candidates above 'Type a name'");
  await box.scrollIntoViewIfNeeded();
  await shot(page, "place-section-several.png");
});

test("the box with no nearby place found is as wide as the form's fields (screenshot)", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  const box = todoBox(form);
  await expect(header(box)).toHaveText(/^Name this place · 31\.208, 121\.464$/i);
  await expect(nameInput(box)).toBeVisible();
  // In the field's place, as wide as the form's other fields, however little it holds.
  const [boxWidth, fieldWidth] = [(await box.boundingBox())?.width ?? 0, (await descriptionField(form).boundingBox())?.width ?? 0];
  expect(Math.abs(boxWidth - fieldWidth), "as wide as the description").toBeLessThan(1);
  await box.scrollIntoViewIfNeeded();
  await shot(page, "place-section-none.png");
});

// "the hint "Names it in every log there (3 logs)", counted as Rename's".
test("the box's hint counts the logs at the place: '3 logs' for the lane, '1 log' for the corner", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  // The lane has lane-1, Noodles and lane-2.
  await expect(todoBox(await openForm(page, "lane-1"))).toContainText(namesHint(3));
  await cancelButton(formOf(page, "lane-1")).click();
  await expect(saveButton(formOf(page, "lane-1"))).toHaveCount(0);
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();

  const box = todoBox(await openForm(page, "corner-1"));
  await expect(box).toContainText(namesHint(1));
  await expect(box).not.toContainText("1 logs");
});

// "OK, or Enter, names the place as Rename does: in the form, applied on Save, undone by Cancel."
test("Enter in the box names the place in the form, like OK, without saving it", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");
  await boxNameInput(form).press("Enter");

  await expect(todoBox(form)).toHaveCount(0);
  await expect(saveButton(form), "Enter does not save the form").toBeVisible();
  await expect(formPlace(form)).toContainText("Grandma's lane");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "lane"))?.name, "nothing saved before Save").toBeUndefined();
});

test("Cancel undoes a name given in the box: nothing is saved and the box shows again", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await nameInBox(form, "Grandma's lane");
  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(page.getByText("Grandma's lane")).toHaveCount(0);

  const again = await openForm(page, "lane-1");
  await expect(todoBox(again)).toBeVisible();
  await expect(boxNameInput(again)).toHaveValue("");
});

// "Escape there cancels the form, as it does from any of the form's fields."
test("Escape in the box's 'Type a name' cancels the form, saving nothing", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");
  await boxNameInput(form).press("Escape");

  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(discardDialog(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
});
