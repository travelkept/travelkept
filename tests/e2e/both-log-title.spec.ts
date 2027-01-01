import { expect, test, type Locator, type Page } from "@playwright/test";
import { mainPhoto, viewer } from "./card-helpers";
import { dateField, moveButton, moveDialog, onPhone, openTodo, photoToggle, formPlace, save, saveButton, surface, timeField, todoButton, todoHeading, type EditLog, type EditTrip } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { barCancel, checkbox, choose, expectNotChoosing, mergeTrip, openConfirm, openMergeTrip, reason, savedLog as savedMergeLog, type MergeTrip } from "./merge-helpers";
import { boxesNow } from "./layout-helpers";
import { titleField, card, dec4, laneName, shanghai, type TitledLog, openShanghai, savedTitle, formOf, openForm } from "./log-title-shared";

// A log's own title: spec/features/timeline.md, "Logs in the timeline" (a titled log shows its
// title alone, wherever a log is named: its card, its sheet and the photo viewer, the logs "Move
// to…" offers, the line saying which log is between logs being merged, and the merge's dialog;
// the place still shows in the form's Place and on the map's pin), "Editing a log" ("Title": at
// the top of the form, above the date, its placeholder the title the log has without one, the
// help line, an empty or blank title is no title, the heading follows what is typed, the
// placeholder follows a place changed in the form; "Photos": a new log made by Move has no title),
// "Merging logs" (the dialog shows the merged log's title; the merged log takes the first own
// title among the chosen logs in time order); spec/features/photo-import.md, "Dealing with the
// to-do list", "Name places" (only untitled logs holding photos count; a place whose every log has
// its own title leaves the group and the count; "Type a name" opens the row's first visit) and
// "No place" (a point picked for a titled log does not go to "Name places"); spec/trip-format.md
// (`title` on a log). The rules with many cases are in src/domain/*.test.ts,
// src/ui/edit-draft.test.ts and src/ui/log-title.test.ts.
//
// What the screens are expected to offer, beside what edit-helpers.ts and merge-helpers.ts list:
// - the edit form's first field is a text field labelled "Title", above "Date", empty for a log
//   without a title of its own, its placeholder the place's name or coordinates; under it the line
//   "Shown instead of the place's name. Leave empty to use it.";
// - the form's heading (the phone sheet's head, the desktop card's title) shows what is typed.
test.use({ timezoneId: "Asia/Shanghai" });

const helpLine = "Shown instead of the place's name. Leave empty to use it.";
const metroName = "31.230, 121.474";
/** `shanghai` with these logs given a title of their own. */
const titled = (titles: Record<string, string>): EditTrip => ({
  ...shanghai,
  logs: shanghai.logs.map((l): TitledLog => {
    const title = titles[l.id];
    return title === undefined ? l : { ...l, title };
  }),
});

/** A pin on the map, by the start of its name ("31.230, 121.474" or "31.208, 121.464, 2 visits"). */
const pinStarting = (page: Page, start: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });

const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");
const rowAt = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });

/** Closes the phone's sheet, if one is open. */
async function closePhoneSheet(page: Page): Promise<void> {
  if (!onPhone()) return;
  const close = page.getByRole("button", { name: "Close", exact: true });
  if ((await close.count()) > 0) await close.first().click();
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });

// ---- The title field, and a titled log wherever it is shown

