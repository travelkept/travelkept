import { expect, test, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import {
  cancelButton, choice, chooser, pickBar, pickPoint, editButton, editTrip, formPlace, formTodoBox, okButton, onPhone, openEdit, openEditTrip, placeButton, renameButton, renameHint, renameInput, save,
  saveButton, saved, shot, surface, type EditLog, type EditTrip,
} from "./edit-helpers";
import { bareMapPoint, goOffline, mapArea } from "./map-helpers";
import { tapAt } from "./pick-helpers";
import { brokenFailure, busyFailure, carried, poiAsks, setPoi, type Candidate } from "./poi-helpers";

// Help with the name: spec/features/timeline.md, "Editing a log", "Help with the name" (while
// Rename's input is open, a row under its hint offers "Nearby places" and "Open in maps" for the
// place as the form has it; "Nearby places" asks only when tapped, as the to-do list asks about one
// place; "Looking up nearby places" while it asks, the button waiting; the nearest five, nearest
// first, a tie by name, worded as the to-do list's candidates, or "No nearby place found"; a
// candidate tapped puts its name in the input, which stays open, and OK, Enter or Save applies it;
// saved as chosen it also gives the place the candidate's provider identifier, a name changed after
// choosing leaves it; the lines for a busy service, one that didn't answer, any other failure (with
// the whole error a click away) and no network; what it finds is only shown, and closing the input,
// Move, Cancel or Save drops it, a lookup on its way never showing later; "Open in maps" as the
// to-do list's row; the "To do" box has neither). Also spec/features/map.md, "Editing a place",
// "A service that does not answer", "A busy service"; spec/features/photo-import.md, "Dealing with
// the to-do list", "Name places" (the link's rules, tested for every point in
// both-open-in-maps.spec.ts).
//
// What the screen is expected to offer, under Rename's hint "Renames it in every log there (N
// logs)": a button "Nearby places" and a link "Open in maps"; under them one line: "Looking up nearby
// places", the candidates as buttons named "<name> · <Kind> · <distance> m", "No nearby place found",
// or the sentence for a lookup that could not be made, with "View details" for a failure that is
// an error (src/ui/ErrorNotice.tsx's control). The fake points of interest are reached as
// tests/e2e/poi-helpers.ts says: an answer slower than its 3 seconds is one that didn't answer.
// The device is set to English, so names asked for in the device's language would be told apart.
test.use({ timezoneId: "Asia/Taipei", locale: "en-US" });

// ---- What the screen offers

const nearbyButton = (where: Locator) => where.getByRole("button", { name: "Nearby places", exact: true });
const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+\s?m$/ });
const candidate = (where: Locator, label: string) => where.getByRole("button", { name: label, exact: true });
const looking = "Looking up nearby places";
const noneFound = "No nearby place found";
const busyLine = "Couldn't look up nearby places: the map service is busy.";
const noAnswerLine = "Couldn't look up nearby places: the map service didn't answer.";
const failedLine = "Couldn't look up nearby places: something went wrong with the map service.";
const offlineLine = "No network, so nearby places can't be looked up.";
const viewDetails = (where: Locator) => where.getByRole("button", { name: "View details", exact: true });

// The links, as both-open-in-maps.spec.ts gives them: Google Maps outside mainland China, Amap's
// marker page inside it, the point to six decimals, in a new tab.
const pair = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
const googleHref = (p: { lat: number; lng: number }) => `https://www.google.com/maps/search/?api=1&query=${pair(p)}`;
const amapHref = (p: { lat: number; lng: number }) =>
  `https://uri.amap.com/marker?position=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&coordinate=wgs84&callnative=1&src=TravelKept`;
async function expectWebLink(link: Locator, href: string): Promise<void> {
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /(^|\s)noopener(\s|$)/);
}

/** Whether `below` starts under the bottom of `above`. */
async function expectUnder(below: Locator, above: Locator, what: string): Promise<void> {
  const [a, b] = [await above.boundingBox(), await below.boundingBox()];
  if (!a || !b) throw new Error(`${what}: not on screen`);
  expect(b.y, what).toBeGreaterThanOrEqual(a.y + a.height - 1);
}

