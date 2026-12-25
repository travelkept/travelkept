import { expect, test } from "@playwright/test";
import { anyViewer, beijingTrip, largePhoto, openGroupTrip, palaceGroup } from "./group-helpers";
import { open } from "./group-open-shared";

// Opening a group and its photos (spec/features/timeline.md, "A group in the timeline": "What a tap
// does" (a tap anywhere but the chevron opens the group), "Opening a group" (as a log opens: on a
// phone the usual sheet, on a desktop its card; titled "<name> · 11:18–13:27"; every photo of its
// stops in order, the large one captioned with its stop; no edit control; its first stop current
// unless one already is; the map frames its stops' places; a layer for back on a phone), "The
// photo viewer" (from the large photo, across every photo, captioned with the stop; the open
// group's photo follows it, the current log does not; closing returns to the open group on the
// last photo, focus on it), "A stop's marker while a group is open" (expands the group and goes to
// that stop; a phone's sheet shows the stop)). The trip is group-helpers.ts's beijingTrip with its
// palace group: six stops, nine photos, the tea break without photos. The plain map drawing of the
// e2e mode draws every place and no group (map.md, "Map provider"), so each stop's place has its
// own pin.
test.use({ timezoneId: "Asia/Shanghai" });

// "Layout": back closes the photo viewer first.
test("back closes the group's viewer, leaving the group open", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const where = await open(page);
  await largePhoto(where).click();
  await expect(anyViewer(page)).toBeVisible();
  await page.goBack();
  await expect(anyViewer(page)).toHaveCount(0);
  await expect(where).toBeVisible();
});
