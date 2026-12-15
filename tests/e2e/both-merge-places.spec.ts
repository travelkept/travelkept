import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { mapArea, pin } from "./map-helpers";
import {
  bundNorth,
  bundSouth,
  checkbox,
  choose,
  coordsOf,
  expectNotChoosing,
  mergeButton,
  openConfirm,
  openMergeTrip,
  placeChoice,
  placeChoices,
  placesTrip,
  saved,
  shot,
  tower,
} from "./merge-helpers";

// Merging logs at different places: spec/features/timeline.md, "Merging logs" ("What can be
// merged": places may differ, a log between still blocks; "Confirming": the choice of place, its
// labels and default, the name-goes line, the distance warning; "The merged log": the place kept,
// estimated marks, set by the user, removed places, the pin card closing); spec/features/map.md,
// "Editing a place" (merging is the exception that removes an emptied place); spec/concepts.md,
// "Invariants". The trip, placesTrip, and what the screens offer are in merge-helpers.ts; the
// rule's many cases are in src/domain/merge.test.ts.
test.use({ timezoneId: "Asia/Shanghai" });

const north = coordsOf(bundNorth); // "31.241, 121.486"
const south = coordsOf(bundSouth); // "31.240, 121.486"
const apart = /^These places are \d+\.\d km apart$/;
const nameGoes = "The name Shanghai Tower goes with its place";
const instantOf = (id: string) => placesTrip.photos.find((p) => p.id === id);

const merge = async (dialog: Locator) => {
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog).toHaveCount(0);
};

/** The saved trip once the merge is on the device: `gone` is no longer a log. */
async function savedAfter(page: Page, gone: string) {
  await expect.poll(async () => (await saved(page)).logs.some((l) => l.id === gone)).toBe(false);
  return saved(page);
}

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

// ---- The Bund case: two unnamed places about 110 m apart.

test("merges two logs in a row at unnamed places 110 m apart, listing both by coordinates", async ({ page }) => {
  await openMergeTrip(page, placesTrip);
  await expect(pin(page, north)).toHaveCount(1);
  await choose(page, "n9", "s930");
  await expect(mergeButton(page)).toBeEnabled();
  const dialog = await openConfirm(page, 2);

  await expect(placeChoices(dialog)).toHaveCount(2);
  // Both unnamed: the one with more of the chosen logs' photos first (the south spot, 2 to 1),
  // counting only the chosen logs' photos there, not s14's.
  await expect(placeChoice(dialog, south)).toHaveAccessibleName(/\b2 photos\b.*\bfrom 09:30\b/s);
  await expect(placeChoice(dialog, north)).toHaveAccessibleName(/\b1 photos?\b.*\bfrom 09:00\b/s);
  await expect(placeChoice(dialog, south)).toBeChecked();
  // 110 m: no warning, and no name goes.
  await expect(dialog.getByText(apart)).toHaveCount(0);
  await expect(dialog.getByText(/goes with its place/)).toHaveCount(0);
  await expect(dialog).toContainText("3 photos");
  await expect(dialog).toContainText("1 estimated");

  await merge(dialog);
  await expect(logById(page, "s930")).toHaveCount(0);
  await expect(logById(page, "n9")).toContainText(south);
  await expect(logById(page, "n9")).toContainText("3 photos");
  // The north spot is removed: its pin is gone.
  await expect(pin(page, north)).toHaveCount(0);

  const trip = await savedAfter(page, "s930");
  expect(trip.logs.filter((l) => ["n9", "s930"].includes(l.id))).toHaveLength(1);
  expect(trip.logs.find((l) => l.id === "n9")).toMatchObject({ placeId: "bund-s", placeSetByUser: true, photosSetByUser: true });
  // Removed whole, candidates and all; the place kept and the others are as they were.
  expect(trip.places.map((p) => p.id).sort()).toEqual(["bund-s", "tower", "yu"]);
  expect(trip.places.find((p) => p.id === "bund-s")).toEqual(bundSouth);
  // The photo already at the place kept keeps its mark; the one from the removed place loses it.
  expect(trip.photos.find((p) => p.id === "p3")?.estimated).toBe("neighbours");
  expect(trip.photos.find((p) => p.id === "p1")?.estimated).toBeUndefined();
  for (const before of placesTrip.photos) expect(trip.photos.find((p) => p.id === before.id)?.coords).toEqual(before.coords);
});