// ---- The Taipei trip (edit-helpers.ts's editTrip): Temple, at 25.0333, 121.5, has two logs,
// "morning" and "note"; Garden, 3.7 km north, has two, "lunch" and "filetime".

const [temple, garden] = editTrip.places as [EditTrip["places"][number], EditTrip["places"][number]];

const found = (name: string, tag: string, distanceMeters: number, providerId: string): Candidate => ({ name, tag, distanceMeters, providerId });
const longshan = found("Longshan Temple", "amenity=place_of_worship", 0, "osm:W9001");
const herbLane = found("Herb Lane", "shop=herbalist", 18, "osm:N9002");
const bopiliao = found("Bopiliao", "tourism=attraction", 24, "osm:W9003");
const ancientStreet = found("Ancient Street", "historic=district", 24, "osm:R9004");
const station = found("Longshan Temple Station", "railway=station", 40, "osm:N9005");
const market = found("Night Market", "amenity=marketplace", 60, "osm:W9006");
const cafe = found("Corner Café", "amenity=cafe", 70, "osm:N9007");
/** Seven things near the temple, given out of order; two at 24 m. */
const aroundTemple = [cafe, bopiliao, station, longshan, market, ancientStreet, herbLane];
/** The nearest five, nearest first, Ancient Street before Bopiliao by name, as their buttons read. */
const nearestFive = [
  "Longshan Temple · Place of worship · 0 m",
  "Herb Lane · Herbalist · 18 m",
  "Ancient Street · District · 24 m",
  "Bopiliao · Attraction · 24 m",
  "Longshan Temple Station · Station · 40 m",
];
const longshanLabel = "Longshan Temple · Place of worship · 0 m";

/** Opens the morning's form at the temple and Rename's input. */
async function openRename(page: Page, trip: EditTrip = editTrip): Promise<Locator> {
  await openEditTrip(page, trip);
  const form = await openEdit(page, "morning", "Temple");
  await renameButton(form).click();
  await expect(renameInput(form)).toBeVisible();
  return form;
}

/** Taps Nearby places and waits for the candidates the fake was told to find. */
async function lookNearby(page: Page, form: Locator, candidates: Candidate[] = aroundTemple): Promise<void> {
  await setPoi(page, { otherwise: candidates });
  await nearbyButton(form).click();
  await expect(candidateButtons(form).first()).toBeVisible();
}

const savedPlace = async (page: Page, id: string) => (await saved(page)).places.find((p) => p.id === id) as (EditTrip["places"][number] & { providerId?: string }) | undefined;

/**
 * Opens the log's form again after a Save or Cancel: on a phone its sheet is still open, named
 * `title`; on a desktop it is the card.
 */
async function editAgain(page: Page, logId: string, title: string): Promise<Locator> {
  const where = surface(page, logId, title);
  if (onPhone() && (await where.isVisible())) {
    await editButton(where).click();
    await expect(saveButton(where)).toBeVisible();
    return where;
  }
  return openEdit(page, logId, title);
}

// ---- Shown with Rename's input

test("Rename's open input offers 'Nearby places' and 'Open in maps' under its hint, asking nothing until tapped", async ({ page }) => {
  const form = await openRename(page);
  const hint = form.getByText(renameHint(2));
  await expect(hint).toBeVisible();
  await expect(nearbyButton(form)).toBeEnabled();
  await expectWebLink(openInMaps(form), googleHref(temple));
  await expectUnder(nearbyButton(form), hint, "Nearby places is under the hint");
  await expectUnder(openInMaps(form), hint, "Open in maps is under the hint");
  await expect(candidateButtons(form)).toHaveCount(0);
  await shot(page, "rename-helpers.png");

  // "only when tapped".
  await page.waitForTimeout(500);
  expect(await poiAsks(page)).toEqual([]);
});

