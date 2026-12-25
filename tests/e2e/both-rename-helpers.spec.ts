import { expect, test, type Locator } from "@playwright/test";
import { pickBar, pickPoint, pickPointAt, editTrip, formPlace, openEdit, openEditTrip, placeButton, renameButton, renameHint, renameInput, save, saveButton, saved, shot, type EditTrip } from "./edit-helpers";
import { bareMapPoint } from "./map-helpers";
import { carried, poiAsks, setPoi } from "./poi-helpers";
import { nearbyButton, openInMaps, candidateButtons, candidate, looking, noneFound, googleHref, expectWebLink, herbLane, aroundTemple, nearestFive, longshanLabel, openRename, lookNearby, savedPlace } from "./rename-helpers-shared";

// Help with the name: spec/features/timeline.md, "Editing a log", "Help with the name" (while
// Rename's input is open, a row under its hint offers "Nearby places" and "Open in maps" for the
// place as the form has it; "Nearby places" asks only when tapped, as the to-do list asks about one
// place; "Looking up nearby places" while it asks, the button waiting; the nearest five, nearest
// first, a tie by name, worded as the to-do list's candidates, or "No nearby place found"; a
// candidate tapped puts its name in the input, which stays open, and OK, Enter or Save applies it;
// saved as chosen it also gives the place the candidate's provider identifier, a name changed after
// choosing leaves it; the lines for a busy service, one that didn't answer, any other failure (with
// the whole error a click away) and no network; what it finds is only shown, and closing the input,
// Move, Cancel or Save drops it, a lookup on its way never showing later; "Open in maps" as the
// to-do list's row; the "To do" box has neither). Also spec/features/map.md, "Editing a place",
// "A service that does not answer", "A busy service"; spec/features/photo-import.md, "Dealing with
// the to-do list", "Name places" (the link's rules, tested for every point in
// both-open-in-maps.spec.ts).
//
// What the screen is expected to offer, under Rename's hint "Renames it in every log there (N
// logs)": a button "Nearby places" and a link "Open in maps"; under them one line: "Looking up nearby
// places", the candidates as buttons named "<name> · <Kind> · <distance> m", "No nearby place found",
// or the sentence for a lookup that could not be made, with "View details" for a failure that is
// an error (src/ui/ErrorNotice.tsx's control). The fake points of interest are reached as
// tests/e2e/poi-helpers.ts says: an answer slower than its 3 seconds is one that didn't answer.
// The device is set to English, so names asked for in the device's language would be told apart.
test.use({ timezoneId: "Asia/Taipei", locale: "en-US" });

/** Whether `below` starts under the bottom of `above`. */
async function expectUnder(below: Locator, above: Locator, what: string): Promise<void> {
  const [a, b] = [await above.boundingBox(), await below.boundingBox()];
  if (!a || !b) throw new Error(`${what}: not on screen`);
  expect(b.y, what).toBeGreaterThanOrEqual(a.y + a.height - 1);
}

// ---- The Taipei trip (edit-helpers.ts's editTrip): Temple, at 25.0333, 121.5, has two logs,
// "morning" and "note"; Garden, 3.7 km north, has two, "lunch" and "filetime".

const [temple] = editTrip.places as [EditTrip["places"][number], EditTrip["places"][number]];

// ---- Shown with Rename's input

test("Rename's open input offers 'Nearby places' and 'Open in maps' under its hint, asking nothing until tapped", async ({ page }) => {
  const form = await openRename(page);
  const hint = form.getByText(renameHint(2));
  await expect(hint).toBeVisible();
  await expect(nearbyButton(form)).toBeEnabled();
  await expectWebLink(openInMaps(form), googleHref(temple));
  await expectUnder(nearbyButton(form), hint, "Nearby places is under the hint");
  await expectUnder(openInMaps(form), hint, "Open in maps is under the hint");
  await expect(candidateButtons(form)).toHaveCount(0);
  await shot(page, "rename-helpers.png");

  // "only when tapped".
  await page.waitForTimeout(500);
  expect(await poiAsks(page)).toEqual([]);
});

// ---- Nearby places

