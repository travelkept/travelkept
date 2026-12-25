// Shared steps for groups of logs (spec/features/timeline.md, "Groups"; spec/concepts.md, "Group";
// spec/features/photo-import.md, "Name places", "Stops of a group"). The trip is written straight
// into the browser's file storage, in the layout of spec/trip-format.md (`groups`: id, name and
// `logs`, the recorded stops), so each test starts from an exact state; what the app saved is read
// back the same way.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - a group's card is an element carrying `data-group-id` (the group's id) and no `data-log-id`.
//   It holds the group's name and time, "Forbidden City · 11:18–13:27" (with "+1" when it ends a
//   day later), its counts ("6 stops · 9 photos", "2 stops" without photos), the chevron, a button
//   named "Show 6 stops" or "Hide stops", and a "⋯" button named "More for <group name>" (none in
//   the read-only view and the demo) whose menu holds "Rename" and "Ungroup" (menu items or
//   buttons). It does not wrap its stops: when expanded, the stops' own cards ([data-log-id])
//   follow it. It carries aria-current="true" while one of its stops is current (as a desktop
//   log's card does);
// - a tap on the card anywhere but the chevron opens the group: on a phone the usual log sheet
//   (`.sheet`, a dialog named "<name> · 11:18–13:27"); on a desktop the card itself, shown as a
//   log's card is. Either shows the large photo (an img named "Photo 3 of 9, 11:42"), the line
//   "<stop title> · 11:42 · 3 / 9", and the thumbnails ("Show photo N, HH:MM"); a desktop's has
//   previous and next. Tapping the large photo opens the photo viewer;
// - while choosing (merge-helpers.ts), the bar holds a button "Group" beside "Delete" and "Merge N
//   logs", or "Remove from group" in its place when every chosen log is a stop of one group. When
//   Group waits because a log is in a group, the line "<title> at HH:MM is in <group> already"
//   shows by the bar;
// - "Group" opens a dialog named "Group N logs", with the line "Also takes in N logs between them"
//   ("1 log") and each of those logs' title and time, a text input labelled "Name", one button per
//   name to pick, named by the name, and the buttons "Cancel" and "Group";
// - "Rename" opens a dialog whose name starts with "Rename", with the same "Name" input and names
//   to pick, and the buttons "Cancel" and "Save";
// - after Ungroup or Remove from group, an element with role "status" says "Ungrouped <name>" or
//   "Removed 2 stops from <name>" ("Removed 1 stop from <name>") with a button "Undo";
// - the photo viewer opened on a group's photos (from the open group's large photo, or the to-do
//   group row's tiles) is the app's viewer (a dialog, `.viewer`): on a
//   phone its head's `.viewer-count` reads "<stop title> · HH:MM · 3 / 9"; on a desktop it is
//   named by the group's name and its `.viewer-head` names the stop, its day and date, the time
//   and position;
// - on the to-do list, a collapsed "Name places" row is a list item holding "<group>: N unnamed
//   stops", with the buttons "Fine as is" and "Name them", its photos button "Show the N photos"
//   and its words a button "Show <first stop's title> on the map".
import { expect, test, type Locator, type Page } from "@playwright/test";
import { storeTrip, type StoredTripJson } from "./card-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea, wheelNotch } from "./map-helpers";
import { bar } from "./merge-helpers";
import type { Candidate } from "./poi-helpers";

// ---- The trip: a day at the Forbidden City in Beijing, Saturday 5 December 2026, at +08:00.

export const dec5 = "2026-12-05";
export const dec6 = "2026-12-06";
export const dec7 = "2026-12-07";
export const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const stamp = "2026-12-06T01:00:00Z";

export interface GroupPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: Candidate[];
  noNameNeeded?: boolean;
}
export interface GroupLog {
  id: string;
  time: ReturnType<typeof at>;
  createdAt: string;
  placeId?: string;
  title?: string;
  description?: string;
  toFind?: { name: string; area?: string };
}
export interface SavedGroup {
  id: string;
  name: string;
  logs: string[];
  [field: string]: unknown;
}
export interface GroupTrip {
  schemaVersion: number;
  trip: { id: string; name: string; homeZone: string };
  places: GroupPlace[];
  logs: GroupLog[];
  photos: StoredTripJson["photos"];
  groups?: SavedGroup[];
}

const cand = (name: string, providerId: string, distanceMeters = 20): Candidate => ({ name, tag: "tourism=attraction", distanceMeters, providerId });
const meridianGate = cand("Meridian Gate", "osm:W101");
const taiheDian = cand("太和殿", "osm:W102", 15);
/** What the fake lookup finds around the stops: the site's own name. */
export const forbiddenCity = cand("Forbidden City", "osm:R100", 120);