test("the helpers are not shown until Rename is tapped, and go when its input closes", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await expect(nearbyButton(form)).toHaveCount(0);
  await expect(openInMaps(form)).toHaveCount(0);
  await renameButton(form).click();
  await expect(nearbyButton(form)).toBeVisible();
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);
  await expect(nearbyButton(form)).toHaveCount(0);
  await expect(openInMaps(form)).toHaveCount(0);
});

// ---- Nearby places

test("'Nearby places' says it is looking and waits, then shows the nearest five, nearest first, a tie by name", async ({ page }) => {
  const form = await openRename(page);
  await setPoi(page, { otherwise: aroundTemple, afterMs: 1500 });
  await nearbyButton(form).click();

  await expect(form.getByText(looking)).toBeVisible();
  await expect(nearbyButton(form)).toBeDisabled();
  await expect(nearbyButton(form)).toHaveText("Nearby places");

  await expect(candidateButtons(form)).toHaveText(nearestFive);
  await expect(form.getByText(looking)).toHaveCount(0);
  await expect(nearbyButton(form)).toBeEnabled();
  await expect(renameInput(form)).toHaveValue("Temple");
  // One ask, about the temple's point.
  const asks = await poiAsks(page);
  expect(asks).toHaveLength(1);
  expect(carried(asks[0], [temple])).toBe(true);
  // Asked as the to-do list asks, with its longer wait, not the import's 8 seconds in all.
  expect(asks[0]?.options.waiting).toBeUndefined();
  // For each thing's own name, as the to-do list asks, though the device is set to English
  // (map.md, "Points of interest need no key").
  expect(asks[0]?.options.names).toBe("local");
  await shot(page, "rename-nearby.png");

  // "Tapping 'Nearby places' again asks again."
  await setPoi(page, { otherwise: [herbLane] });
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(["Herb Lane · Herbalist · 18 m"]);
  expect(await poiAsks(page)).toHaveLength(2);
});

test("says no nearby place was found when the service finds nothing", async ({ page }) => {
  const form = await openRename(page);
  await setPoi(page, { otherwise: [] });
  await nearbyButton(form).click();
  await expect(form.getByText(noneFound, { exact: true })).toBeVisible();
  await expect(candidateButtons(form)).toHaveCount(0);
  await expect(nearbyButton(form)).toBeEnabled();
});

// ---- Choosing a candidate

test("a candidate tapped puts its name in the input, which stays open; Enter and Save rename the place in every log there with the candidate's identifier", async ({ page }) => {
  const form = await openRename(page);
  await renameInput(form).fill("Something typed");
  await lookNearby(page, form);
  await candidate(form, longshanLabel).click();

  await expect(renameInput(form)).toBeVisible();
  await expect(renameInput(form)).toHaveValue("Longshan Temple");
  await renameInput(form).press("Enter");
  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Longshan Temple");
  await save(form);

  await expect(page.locator('[data-log-id="morning"]')).toContainText("Longshan Temple");
  await expect(page.locator('[data-log-id="note"]')).toContainText("Longshan Temple");
  await expect.poll(async () => (await savedPlace(page, "temple"))?.name).toBe("Longshan Temple");
  expect((await savedPlace(page, "temple"))?.providerId).toBe("osm:W9001");
  // Nothing found was saved on the place.
  expect(await savedPlace(page, "temple")).not.toHaveProperty("candidates");
});

test("a candidate tapped and saved with Save, the input still open, renames the place; the results are gone when the form opens again", async ({ page }) => {
  const form = await openRename(page);
  await lookNearby(page, form);
  await candidate(form, longshanLabel).click();
  await expect(renameInput(form)).toHaveValue("Longshan Temple");
  await save(form);

  await expect(page.locator('[data-log-id="morning"]')).toContainText("Longshan Temple");
  await expect(page.locator('[data-log-id="note"]')).toContainText("Longshan Temple");
  await expect.poll(async () => (await savedPlace(page, "temple"))?.name).toBe("Longshan Temple");
  expect((await savedPlace(page, "temple"))?.providerId).toBe("osm:W9001");

  const again = await editAgain(page, "morning", "Longshan Temple");
  await renameButton(again).click();
  await expect(nearbyButton(again)).toBeVisible();
  await expect(candidateButtons(again)).toHaveCount(0);
});