test("gives a log at an unnamed point a title of its own, shown alone in place of its coordinates, and clears it again", async ({ page }) => {
  await openShanghai(page);
  await expect(card(page, "ride")).toContainText(metroName);
  await expect(card(page, "ride")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 6");

  // "Title": at the top of the form, above the date, empty, its placeholder the title the log has
  // without one, with the help line under it.
  const form = await openForm(page, "ride", metroName);
  await expect(titleField(form)).toBeVisible();
  await expect(titleField(form)).toHaveValue("");
  await expect(titleField(form)).toHaveAttribute("placeholder", metroName);
  await expect(form).toContainText(helpLine);
  const [titleBox, dateBox] = await boxesNow(titleField(form), dateField(form));
  expect(titleBox && dateBox && titleBox.y + titleBox.height <= dateBox.y).toBe(true);

  await shot(page, "log-title-placeholder.png");
  // The form's heading follows what is typed.
  await titleField(form).fill("捷運上");
  await expect(onPhone() ? page.getByRole("dialog").getByRole("heading", { level: 2 }) : card(page, "ride").locator(".card-title")).toHaveText("捷運上");
  await shot(page, "log-title-form.png");
  await save(form);

  // Shown alone: no place line beside it, on the card, the sheet and the desktop's viewer.
  await expect(card(page, "ride")).toContainText("捷運上");
  await expect(card(page, "ride")).not.toContainText(metroName);
  if (onPhone()) {
    // Save closes the phone's sheet (timeline.md, "Layers"); open it again to read it.
    await card(page, "ride").click();
    const sheet = surface(page, "ride", "捷運上");
    await expect(sheet).toBeVisible();
    await expect(sheet).not.toContainText(metroName);
    // The phone's viewer shows no title, but the title names it for assistive technology.
    await mainPhoto(sheet).click();
    const phoneViewer = page.locator("section.viewer");
    await expect(phoneViewer).toHaveAccessibleName("捷運上");
    await page.keyboard.press("Escape");
    await expect(phoneViewer).toHaveCount(0);
  }
  // The place still shows on the map's pin.
  await expect(pinStarting(page, metroName)).toHaveCount(1);
  // "Name places": a place whose every log has its own title leaves the count, and its log the mark.
  await expect(card(page, "ride")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 4");
  await expect.poll(async () => (await savedTitle(page, "ride"))?.title).toBe("捷運上");
  if (!onPhone()) await card(page, "ride").evaluate((el) => { el.scrollIntoView({ block: "center" }); });
  await shot(page, "log-title-card.png");

  if (!onPhone()) {
    await mainPhoto(card(page, "ride")).click();
    await expect(viewer(page, "捷運上")).toBeVisible();
    await expect(viewer(page, "捷運上")).not.toContainText(metroName);
    await shot(page, "log-title-viewer.png");
    await page.keyboard.press("Escape");
    await expect(viewer(page, "捷運上")).toHaveCount(0);
  }

  // Kept after a reload.
  await page.reload();
  await expect(card(page, "ride")).toContainText("捷運上");
  await expect(card(page, "ride")).not.toContainText(metroName);

  // The form keeps the place in Place; clearing the title gives the log its coordinates back.
  const again = await openForm(page, "ride", "捷運上");
  await expect(titleField(again)).toHaveValue("捷運上");
  await expect(formPlace(again)).toContainText(metroName);
  await titleField(again).fill("");
  // With the title cleared, the heading is what the log will be called: its place's coordinates.
  const heading = onPhone() ? page.getByRole("dialog").getByRole("heading", { level: 2 }) : card(page, "ride").locator(".card-title");
  await expect(heading).toHaveText(metroName);
  await save(again);

  await expect(card(page, "ride")).toContainText(metroName);
  await expect(card(page, "ride")).not.toContainText("捷運上");
  await expect(card(page, "ride")).toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 6");
  await expect.poll(async () => (await savedTitle(page, "ride"))?.title).toBeUndefined();
  expect(await savedTitle(page, "ride")).not.toHaveProperty("title");
});

// "An empty or blank title is no title, and a title is kept as typed otherwise, spaces at its ends
// aside"; "A form without changes just closes" on back, and one with changes asks.
test("a title of spaces only, or the same title with spaces at its ends, is no change; a new title is", async ({ page }) => {
  await openShanghai(page, titled({ "lane-1": "Noodle stall" }));
  const discard = page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));

  const blank = await openForm(page, "ride", metroName);
  await titleField(blank).fill("   ");
  await page.goBack();
  await expect(saveButton(blank)).toHaveCount(0);
  await expect(discard).toHaveCount(0);
  if (onPhone()) await page.goBack();

  const same = await openForm(page, "lane-1", "Noodle stall");
  await titleField(same).fill("  Noodle stall ");
  await page.goBack();
  await expect(saveButton(same)).toHaveCount(0);
  await expect(discard).toHaveCount(0);
  if (onPhone()) await page.goBack();

  const changed = await openForm(page, "lane-1", "Noodle stall");
  await titleField(changed).fill("Noodle stall, again");
  await page.goBack();
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(card(page, "lane-1")).toContainText("Noodle stall");
  await expect(card(page, "lane-1")).not.toContainText("again");
  await closePhoneSheet(page);

  // Saving the title with spaces at its ends keeps it as typed, without them.
  const spaced = await openForm(page, "ride", metroName);
  await titleField(spaced).fill("  捷運上  ");
  await save(spaced);
  await expect.poll(async () => (await savedTitle(page, "ride"))?.title).toBe("捷運上");
});

// ---- The to-do list: "Name places"

