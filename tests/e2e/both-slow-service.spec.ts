import { expect, test, type Page } from "@playwright/test";
import { addButton, answerSearchFor, kiyomizu, kyotoAndTokyo, openAddPlace, panel, placeField } from "./add-place-helpers";
import { savedTrip } from "./import-helpers";
import { bareMapPoint, openStoredTrip, pin } from "./map-helpers";
import { answerWhatIsAt, arashiyamaUdon, mapMenuItem, rightClickAt } from "./pick-helpers";

// spec/features/map.md, "Map provider": "A service that does not answer is given up on after about
// 8 seconds, and that counts as a failure, shown as each failure is: a search that fails is an
// error with its details, a lookup of what is there says so quietly. While a search or a lookup is
// under way, the panel says so ("Searching…", "Looking up what is here…"), so a slow service never
// looks like an answer of nothing."
//
// The fakes answer as late as told; the development server's e2e mode gives up on them after
// 3 seconds rather than 8 (src/main.tsx), so these tests need not wait as long.

/** Longer than the fakes are waited for: a service that does not answer. */
const never = 60_000;

async function openTrip(page: Page) {
  await page.clock.setFixedTime(new Date("2026-10-22T05:30:00Z"));
  await openStoredTrip(page, kyotoAndTokyo);
  await expect(pin(page, "Temple")).toBeVisible();
}

test("says it is searching while the search service is silent, then that it did not answer, with details", async ({ page }) => {
  await openTrip(page);
  await openAddPlace(page);
  await answerSearchFor(page, "清水寺", [kiyomizu], never);

  await placeField(page).fill("清水寺");

  await expect(panel(page)).toContainText("Searching…");
  // Under way, not wrong: no warning, and no "Nothing found".
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
  await expect(panel(page)).not.toContainText(/nothing found/i);

  const error = panel(page).getByRole("alert");
  await expect(error).toContainText(/did not answer/i, { timeout: 10_000 });
  await expect(panel(page)).not.toContainText("Searching…");
  await error.getByRole("button", { name: "View details" }).click();
  await expect(error).toContainText(/did not answer/i);
});

test("says it is looking up what is here while that service is silent, then quietly that it did not answer, and still adds", async ({ page }) => {
  await openTrip(page);
  await answerWhatIsAt(page, arashiyamaUdon, never);
  const at = await bareMapPoint(page);
  await expect(async () => {
    await rightClickAt(page, at);
    await expect(mapMenuItem(page)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await mapMenuItem(page).click();

  await expect(panel(page)).toContainText("Looking up what is here…");

  await expect(panel(page)).toContainText(/couldn.t.*did not answer/i, { timeout: 10_000 });
  await expect(panel(page)).not.toContainText("Looking up what is here…");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "View details" })).toBeVisible();

  await addButton(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(async () => (await savedTrip(page)).tripJson.places.length).toBe(kyotoAndTokyo.places.length + 1);
});