test("a name changed after choosing a candidate is the user's: the place keeps its own identifier", async ({ page }) => {
  const known: EditTrip = { ...editTrip, places: editTrip.places.map((p) => (p.id === "temple" ? { ...p, providerId: "osm:N500" } : p)) };
  const form = await openRename(page, known);
  await lookNearby(page, form);
  await candidate(form, longshanLabel).click();
  await expect(renameInput(form)).toHaveValue("Longshan Temple");
  await renameInput(form).fill("Longshan Temple, Wanhua");
  await okButton(form).click();
  await save(form);

  await expect.poll(async () => (await savedPlace(page, "temple"))?.name).toBe("Longshan Temple, Wanhua");
  expect((await savedPlace(page, "temple"))?.providerId).toBe("osm:N500");
});

test("Cancel after choosing a candidate leaves the place's name as it was", async ({ page }) => {
  const form = await openRename(page);
  await lookNearby(page, form);
  await candidate(form, longshanLabel).click();
  await expect(renameInput(form)).toHaveValue("Longshan Temple");
  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);

  await expect(page.locator('[data-log-id="morning"]')).toContainText("Temple");
  await expect(page.locator('[data-log-id="morning"]')).not.toContainText("Longshan");
  await page.waitForTimeout(300);
  expect(await savedPlace(page, "temple")).toEqual(temple);

  const again = await editAgain(page, "morning", "Temple");
  await renameButton(again).click();
  await expect(renameInput(again)).toHaveValue("Temple");
  await expect(candidateButtons(again)).toHaveCount(0);
});

// ---- A lookup that cannot be made (map.md, "A busy service", "A service that does not answer")

test("a busy service says so, with no details, and a tap later finds the candidates", async ({ page }) => {
  const form = await openRename(page);
  await setPoi(page, { fail: busyFailure });
  await nearbyButton(form).click();
  await expect(form.getByText(busyLine, { exact: true })).toBeVisible();
  await expect(viewDetails(form)).toHaveCount(0);
  await expect(candidateButtons(form)).toHaveCount(0);
  const asks = await poiAsks(page);
  expect(carried(asks.at(-1), [temple])).toBe(true);

  await setPoi(page, { otherwise: aroundTemple });
  await expect(nearbyButton(form)).toBeEnabled();
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(nearestFive);
  await expect(form.getByText(busyLine, { exact: true })).toHaveCount(0);
});

test("a service that does not answer is given up on and said so, with no details", async ({ page }) => {
  const form = await openRename(page);
  // Slower than the fake's 3 seconds.
  await setPoi(page, { otherwise: aroundTemple, afterMs: 4500 });
  await nearbyButton(form).click();
  await expect(form.getByText(looking)).toBeVisible();
  await expect(form.getByText(noAnswerLine, { exact: true })).toBeVisible({ timeout: 8000 });
  await expect(viewDetails(form)).toHaveCount(0);
  await expect(candidateButtons(form)).toHaveCount(0);
  expect(carried((await poiAsks(page)).at(-1), [temple])).toBe(true);

  // The late answer never shows.
  await page.waitForTimeout(2000);
  await expect(candidateButtons(form)).toHaveCount(0);

  await setPoi(page, { otherwise: aroundTemple });
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(nearestFive);
});

test("any other failure says something went wrong, with the whole error a click away, and a tap later finds the candidates", async ({ page }) => {
  const form = await openRename(page);
  await setPoi(page, { fail: brokenFailure });
  await nearbyButton(form).click();
  await expect(form.getByText(failedLine, { exact: true })).toBeVisible();
  await viewDetails(form).click();
  await expect(form).toContainText("Overpass answered 500");
  expect(carried((await poiAsks(page)).at(-1), [temple])).toBe(true);

  await setPoi(page, { otherwise: aroundTemple });
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(nearestFive);
  await expect(form.getByText(failedLine, { exact: true })).toHaveCount(0);
});

