import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { logById, storeTrip, type StoredPhoto, type StoredTripJson } from "./card-helpers";
import { backToTrip, estimatedPlace, expectButtonsOnOwnLine, openTodo, shot, todoHeading } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { carried, expectAsks, lookUpAgain, namePlaces, placeRows, poiAsks, poiFromStart, statusLine, type Candidate } from "./poi-helpers";

// Naming a place from its "Estimated place" row on the to-do list:
// - spec/features/photo-import.md, "Dealing with the to-do list", "Estimated place": "Confirm
//   <place>" reads "Confirm <name>" once the place has a name and "Confirm <coordinates>" while it
//   has none; "Naming from the row" (when the log's place is on "Name places" and the log holds
//   photos and has no title, the row says what its "Name places" row says about the name, with the
//   same candidates and "Open in maps", before "Confirm <place>"; "Type a name" and "No name
//   needed" stay on "Name places"; several estimated logs at one place each offer it; a titled
//   log, or one at a place with a name or needing none, shows "Confirm <place>" alone); "Naming
//   and confirming are separate" (a candidate names the place, its "Name places" row goes, the
//   estimated row stays with "Confirm <name>" alone and the photos still estimated; Confirm clears
//   only the estimate and an unnamed place stays on "Name places");
// - the section's intro: none of it in the read-only view or the demo, and all of it waits while
//   the trip has work running, except "Open in maps" ("Name places", "Estimated place");
// - "Looking up names" and "Look up again": what the row says while a lookup is owed, and a place
//   saved without the mark is asked about only with "Look up again".
// Which logs offer the naming is in src/domain/estimate-row.test.ts. What a location history
// import does about it is in tests/e2e/both-location-history.spec.ts.
//
// What the screens are expected to offer, by role and name: on an "Estimated place" row that offers
// the naming, the place's state words ("Several places nearby", "No nearby place found", "Looking
// up" ...), one button per candidate named "<name> · <kind> · <N> m", a link "Open in maps" and the
// button "Confirm <place>"; no "Type a name", no "No name needed" and no status line there.
test.use({ timezoneId: "Asia/Shanghai" });

// ---- What the service finds

