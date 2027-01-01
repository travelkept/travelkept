import { expect, test } from "@playwright/test";
import { cancelButton, openEdit } from "./edit-helpers";
import { selectLog } from "./card-helpers";
import { aTitle, card, changeCover, closePicker, coverTrip, group, hall, openCoverTrip, palaceCard, picker } from "./cover-shared";
import { anyViewer, hideStops, openGroup, palaceGroup, showStops } from "./group-helpers";

// A group's own cover where only a desktop shows the group's card and its stops' cards together:
// spec/features/timeline.md, "A group's own cover" ("Change cover": "On a desktop an expanded
// group's card and its stops' cards each carry their own button on their own photo, and the picker's
// subtitle says whose cover it changes"; "shown and waiting as a log's does") and "A log's own
// cover" ("It waits while the trip has work running or any log is being edited, as Rename and
// Ungroup do").
test.use({ timezoneId: "Asia/Shanghai" });

test("an expanded group's card and each of its stops' cards with photos carry their own Change cover, whose picker names whose cover", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup]));
  await showStops(palaceCard(page)).click();
  await expect(hideStops(page)).toBeVisible();

  await expect(changeCover(palaceCard(page))).toHaveCount(1);
  for (const id of ["a", "hall", "c", "shop", "d"]) await expect(changeCover(card(page, id)), `${id}'s card`).toHaveCount(1);
  // The tea break has no photos.
  await expect(changeCover(card(page, "tea"))).toHaveCount(0);

  await changeCover(palaceCard(page)).click();
  await expect(picker(page)).toContainText(group);
  await closePicker(page).click();
  await expect(picker(page)).toHaveCount(0);

  await changeCover(card(page, "hall")).click();
  await expect(picker(page)).toContainText(hall);
  await expect(picker(page)).not.toContainText(group);
  await closePicker(page).click();

  await changeCover(card(page, "a")).click();
  await expect(picker(page)).toContainText(aTitle);
});

// "Tapping it opens the cover picker; it does not open the photo viewer or make the card current"
// ("A log's own cover"), the group's button "shown and waiting as a log's does"; "The chevron expands
// or collapses the group" ("A group in the timeline"), not the button.
test("the collapsed group card's Change cover opens the picker without expanding the group or making a card current", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup]));
  // Another card is current first, so a card made current by the click would show.
  await selectLog(card(page, "gate"));
  await expect(card(page, "gate")).toHaveAttribute("aria-current", "true");
  await expect(showStops(palaceCard(page))).toBeVisible();

  await changeCover(palaceCard(page)).click();
  await expect(picker(page)).toBeVisible();
  await expect(picker(page)).toContainText(group);
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(showStops(palaceCard(page)), "still collapsed").toBeVisible();
  await expect(hideStops(page)).toHaveCount(0);
  await expect(card(page, "gate")).toHaveAttribute("aria-current", "true");
  await expect(palaceCard(page)).not.toHaveAttribute("aria-current", "true");
  await expect(card(page, "a"), "its stops stay hidden").toBeHidden();

  await closePicker(page).click();
  await expect(picker(page)).toHaveCount(0);
  await expect(showStops(palaceCard(page))).toBeVisible();
  await expect(card(page, "gate")).toHaveAttribute("aria-current", "true");
});

// "It waits while the trip has work running or any log is being edited".
test("the group's Change cover waits while a stop's edit form is open", async ({ page }) => {
  await openCoverTrip(page, coverTrip([palaceGroup]));
  await openGroup(page, palaceCard(page), group, /^Forbidden City · /);
  await showStops(palaceCard(page)).click();
  await expect(changeCover(palaceCard(page))).toBeEnabled();

  const form = await openEdit(page, "hall", hall);
  // The form hides its own log's photo, and with it its button.
  await expect(changeCover(form)).toHaveCount(0);
  await expect(changeCover(palaceCard(page))).toBeDisabled();
  await expect(changeCover(card(page, "a"))).toBeDisabled();

  await cancelButton(form).click();
  await expect(changeCover(palaceCard(page))).toBeEnabled();
  await expect(changeCover(card(page, "hall"))).toBeEnabled();
});
