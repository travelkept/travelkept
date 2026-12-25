import { expect, test, type Page } from "@playwright/test";
import { openAddPlace, panel } from "./add-place-helpers";
import { storeTrip } from "./card-helpers";
import { startChoosingAt } from "./delete-helpers";
import { beijingTrip, dec5, dec6, fromGroupMenu, groupCard, groupNote, openGroupTrip, palaceGroup, pinAt, ptA, showStops, titles, undoIn, type GroupTrip, type SavedGroup } from "./group-helpers";
import { centre, makeCurrent, mapArea, pin, pinCard, settledCentre } from "./map-helpers";
import { checkbox } from "./merge-helpers";
import { startPicking } from "./pick-helpers";
import { ptB, ptC, ptD, stopPoints, groupMarker, tag, outlineName, palaceMarker, palaceCard, expectNotOpened, extraLog, style } from "./group-map-shared";

// Groups on the map (spec/features/map.md, "Groups on the map"; "Lines between places"; "Map and
// timeline together"; "Map provider", the plain drawing; spec/features/timeline.md, "Opening a
// group", "A stop's marker while a group is open"). The trip is group-helpers.ts's beijingTrip: the
// palace group "Forbidden City" runs from a to d, six stops at four unnamed points close together
// north of Tiananmen, so when the trip opens, at either size, it shows as one marker.
//
// What the screens are expected to offer, so the implementation follows them:
// - a group shown as one is a button on the map named "<name>, <N> stops" (N counted as its card
//   counts its stops): a rounded square, its cover as a background image or an img inside, its
//   border in its first stop's day's color, aria-current="location" while one of the stops it stands
//   for is current. Its tag, "<name> · <N>", is text on the map under it;
// - zoomed in, its outline is drawn under the route and markers, and its name is text on the map
//   (an element, not lettering in the map's drawing, which the plain base map has no fonts for),
//   exactly the group's name, along the outline's top.
test.use({ timezoneId: "Asia/Shanghai" });
const day2 = "rgb(234, 88, 12)";
const anyGroupMarker = (page: Page, name: string) => mapArea(page).getByRole("button", { name: new RegExp(`^${name}, \\d+ stops$`) });

// "A place with any log that is not a stop of the group ... keeps its own marker when the group
// shows as one, and its visit count counts all its logs, as before. The group's marker stands only
// for places whose logs are all its stops ... A stop at a place that keeps its own marker is shown
// by that marker: it carries the halo when that stop is current".
test("a place also visited outside the group keeps its own pin and full count, and its halo when its stop is current", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup], { logs: [extraLog("again", dec6, "10:00", "pt-a")] }));
  await expect(palaceMarker(page)).toBeVisible();
  await expect(pinAt(page, ptA)).toHaveAccessibleName(/, 2 visits$/);
  for (const p of [ptB, ptC, ptD]) await expect(pinAt(page, p)).toHaveCount(0);

  await showStops(palaceCard(page)).click();
  await makeCurrent(page, "a");
  await expect(pinAt(page, ptA)).toHaveAttribute("aria-current", "location");
  await expect(palaceMarker(page)).not.toHaveAttribute("aria-current", "location");
  await expect(mapArea(page).locator('[aria-current="location"]')).toHaveCount(1);
});

// "While a stop's edit form is open or logs are being chosen, selecting the marker does nothing".
test("selecting the group's marker does nothing while logs are being chosen", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await startChoosingAt(page, "gate");
  // Starting to choose fits the places clear of the choosing bar (map.md, "Map and timeline
  // together"); the marker is measured once that has settled.
  const before = await settledCentre(palaceMarker(page));
  const wasCurrent = await palaceCard(page).getAttribute("aria-current");
  await palaceMarker(page).click();
  await page.waitForTimeout(800);
  await expect(checkbox(page, "gate")).toBeChecked();
  await expectNotOpened(page, wasCurrent);
  await expect(palaceMarker(page)).toBeVisible();
  const after = await centre(palaceMarker(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});

test("a group shows as one again once picking is cancelled", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  await openAddPlace(page);
  await startPicking(page);
  await expect(palaceMarker(page)).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(palaceMarker(page)).toBeVisible();
  for (const p of stopPoints) await expect(pinAt(page, p)).toHaveCount(0);
});

// "ringed in its first stop's day's color".
test("a group starting on the second day is ringed in that day's color", async ({ page }) => {
  const altar = { id: "altar", lat: 39.884, lng: 116.4066, name: "Circular Mound", source: "search" };
  const south: SavedGroup = { id: "grp-south", name: "Temple grounds", logs: ["heaven", "mound"] };
  await openGroupTrip(page, beijingTrip([south], { places: [altar], logs: [extraLog("mound", dec6, "10:00", "altar")] }));
  await expect(groupMarker(page, "Temple grounds", 2)).toBeVisible();
  expect(await style(groupMarker(page, "Temple grounds", 2), "border-top-color")).toBe(day2);
});

// "outlines and their names; outlines lie under the route and every marker": a name is under the
// markers too, also a group's marker made after the name was.
test("an outline's name lies under a group's marker made after it", async ({ page }) => {
  const evening: SavedGroup = { id: "grp-evening", name: "Evening walk", logs: ["jingshan", "dusk"] };
  await openGroupTrip(page, beijingTrip([palaceGroup, evening], { logs: [extraLog("lunch", dec5, "14:00", "jingshan"), extraLog("dusk", dec5, "17:00", "heaven")] }));
  await expect(palaceMarker(page)).toBeVisible();
  await fromGroupMenu(palaceCard(page), "Ungroup");
  await expect(palaceMarker(page)).toHaveCount(0);
  await undoIn(groupNote(page, "Ungrouped Forbidden City")).click();
  await expect(palaceMarker(page)).toBeVisible();
  // Later in the page is drawn over, among markers without a z-index of their own.
  const nameFirst = () => mapArea(page).evaluate((map) => {
    const name = map.querySelector(".outline-name"), marker = map.querySelector(".group-pin")?.closest(".marker");
    return name && marker ? Boolean(name.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING) : undefined;
  });
  await expect.poll(nameFirst).toBe(true);
});

