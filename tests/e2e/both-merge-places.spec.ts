import { expect, test } from "@playwright/test";
import { logById } from "./card-helpers";
import { pin } from "./map-helpers";
import { bundSouth, choose, expectNotChoosing, mergeButton, openConfirm, openMergeTrip, placeChoice, placeChoices, placesTrip, shot, tower } from "./merge-helpers";
import { south, nameGoes, merge, savedAfter } from "./merge-places-shared";

// Merging logs at different places: spec/features/timeline.md, "Merging logs" ("What can be
// merged": places may differ, a log between still blocks; "Confirming": the choice of place, its
// labels and default, the name-goes line, the distance warning; "The merged log": the place kept,
// estimated marks, set by the user, removed places, the pin card closing); spec/features/map.md,
// "Editing a place" (merging is the exception that removes an emptied place); spec/concepts.md,
// "Invariants". The trip, placesTrip, and what the screens offer are in merge-helpers.ts; the
// rule's many cases are in src/domain/merge.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });
const instantOf = (id: string) => placesTrip.photos.find((p) => p.id === id);

// ---- The whole flow, with the screenshots: a named place and an unnamed one 2 km apart.

test("merges two logs in a row at a named and an unnamed place, keeping the named one and warning how far apart they are", async ({ page }) => {
  await openMergeTrip(page, placesTrip);
  await choose(page, "s930", "tower");
  await expect(mergeButton(page)).toBeEnabled();
  const dialog = await openConfirm(page, 2);

  // One choice per place: its name or coordinates, the chosen logs' photos there, its first chosen log's time.
  await expect(placeChoices(dialog)).toHaveCount(2);
  const named = placeChoice(dialog, "Shanghai Tower");
  const unnamed = placeChoice(dialog, south);
  await expect(named).toHaveAccessibleName(/^Shanghai Tower\b.*\b1 photos?\b.*\bfrom 10:30\b/s);
  await expect(unnamed).toHaveAccessibleName(new RegExp(`^${south.replace(/\./g, "\\.")}\\b.*\\b2 photos\\b.*\\bfrom 09:30\\b`, "s"));
  // "The choice starts on a named place over an unnamed one", though the unnamed one has more photos and the earlier log.
  await expect(named).toBeChecked();
  await expect(unnamed).not.toBeChecked();

  // "These places are 2.0 km apart" (1.99 km, rounded up to a tenth): it warns and does not stop the merge.
  await expect(dialog.getByText("These places are 2.0 km apart", { exact: true })).toBeVisible();
  await expect(dialog.getByText(nameGoes, { exact: true })).toHaveCount(0);
  // The preview: three photos; the estimated photo from the other place loses its mark.
  await expect(dialog).toContainText("3 photos");
  await expect(dialog).not.toContainText("estimated");
  await expect(dialog.getByRole("button", { name: "Merge", exact: true })).toBeEnabled();
  await shot(page, "merge-places-choose.png");

  await merge(dialog);
  await expectNotChoosing(page);
  await expect(logById(page, "tower")).toHaveCount(0);
  await expect(logById(page, "s930")).toContainText("Shanghai Tower");
  await expect(logById(page, "s930")).toContainText("3 photos");
  await expect(pin(page, "Shanghai Tower")).toHaveAttribute("aria-current", "location");
  // The south spot keeps its pin: another log is still there.
  await expect(pin(page, south)).toHaveCount(1);
  await shot(page, "merge-places-result.png");

  const trip = await savedAfter(page, "tower");
  expect(trip.logs.map((l) => l.id).sort()).toEqual(["n9", "s14", "s930", "yu"]);
  const made = trip.logs.find((l) => l.id === "s930");
  expect(made).toMatchObject({ placeId: "tower", placeSetByUser: true, photosSetByUser: true });
  expect(made?.time.instant).toBe(instantOf("p2")?.time.instant);
  expect(trip.photos.filter((p) => p.logId === "s930").map((p) => p.id).sort()).toEqual(["p2", "p3", "p4"]);
  // A place another log is still at stays; the kept place is as it was.
  expect(trip.places.find((p) => p.id === "bund-s")).toEqual(bundSouth);
  expect(trip.places.find((p) => p.id === "tower")).toEqual(tower);
  // Photos keep their own coordinates; the one from the other place loses its estimated mark.
  for (const before of placesTrip.photos) expect(trip.photos.find((p) => p.id === before.id)?.coords).toEqual(before.coords);
  expect(trip.photos.find((p) => p.id === "p3")?.estimated).toBeUndefined();
  expect(trip.photos.find((p) => p.id === "p1")?.estimated).toBe("neighbours");
});
