import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { backToTrip, expectButtonsOnOwnLine, openTodo, shot } from "./edit-helpers";
import { hall, noNameNeeded, palace, palaceWords, beijing, openTrip, savedPlace, savedPhoto, estimatedRow, nameRow, candidateButtons, candidateButton, openInMaps, confirm, typeAName, amapHref, several, expectConfirmAlone } from "./estimated-names-shared";

// Naming a place from its "Estimated place" row on the to-do list:
// - spec/features/photo-import.md, "Dealing with the to-do list", "Estimated place": "Confirm
//   <place>" reads "Confirm <name>" once the place has a name and "Confirm <coordinates>" while it
//   has none; "Naming from the row" (when the log's place is on "Name places" and the log holds
//   photos and has no title, the row says what its "Name places" row says about the name, with the
//   same candidates and "Open in maps", before "Confirm <place>"; "Type a name" and "No name
//   needed" stay on "Name places"; several estimated logs at one place each offer it; a titled
//   log, or one at a place with a name or needing none, shows "Confirm <place>" alone); "Naming
//   and confirming are separate" (a candidate names the place, its "Name places" row goes, the
//   estimated row stays with "Confirm <name>" alone and the photos still estimated; Confirm clears
//   only the estimate and an unnamed place stays on "Name places");
// - the section's intro: none of it in the read-only view or the demo, and all of it waits while
//   the trip has work running, except "Open in maps" ("Name places", "Estimated place");
// - "Looking up names" and "Look up again": what the row says while a lookup is owed, and a place
//   saved without the mark is asked about only with "Look up again".
// Which logs offer the naming is in src/domain/estimate-row.test.ts. What a location history
// import does about it is in tests/e2e/both-location-history.spec.ts.
//
// What the screens are expected to offer, by role and name: on an "Estimated place" row that offers
// the naming, the place's state words ("Several places nearby", "No nearby place found", "Looking
// up" ...), one button per candidate named "<name> · <kind> · <N> m", a link "Open in maps" and the
// button "Confirm <place>"; no "Type a name", no "No name needed" and no status line there.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- Naming from the row

// "Naming from the row": the state words, the same candidate buttons nearest first, "Open in maps"
// by the same rules, before "Confirm <place>"; "Confirm 39.915, 116.393" while it has no name;
// "Type a name" and "No name needed" stay on the place's "Name places" row, which the place keeps.
test("an Estimated place row at a place to name says its state and offers its candidates, Open in maps and Confirm <coordinates>", async ({ page }) => {
  await openTrip(page, beijing());
  await openTodo(page);

  const row = estimatedRow(page, "10:00");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`2 of 2 photos placed at ${palaceWords} from your location history.`);
  await expect(row).toContainText(several);
  await expect(candidateButtons(row)).toHaveCount(2);
  // In the order the place keeps them, as on "Name places".
  await expect(candidateButtons(row).first()).toHaveAccessibleName(/^Hall of Supreme Harmony · /);
  await expect(candidateButtons(row).last()).toHaveAccessibleName(/^Meridian Gate · /);
  await expect(openInMaps(row)).toHaveAttribute("href", amapHref(palace));
  await expect(openInMaps(row)).toHaveAttribute("target", "_blank");
  await expect(confirm(row, palaceWords)).toBeVisible();
  // Those stay on the place's "Name places" row.
  await expect(typeAName(row)).toHaveCount(0);
  await expect(noNameNeeded(row)).toHaveCount(0);
  // The candidates and the map link come before Confirm.
  const [last, confirmBox] = [await openInMaps(row).boundingBox(), await confirm(row, palaceWords).boundingBox()];
  expect(last && confirmBox && (confirmBox.y > last.y + 1 || confirmBox.x > last.x), "Confirm after Open in maps").toBe(true);
  await expectButtonsOnOwnLine(row, ["Open in maps", `Confirm ${palaceWords}`]);

  // The place keeps its "Name places" row, with the same candidates and the rest of its naming.
  const placeRow = nameRow(page, "10:00");
  await expect(placeRow).toHaveCount(1);
  await expect(placeRow).toContainText(several);
  await expect(candidateButtons(placeRow)).toHaveCount(2);
  await expect(typeAName(placeRow)).toBeVisible();
  await expect(openInMaps(placeRow)).toBeVisible();

  await row.scrollIntoViewIfNeeded();
  await shot(page, "estimated-names-candidates.png");
});

// "Naming and confirming are separate. Choosing a candidate names the place, for every log at it, as
// on 'Name places': its 'Name places' row goes, and the estimated row stays, now saying the name
// ... and offering 'Confirm Temple' alone; the photos are still estimated."
test("choosing a candidate on the Estimated place row names the place; the row stays with Confirm <name> alone and the photos stay estimated", async ({ page }) => {
  await openTrip(page, beijing());
  await openTodo(page);
  const row = estimatedRow(page, "10:00");

  await candidateButton(row, hall).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("2 of 2 photos placed at Hall of Supreme Harmony from your location history.");
  await expectConfirmAlone(row, "Hall of Supreme Harmony");
  await row.scrollIntoViewIfNeeded();
  await shot(page, "estimated-names-named.png");

  await expect.poll(async () => (await savedPlace(page, "palace"))?.name).toBe("Hall of Supreme Harmony");
  expect((await savedPhoto(page, "p1"))?.estimated).toBe("history");
  expect((await savedPhoto(page, "p2"))?.estimated).toBe("history");
  await backToTrip(page);
  await expect(logById(page, "palace-am")).toContainText("Hall of Supreme Harmony");
  await expect(logById(page, "palace-am")).toContainText("2 of 2 estimated");

  // Then Confirm clears the estimate: the row goes.
  await openTodo(page);
  await confirm(estimatedRow(page, "10:00"), "Hall of Supreme Harmony").click();
  await expect(page.getByRole("heading", { name: /^Estimated place/ })).toHaveCount(0);
  await expect.poll(async () => (await savedPhoto(page, "p1"))?.estimated).toBeUndefined();
});
