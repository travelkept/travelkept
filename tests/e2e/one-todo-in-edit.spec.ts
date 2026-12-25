import { expect, test, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { boxNameInput, choice, chooser, descriptionField, formPlace, nameInBox, okButton, openTodo, placeButton, renameButton, renameHint, renameInput, saveButton, todoButton, todoHeading } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { goOffline } from "./map-helpers";
import { busyFailure, carried, expectAsks, poiAsks, poiFromStart, setPoi, typeAName, type Candidate } from "./poi-helpers";
import { tianzifang, lane, corner, alley, shanghaiTrip, openShanghai, savedPlace, formOf, openForm, todoBox, chips, chip, lookUpAgainIn, openInMaps, seeAll, titleField, discardDialog, laneRow, expectListShowing, expectBareTrip, header, nameInput } from "./todo-in-edit-shared";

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
const dapuqiao: Candidate = { name: "Dapuqiao Station", tag: "railway=station", distanceMeters: 64, providerId: "osm:N3002" };
const xintiandi: Candidate = { name: "Xintiandi", tag: "tourism=attraction", distanceMeters: 45, providerId: "osm:W3004" };
const savedLog = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.logs as { id: string; placeId?: string; description?: string }[]).find((l) => l.id === id);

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

async function releaseSaving(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
}

test("a place with a single candidate farther than 30 m says so, with the candidate", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "far-1"));

  await expect(box).toContainText("A place nearby, not close enough to be sure");
  await expect(chips(box)).toHaveCount(1);
  await expect(chip(box, "Night Market")).toHaveAccessibleName(/ · 60\u00a0m$/);
  await expect(lookUpAgainIn(box)).toHaveCount(0);
});

// "One status line": offline, the rows say "Waiting for network"; the box says what its row says.
test("offline, a place owed a lookup says it waits for the network", async ({ page, context }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openShanghai(page, shanghaiTrip({ alley: { ...alley, lookUp: true } }));
  await expectAsks(page, 1);
  // Offline when it looks again, a minute later.
  await goOffline(page, context);
  await page.clock.fastForward(61_000);

  const box = todoBox(await openForm(page, "alley-1"));
  await expect(box).toContainText("Waiting for network");
  await expect(lookUpAgainIn(box)).toHaveCount(0);
  await context.setOffline(false);
});

// "shown while the log, as saved, has no title of its own": a title typed but not saved leaves it.
test("a title typed but not saved leaves the box shown", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await titleField(form).fill("Coffee stop");
  await expect(todoBox(form)).toBeVisible();
  await expect(todoBox(form)).toContainText("Several places nearby");
});

// "and the form has neither changed the log's place nor renamed it".
test("choosing a place with 'Move to another place' hides the box", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await expect(todoBox(form)).toBeVisible();

  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
  await choice(page, "The Bund").click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("The Bund");
  await expect(todoBox(form)).toHaveCount(0);
  await expect(placeButton(form)).toHaveText("Move");
});

// "OK, or Enter, names the place as Rename does: in the form ... The box then goes ...; the field
// shows the typed name with Rename and Move."
test("naming the place with the box's 'Type a name' and OK hides the box before Save; the field shows the name with Rename and Move", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await expect(todoBox(form)).toBeVisible();

  await boxNameInput(form).fill("Grandma's lane");
  await okButton(todoBox(form)).click();
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await expect(todoBox(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Grandma's lane");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
  expect((await savedPlace(page, "lane"))?.name, "nothing saved before Save").toBeUndefined();
});

test("a candidate chosen, then the description changed and saved, keeps the name and saves the description", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");

  await chip(todoBox(form), "Changle Road Station").click();
  await expect(todoBox(form)).toHaveCount(0);
  await descriptionField(form).fill("Coffee before the metro");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);

  await expect.poll(async () => (await savedLog(page, "corner-1"))?.description).toBe("Coffee before the metro");
  expect(await savedPlace(page, "corner")).toEqual({ id: "corner", lat: corner.lat, lng: corner.lng, name: "Changle Road Station", providerId: "osm:N2002", source: "inferred" });
  expect((await savedLog(page, "corner-1"))?.placeId).toBe("corner");
});

// "A candidate's name is not one of the form's changes: ... back does not ask about it."
test("after choosing a candidate, back closes the form without asking", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await chip(todoBox(form), "Jing'an Corner Café").click();
  await expect(todoBox(form)).toHaveCount(0);

  await page.goBack();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  expect((await savedPlace(page, "corner"))?.name).toBe("Jing'an Corner Café");
});