const tiananmen: GroupPlace = { id: "tiananmen", lat: 39.9087, lng: 116.3975, name: "Tiananmen", source: "search" };
export const ptA: GroupPlace = { id: "pt-a", lat: 39.913, lng: 116.397, source: "inferred", candidates: [meridianGate] };
const ptB: GroupPlace = { id: "pt-b", lat: 39.915, lng: 116.397, source: "inferred", candidates: [taiheDian] };
const ptC: GroupPlace = { id: "pt-c", lat: 39.917, lng: 116.397, source: "inferred" };
const ptD: GroupPlace = { id: "pt-d", lat: 39.919, lng: 116.397, source: "inferred", candidates: [meridianGate] };
const jingshan: GroupPlace = { id: "jingshan", lat: 39.925, lng: 116.3966, name: "Jingshan Park", source: "search" };
const heaven: GroupPlace = { id: "heaven", lat: 39.8822, lng: 116.4066, name: "Temple of Heaven", source: "search" };
/** How the screens title a log at an unnamed place: its coordinates to three places. */
const coordsOf = (p: { lat: number; lng: number }) => `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`;

let hashes = 0;
const present = (p: GroupPlace) => ({ kind: "present", lat: p.lat, lng: p.lng });
const photo = (id: string, logId: string, date: string, hhmm: string, coords: object) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "6").padEnd(64, "d"), time: at(date, hhmm), timeSource: "metadata", coords };
};
const log = (id: string, date: string, hhmm: string, fields: Partial<GroupLog> = {}): GroupLog => ({ id, time: at(date, hhmm), createdAt: stamp, ...fields });

/** The titles the screens give the logs. */
export const titles = {
  gate: "Tiananmen",
  a: coordsOf(ptA),
  hall: "Hall of Supreme Harmony",
  c: coordsOf(ptC),
  tea: "Tea break",
  shop: "Palace gift shop",
  d: coordsOf(ptD),
  jingshan: "Jingshan Park",
  heaven: "Temple of Heaven",
} as const;

/** The group over the palace's stops, recorded from its first to its last: a and d. */
export const palaceGroup: SavedGroup = { id: "grp-palace", name: "Forbidden City", logs: ["a", "d"] };

/**
 * Beijing, home zone Asia/Shanghai. Day 1, Sat 5 Dec:
 * - gate, Tiananmen, 10:30: one photo;
 * - a, an unnamed point (candidate Meridian Gate), 11:18: photos 11:18, 11:25;
 * - hall, "Hall of Supreme Harmony", titled, at an unnamed point (candidate 太和殿), 11:42: photos
 *   11:42, 11:50, 11:55 (a titled log does not count for its place's "Name places" row);
 * - c, an unnamed point with no candidates, 12:10: one photo;
 * - tea, "Tea break", written by hand, no place, no photos, 12:25;
 * - shop, a place to find "Palace gift shop", 12:30: one photo without coordinates;
 * - d, an unnamed point (candidate Meridian Gate), 12:40: photos 12:40, 13:27;
 * - jingshan, Jingshan Park, 15:00: one photo.
 * Day 2, Sun 6 Dec: heaven, Temple of Heaven, 09:00: one photo.
 * With `groups`, the palace group "Forbidden City" runs from a to d: six stops (a, hall, c, tea,
 * shop, d), nine photos, 11:18–13:27. "Name places" holds the points of a, c and d.
 */
