import { expect, test, type Locator } from "@playwright/test";
import { storeTrip } from "./card-helpers";
import { chinaCities, cityFromStart, closeStops, groupBlock, groupBox, logBox, next, openChina, openShare, openStops, shareButton, stepOne } from "./share-helpers";

// Groups in step 1 of sharing a trip as an image, what does not depend on the screen's size, so
// once, at phone size (spec/features/sharing.md, "Step 1", as the PR 7 plan's revisions 1 and 2
// change it): Select all and Clear take groups in; a group across midnight stands in its first
// stop's day; the demo's group block works as any other. The screens are in
// both-share-groups.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

test("ticks every group whole with Select all and none with Clear", async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  await openChina(page);
  const dialog = await openShare(page);
  await dialog.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(groupBox(dialog, "故宫博物院")).toBeChecked();
  await expect(dialog.getByText("26 logs · 29 photos")).toBeVisible();
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(groupBox(dialog, "故宫博物院")).not.toBeChecked();
  await expect(groupBox(dialog, "故宫博物院")).not.toBeChecked({ indeterminate: true });
  await openStops(groupBlock(dialog, "palace")).click();
  await expect(logBox(dialog, "Meridian Gate")).not.toBeChecked();
});

test("keeps an opened group open after step 2 and Back", async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  await openChina(page);
  const dialog = await openShare(page);
  await openStops(groupBlock(dialog, "palace")).click();
  await logBox(dialog, "Meridian Gate").click();
  const two = await next(page);
  await two.getByRole("button", { name: "Back", exact: true }).click();
  const one = stepOne(page);
  await expect(closeStops(groupBlock(one, "palace"))).toBeVisible();
  await expect(logBox(one, "Meridian Gate")).toBeChecked();
});

// Revision 1: the block sits in its first stop's day.
test("puts a group across midnight in its first stop's day", async ({ page }) => {
  await cityFromStart(page, { split: chinaCities });
  const at = (iso: string) => ({ instant: iso, zone: "+08:00", zoneSource: "metadata" });
  const hash = (n: number) => String(n).padStart(12, "a").padEnd(64, "b");
  const photo = (id: string, n: number, logId: string, iso: string) => ({ id, logId, contentHash: hash(n), time: at(iso), timeSource: "metadata", coords: { kind: "absent" } });
  const place = (id: string, lat: number, name: string) => ({ id, lat, lng: 121.47, name, source: "search" });
  await storeTrip(
    page,
    {
      schemaVersion: 1,
      trip: { id: "night", name: "Night market", homeZone: "Asia/Shanghai" },
      places: [place("pa", 31.23, "Stall A"), place("pb", 31.231, "Stall B"), place("pc", 31.232, "Stall C"), place("pd", 31.24, "Breakfast place")],
      logs: [
        // Fri 4 Dec 23:00 and 23:40, then Sat 5 Dec 00:30, at +08:00; breakfast Sat 09:00.
        { id: "a", time: at("2026-12-04T15:00:00Z"), createdAt: "2026-12-04T15:00:00Z", placeId: "pa" },
        { id: "b", time: at("2026-12-04T15:40:00Z"), createdAt: "2026-12-04T15:40:00Z", placeId: "pb" },
        { id: "c", time: at("2026-12-04T16:30:00Z"), createdAt: "2026-12-04T16:30:00Z", placeId: "pc" },
        { id: "d", time: at("2026-12-05T01:00:00Z"), createdAt: "2026-12-05T01:00:00Z", placeId: "pd" },
      ],
      photos: [photo("a1", 1, "a", "2026-12-04T15:00:00Z"), photo("b1", 2, "b", "2026-12-04T15:40:00Z"), photo("c1", 3, "c", "2026-12-04T16:30:00Z"), photo("d1", 4, "d", "2026-12-05T01:00:00Z")],
      groups: [{ id: "market", name: "Night market", logs: ["a", "c"] }],
    } as Parameters<typeof storeTrip>[1],
    { a1: "scene-sunset.jpg", b1: "scene-gate.jpg", c1: "scene-sea.jpg", d1: "scene-hill.jpg" },
  );
  const dialog = await openShare(page);
  const block = groupBlock(dialog, "market");
  await expect(block).toContainText("Night market · 3");
  const top = async (l: Locator) => (await l.boundingBox())?.y ?? NaN;
  const day1 = await top(dialog.getByRole("heading", { name: "Day 1 Fri 4 Dec" }));
  const day2 = await top(dialog.getByRole("heading", { name: "Day 2 Sat 5 Dec" }));
  const breakfast = await top(logBox(dialog, "Breakfast place"));
  const market = await top(block);
  expect(day1).toBeLessThan(market);
  expect(market).toBeLessThan(day2);
  expect(day2).toBeLessThan(breakfast);
});

// Revision 2: the demo uses the same dialog; its group block works there unchanged.
test("opens the demo's group block and ticks its stops", async ({ page }) => {
  await cityFromStart(page);
  await page.goto("/?demo");
  await expect(page.getByRole("heading", { name: "Japan & Hawaii" })).toBeVisible();
  await expect(shareButton(page)).toBeVisible();
  const dialog = await openShare(page);
  const block = groupBlock(dialog, "todaiji");
  await expect(block).toContainText("Tōdai-ji · 2");
  await openStops(block).click();
  await expect(logBox(dialog, "Tōdai-ji Nandaimon")).toBeVisible();
  await logBox(dialog, "Tōdai-ji Nandaimon").click();
  await expect(groupBox(dialog, "Tōdai-ji")).toBeChecked({ indeterminate: true });
  await groupBox(dialog, "Tōdai-ji").click();
  await expect(logBox(dialog, "Tōdai-ji Great Buddha Hall")).toBeChecked();
  await expect(groupBox(dialog, "Tōdai-ji")).toBeChecked();
});
