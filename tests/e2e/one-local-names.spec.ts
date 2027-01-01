import { expect, test } from "@playwright/test";
import { fixturePaths, importFiles, savedTrip } from "./import-helpers";
import { pin } from "./map-helpers";
import { poiAsks, poiFromStart } from "./poi-helpers";
import { openTrip, savedPlace, kyotoStationNamed, ximen, before, askedAbout } from "./local-names-shared";

// Place names in the local language (the user's decision, December 2026, after trips to Beijing
// and Kyoto):
// - spec/features/map.md, "By name" and "Points of interest need no key": names are each place's
//   own, as on the signs there (故宫博物院 in Beijing, 京都駅 and 清水寺 in Kyoto), whatever the
//   device's language, and the service is always asked for them;
// - spec/features/photo-import.md, "Placing photos": "A name already on a place is never changed
//   by this, and candidates kept on an unnamed place by a lookup made before names were the place's
//   own (in English, say) stay as they are until the place is named"; "A place the import reuses is
//   never renamed".
// The device is set to English throughout, so a lookup made in the device's language would be told
// apart. The fake points of interest are reached as tests/e2e/poi-helpers.ts says; it answers what
// it is told, so what is checked of the lookup is that it asked for the places' own names. Which
// names Photon and Overpass give for that is in src/providers/photon-poi.test.ts and
// points-of-interest.test.ts.
test.use({ timezoneId: "Asia/Shanghai", locale: "en-US" });

test("an import that reuses a place named in English leaves its name as it was", async ({ page }) => {
  await poiFromStart(page, { otherwise: [{ name: "西門站", tag: "railway=station", distanceMeters: 5, providerId: "osm:N1001" }] });
  await openTrip(page, before);

  // A photo taken at Ximen Station: its visit points at the place already there.
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();

  await expect.poll(async () => (await savedTrip(page)).tripJson.photos.length).toBe(4);
  const trip = (await savedTrip(page)).tripJson;
  const imported = trip.photos.find((p) => !before.photos.some((b) => b.id === p.id));
  const log = trip.logs.find((l) => l.id === imported?.logId);
  expect(log?.placeId).toBe("ximen");
  expect(await savedPlace(page, "ximen")).toEqual(ximen);
  expect(await savedPlace(page, "station")).toEqual(kyotoStationNamed);
  expect(trip.places).toHaveLength(3);
  await expect(pin(page, "Ximen Station")).toBeVisible();
  await expect(pin(page, "西門站")).toHaveCount(0);
  // A reused place whose nearest point of interest is not known is asked about only to keep places a
  // short walk apart (photo-import.md, "Places a short walk apart"), and takes nothing from the answer:
  // its name stays as it was, checked above.
  expect(askedAbout(await poiAsks(page), [ximen])).toBe(true);
});