export function beijingTrip(groups: SavedGroup[] = [], extra: { places?: GroupPlace[]; logs?: GroupLog[] } = {}): GroupTrip {
  return {
    schemaVersion: 1,
    trip: { id: "beijing-groups", name: "Beijing walk", homeZone: "Asia/Shanghai" },
    places: [tiananmen, ptA, ptB, ptC, ptD, jingshan, heaven, ...(extra.places ?? [])],
    logs: [
      log("gate", dec5, "10:30", { placeId: "tiananmen" }),
      log("a", dec5, "11:18", { placeId: "pt-a" }),
      log("hall", dec5, "11:42", { placeId: "pt-b", title: "Hall of Supreme Harmony" }),
      log("c", dec5, "12:10", { placeId: "pt-c" }),
      log("tea", dec5, "12:25", { title: "Tea break", description: "Jasmine tea by the moat" }),
      log("shop", dec5, "12:30", { toFind: { name: "Palace gift shop" } }),
      log("d", dec5, "12:40", { placeId: "pt-d" }),
      log("jingshan", dec5, "15:00", { placeId: "jingshan" }),
      log("heaven", dec6, "09:00", { placeId: "heaven" }),
      ...(extra.logs ?? []),
    ],
    photos: [
      photo("g1", "gate", dec5, "10:30", present(tiananmen)),
      photo("a1", "a", dec5, "11:18", present(ptA)),
      photo("a2", "a", dec5, "11:25", present(ptA)),
      photo("h1", "hall", dec5, "11:42", present(ptB)),
      photo("h2", "hall", dec5, "11:50", present(ptB)),
      photo("h3", "hall", dec5, "11:55", present(ptB)),
      photo("c1", "c", dec5, "12:10", present(ptC)),
      photo("s1", "shop", dec5, "12:30", { kind: "absent" }),
      photo("d1", "d", dec5, "12:40", present(ptD)),
      photo("d2", "d", dec5, "13:27", present(ptD)),
      photo("j1", "jingshan", dec5, "15:00", present(jingshan)),
      photo("t1", "heaven", dec6, "09:00", present(heaven)),
    ],
    ...(groups.length > 0 ? { groups } : {}),
  };
}

/** Writes the trip, with a copy of a fixture photo for each of its photos, and opens it. */
export async function openGroupTrip(page: Page, trip: GroupTrip): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

export const savedGroupTrip = async (page: Page): Promise<GroupTrip> => (await savedTrip(page)).tripJson as unknown as GroupTrip;
export const savedGroups = async (page: Page): Promise<SavedGroup[]> => (await savedGroupTrip(page)).groups ?? [];
/** The saved groups as name and sorted stops, for comparing. */
export const groupsShape = async (page: Page) => (await savedGroups(page)).map((g) => ({ name: g.name, logs: [...g.logs].sort() })).sort((x, y) => x.logs.join().localeCompare(y.logs.join()));

// ---- What the screens offer

export const groupCards = (page: Page) => page.locator("[data-group-id]");
export const groupCard = (page: Page, name: string) => groupCards(page).filter({ hasText: name });
export const showStops = (card: Locator) => card.getByRole("button", { name: /^Show \d+ stops$/ });
/**
 * A group card's chevron while expanded. Given the page, only the cards' chevrons count: the day
 * heading's (headingChevron) is another button with the same name.
 */
export const hideStops = (where: Page | Locator) =>
  ("goto" in where ? groupCards(where) : where).getByRole("button", { name: "Hide stops", exact: true });
// The day headings (spec/features/timeline.md, "Days", "The expanded group's name"). A day heading
// is the element around its `[data-day]` ("Day N"), which reads "Day 5 Wed 16 Dec". While an
// expanded group's stops are in view it gets the group's chevron ("Hide stops") and "⋯" ("More for
// <name>", none in the read-only view and the demo), outside any group's card: on a phone in the
// heading itself, "Day 5 Wed 16 Dec · <name>"; on a desktop in a second line under it, "<name> ·
// 11:18–13:27".

/** Day N's heading. */
export const dayHeading = (page: Page, n: number) =>
  page.locator("[data-day]").filter({ hasText: new RegExp(`^Day ${String(n)}$`) }).locator("xpath=..");
const outsideCards = (page: Page) => page.locator(":not([data-group-id] *):not([data-log-id] *)");
/** The expanded group's chevron by the day heading, not on its card. */
export const headingChevron = (page: Page) => page.getByRole("button", { name: "Hide stops", exact: true }).and(outsideCards(page));
/** The group's "⋯" by the day heading, not on its card. */
export const headingMore = (page: Page, name: string) => page.getByRole("button", { name: `More for ${name}`, exact: true }).and(outsideCards(page));
/** On a phone, the day heading carrying the group's name: around the heading's chevron, holding its "Day N". */
export const phoneGroupHeading = (page: Page) => headingChevron(page).locator("xpath=ancestor::*[.//*[@data-day]][1]");
/** On a desktop, the second line under the day heading: around the heading's chevron, holding the group's name. */
export const secondLine = (page: Page, name: string) => headingChevron(page).locator(`xpath=ancestor::*[contains(normalize-space(.), ${JSON.stringify(name)})][1]`);