const hall: Candidate = { name: "Hall of Supreme Harmony", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W4001" };
const meridian: Candidate = { name: "Meridian Gate", tag: "tourism=attraction", distanceMeters: 41, providerId: "osm:W4002" };

// ---- The trip: a day in Beijing, Thursday 10 December 2026

const dec10 = "2026-12-10";
const at = (hhmm: string) => ({ instant: new Date(`${dec10}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const stamp = new Date("2026-12-11T01:00:00Z").toISOString();

interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: Candidate[];
  lookUp?: boolean;
  noNameNeeded?: boolean;
}
interface SavedLog {
  id: string;
  time: ReturnType<typeof at>;
  createdAt: string;
  placeId?: string;
  title?: string;
}
interface SavedPhoto extends StoredPhoto {
  id: string;
  logId: string;
  contentHash: string;
  time: ReturnType<typeof at>;
  timeSource: string;
  coords: { kind: string; lat?: number; lng?: number };
  estimated?: string;
}

/** The Forbidden City, where photos were placed from location history: unnamed, two candidates. */
const palace: SavedPlace = { id: "palace", lat: 39.91512, lng: 116.39301, source: "inferred", candidates: [hall, meridian] };
const palaceWords = "39.915, 116.393";
/** The palace as a trip saved it before points while moving were looked up: no candidates, no mark. */
const palaceUnasked: SavedPlace = { id: "palace", lat: palace.lat, lng: palace.lng, source: "inferred" };
/** Jingshan Park, named, where the photos had their own coordinates. */
const jingshan: SavedPlace = { id: "jingshan", lat: 39.9253, lng: 116.3966, name: "Jingshan Park", source: "search" };
/** A hutong the user said needs no name. */
const hutong: SavedPlace = { id: "hutong", lat: 39.9361, lng: 116.4031, source: "inferred", noNameNeeded: true };
const hutongWords = "39.936, 116.403";

let hashes = 0;
const photo = (id: string, logId: string, hhmm: string, fields: Partial<SavedPhoto> = {}): SavedPhoto => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "4").padEnd(64, "b"), time: at(hhmm), timeSource: "metadata", coords: { kind: "absent" }, ...fields };
};
const log = (id: string, hhmm: string, placeId: string, fields: Partial<SavedLog> = {}): SavedLog => ({ id, time: at(hhmm), createdAt: stamp, placeId, ...fields });

/**
 * Beijing, home zone Asia/Shanghai:
 * - "palace-am", at the palace, 10:00 – 10:05: two photos placed from location history;
 * - "park", Jingshan Park, 12:00: one photo with its own coordinates;
 * then the places, logs and photos given; `palace` stands in for the palace as saved.
 */
function beijing(options: { palace?: SavedPlace; places?: SavedPlace[]; logs?: SavedLog[]; photos?: SavedPhoto[] } = {}): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id: "beijing-estimated", name: "Beijing", homeZone: "Asia/Shanghai" },
    places: [options.palace ?? palace, jingshan, ...(options.places ?? [])],
    logs: [log("palace-am", "10:00", "palace"), log("park", "12:00", "jingshan"), ...(options.logs ?? [])],
    photos: [
      photo("p1", "palace-am", "10:00", { estimated: "history" }),
      photo("p2", "palace-am", "10:05", { estimated: "history" }),
      photo("j1", "park", "12:00", { coords: { kind: "present", lat: jingshan.lat, lng: jingshan.lng } }),
      ...(options.photos ?? []),
    ],
  } satisfies StoredTripJson;
}

async function openTrip(page: Page, trip: StoredTripJson): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

const savedPlace = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.places as SavedPlace[]).find((p) => p.id === id);
const savedPhoto = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.photos as SavedPhoto[]).find((p) => p.id === id);

// ---- What the screens offer

/** An "Estimated place" row, by its log's time. */
const estimatedRow = (page: Page, hhmm: string) => estimatedPlace(page).getByRole("listitem").filter({ hasText: hhmm });
/** A "Name places" row, by its first visit's time. */
const nameRow = (page: Page, hhmm: string) => placeRows(page).filter({ hasText: hhmm });
const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const candidateButton = (where: Locator, c: Candidate) => where.getByRole("button", { name: new RegExp(`^${c.name} · .+ · ${String(c.distanceMeters)} m$`) });
const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });
const confirm = (where: Locator, place: string) => where.getByRole("button", { name: `Confirm ${place}`, exact: true });
const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });
const noNameNeeded = (where: Locator) => where.getByRole("button", { name: "No name needed", exact: true });
/** Amap's marker page for a point in mainland China, as "Name places" opens it in a browser. */
const amapHref = (p: { lat: number; lng: number }) =>
  `https://uri.amap.com/marker?position=${p.lng.toFixed(6)},${p.lat.toFixed(6)}&coordinate=wgs84&callnative=1&src=TravelKept`;
const several = "Several places nearby";
const noneFound = "No nearby place found";
/** Every state a place to name can be in, in its row's words. */
const stateWords = /Several places nearby|A place nearby|No nearby place found|Looking up|Waiting/;

/** The row offers nothing but "Confirm <place>": no state words, no candidates, no map link. */
async function expectConfirmAlone(row: Locator, place: string): Promise<void> {
  await expect(confirm(row, place)).toBeVisible();
  await expect(candidateButtons(row)).toHaveCount(0);
  await expect(openInMaps(row)).toHaveCount(0);
  await expect(row).not.toContainText(stateWords);
}

// ---- Naming from the row

// "Naming from the row": the state words, the same candidate buttons nearest first, "Open in maps"
// by the same rules, before "Confirm <place>"; "Confirm 39.915, 116.393" while it has no name;
// "Type a name" and "No name needed" stay on the place's "Name places" row, which the place keeps.
test("an Estimated place row at a place to name says its state and offers its candidates, Open in maps and Confirm <coordinates>", async ({ page }) => {
  await openTrip(page, beijing());
  await openTodo(page);

  const row = estimatedRow(page, "10:00");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(`2 of 2 photos placed at ${palaceWords} from your location history.`);
  await expect(row).toContainText(several);
  await expect(candidateButtons(row)).toHaveCount(2);
  // In the order the place keeps them, as on "Name places".
  await expect(candidateButtons(row).first()).toHaveAccessibleName(/^Hall of Supreme Harmony · /);
  await expect(candidateButtons(row).last()).toHaveAccessibleName(/^Meridian Gate · /);
  await expect(openInMaps(row)).toHaveAttribute("href", amapHref(palace));
  await expect(openInMaps(row)).toHaveAttribute("target", "_blank");
  await expect(confirm(row, palaceWords)).toBeVisible();
  // Those stay on the place's "Name places" row.
  await expect(typeAName(row)).toHaveCount(0);
  await expect(noNameNeeded(row)).toHaveCount(0);
  // The candidates and the map link come before Confirm.
  const [last, confirmBox] = [await openInMaps(row).boundingBox(), await confirm(row, palaceWords).boundingBox()];
  expect(last && confirmBox && (confirmBox.y > last.y + 1 || confirmBox.x > last.x), "Confirm after Open in maps").toBe(true);
  await expectButtonsOnOwnLine(row, ["Open in maps", `Confirm ${palaceWords}`]);

  // The place keeps its "Name places" row, with the same candidates and the rest of its naming.
  const placeRow = nameRow(page, "10:00");
  await expect(placeRow).toHaveCount(1);
  await expect(placeRow).toContainText(several);
  await expect(candidateButtons(placeRow)).toHaveCount(2);
  await expect(typeAName(placeRow)).toBeVisible();
  await expect(openInMaps(placeRow)).toBeVisible();

  await row.scrollIntoViewIfNeeded();
  await shot(page, "estimated-names-candidates.png");
});

// "Naming and confirming are separate. Choosing a candidate names the place, for every log at it, as
// on 'Name places': its 'Name places' row goes, and the estimated row stays, now saying the name
// ... and offering 'Confirm Temple' alone; the photos are still estimated."
test("choosing a candidate on the Estimated place row names the place; the row stays with Confirm <name> alone and the photos stay estimated", async ({ page }) => {
  await openTrip(page, beijing());
  await openTodo(page);
  const row = estimatedRow(page, "10:00");

  await candidateButton(row, hall).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("2 of 2 photos placed at Hall of Supreme Harmony from your location history.");
  await expectConfirmAlone(row, "Hall of Supreme Harmony");
  await row.scrollIntoViewIfNeeded();
  await shot(page, "estimated-names-named.png");

  await expect.poll(async () => (await savedPlace(page, "palace"))?.name).toBe("Hall of Supreme Harmony");
  expect((await savedPhoto(page, "p1"))?.estimated).toBe("history");
  expect((await savedPhoto(page, "p2"))?.estimated).toBe("history");
  await backToTrip(page);
  await expect(logById(page, "palace-am")).toContainText("Hall of Supreme Harmony");
  await expect(logById(page, "palace-am")).toContainText("2 of 2 estimated");

  // Then Confirm clears the estimate: the row goes.
  await openTodo(page);
  await confirm(estimatedRow(page, "10:00"), "Hall of Supreme Harmony").click();
  await expect(page.getByRole("heading", { name: /^Estimated place/ })).toHaveCount(0);
  await expect.poll(async () => (await savedPhoto(page, "p1"))?.estimated).toBeUndefined();
});

// "Choosing a candidate names the place ... as on 'Name places'": chosen there, the estimated row
// says the name too.
test("choosing a candidate on the Name places row leaves the Estimated place row saying the name, with Confirm <name> alone", async ({ page }) => {
  await openTrip(page, beijing());
  await openTodo(page);

  await candidateButton(nameRow(page, "10:00"), meridian).click();

  await expect(page.getByRole("heading", { name: /^Name places/ })).toHaveCount(0);
  const row = estimatedRow(page, "10:00");
  await expect(row).toContainText("2 of 2 photos placed at Meridian Gate from your location history.");
  await expectConfirmAlone(row, "Meridian Gate");
  await expect.poll(async () => (await savedPlace(page, "palace"))?.name).toBe("Meridian Gate");
  expect((await savedPhoto(page, "p1"))?.estimated).toBe("history");
});

// "Confirming clears only the estimate: the row goes, and an unnamed place stays on 'Name places'
// to be named there."
test("Confirm on an Estimated place row at an unnamed place clears only the estimate; the place stays on Name places with its candidates", async ({ page }) => {
  await openTrip(page, beijing());
  await openTodo(page);

  await confirm(estimatedRow(page, "10:00"), palaceWords).click();

  await expect(page.getByRole("heading", { name: /^Estimated place/ })).toHaveCount(0);
  const placeRow = nameRow(page, "10:00");
  await expect(placeRow).toHaveCount(1);
  await expect(placeRow).toContainText(several);
  await expect(candidateButtons(placeRow)).toHaveCount(2);
  await expect(typeAName(placeRow)).toBeVisible();
  await expect(noNameNeeded(placeRow)).toBeVisible();
  await expect.poll(async () => (await savedPhoto(page, "p1"))?.estimated).toBeUndefined();
  expect((await savedPhoto(page, "p2"))?.estimated).toBeUndefined();
  const place = await savedPlace(page, "palace");
  expect(place?.name).toBeUndefined();
  expect(place?.candidates?.map((c) => c.providerId)).toEqual([hall.providerId, meridian.providerId]);
});

// "A log with a title of its own ... shows 'Confirm <place>' alone."
test("a titled estimated log at a place to name shows Confirm <place> alone", async ({ page }) => {
  await openTrip(page, beijing({
    logs: [log("gate", "15:00", "palace", { title: "Tea by the moat" })],
    photos: [photo("g1", "gate", "15:00", { estimated: "neighbours" })],
  }));
  await openTodo(page);

  // The titled log's row: Confirm alone. The untitled one at the same place still offers the naming.
  await expectConfirmAlone(estimatedRow(page, "15:00"), palaceWords);
  await expect(candidateButtons(estimatedRow(page, "10:00"))).toHaveCount(2);
});

// "... or at a place that has a name or needs none, shows 'Confirm <place>' alone."
test("an estimated log at a place marked No name needed shows Confirm <place> alone", async ({ page }) => {
  await openTrip(page, beijing({
    places: [hutong],
    logs: [log("alley", "16:00", "hutong")],
    photos: [photo("h1", "alley", "16:00", { estimated: "neighbours" })],
  }));
  await openTodo(page);

  await expectConfirmAlone(estimatedRow(page, "16:00"), hutongWords);
});

test("an estimated log at a named place shows Confirm <name> alone", async ({ page }) => {
  await openTrip(page, beijing({
    logs: [log("park-pm", "17:00", "jingshan")],
    photos: [photo("k1", "park-pm", "17:00", { estimated: "neighbours" })],
  }));
  await openTodo(page);

  await expectConfirmAlone(estimatedRow(page, "17:00"), "Jingshan Park");
});

// "naming is offered on both rows, and several estimated logs at one place each offer it."
test("two estimated logs at one unnamed place each offer its naming, and naming from one names it on both", async ({ page }) => {
  await openTrip(page, beijing({
    logs: [log("palace-pm", "14:00", "palace")],
    photos: [photo("p3", "palace-pm", "14:00", { estimated: "neighbours" })],
  }));
  await openTodo(page);

  for (const hhmm of ["10:00", "14:00"]) {
    const row = estimatedRow(page, hhmm);
    await expect(row).toContainText(several);
    await expect(candidateButtons(row)).toHaveCount(2);
    await expect(openInMaps(row)).toHaveAttribute("href", amapHref(palace));
    await expect(confirm(row, palaceWords)).toBeVisible();
  }
  // Asked about once on "Name places", however many visits it has.
  await expect(placeRows(page)).toHaveCount(1);

  await candidateButton(estimatedRow(page, "14:00"), hall).click();
  await expectConfirmAlone(estimatedRow(page, "10:00"), "Hall of Supreme Harmony");
  await expectConfirmAlone(estimatedRow(page, "14:00"), "Hall of Supreme Harmony");
});

// The intro: "all of it waits while the trip has work running, except 'Open in maps' ('Name
// places', 'Estimated place'), which only opens a link". The work: a save held on its way to the
// disk, after the user confirms another log.
test("Open in maps on an Estimated place row is followed while the trip has work running, while its candidates and Confirm wait", async ({ page }) => {
  await installWriteGate(page);
  await page.context().route("https://uri.amap.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Map stub</title><p>Map stub</p>" }));
  await openTrip(page, beijing({
    logs: [log("park-pm", "17:00", "jingshan")],
    photos: [photo("k1", "park-pm", "17:00", { estimated: "neighbours" })],
  }));
  await openTodo(page);
  const row = estimatedRow(page, "10:00");
  await expect(candidateButtons(row).first()).toBeEnabled();

  await holdWrites(page);
  await confirm(estimatedRow(page, "17:00"), "Jingshan Park").click();

  await expect(candidateButtons(row).first()).toBeDisabled();
  await expect(candidateButtons(row).last()).toBeDisabled();
  await expect(confirm(row, palaceWords)).toBeDisabled();
  await expect(openInMaps(row)).toBeEnabled();
  await expect(openInMaps(row)).not.toHaveAttribute("aria-disabled", "true");
  const opened = page.waitForEvent("popup");
  await openInMaps(row).click();
  const tab = await opened;
  await tab.waitForLoadState();
  expect(tab.url()).toBe(amapHref(palace));
  await tab.close();

  await releaseWrites(page);
  await expect(candidateButtons(row).first()).toBeEnabled();
});

// ---- While its place is looked up

// "the row also says what its 'Name places' row says about the name (... while a lookup is owed
// 'Looking up' ...; the status line itself stays at the top of 'Name places')". The answer comes
// while the list is open.
test("an Estimated place row at a place being looked up says Looking up, then offers the candidates when the answer comes", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: palace, found: [hall, meridian] }], afterMs: 2500 });
  await openTrip(page, beijing({ palace: { ...palaceUnasked, lookUp: true } }));
  await openTodo(page);

  const row = estimatedRow(page, "10:00");
  await expect(row).toContainText("Looking up");
  await expect(candidateButtons(row)).toHaveCount(0);
  await expect(confirm(row, palaceWords)).toBeVisible();
  // The status line is the group's, at the top of "Name places", not on the row.
  await expect(statusLine(page)).toContainText(/Looking up names for 1 place/);
  await expect(estimatedPlace(page).getByRole("status")).toHaveCount(0);

  await expect(candidateButtons(row)).toHaveCount(2, { timeout: 10_000 });
  await expect(row).toContainText(several);
  await expect(row).not.toContainText("Looking up");
  await expect(openInMaps(row)).toBeVisible();
  await expect(todoHeading(page)).toBeVisible();
});

