import { expect, test } from "@playwright/test";
import { addButton, kyotoAndTokyo, panel } from "./add-place-helpers";
import { savedTrip } from "./import-helpers";
import { bareMapPoint } from "./map-helpers";
import { answerWhatIsAt, arashiyamaUdon, mapMenuItem, rightClickAt } from "./pick-helpers";
import { never, openTrip } from "./slow-service-shared";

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
