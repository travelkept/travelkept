import { expect, test } from "@playwright/test";
import { answerSearchFor, kiyomizu, openAddPlace, panel, placeField } from "./add-place-helpers";
import { never, openTrip } from "./slow-service-shared";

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