// "Only logs holding photos and without a title of their own count ... A place with some of its logs
// untitled stays, for those logs"; ""Type a name" opens ... the edit form of the row's first visit".
test("a place with some logs titled stays on 'Name places' for its untitled logs only", async ({ page }) => {
  await openShanghai(page, titled({ "lane-1": "Noodle stall" }));
  await expect(card(page, "lane-1")).toContainText("Noodle stall");
  await expect(card(page, "lane-1")).not.toContainText(laneName);
  await expect(card(page, "lane-1")).not.toContainText("To do");
  await expect(card(page, "lane-2")).toContainText(laneName);
  await expect(card(page, "lane-2")).toContainText("To do");
  // The metro's two photos and lane-2's two.
  await expect(todoButton(page)).toHaveText("To do · 4");

  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  // The lane's row is its first untitled visit, with that visit's photos only.
  await expect(rowAt(page, "14:20")).toHaveCount(0);
  await expect(rowAt(page, "15:00")).toHaveCount(1);
  await expect(rowAt(page, "15:00").locator("img")).toHaveCount(2);
  await expect(page.locator(".todo-title p")).toHaveText("4 photos left · Shanghai titles");
  await shot(page, "log-title-todo.png");

  await typeAName(rowAt(page, "15:00")).click();
  await expect(todoHeading(page)).toHaveCount(0);
  const form = formOf(page, "lane-2");
  await expect(saveButton(form)).toBeVisible();
  await expect(dateField(form)).toHaveValue(dec4);
  await expect(timeField(form)).toHaveValue("15:00");
  await expect(titleField(form)).toHaveValue("");

  // Titling the place's last untitled log takes the place off the list.
  await titleField(form).fill("Tea house");
  await save(form);
  await expect(todoButton(page)).toHaveText("To do · 2");
  await closePhoneSheet(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 1", exact: true })).toBeVisible();
  await expect(rowAt(page, "09:10")).toHaveCount(1);
  await expect(rowAt(page, "15:00")).toHaveCount(0);
});

// "Move to…" names a titled log by its title; photos moved from an untitled log into a titled one
// at the same unnamed place leave the count; a new log made by Move "has no title of its own", so
// a titled log split at an unnamed place brings the place back to "Name places".
test("moving photos between titled and untitled logs at an unnamed place changes what is left to name", async ({ page }) => {
  await openShanghai(page, titled({ ride: "捷運上", "lane-1": "Noodle stall" }));
  await expect(todoButton(page)).toHaveText("To do · 2");

  // Into the titled log: the move dialog names it by its title alone.
  const lane2 = await openForm(page, "lane-2", laneName);
  await photoToggle(lane2, "15:05").click();
  await moveButton(lane2).click();
  const into = moveDialog(page, 1).getByRole("button").filter({ hasText: "Noodle stall" });
  await expect(into).toHaveCount(1);
  await expect(into).not.toContainText(laneName);
  await expect(moveDialog(page, 1).getByRole("button").filter({ hasText: "捷運上" })).toHaveCount(1);
  await shot(page, "log-title-move.png");
  await into.click();
  await save(lane2);
  await expect(todoButton(page)).toHaveText("To do · 1");
  await closePhoneSheet(page);

  // Out of a titled log, to a new log: the new log has no title, and its place is to name again.
  const ride = await openForm(page, "ride", "捷運上");
  await photoToggle(ride, "09:20").click();
  await moveButton(ride).click();
  await moveDialog(page, 1).getByRole("button", { name: /^A new log(?! at another place)/ }).click();
  await save(ride);

  const made = page.locator("[data-log-id]").filter({ hasText: metroName });
  await expect(made).toHaveCount(1);
  await expect(made).toContainText("09:20");
  await expect(made).toContainText("To do");
  await expect(card(page, "ride")).toContainText("捷運上");
  await expect(card(page, "ride")).not.toContainText("To do");
  await expect(todoButton(page)).toHaveText("To do · 2");
  const trip = await savedTrip(page);
  const newLog = (trip.tripJson.logs as TitledLog[]).find((l) => !shanghai.logs.some((s) => s.id === l.id));
  expect(newLog).toMatchObject({ placeId: "metro" });
  expect(newLog).not.toHaveProperty("title");
  await closePhoneSheet(page);
  await openTodo(page);
  await expect(page.getByRole("heading", { name: "Name places · 2", exact: true })).toBeVisible();
  await expect(rowAt(page, "09:20")).toHaveCount(1);
});

// ---- Merging

const titledMerge = (titles: Record<string, string>): MergeTrip => ({
  ...mergeTrip,
  logs: mergeTrip.logs.map((l) => {
    const title = titles[l.id];
    return title === undefined ? l : { ...l, title };
  }),
});

// "Merging logs": the line naming a log between them uses its title; the dialog shows the merged
// log's title; "Its title is the first title of its own among the chosen logs, in time order".
test("merging names logs by their own titles, and the merged log takes the first title in time order", async ({ page }) => {
  await openMergeTrip(page, titledMerge({ tea: "Afternoon tea", y11: "On the bridge" }));
  await expect(card(page, "tea")).toContainText("Afternoon tea");
  await expect(card(page, "tea")).not.toContainText("Teahouse");

  await choose(page, "y12", "y14");
  await expect(reason(page, "Afternoon tea at 13:00 is between them")).toBeVisible();
  await barCancel(page).click();
  await expectNotChoosing(page);

  // Only the later chosen log has a title: the merged (earliest) log takes it.
  await choose(page, "y10", "y11");
  await expect(checkbox(page, "y11")).toBeChecked();
  const dialog = await openConfirm(page, 2);
  await expect(dialog).toContainText("On the bridge");
  await expect(dialog).not.toContainText("Yu Garden");
  await shot(page, "log-title-merge.png");
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expect(card(page, "y11")).toHaveCount(0);
  await expect(card(page, "y10")).toContainText("On the bridge");
  await expect(card(page, "y10")).not.toContainText("Yu Garden");
  await expect.poll(async () => ((await savedMergeLog(page, "y10")) as (EditLog & { title?: string }) | undefined)?.title).toBe("On the bridge");
});