// "its candidates and "Look up again" wait while the trip has work running"; "Open in maps" never
// waits (photo-import.md, "Dealing with the to-do list"). The work here is a lookup's answer for
// another place being saved. That answer comes only once the form is open: the first ask is busy,
// and the one a minute later is answered. Timed to come on its own while the form opened, it could
// come first, and its held save would keep the form from opening.
test("while the trip saves other work, the candidates wait and 'Open in maps' does not", async ({ page }) => {
  await page.clock.install();
  await installSaveControl(page);
  await poiFromStart(page, { fail: busyFailure });
  await openShanghai(page, shanghaiTrip({ alley: { ...alley, lookUp: true } }));
  await expectAsks(page, 1);
  const box = todoBox(await openForm(page, "corner-1"));
  await expect(chips(box)).toHaveCount(2);
  await setPoi(page, { byPoint: [{ at: alley, found: [dapuqiao, xintiandi] }] });
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await page.clock.fastForward(61_000);

  // The lookup's answer is being saved, and held.
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await expect(chip(box, "Jing'an Corner Café")).toBeDisabled();
  await expect(chip(box, "Changle Road Station")).toBeDisabled();
  await expect(openInMaps(box)).toBeVisible();
  await expect(openInMaps(box)).not.toHaveAttribute("aria-disabled", "true");
  // "It waits only while the form saves, as the trip page's "To do" waits for no other work."
  await expect(seeAll(box)).toBeEnabled();

  await releaseSaving(page);
  await expect(chip(box, "Jing'an Corner Café")).toBeEnabled();
  await expect(chip(box, "Changle Road Station")).toBeEnabled();
});

// ---- Look up again

// "Look up again", which asks about this one place as the list's "Look up again" asks about all of
// them; what looking up says shows in the box.
test("'Look up again' asks about this place only, says it is looking, then offers what was found", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: lane, found: [dapuqiao, xintiandi] }], afterMs: 1500 });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await lookUpAgainIn(box).click();
  await expect(box).toContainText("Looking up");
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [lane]), "one ask, about the lane alone").toBe(true);

  await expect(box).toContainText("Several places nearby");
  await expect(chips(box)).toHaveText(["Xintiandi · Attraction · 45 m", "Dapuqiao Station · Station · 64 m"]);
  await expect(lookUpAgainIn(box)).toHaveCount(0);
  expect((await savedPlace(page, "alley"))?.lookUp, "the alley was not marked").toBeUndefined();
  expect((await savedPlace(page, "alley"))?.candidates).toBeUndefined();
});

// photo-import.md, "Look up again": "When the marks cannot be saved, the error says so, nothing is
// asked and the button stays."
test("when the mark cannot be saved, the error shows, nothing is asked and 'Look up again' stays", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await lookUpAgainIn(box).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't save the change");
  await page.waitForTimeout(500);
  expect(await poiAsks(page)).toHaveLength(0);
  await expect(lookUpAgainIn(box)).toBeVisible();
  await expect(box).toContainText("No nearby place found");
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  expect((await savedPlace(page, "lane"))?.lookUp).toBeUndefined();
});

// "its candidates and "Look up again" wait while the trip has work running".
test("while the mark saves, 'Look up again' waits and 'Open in maps' does not", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await lookUpAgainIn(box).click();
  // Pressed once, it waits while the save runs.
  await expect(lookUpAgainIn(box)).toBeVisible();
  await expect(lookUpAgainIn(box)).toBeDisabled();
  await expect(openInMaps(box)).toBeVisible();
  await expect(openInMaps(box)).not.toHaveAttribute("aria-disabled", "true");
  await page.waitForTimeout(300);
  expect(await poiAsks(page), "nothing asked before the mark is saved").toHaveLength(0);
  await releaseSaving(page);
  await expectAsks(page, 1);
});

// ---- Open in maps

// "and "Open in maps", as on the row".
test("'Open in maps' opens the same link as the list's row", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await openTodo(page);
  const rowLink = openInMaps(laneRow(page));
  const href = await rowLink.getAttribute("href");
  const target = await rowLink.getAttribute("target");
  expect(href).toBeTruthy();
  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expectBareTrip(page);

  const link = openInMaps(todoBox(await openForm(page, "lane-1")));
  await expect(link).toHaveAttribute("href", href ?? "");
  if (target !== null) await expect(link).toHaveAttribute("target", target);
});

// "A form with changes first asks "Discard your changes?", as back does: Discard closes it and opens
// the list, Keep editing stays."
test("'See all to do' on a changed form asks first: Keep editing stays, Discard opens the list without the changes", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await descriptionField(form).fill("Dumplings in the lane");

  await seeAll(todoBox(form)).click();
  await expect(discardDialog(page)).toBeVisible();
  await discardDialog(page).getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Dumplings in the lane");
  await expect(todoHeading(page)).toHaveCount(0);

  await seeAll(todoBox(form)).click();
  await discardDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expectListShowing(page);
  expect((await savedLog(page, "lane-1"))?.description).toBeUndefined();

  await page.goBack();
  await expectBareTrip(page);
});

// "Closing the form this way, like any way other than back, takes the list's step with it when the
// form was opened from the list, and the list it opens has a step of its own, so one back from it
// shows the map."
test("'See all to do' from a form 'Type a name' opened leaves one step: one back from the list shows the map", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await openTodo(page);
  await typeAName(laneRow(page)).click();
  await expect(todoHeading(page)).toHaveCount(0);
  const form = formOf(page, "lane-1");
  await expect(saveButton(form)).toBeVisible();

  await seeAll(todoBox(form)).click();
  await expectListShowing(page);

  await page.goBack();
  await expectBareTrip(page);
});