// ---- Stops without places or photos

// "a group none of whose stops has a place has no marker and no outline".
test("a group none of whose stops has a place draws nothing on the map", async ({ page }) => {
  const gift: SavedGroup = { id: "grp-gift", name: "Gift stop", logs: ["tea", "shop"] };
  await openGroupTrip(page, beijingTrip([gift]));
  await expect(groupCard(page, "Gift stop")).toBeVisible();
  await expect(pinAt(page, ptC)).toBeVisible();
  await expect(anyGroupMarker(page, "Gift stop")).toHaveCount(0);
  await expect(mapArea(page).getByText(/Gift stop/)).toHaveCount(0);
});

// "a group with no such place has no marker of its own, and shows its outline when zoomed in".
test("a group all of whose places are visited outside it has no marker, only its outline", async ({ page }) => {
  const evening: SavedGroup = { id: "grp-evening", name: "Evening walk", logs: ["jingshan", "dusk"] };
  await openGroupTrip(page, beijingTrip([evening], { logs: [extraLog("lunch", dec5, "14:00", "jingshan"), extraLog("dusk", dec5, "17:00", "heaven")] }));
  await expect(groupCard(page, "Evening walk")).toBeVisible();
  await expect(pin(page, "Jingshan Park, 2 visits")).toBeVisible();
  await expect(pin(page, "Temple of Heaven, 2 visits")).toBeVisible();
  await expect(anyGroupMarker(page, "Evening walk")).toHaveCount(0);
  await expect(outlineName(page, "Evening walk")).toBeVisible();
});

// "Groups with the same name, as removing a middle stop leaves, are separate groups on the map too."
test("two groups with the same name show as two markers", async ({ page }) => {
  const first: SavedGroup = { id: "grp-1", name: "Forbidden City", logs: ["a", "hall"] };
  const second: SavedGroup = { id: "grp-2", name: "Forbidden City", logs: ["c", "d"] };
  await openGroupTrip(page, beijingTrip([first, second]));
  await expect(groupMarker(page, "Forbidden City", 2)).toBeVisible();
  await expect(groupMarker(page, "Forbidden City", 4)).toBeVisible();
  await expect(tag(page, "Forbidden City", 2)).toBeVisible();
  await expect(tag(page, "Forbidden City", 4)).toBeVisible();
  const [one, two] = [await centre(groupMarker(page, "Forbidden City", 2)), await centre(groupMarker(page, "Forbidden City", 4))];
  expect(one.y, "the first group, further south, is lower on the map").toBeGreaterThan(two.y);
});

// ---- The pin card

// "A pin card open on a place whose marker becomes part of a group's marker goes, as when its place
// has no marker any more." Undoing Ungroup brings the group back with the map where it is.
test("a pin card goes when its place becomes part of a group's marker", async ({ page }) => {
  // Every stop at the palace's two ends, far enough apart for two pins, close enough for one marker.
  const trip = beijingTrip([palaceGroup]);
  const twoEnds: GroupTrip = { ...trip, logs: trip.logs.map((l) => (l.id === "hall" ? { ...l, placeId: "pt-a" } : l.id === "c" ? { ...l, placeId: "pt-d" } : l)) };
  await openGroupTrip(page, twoEnds);
  const before = await settledCentre(palaceMarker(page));

  await fromGroupMenu(palaceCard(page), "Ungroup");
  const note = groupNote(page, "Ungrouped Forbidden City");
  await expect(note).toBeVisible();
  await expect(palaceMarker(page)).toHaveCount(0);
  await pinAt(page, ptD).click();
  const card = pinCard(page, titles.d);
  await expect(card).toBeVisible();

  await undoIn(note).click();
  await expect(palaceMarker(page)).toBeVisible();
  await expect(card).toHaveCount(0);
  // It went because its place is in the marker, not because the map moved.
  const after = await settledCentre(palaceMarker(page));
  expect(Math.hypot(after.x - before.x, after.y - before.y), "the map did not move").toBeLessThan(2);
});

// ---- The plain drawing

// "The plain drawing shown without WebGL ("Map provider") draws every place, as before, and no group."
test.describe("in a browser that cannot draw the map", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")?.value as (this: HTMLCanvasElement, id: string, ...rest: unknown[]) => RenderingContext | null;
      Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
        value(this: HTMLCanvasElement, id: string, ...rest: unknown[]) {
          return /webgl/i.test(id) ? null : original.call(this, id, ...rest);
        },
      });
    });
  });

  test("the plain drawing shows every stop's place and no group", async ({ page }) => {
    const trip = beijingTrip([palaceGroup]);
    await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
    await expect(page.getByText(/can.t draw the map/i)).toBeVisible();
    for (const p of stopPoints) await expect(pinAt(page, p)).toBeVisible();
    await expect(anyGroupMarker(page, "Forbidden City")).toHaveCount(0);
    await expect(mapArea(page).getByText(/Forbidden City/)).toHaveCount(0);
  });
});