test("offline, 'Nearby places' asks nothing and says there is no network", async ({ page, context }) => {
  const form = await openRename(page);
  await setPoi(page, { otherwise: aroundTemple });
  const before = (await poiAsks(page)).length;
  await goOffline(page, context);
  await nearbyButton(form).click();
  await expect(form.getByText(offlineLine, { exact: true })).toBeVisible();
  await expect(candidateButtons(form)).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await poiAsks(page)).toHaveLength(before);
  await context.setOffline(false);
});

// ---- What it finds is only shown

test("Escape while it looks closes the input, and the answer never shows when Rename opens again", async ({ page }) => {
  const form = await openRename(page);
  await setPoi(page, { otherwise: aroundTemple, afterMs: 1000 });
  await nearbyButton(form).click();
  await expect(form.getByText(looking)).toBeVisible();
  await renameInput(form).press("Escape");
  await expect(renameInput(form)).toHaveCount(0);
  await expect(saveButton(form)).toBeVisible();

  // Well after the fake would have answered.
  await page.waitForTimeout(2000);
  await renameButton(form).click();
  await expect(nearbyButton(form)).toBeEnabled();
  await expect(form.getByText(looking)).toHaveCount(0);
  await expect(candidateButtons(form)).toHaveCount(0);
  await expect(form.getByText(noneFound, { exact: true })).toHaveCount(0);
});

test("the candidates go when the input is closed with OK and opened again", async ({ page }) => {
  const form = await openRename(page);
  await lookNearby(page, form);
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);
  await renameButton(form).click();
  await expect(nearbyButton(form)).toBeVisible();
  await expect(candidateButtons(form)).toHaveCount(0);
});

test("the candidates go when Move takes the log to another place, and the next ask is about that place's point", async ({ page }) => {
  const form = await openRename(page);
  await lookNearby(page, form);
  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
  await choice(page, "Garden").click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Garden");
  await expect(candidateButtons(form)).toHaveCount(0);

  if ((await renameInput(form).count()) === 0) await renameButton(form).click();
  await expect(candidateButtons(form)).toHaveCount(0);
  // "Open in maps" follows the place as the form has it.
  await expectWebLink(openInMaps(form), googleHref(garden));
  await setPoi(page, { otherwise: [market] });
  await nearbyButton(form).click();
  await expect(candidateButtons(form)).toHaveText(["Night Market · Marketplace · 60 m"]);
  expect(carried((await poiAsks(page)).at(-1), [garden])).toBe(true);
});

