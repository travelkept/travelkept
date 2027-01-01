import { expect, test } from "@playwright/test";
import { beijingTrip, dec5, groupCard, openGroupTrip, palaceGroup, showStops, type GroupPlace, type SavedGroup } from "./group-helpers";
import { extraLog, groupMarker, palaceMarker } from "./group-map-shared";
import { centre, makeCurrent, pin, topmostAt, untilStill, zoomOutUntil } from "./map-helpers";
import { shot } from "./merge-helpers";

// The current log in front of every other marker (spec/features/map.md, "Groups on the map": "The
// current log's pin is the one exception: it is drawn in front of every other marker, group markers
// and their tags included"; "The current log": a group's marker standing for the current log "is
// drawn in front of every other marker as the current log's pin would be"; "Map and timeline
// together": the current log's marker is "drawn in front of every other marker"). The user's
// report, January 2027: on a Beijing–Shanghai trip at country zoom, the current log 天壇公園 chosen
// from its card lay under 故宫博物院's marker and could not be found.
//
// The trip is group-helpers.ts's beijingTrip: the palace group "Forbidden City", six stops north of
// Tiananmen, shows as one marker; Tiananmen ("gate") is a plain log just south of it.
test.use({ timezoneId: "Asia/Shanghai" });

test("the current log's pin is drawn in front of a group's marker lying over it", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup]));
  const marker = palaceMarker(page);
  const gate = pin(page, "Tiananmen");
  await expect(marker).toBeVisible();
  // The trip opens on Tiananmen's log: another, well away from the palace, made current first, so
  // Tiananmen's pin is a plain one while the map zooms out.
  await makeCurrent(page, "heaven");
  await expect(pin(page, "Temple of Heaven")).toHaveAttribute("aria-current", "location");
  await expect(gate).not.toHaveAttribute("aria-current", "location");
  await untilStill(page);

  // Zoomed out until the group's marker covers the middle of Tiananmen's pin, as at country zoom.
  await zoomOutUntil(page, async () => (await marker.isVisible()) && (await topmostAt(marker, await centre(gate))));
  await shot(page, "current-pin-front-before.png");

  await makeCurrent(page, "gate");
  await expect(gate).toHaveAttribute("aria-current", "location");
  await untilStill(page);
  // Still lying under the marker's square: the pan keeps the zoom, so the two stay together.
  const [at, box] = [await centre(gate), await marker.boundingBox()];
  expect(box && box.x <= at.x && at.x <= box.x + box.width && box.y <= at.y && at.y <= box.y + box.height, "Tiananmen lies under the group's marker").toBe(true);

  expect(await topmostAt(gate, at), "Tiananmen's pin is drawn in front of the group's marker").toBe(true);
  await shot(page, "current-pin-front.png");
});

// A second group, "Palace east", whose two stops lie just beside the palace's middle, so that
// zoomed out its marker and the palace's overlap. Its stops are the day's last two logs.
const eastA: GroupPlace = { id: "east-a", lat: 39.9158, lng: 116.3975, source: "inferred" };
const eastB: GroupPlace = { id: "east-b", lat: 39.9168, lng: 116.3975, source: "inferred" };
const eastGroup: SavedGroup = { id: "grp-east", name: "Palace east", logs: ["east-1", "east-2"] };

test("a group's marker standing for the current log is drawn in front of another group's marker over it", async ({ page }) => {
  await openGroupTrip(page, beijingTrip([palaceGroup, eastGroup], {
    places: [eastA, eastB],
    logs: [extraLog("east-1", dec5, "16:00", "east-a"), extraLog("east-2", dec5, "16:30", "east-b")],
  }));
  const palace = palaceMarker(page);
  const east = groupMarker(page, "Palace east", 2);
  await expect(palace).toBeVisible();
  await expect(east).toBeVisible();

  // A stop of "Palace east" made current from its card, the group's card expanded to show it.
  await showStops(groupCard(page, "Palace east")).click();
  await makeCurrent(page, "east-1");
  await expect(east).toHaveAttribute("aria-current", "location");
  await expect(palace).not.toHaveAttribute("aria-current", "location");
  await untilStill(page);

  // The palace's marker lies over the middle of the current one.
  const [at, box] = [await centre(east), await palace.boundingBox()];
  expect(box && box.x <= at.x && at.x <= box.x + box.width && box.y <= at.y && at.y <= box.y + box.height, "the palace's marker lies on the current marker's middle").toBe(true);
  expect(await topmostAt(east, at), "the current group's marker is drawn in front").toBe(true);
  await shot(page, "current-group-front.png");
});
