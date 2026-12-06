import { expect, test } from "@playwright/test";
import { logById, titleButton } from "./card-helpers";
import { pin } from "./map-helpers";

// Layout D on a desktop with the demo trip (tests/demo-trip.ts), which development builds show at
// "/?demo"; spec/features/timeline.md, "Layout".

const list = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Logs by day" });

test("shows the trip as a list grouped by day beside the map", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-day]")).toHaveText(["Day 1", "Day 2", "Day 3", "Day 4", "Day 6"]);
  const listBox = await list(page).boundingBox();
  const mapBox = await page.getByLabel("Map", { exact: true }).boundingBox();
  if (!listBox || !mapBox) throw new Error("list or map is not rendered");
  expect(listBox.x + listBox.width).toBeLessThanOrEqual(mapBox.x + 1);
  // Logs stack down the list rather than across it.
  const nara = await page.locator('[data-log-id="nara"]').boundingBox();
  const kasuga = await page.locator('[data-log-id="kasuga"]').boundingBox();
  expect(kasuga?.y ?? 0).toBeGreaterThan(nara?.y ?? 0);
  await expect(page.locator('[data-log-id="arrive"]')).toContainText("Wed 21 Oct · -1");
  await page.screenshot({ path: test.info().outputPath("desktop-trip.png"), animations: "disabled" });
});

test("keeps the day heading in view while its day scrolls", async ({ page }) => {
  await page.goto("/?demo");
  // Scroll until Day 2's first log sits just under the top, past the start of its section.
  await list(page).evaluate((el) => {
    const uji = el.querySelector('[data-log-id="uji"]');
    if (uji) el.scrollTop += uji.getBoundingClientRect().top - el.getBoundingClientRect().top - 20;
  });
  const top = (await list(page).boundingBox())?.y ?? 0;
  const heading = await page.locator(".day-head").filter({ hasText: "Day 2" }).boundingBox();
  expect(Math.abs((heading?.y ?? 0) - top)).toBeLessThan(2);
  // Scrolling the list beside the map does not change the current log
  // (spec/features/timeline.md, "Following the map"). Wait for the scroll event to arrive first.
  await page.waitForTimeout(500);
  await expect(pin(page, "Nara Park")).toHaveAttribute("aria-current", "location");
  await expect(pin(page, "Uji")).not.toHaveAttribute("aria-current", "location");
});

// "Each log is a card shown in full; there is nothing to open": the list keeps its width, every
// time and photo count stays, and no panel opens beside it.
test("shows every log in full in a list that keeps its width when a card is clicked", async ({ page }) => {
  await page.goto("/?demo");
  const before = (await list(page).boundingBox())?.width ?? 0;
  await expect(logById(page, "haneda")).toContainText("10:00");
  await expect(logById(page, "nara").locator(".photo-count")).toHaveText("2 photos");
  await expect(logById(page, "arrive")).toContainText("Landed the evening before we left Tokyo.");

  await titleButton(logById(page, "arrive"), "Honolulu Airport").click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(logById(page, "arrive")).toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Honolulu Airport")).toHaveAttribute("aria-current", "location");
  expect((await list(page).boundingBox())?.width).toBe(before);
  await expect(logById(page, "nara").locator(".photo-count")).toBeVisible();
});

test("selecting a place on the map scrolls the list to it", async ({ page }) => {
  await page.goto("/?demo");
  await pin(page, "Waimea Bay").click();
  await expect(page.locator('[data-log-id="waimea"]')).toBeInViewport();
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");
});

// On a desktop, scrolling the list never changes the current log; selecting a pin or clicking a
// card does (spec/features/timeline.md, "Following the map").

test("keeps a selected pin's log current when the list is scrolled", async ({ page }) => {
  await page.goto("/?demo");
  await pin(page, "Waimea Bay").click();
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await page.waitForTimeout(1500);

  const box = await list(page).boundingBox();
  if (!box) throw new Error("The list is not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -5000);
  await page.waitForTimeout(500);

  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await expect(pin(page, "Nara Park")).not.toHaveAttribute("aria-current", "location");
});

test("keeps a clicked card's log current when the list is scrolled", async ({ page }) => {
  await page.goto("/?demo");
  await titleButton(logById(page, "waimea"), "Waimea Bay").click();
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");

  await list(page).evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(500);
  await expect(pin(page, "Waimea Bay")).toHaveAttribute("aria-current", "location");
  await expect(logById(page, "waimea")).toHaveAttribute("aria-current", "true");
  await expect(logById(page, "nara")).not.toHaveAttribute("aria-current", "true");
});

test("making a log without a place current marks no pin", async ({ page }) => {
  const json = {
    schemaVersion: 1,
    trip: { id: "note", name: "Note", homeZone: "Asia/Tokyo" },
    places: [
      { id: "a", lat: 35.0, lng: 135.7, name: "Temple", source: "manual" },
      { id: "b", lat: 35.1, lng: 135.8, name: "Garden", source: "manual" },
    ],
    logs: [
      { id: "temple", time: { instant: "2026-10-22T01:00:00Z", zone: "+09:00", zoneSource: "metadata" }, createdAt: "2026-10-22T01:00:00Z", placeId: "a" },
      { id: "note", time: { instant: "2026-10-22T02:00:00Z", zone: "+09:00", zoneSource: "metadata" }, createdAt: "2026-10-22T02:00:00Z", description: "Lunch somewhere" },
      { id: "garden", time: { instant: "2026-10-22T03:00:00Z", zone: "+09:00", zoneSource: "metadata" }, createdAt: "2026-10-22T03:00:00Z", placeId: "b" },
    ],
    photos: [],
  };
  await page.goto("/");
  await page.evaluate(async (text) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("note", { create: true });
    const stream = await (await dir.getFileHandle("trip.json", { create: true })).createWritable();
    await stream.write(text);
    await stream.close();
  }, JSON.stringify(json));
  await page.goto("/?trip=note");
  await expect(pin(page, "Temple")).toHaveAttribute("aria-current", "location");

  await titleButton(logById(page, "note"), "Note").click();
  await expect(logById(page, "note")).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(page.locator('[aria-current="location"]')).toHaveCount(0);
});

test("selecting a pin scrolls its log to the middle of the list", async ({ page }) => {
  await page.goto("/?demo");
  await pin(page, "Haneda Airport").click();
  const middle = async () => {
    const [l, c] = [await list(page).boundingBox(), await page.locator('[data-log-id="haneda"]').boundingBox()];
    if (!l || !c) throw new Error("list or log is not rendered");
    return Math.abs(c.y + c.height / 2 - (l.y + l.height / 2));
  };
  await expect.poll(middle).toBeLessThan(4);
});