// "Places made from a point while moving before such points were looked up ... were saved without
// the mark; they are asked about with 'Look up again'" (photo-import.md, "Looking up names"); the
// Estimated row then offers what was found.
test("an older unnamed place with no mark is not looked up on opening; Look up again asks about it and its Estimated place row then offers the candidates", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: palace, found: [hall, meridian] }] });
  await openTrip(page, beijing({ palace: palaceUnasked }));
  await page.waitForTimeout(500);
  expect(await poiAsks(page), "nothing asked on opening").toHaveLength(0);

  await openTodo(page);
  const row = estimatedRow(page, "10:00");
  await expect(row).toContainText(noneFound);
  await expect(candidateButtons(row)).toHaveCount(0);
  await expect(openInMaps(row)).toBeVisible();
  // "Look up again" is the group's, on "Name places", not on the row.
  await expect(lookUpAgain(row)).toHaveCount(0);

  await lookUpAgain(namePlaces(page)).click();
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [palace])).toBe(true);
  await expect(candidateButtons(row)).toHaveCount(2);
  await expect(row).toContainText(several);
});

// ---- The demo

// The intro: "None of it is offered in the read-only view or the demo, where the list is for
// reading". The demo trip (tests/demo-trip.ts) has one photo of its unnamed back street estimated.
test("the demo's Estimated place row at its unnamed place says the place's state, with no candidates, Open in maps or Confirm", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator("[data-log-id]").first()).toBeVisible();
  await openTodo(page);

  const row = estimatedPlace(page).getByRole("listitem").filter({ hasText: "15:50" });
  await expect(row).toHaveCount(1);
  // The same words as its "Name places" row.
  const placeRow = nameRow(page, "15:50");
  const words = stateWords.exec((await placeRow.textContent()) ?? "")?.[0];
  expect(words, "the Name places row says the place's state").toBeDefined();
  await expect(row).toContainText(words ?? "");
  await expect(candidateButtons(row)).toHaveCount(0);
  await expect(openInMaps(row)).toHaveCount(0);
  await expect(row.getByRole("button", { name: /^Confirm / })).toHaveCount(0);
});