// ---- Choosing the place.

test("choosing the unnamed place says the name goes with its place, the preview follows, and the named place and its pin card go", async ({ page }) => {
  await openMergeTrip(page, placesTrip);
  await choose(page, "s930", "tower");
  // A pin card open for the place the merge will remove.
  await pin(page, "Shanghai Tower").click();
  const card = mapArea(page).getByText("Day 1 · Thu 1 Oct", { exact: true });
  await expect(card).toBeVisible();
  await expect(checkbox(page, "s930")).toBeChecked();

  const dialog = await openConfirm(page, 2);
  await expect(dialog.getByText(nameGoes, { exact: true })).toHaveCount(0);
  await placeChoice(dialog, south).check();
  await expect(placeChoice(dialog, south)).toBeChecked();
  await expect(placeChoice(dialog, "Shanghai Tower")).not.toBeChecked();
  await expect(dialog.getByText(nameGoes, { exact: true })).toBeVisible();
  // "The preview follows the choice": at the south spot, its own estimated photo keeps its mark.
  await expect(dialog).toContainText("1 estimated");
  // The warning does not depend on which place is kept.
  await expect(dialog.getByText("These places are 2.0 km apart", { exact: true })).toBeVisible();

  // Back to the named place: the line goes again.
  await placeChoice(dialog, "Shanghai Tower").check();
  await expect(dialog.getByText(nameGoes, { exact: true })).toHaveCount(0);
  await expect(dialog).not.toContainText("estimated");
  await placeChoice(dialog, south).check();

  await merge(dialog);
  await expect(logById(page, "s930")).toContainText(south);
  await expect(logById(page, "tower")).toHaveCount(0);
  // "A pin card open for a place the merge removed closes", and its pin is gone.
  await expect(pin(page, "Shanghai Tower")).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await expect(mapArea(page).getByText("Shanghai Tower")).toHaveCount(0);

  const trip = await savedAfter(page, "tower");
  expect(trip.logs.find((l) => l.id === "s930")).toMatchObject({ placeId: "bund-s", placeSetByUser: true });
  expect(trip.places.map((p) => p.id).sort()).toEqual(["bund-n", "bund-s", "yu"]);
  expect(trip.photos.find((p) => p.id === "p3")?.estimated).toBe("neighbours");
  expect(trip.photos.find((p) => p.id === "p4")?.coords).toEqual({ kind: "present", lat: tower.lat, lng: tower.lng });
  expect(trip.photos.find((p) => p.id === "p4")?.logId).toBe("s930");
});

test("three logs in a row at three places list all three and warn of the farthest two", async ({ page }) => {
  await openMergeTrip(page, placesTrip);
  await choose(page, "n9", "s930", "tower");
  const dialog = await openConfirm(page, 3);
  await expect(placeChoices(dialog)).toHaveCount(3);
  await expect(placeChoice(dialog, "Shanghai Tower")).toBeChecked();
  // The north spot to the tower, 2.03 km, rounded up.
  await expect(dialog.getByText("These places are 2.1 km apart", { exact: true })).toBeVisible();

  await merge(dialog);
  const trip = await savedAfter(page, "tower");
  expect(trip.logs.find((l) => l.id === "n9")?.placeId).toBe("tower");
  // The north spot had no other log and goes; the south spot keeps s14.
  expect(trip.places.map((p) => p.id).sort()).toEqual(["bund-s", "tower", "yu"]);
  await expect(pin(page, north)).toHaveCount(0);
  await expect(pin(page, south)).toHaveCount(1);
});

// ---- What can be merged: a log between still blocks, whatever the places.

test("logs at different places with a log between them wait, naming it", async ({ page }) => {
  await openMergeTrip(page, placesTrip);
  await choose(page, "n9", "tower");
  await expect(mergeButton(page)).toBeDisabled();
  await expect(page.getByText(`${south} at 09:30 is between them`, { exact: true })).toBeVisible();
});