/** The card's "⋯" button, whose menu holds Rename and Ungroup. */
export const moreButton = (card: Locator) => card.getByRole("button", { name: /^More for / });
const menuEntry = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true }).or(page.getByRole("button", { name, exact: true }));
export const renameGroup = (page: Page) => menuEntry(page, "Rename");
export const ungroupButton = (page: Page) => menuEntry(page, "Ungroup");
/** Opens the card's "⋯" menu and picks an item. */
export async function fromGroupMenu(card: Locator, item: "Rename" | "Ungroup"): Promise<void> {
  await moreButton(card).click();
  await menuEntry(card.page(), item).click();
}

/** The open group: on a phone its sheet, named by its title; on a desktop its card. */
const openedGroup = (page: Page, title: string | RegExp, card: Locator): Locator =>
  test.info().project.name === "phone" ? page.getByRole("dialog", { name: title, exact: typeof title === "string" }).and(page.locator(".sheet")) : card;
/** Opens the group with a tap on its card's name, away from the chevron, and returns where it shows. */
export async function openGroup(page: Page, card: Locator, name: string, title: string | RegExp): Promise<Locator> {
  await card.getByText(name, { exact: false }).first().click();
  const where = openedGroup(page, title, card);
  await expect(where).toBeVisible();
  return where;
}
/** The photo an open group shows large: "Photo 3 of 9, 11:42". */
export const largePhoto = (where: Locator) => where.getByRole("img", { name: /^Photo \d+ of \d+/ });
export const groupThumbnails = (where: Locator) => where.getByRole("button", { name: /^Show photo \d+, / });

export const groupButton = (page: Page) => bar(page).getByRole("button", { name: "Group", exact: true });
export const removeFromGroup = (page: Page) => bar(page).getByRole("button", { name: "Remove from group", exact: true });

export const groupDialog = (page: Page, n?: number) => page.getByRole("dialog", { name: n === undefined ? /^Group \d+ logs$/ : `Group ${String(n)} logs`, exact: n !== undefined });
export const renameDialog = (page: Page) => page.getByRole("dialog", { name: /^Rename\b/ });
export const nameField = (dialog: Locator) => dialog.getByRole("textbox", { name: "Name", exact: true });
export const nameChoice = (dialog: Locator, name: string) => dialog.getByRole("button", { name, exact: true });
/** The names offered to pick, in order: the dialog's buttons other than its own. */
export const nameChoices = async (dialog: Locator): Promise<string[]> =>
  (await dialog.getByRole("button").allInnerTexts()).map((t) => t.trim()).filter((t) => !["Cancel", "Group", "Save", "Close", ""].includes(t));
export const confirmGroup = (dialog: Locator) => dialog.getByRole("button", { name: "Group", exact: true });

/** The trip page's note after Ungroup or Remove from group, by its words. */
export const groupNote = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
export const undoIn = (where: Locator) => where.getByRole("button", { name: "Undo", exact: true });


/** Whether focus is on `where` or inside it. */
export const holdsFocus = (where: Locator) => where.evaluate((el) => el === document.activeElement || el.contains(document.activeElement));

/** The pin of an unnamed place, by its coordinates. */
export const pinAt = (page: Page, p: { lat: number; lng: number }) => mapArea(page).getByRole("button", { name: new RegExp(`^${coordsOf(p).replace(/\./g, "\\.")}`) });

/**
 * Zooms into a group shown as one marker with the mouse wheel over it, until its stops' pins show
 * (spec/features/map.md, "Groups on the map"): at the trip's opening zoom they are inside it.
 */
export async function zoomToStops(page: Page, name = "Forbidden City"): Promise<void> {
  const marker = mapArea(page).getByRole("button", { name: new RegExp(`^${name}, \\d+ stops$`) });
  await expect(marker).toBeVisible();
  const notch = await wheelNotch(page);
  for (let i = 0; i < 20 && (await marker.count()) > 0; i++) {
    // Not waited for long: a zoom still easing can open the group just now, and its marker never
    // comes back. Hovered, so the wheel lands on it once the map is still.
    const over = await marker.hover({ timeout: 2000 }).then(() => true, () => false);
    if (!over) continue;
    await page.mouse.wheel(0, -notch);
    await page.waitForTimeout(400);
  }
  await expect(marker).toHaveCount(0);
}

/** The photo viewer, whatever opened it. */
export const anyViewer = (page: Page) => page.getByRole("dialog").and(page.locator(".viewer"));
export const viewerCount = (page: Page) => anyViewer(page).locator(".viewer-count");
export const viewerHead = (page: Page) => anyViewer(page).locator(".viewer-head");
export const closeViewer = (page: Page) => anyViewer(page).getByRole("button", { name: "Close", exact: true });
