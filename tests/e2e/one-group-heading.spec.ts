import { expect, test } from "@playwright/test";
import { beijingTrip, dayHeading, openGroupTrip } from "./group-helpers";

// The day headings and the expanded group's name by them (spec/features/timeline.md, "Days":
// a heading shows the day number and the date and nothing else; "Layout", the phone's divider;
// "A group in the timeline": "Expanding", "The expanded group's name"). The trip is
// group-helpers.ts's beijingTrip: Day 1, Sat 5 Dec, gate (Tiananmen, 10:30), then the palace group
// "Forbidden City" over a, hall, c, tea, shop and d (11:18–13:27), then jingshan (15:00); Day 2, Sun
// 6 Dec, heaven (Temple of Heaven). The read-only view's part is in both-group-demo.spec.ts.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- Days

// "A day heading shows the day number and the date, 'Day 5 Wed 16 Dec', on a phone and on a
// desktop, and nothing else": not the day's first place, nor a summary of its places.
test("a day heading shows only its number and date, with no place", async ({ page }) => {
  await openGroupTrip(page, beijingTrip());
  await expect(dayHeading(page, 1)).toHaveText(/^\s*Day 1\s*Sat 5 Dec\s*$/);
  await expect(dayHeading(page, 2)).toHaveText(/^\s*Day 2\s*Sun 6 Dec\s*$/);
  await expect(dayHeading(page, 1)).not.toContainText("Tiananmen");
  await expect(dayHeading(page, 2)).not.toContainText("Temple of Heaven");
});
