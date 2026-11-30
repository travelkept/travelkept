import { expect, test } from "@playwright/test";

// Layout D on a phone with the demo trip (tests/demo-trip.ts), which development builds show at
// "/?demo"; spec/features/timeline.md.

test("groups logs into numbered days, skipping the day with no logs", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 2", "Day 3", "Day 4", "Day 6"]);
  await page.screenshot({ path: test.info().outputPath("trip.png"), animations: "disabled" });
});

test("marks the arrival after crossing the date line with -1", async ({ page }) => {
  await page.goto("/?demo");
  const arrival = page.locator('[data-log-id="arrive"]');
  await arrival.scrollIntoViewIfNeeded();
  await expect(arrival).toContainText("Wed 21 Oct · -1");
  await expect(page.getByRole("button", { name: "Honolulu Airport", exact: true })).toHaveAttribute("aria-current", "location");
  await page.screenshot({ path: test.info().outputPath("date-line.png"), animations: "disabled" });
});

test("opens a log in a sheet with all its photos, and closes it", async ({ page }) => {
  await page.goto("/?demo");
  await page.locator('[data-log-id="arrive"]').click();
  const sheet = page.getByRole("dialog", { name: "Honolulu Airport" });
  await expect(sheet).toContainText("23:00 · Wed 21 Oct");
  await expect(sheet).toContainText("-1 day");
  await expect(sheet.getByRole("button", { name: /Show photo/ })).toHaveCount(4);
  await sheet.getByRole("button", { name: "Show photo 3" }).click();
  await expect(sheet).toContainText("3 / 4");
  await page.screenshot({ path: test.info().outputPath("log-open.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("draws a place without photos as the same round pin as one with photos", async ({ page }) => {
  await page.goto("/?demo");
  const withPhotos = page.getByRole("button", { name: "Waimea Bay", exact: true });
  const withoutPhotos = page.getByRole("button", { name: "Haneda Airport", exact: true });
  const size = async (pin: typeof withPhotos) => (await pin.boundingBox())?.width;
  expect(await size(withoutPhotos)).toBe(await size(withPhotos));
  // Guards against another rule overriding the pin's shape, as a clashing class name once did.
  await expect(withoutPhotos).toHaveCSS("border-radius", "50%");
  await expect(withoutPhotos).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("rings every place in its day's color and haloes the current one", async ({ page }) => {
  await page.goto("/?demo");
  const pin = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(pin("Nara Park")).toHaveCSS("border-top-color", "rgb(37, 99, 235)"); // Day 1
  await expect(pin("Haneda Airport")).toHaveCSS("border-top-color", "rgb(13, 148, 136)"); // Day 3
  await expect(pin("Waimea Bay")).toHaveCSS("border-top-color", "rgb(202, 138, 4)"); // Day 6
  // Nara Park is the current log when the trip opens; only it has the halo.
  await expect(pin("Nara Park")).toHaveCSS("box-shadow", /rgba\(37, 99, 235, 0\.35\)/);
  await expect(pin("Waimea Bay")).not.toHaveCSS("box-shadow", /rgba\(202, 138, 4/);
  // The current card is outlined in the same day color as its pin.
  await expect(page.locator('[data-log-id="nara"]')).toHaveCSS("border-top-color", "rgb(37, 99, 235)");
});

test("selecting a place on the map moves the timeline to it", async ({ page }) => {
  await page.goto("/?demo");
  await page.getByRole("button", { name: "Waimea Bay", exact: true }).click();
  await expect(page.locator('[data-log-id="waimea"]')).toBeInViewport();
});

// On a phone, scrolling chooses the current log (spec/features/timeline.md, "Following the map").
test("scrolling the row moves the highlight", async ({ page }) => {
  await page.goto("/?demo");
  const nara = page.getByRole("button", { name: "Nara Park", exact: true });
  await expect(nara).toHaveAttribute("aria-current", "location");
  await page.getByRole("region", { name: "Logs by day" }).evaluate((row) => { row.scrollBy({ left: row.scrollWidth }); });
  await expect(nara).not.toHaveAttribute("aria-current", "location");
});

test("scrolling the row by hand after selecting a pin moves the highlight again", async ({ page }) => {
  await page.goto("/?demo");
  const waimea = page.getByRole("button", { name: "Waimea Bay", exact: true });
  await waimea.click();
  await expect(waimea).toHaveAttribute("aria-current", "location");
  // Let the scroll to Waimea Bay finish.
  await page.waitForTimeout(1500);

  const box = await page.getByRole("region", { name: "Logs by day" }).boundingBox();
  if (!box) throw new Error("The timeline is not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(-5000, 0);

  await expect(page.getByRole("button", { name: "Nara Park", exact: true })).toHaveAttribute("aria-current", "location");
});