// "It waits only while the form saves."
test("while the form saves, 'See all to do' waits", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  const box = todoBox(form);
  await expect(seeAll(box)).toBeEnabled();

  await descriptionField(form).fill("Dumplings in the lane");
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await saveButton(form).click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await expect(seeAll(box)).toBeVisible();
  await expect(seeAll(box)).toBeDisabled();
  await page.waitForTimeout(300);
  await expect(seeAll(box)).toBeDisabled();

  await releaseSaving(page);
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "lane-1"))?.description).toBe("Dumplings in the lane");
});

// "Discard closes it and opens the list"; "Closing the form this way ... takes the list's step with
// it when the form was opened from the list ... so one back from it shows the map."
test("Discard after 'See all to do' on a changed form 'Type a name' opened shows the list; one back shows the map", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await openTodo(page);
  await typeAName(laneRow(page)).click();
  await expect(todoHeading(page)).toHaveCount(0);
  const form = formOf(page, "lane-1");
  await expect(saveButton(form)).toBeVisible();
  await descriptionField(form).fill("Dumplings in the lane");

  await seeAll(todoBox(form)).click();
  await discardDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expectListShowing(page);
  expect((await savedLog(page, "lane-1"))?.description).toBeUndefined();

  await page.goBack();
  await expectBareTrip(page);
});

// "the header "Name this place · 40.009, 116.463", with the place's coordinates".
test("the box's header names the place's coordinates", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "corner-1"));
  await expect(header(box)).toHaveText(/^Name this place · 31\.216, 121\.456$/i);
});

// "OK waits while nothing but spaces is typed."
test("the box's OK waits while nothing or only spaces are typed", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));
  await expect(nameInput(box)).toHaveValue("");
  await expect(okButton(box)).toBeDisabled();
  await nameInput(box).fill("   ");
  await expect(okButton(box)).toBeDisabled();
  await nameInput(box).fill("  Lane  ");
  await expect(okButton(box)).toBeEnabled();
});

test("a name given in the box applies on Save, in every log at the place, and takes it off the list", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await expect(todoButton(page)).toHaveText("To do · 6");
  const form = await openForm(page, "lane-1");
  await nameInBox(form, "Grandma's lane");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);

  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Grandma's lane");
  for (const id of ["lane-1", "noodles", "lane-2"]) expect((await savedLog(page, id))?.placeId, id).toBe("lane");
  await expect(logById(page, "lane-1")).toContainText("Grandma's lane");
  await expect(logById(page, "lane-2")).toContainText("Grandma's lane");
  // The lane's three photos are no longer to do.
  await expect(todoButton(page)).toHaveText("To do · 3");
});

// "A name typed and not confirmed is one of the form's changes: Save applies it as OK would".
test("a name typed in the box but not confirmed is applied by Save", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Grandma's lane");
});

// "Typed text goes with the box: once a candidate chosen, or a lookup, names the place, Save keeps that name."
test("text typed in the box, then a candidate chosen: Save keeps the candidate's name", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await boxNameInput(form).fill("Typed corner");
  await chip(todoBox(form), "Jing'an Corner Café").click();
  await expect(todoBox(form)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "corner"))?.name).toBe("Jing'an Corner Café");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "corner"))?.name, "the typed text is not applied").toBe("Jing'an Corner Café");
});

// "... and back asks about it."
test("back with a name typed in the box but not confirmed asks 'Discard your changes?'; Keep editing keeps it", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");

  await page.goBack();
  await expect(discardDialog(page)).toBeVisible();
  await discardDialog(page).getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(boxNameInput(form)).toHaveValue("Grandma's lane");
  await expect(saveButton(form)).toBeVisible();
});

// "The box then goes ... and stays gone even if Rename then empties the name"; Rename's input holds
// "a name given earlier in the form"; "An empty name leaves the place unnamed, shown by its coordinates."
test("after naming in the box, Rename holds that name, and emptying it shows the coordinates without bringing the box back", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await nameInBox(form, "Grandma's lane");

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("Grandma's lane");
  await expect(form).toContainText(renameHint(3));
  await renameInput(form).fill("");
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);

  await expect(todoBox(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("31.208, 121.464");
  await expect(formPlace(form)).not.toContainText("Grandma's lane");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
});

// "shown while the log, as saved, has no title of its own": a titled log at an unnamed place shows
// the field, by its coordinates, with Rename and Move; Rename holds the place's own name, none.
test("a titled log at an unnamed place shows the field by its coordinates with Rename and Move, not the box", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "noodles");
  await expect(todoBox(form)).toHaveCount(0);
  await expect(boxNameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("31.208, 121.464");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("");
  await expect(form).toContainText(renameHint(3));
  await renameInput(form).fill("Noodle lane");
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Noodle lane");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Noodle lane");
});