test("a point picked in the form counts before Save: 'Nearby places' and 'Open in maps' are about it, and a chosen candidate names the new place", async ({ page }) => {
  await openEditTrip(page);
  const form = await openEdit(page, "morning", "Temple");
  await placeButton(form).click();
  await expect(pickPoint(page)).toBeVisible({ timeout: 15_000 });
  await pickPoint(page).click();
  await expect(pickBar(page)).toBeVisible();
  await tapAt(page, await bareMapPoint(page));
  await expect(pickBar(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText(/\d+\.\d+, \d+\.\d+/);

  await renameButton(form).click();
  await setPoi(page, { otherwise: [herbLane] });
  await nearbyButton(form).click();
  await candidate(form, "Herb Lane · Herbalist · 18 m").click();
  // The ask and the link are about the picked point, not the temple's.
  const asked = (await poiAsks(page)).at(-1)?.points[0];
  expect(asked).toBeDefined();
  expect(carried((await poiAsks(page)).at(-1), [temple])).toBe(false);
  if (asked) await expectWebLink(openInMaps(form), googleHref(asked));
  await save(form);

  await expect.poll(async () => (await saved(page)).places.length).toBe(editTrip.places.length + 1);
  const made = (await saved(page)).places.find((p) => !editTrip.places.some((q) => q.id === p.id)) as { name?: string; providerId?: string; lat: number; lng: number } | undefined;
  expect(made).toMatchObject({ name: "Herb Lane", providerId: "osm:N9002" });
  expect(made && asked && Math.abs(made.lat - asked.lat) < 1e-9 && Math.abs(made.lng - asked.lng) < 1e-9).toBe(true);
});

// ---- Places in Shanghai: in mainland China, one shown by its coordinates, one in the "To do" box

const at = (hhmm: string) => ({ instant: new Date(`2026-12-03T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const stamp = "2026-12-05T01:00:00Z";
const lane = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };
const alley = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };
const bund = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };
let hashes = 0;
const photo = (id: string, logId: string, hhmm: string, where: { lat: number; lng: number }) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "8").padEnd(64, "e"), time: at(hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};
type TitledLog = EditLog & { title?: string };
/**
 * A day in Shanghai, Thu 3 Dec 2026: lane-1 at an unnamed lane, 14:20, untitled, so its form shows
 * the "To do" box; alley-1 at an unnamed alley, 16:05, with its own title "Tea stall", so its form
 * shows the alley by its coordinates with Rename; bund-1 at The Bund, 18:30.
 */
const shanghai: EditTrip = {
  schemaVersion: 1,
  trip: { id: "shanghai-helpers", name: "Shanghai helpers", homeZone: "Asia/Shanghai" },
  places: [lane, alley, bund],
  logs: [
    { id: "lane-1", time: at("14:20"), createdAt: stamp, placeId: "lane" },
    { id: "alley-1", time: at("16:05"), createdAt: stamp, placeId: "alley", title: "Tea stall" } as TitledLog,
    { id: "bund-1", time: at("18:30"), createdAt: stamp, placeId: "bund" },
  ],
  photos: [photo("l1", "lane-1", "14:20", lane), photo("a1", "alley-1", "16:05", alley), photo("b1", "bund-1", "18:30", bund)],
};
async function openShanghai(page: Page): Promise<void> {
  await storeTrip(page, shanghai as unknown as StoredTripJson, Object.fromEntries(shanghai.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

test.describe("in Shanghai", () => {
  test.use({ timezoneId: "Asia/Shanghai" });

  test("'Open in maps' for a place in mainland China is Amap's marker page at its point", async ({ page }) => {
    await openShanghai(page);
    const form = await openEdit(page, "bund-1", "The Bund");
    await renameButton(form).click();
    await expect(nearbyButton(form)).toBeVisible();
    await expectWebLink(openInMaps(form), amapHref(bund));
  });

  test("a place shown by its coordinates gets the helpers too, and a candidate names it", async ({ page }) => {
    await openShanghai(page);
    const form = await openEdit(page, "alley-1", "Tea stall");
    await expect(formTodoBox(form)).toHaveCount(0);
    await expect(formPlace(form)).toContainText("31.224, 121.446");
    await renameButton(form).click();
    await expect(form.getByText(renameHint(1))).toBeVisible();
    await expect(nearbyButton(form)).toBeVisible();
    await expectWebLink(openInMaps(form), amapHref(alley));

    const teahouse = found("Old Lane Teahouse", "amenity=cafe", 6, "osm:N9101");
    await setPoi(page, { otherwise: [teahouse] });
    await nearbyButton(form).click();
    await expect(candidateButtons(form)).toHaveText(["Old Lane Teahouse · Café · 6 m"]);
    expect(carried((await poiAsks(page)).at(-1), [alley])).toBe(true);
    await candidate(form, "Old Lane Teahouse · Café · 6 m").click();
    await expect(renameInput(form)).toHaveValue("Old Lane Teahouse");
    await save(form);

    await expect.poll(async () => (await savedPlace(page, "alley"))?.name).toBe("Old Lane Teahouse");
    expect((await savedPlace(page, "alley"))?.providerId).toBe("osm:N9101");
  });

  // "The 'To do' box ... keeps its own buttons and has neither."
  test("the 'To do' box has no 'Nearby places'", async ({ page }) => {
    await openShanghai(page);
    const form = await openEdit(page, "lane-1", "31.208, 121.464");
    await expect(formTodoBox(form)).toBeVisible();
    await expect(nearbyButton(form)).toHaveCount(0);
    await expect(form.getByText(looking)).toHaveCount(0);
  });
});