test("'Nearby places' says it is looking and waits, then shows the nearest five, nearest first, a tie by name", async ({ page }) => {
  const form = await openRename(page);
  await setPoi(page, { otherwise: aroundTemple, afterMs: 1500 });
  await nearbyButton(form).click();

  await expect(form.getByText(looking)).toBeVisible();
  await expect(nearbyButton(form)).toBeDisabled();
  await expect(nearbyButton(form)).toHaveText("Nearby places");

  await expect(candidateButtons(form)).toHaveText(nearestFive);
  await expect(form.getByText(looking)).toHaveCount(0);
  await expect(nearbyButton(form)).toBeEnabled();
  await expect(renameInput(form)).toHaveValue("Temple");
  // One ask, about the temple's point.
  const asks = await poiAsks(page);
  expect(asks).toHaveLength(1);
  expect(carried(asks[0], [temple])).toBe(true);
  // Asked as the to-do list asks, with its longer wait, not the import's 8 seconds in all.
  expect(asks[0]?.options.waiting).toBeUndefined();
  // For each thing's own name, as the to-do list asks, though the device is set to English
  // (map.md, "Points of interest need no key").
  expect(asks[0]?.options.names).toBe("local");
  await shot(page, "rename-nearby.png");

  // "Tapping 'Nearby places' again asks again."
  await setPoi(page, { otherwise: [herbLane] });
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(["Herb Lane · Herbalist · 18 m"]);
  expect(await poiAsks(page)).toHaveLength(2);
});

// ---- Choosing a candidate

test("a candidate tapped puts its name in the input, which stays open; Enter and Save rename the place in every log there with the candidate's identifier", async ({ page }) => {
  const form = await openRename(page);
  await renameInput(form).fill("Something typed");
  await lookNearby(page, form);
  await candidate(form, longshanLabel).click();

  await expect(renameInput(form)).toBeVisible();
  await expect(renameInput(form)).toHaveValue("Longshan Temple");
  await renameInput(form).press("Enter");
  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Longshan Temple");
  await save(form);

  await expect(page.locator('[data-log-id="morning"]')).toContainText("Longshan Temple");
  await expect(page.locator('[data-log-id="note"]')).toContainText("Longshan Temple");
  await expect.poll(async () => (await savedPlace(page, "temple"))?.name).toBe("Longshan Temple");
  expect((await savedPlace(page, "temple"))?.providerId).toBe("osm:W9001");
  // Nothing found was saved on the place.
  expect(await savedPlace(page, "temple")).not.toHaveProperty("candidates");
});

// ---- What it finds is only shown

test("Escape while it looks closes the input, and the answer never shows when Rename opens again", async ({ page }) => {
  const form = await openRename(page);
  await setPoi(page, { otherwise: aroundTemple, afterMs: 1000 });
  await nearbyButton(form).click();
  await expect(form.getByText(looking)).toBeVisible();
  await renameInput(form).press("Escape");
  await expect(renameInput(form)).toHaveCount(0);
  await expect(saveButton(form)).toBeVisible();

  // Well after the fake would have answered.
  await page.waitForTimeout(2000);
  await renameButton(form).click();
  await expect(nearbyButton(form)).toBeEnabled();
  await expect(form.getByText(looking)).toHaveCount(0);
  await expect(candidateButtons(form)).toHaveCount(0);
  await expect(form.getByText(noneFound, { exact: true })).toHaveCount(0);
});

test("a point picked in the form counts before Save: 'Nearby places' and 'Open in maps' are about it, and a chosen candidate names the new place", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await pickPointAt(page, await bareMapPoint(page));
  await expect(formPlace(form)).toContainText(/\d+\.\d+, \d+\.\d+/);

  await renameButton(form).click();
  await setPoi(page, { otherwise: [herbLane] });
  await nearbyButton(form).click();
  await candidate(form, "Herb Lane · Herbalist · 18 m").click();
  // The ask and the link are about the picked point, not the temple's.
  const asked = (await poiAsks(page)).at(-1)?.points[0];
  expect(asked).toBeDefined();
  expect(carried((await poiAsks(page)).at(-1), [temple])).toBe(false);
  if (asked) await expectWebLink(openInMaps(form), googleHref(asked));
  await save(form);

  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const made = (await saved(page)).places.find((p) => !editTrip.places.some((q) => q.id === p.id)) as { name?: string; providerId?: string; lat: number; lng: number } | undefined;
  expect(made).toMatchObject({ name: "Herb Lane", providerId: "osm:N9002" });
  expect(made && asked && Math.abs(made.lat - asked.lat) < 1e-9 && Math.abs(made.lng - asked.lng) < 1e-9).toBe(true);
});
