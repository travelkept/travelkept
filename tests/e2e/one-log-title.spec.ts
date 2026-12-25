import { expect, test } from "@playwright/test";
import { backToTrip, choice, editTrip, noPlace, openEditTrip, openTodo, pickBar, pickPoint, pickPointAt, formPlace, placeButton, savedLog, todoButton, todoHeading, type EditTrip } from "./edit-helpers";
import { bareMapPoint } from "./map-helpers";
import { coordinates } from "./pick-helpers";
import { titleField, card, laneName, type TitledLog, openShanghai, savedTitle, openForm } from "./log-title-shared";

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

// "The placeholder follows a place changed in the form."
test("the title's placeholder follows a place chosen or picked in the form", async ({ page }) => {
  await openShanghai(page);
  const form = await openForm(page, "lane-1", laneName);
  await expect(titleField(form)).toHaveAttribute("placeholder", laneName);

  await placeButton(form).click();
  await choice(page, "The Bund").click();
  await expect(formPlace(form)).toContainText("The Bund");
  await expect(titleField(form)).toHaveAttribute("placeholder", "The Bund");

  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await pickPointAt(page, await bareMapPoint(page));
  await expect(formPlace(form)).toContainText(coordinates);
  const picked = /-?\d{1,2}\.\d{3}, -?\d{1,3}\.\d{3}/.exec((await formPlace(form).textContent()) ?? "")?.[0];
  expect(picked).toBeDefined();
  await expect(titleField(form)).toHaveAttribute("placeholder", picked ?? "");
  // A title typed is no change to the place: the placeholder is only a hint.
  await expect(titleField(form)).toHaveValue("");
});

// "No place": "a log with its own title leaves the list instead, as it needs no place named".
test("a point picked for a titled log with no place takes it off the list, not to 'Name places'", async ({ page }) => {
  const ferry: EditTrip = { ...editTrip, logs: editTrip.logs.map((l): TitledLog => (l.id === "late" ? { ...l, title: "Ferry" } : l)) };
  await openEditTrip(page, ferry);
  await expect(card(page, "late")).toContainText("Ferry");
  await expect(todoButton(page)).toHaveText("To do · 5");
  await openTodo(page);
  await noPlace(page).getByRole("listitem").filter({ hasText: "15:20" }).getByRole("button", { name: "Give it a place", exact: true }).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await pickPointAt(page, await bareMapPoint(page));

  await expect(todoHeading(page)).toBeVisible();
  await expect(noPlace(page).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "late"))?.placeId).not.toBeUndefined();
  expect(await savedTitle(page, "late")).toMatchObject({ title: "Ferry" });
  await backToTrip(page);
  await expect(todoButton(page)).toHaveText("To do · 4");
  await expect(card(page, "late")).toContainText("Ferry");
  await expect(card(page, "late")).not.toContainText("To do");
});
