import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { cancelButton, choice, chooser, descriptionField, onPhone, openTodo, placeButton, renameButton, renameTo, saveButton, shot, todoButton, todoHeading } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { goOffline, mapArea } from "./map-helpers";
import { busyFailure, carried, expectAsks, placeRows, poiAsks, poiFromStart, shownBackground, typeAName, type Candidate } from "./poi-helpers";

// The "To do" box in a log's edit form:
// - spec/features/timeline.md, "Editing a log", "To do": under the place and its Rename link, a box
//   in the orange of the to-do list's status line, shown while the log, as saved, has no title of
//   its own and holds photos at a place on "Name places", and the form has neither changed the
//   log's place nor renamed it. It holds the place's state in its row's words ("Several places
//   nearby", "A place nearby, not close enough to be sure", with candidates as buttons; "No nearby
//   place found"; "Looking up", "Waiting", "Waiting for network" while owed); choosing a
//   candidate names the place at once, apart from Save and Cancel; "Look up again" for this one
//   place, shown when the list's would be and the place has no candidates; "Open in maps"; "See
//   all to do (N)", which closes the form (asking first when it has changes) and opens the list,
//   with a step of its own. No "Type a name". Candidates and "Look up again" wait while the trip
//   has work running. A candidate's name is not one of the form's changes;
// - spec/features/timeline.md, "Editing a log", "One form is open at a time" (except the form's own
//   "See all to do"); "Layout" (closing the form any way other than back takes the list's step);
// - spec/features/photo-import.md, "Name places" ("In the edit form", "Look up again": when the
//   marks cannot be saved, the error says so, nothing is asked and the button stays).
// The state words' every case is in src/ui/name-state.test.ts; marking one place in
// src/domain/place-names.test.ts ("limited to some places").
//
// What the form is expected to offer, by role and name: a region or group labelled "To do"; in
// it, candidate buttons named as in the list ("Jing'an Corner Café · Café · 14 m"), a button "Look
// up again", a link "Open in maps", and a button "See all to do (N)".
test.use({ timezoneId: "Asia/Shanghai" });

// ---- The trip: two days in Shanghai, December 2026

const at = (date: string, hhmm: string) => ({ instant: new Date(`${date}T${hhmm}:00+08:00`).toISOString().replace(".000Z", "Z"), zone: "+08:00", zoneSource: "metadata" });
const dec3 = "2026-12-03";
const dec4 = "2026-12-04";
const stamp = new Date("2026-12-05T01:00:00Z").toISOString();

interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  providerId?: string;
  candidates?: Candidate[];
  lookUp?: boolean;
}
const jingan: Candidate = { name: "Jing'an Corner Café", tag: "amenity=cafe", distanceMeters: 14, providerId: "osm:N2001" };
const changle: Candidate = { name: "Changle Road Station", tag: "railway=station", distanceMeters: 26, providerId: "osm:N2002" };
const nightMarket: Candidate = { name: "Night Market", tag: "amenity=marketplace", distanceMeters: 60, providerId: "osm:W2003" };
const tianzifang: Candidate = { name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" };
const dapuqiao: Candidate = { name: "Dapuqiao Station", tag: "railway=station", distanceMeters: 64, providerId: "osm:N3002" };
const xintiandi: Candidate = { name: "Xintiandi", tag: "tourism=attraction", distanceMeters: 45, providerId: "osm:W3004" };

const lane: SavedPlace = { id: "lane", lat: 31.20803, lng: 121.46417, source: "inferred" };
const corner: SavedPlace = { id: "corner", lat: 31.21554, lng: 121.45596, source: "inferred", candidates: [jingan, changle] };
const far: SavedPlace = { id: "far", lat: 31.2301, lng: 121.4702, source: "inferred", candidates: [nightMarket] };
const alley: SavedPlace = { id: "alley", lat: 31.22362, lng: 121.44581, source: "manual" };
const bund: SavedPlace = { id: "bund", lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };
const quiet: SavedPlace = { id: "quiet", lat: 31.195, lng: 121.437, source: "inferred" };

let hashes = 0;
const photo = (id: string, logId: string, date: string, hhmm: string, where: SavedPlace) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "9").padEnd(64, "b"), time: at(date, hhmm), timeSource: "metadata", coords: { kind: "present", lat: where.lat, lng: where.lng } };
};

/**
 * Shanghai walk, home zone Asia/Shanghai:
 * - Day 1, Thu 3 Dec: the lane, unnamed, no candidates, 14:20, two photos; the corner, unnamed,
 *   two candidates within 30 m, 16:05, one photo; a far spot, unnamed, one candidate 60 m off,
 *   17:00, one photo; The Bund, 18:30, one photo;
 * - Day 2, Fri 4 Dec: the alley, a point picked by hand and never named, 11:10, one photo;
 *   "Noodles", a titled log at the lane, 12:00, one photo; back at the lane at 15:00, one photo;
 *   "Tea" at a quiet unnamed place at 17:00, written by hand, no photos.
 * Places to name: the lane, the corner, the far spot and the alley; the to-do count is their six
 * photos (the titled log's not counted).
 */
function shanghaiTrip(changes: { alley?: SavedPlace; logs?: StoredTripJson["logs"] } = {}): StoredTripJson {
  return {
    schemaVersion: 1,
    trip: { id: "shanghai-todo-edit", name: "Shanghai walk", homeZone: "Asia/Shanghai" },
    places: [lane, corner, far, bund, changes.alley ?? alley, quiet],
    logs: [
      { id: "lane-1", time: at(dec3, "14:20"), createdAt: stamp, placeId: "lane" },
      { id: "corner-1", time: at(dec3, "16:05"), createdAt: stamp, placeId: "corner" },
      { id: "far-1", time: at(dec3, "17:00"), createdAt: stamp, placeId: "far" },
      { id: "bund-1", time: at(dec3, "18:30"), createdAt: stamp, placeId: "bund" },
      { id: "alley-1", time: at(dec4, "11:10"), createdAt: stamp, placeId: "alley" },
      { id: "noodles", time: at(dec4, "12:00"), createdAt: stamp, placeId: "lane", title: "Noodles" },
      { id: "lane-2", time: at(dec4, "15:00"), createdAt: stamp, placeId: "lane" },
      { id: "tea", time: at(dec4, "17:00"), createdAt: stamp, placeId: "quiet", description: "Tea" },
      ...(changes.logs ?? []),
    ],
    photos: [
      photo("l1", "lane-1", dec3, "14:20", lane),
      photo("l2", "lane-1", dec3, "14:25", lane),
      photo("c1", "corner-1", dec3, "16:05", corner),
      photo("f1", "far-1", dec3, "17:00", far),
      photo("b1", "bund-1", dec3, "18:30", bund),
      photo("a1", "alley-1", dec4, "11:10", alley),
      photo("n1", "noodles", dec4, "12:00", lane),
      photo("l3", "lane-2", dec4, "15:00", lane),
    ],
  };
}

async function openShanghai(page: Page, trip: StoredTripJson = shanghaiTrip()): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
  // Says at once if the fake could not be set up as asked.
  await poiAsks(page);
}

const savedPlace = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.places as SavedPlace[]).find((p) => p.id === id);
const savedLog = async (page: Page, id: string) => ((await savedTrip(page)).tripJson.logs as { id: string; placeId?: string; description?: string }[]).find((l) => l.id === id);

// ---- What the screens offer

/** The titles of the logs, as the phone's sheet is named. */
const titles: Record<string, string> = {
  "lane-1": "31.208, 121.464",
  "lane-2": "31.208, 121.464",
  "corner-1": "31.216, 121.456",
  "far-1": "31.230, 121.470",
  "alley-1": "31.224, 121.446",
  "bund-1": "The Bund",
  noodles: "Noodles",
  tea: "31.195, 121.437",
  "lane-note": "31.208, 121.464",
};

/** Where a log's edit form is: on a phone the open sheet holding Save, on a desktop the log's card. */
const formOf = (page: Page, logId: string): Locator =>
  onPhone() ? page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Save", exact: true }) }) : logById(page, logId);

/** Opens the log (on a phone, its sheet) and its edit form, and gives where the form is. */
async function openForm(page: Page, logId: string): Promise<Locator> {
  if (onPhone()) {
    await logById(page, logId).click();
    await page.getByRole("dialog", { name: titles[logId] ?? logId, exact: true }).getByRole("button", { name: "Edit", exact: true }).click();
  } else {
    await logById(page, logId).getByRole("button", { name: "Edit", exact: true }).click();
  }
  const form = formOf(page, logId);
  await expect(saveButton(form)).toBeVisible();
  return form;
}

const todoBox = (form: Locator) => form.getByRole("region", { name: "To do", exact: true }).or(form.getByRole("group", { name: "To do", exact: true }));
const chips = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });
const chip = (where: Locator, name: string) => where.getByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · `) });
const lookUpAgainIn = (where: Locator) => where.getByRole("button", { name: "Look up again", exact: true });
const openInMaps = (where: Locator) => where.getByRole("link", { name: "Open in maps", exact: true });
const seeAll = (where: Locator) => where.getByRole("button", { name: /^See all to do \(\d+\)$/ });
/** The form's "Rename <place>", whatever the place is called. */
const renameAny = (form: Locator) => form.getByRole("button", { name: /^Rename / });
const titleField = (form: Locator) => form.getByLabel("Title", { exact: true });
const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", { name: "Discard your changes?", exact: true }).or(page.getByRole("dialog", { name: "Discard your changes?", exact: true }));
const laneRow = (page: Page) => placeRows(page).filter({ hasText: "14:20" });
const cornerRow = (page: Page) => placeRows(page).filter({ hasText: "16:05" });

/** The form is gone and the list is showing. */
async function expectListShowing(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(todoHeading(page)).toBeVisible();
}

/** The trip's map and cards, with no list and no form. */
async function expectBareTrip(page: Page): Promise<void> {
  await expect(todoHeading(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(todoButton(page)).toBeVisible();
}

/** Makes writing trip.json wait while the page has `holdSaving`, or fail while it has `failSaving`. */
async function installSaveControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    type Control = { holdSaving?: boolean; failSaving?: boolean; releaseSaving?: () => void };
    const control = window as unknown as Control;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = async function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && control.failSaving === true) throw new DOMException("The disk is full (test)", "QuotaExceededError");
      if (this.name === "trip.json" && control.holdSaving === true) {
        await new Promise<void>((resolve) => { control.releaseSaving = resolve; });
      }
      return create.call(this, options);
    };
  });
}

async function releaseSaving(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await page.evaluate(() => {
    const w = window as unknown as { holdSaving: boolean; releaseSaving: () => void };
    w.holdSaving = false;
    w.releaseSaving();
  });
}

/** The colours a block is drawn in: what shows behind it and its borders. */
const colours = async (where: Locator) => [
  await shownBackground(where),
  ...(await where.evaluate((el) => {
    const style = getComputedStyle(el);
    return [
      ...(parseFloat(style.borderTopWidth) > 0 ? [style.borderTopColor] : []),
      ...(parseFloat(style.borderLeftWidth) > 0 ? [style.borderLeftColor] : []),
    ];
  })),
];

// ---- What the box shows

test("a log at a place with candidates shows the To do box under the place, with its row's words and candidates", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const todoOrange = [await shownBackground(todoButton(page)), await todoButton(page).evaluate((el) => getComputedStyle(el).borderTopColor)];
  const form = await openForm(page, "corner-1");

  const box = todoBox(form);
  await expect(box).toBeVisible();
  await expect(box).toContainText("Several places nearby");
  await expect(chips(box)).toHaveText(["Jing'an Corner Café · Café · 14 m", "Changle Road Station · Station · 26 m"]);
  await expect(openInMaps(box)).toBeVisible();
  await expect(seeAll(box)).toHaveText("See all to do (6)");
  // With candidates there is nothing to look up again, and the form's Rename does what "Type a name" would.
  await expect(lookUpAgainIn(box)).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Type a name", exact: true })).toHaveCount(0);

  // Under the place and its Rename link.
  const boxTop = (await box.boundingBox())?.y ?? -Infinity;
  expect(boxTop, "under the place").toBeGreaterThan((await placeButton(form).boundingBox())?.y ?? Infinity);
  expect(boxTop, "under the Rename link").toBeGreaterThan((await renameAny(form).boundingBox())?.y ?? Infinity);
  // In the orange of the to-do list's status line, the to-do button's.
  expect((await colours(box)).some((c) => todoOrange.includes(c)), "drawn in the to-do button's orange").toBe(true);

  await box.scrollIntoViewIfNeeded();
  await shot(page, "todo-in-edit-box.png");
});

test("a place with a single candidate farther than 30 m says so, with the candidate", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "far-1"));

  await expect(box).toContainText("A place nearby, not close enough to be sure");
  await expect(chips(box)).toHaveCount(1);
  await expect(chip(box, "Night Market")).toHaveAccessibleName(/ · 60\u00a0m$/);
  await expect(lookUpAgainIn(box)).toHaveCount(0);
});

test("a place without candidates says no nearby place found, with 'Look up again' and 'Open in maps'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await expect(box).toContainText("No nearby place found");
  await expect(chips(box)).toHaveCount(0);
  await expect(lookUpAgainIn(box)).toBeVisible();
  await expect(lookUpAgainIn(box)).toBeEnabled();
  await expect(openInMaps(box)).toBeVisible();
  await box.scrollIntoViewIfNeeded();
  await shot(page, "todo-in-edit-box-none-found.png");
});

// "or, while a lookup is owed, what looking up says about it"; "Look up again ... shown when the
// list's own would be (no place on the list is owed a lookup, so none is on its way)".
test("while a place on the list is owed a lookup, the box says what looking up says and offers no 'Look up again'", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openShanghai(page, shanghaiTrip({ alley: { ...alley, lookUp: true } }));
  await expectAsks(page, 1);

  const owedBox = todoBox(await openForm(page, "alley-1"));
  await expect(owedBox).toContainText("Waiting");
  await expect(owedBox).not.toContainText("Waiting for network");
  await expect(lookUpAgainIn(owedBox)).toHaveCount(0);
  await cancelButton(formOf(page, "alley-1")).click();
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();

  // The lane is owed nothing: no nearby place found, but nothing to press while the alley is on its way.
  const laneBox = todoBox(await openForm(page, "lane-1"));
  await expect(laneBox).toContainText("No nearby place found");
  await expect(laneBox).not.toContainText(/Waiting|Looking up/);
  await expect(lookUpAgainIn(laneBox)).toHaveCount(0);
});

// "One status line": offline, the rows say "Waiting for network"; the box says what its row says.
test("offline, a place owed a lookup says it waits for the network", async ({ page, context }) => {
  await page.clock.install();
  await poiFromStart(page, { fail: busyFailure });
  await openShanghai(page, shanghaiTrip({ alley: { ...alley, lookUp: true } }));
  await expectAsks(page, 1);
  // Offline when it looks again, a minute later.
  await goOffline(page, context);
  await page.clock.fastForward(61_000);

  const box = todoBox(await openForm(page, "alley-1"));
  await expect(box).toContainText("Waiting for network");
  await expect(lookUpAgainIn(box)).toHaveCount(0);
  await context.setOffline(false);
});

// ---- When it is not shown

// "holds photos at a place on "Name places"": "lane-note" is written by hand at the lane, which is on
// the list through lane-1 and lane-2, and holds no photos.
test("the box is not shown for a titled log, a log at a named place, or a log without photos", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page, shanghaiTrip({ logs: [{ id: "lane-note", time: at(dec4, "16:00"), createdAt: stamp, placeId: "lane", description: "Bought tea" }] }));
  await openTodo(page);
  await expect(laneRow(page), "the lane is on the list").toBeVisible();
  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expectBareTrip(page);
  for (const id of ["noodles", "bund-1", "tea", "lane-note"]) {
    const form = await openForm(page, id);
    await expect(placeButton(form), id).toBeVisible();
    await expect(todoBox(form), id).toHaveCount(0);
    await cancelButton(form).click();
    await expect(saveButton(form)).toHaveCount(0);
    if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();
  }
});

// "shown while the log, as saved, has no title of its own": a title typed but not saved leaves it.
test("a title typed but not saved leaves the box shown", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await titleField(form).fill("Coffee stop");
  await expect(todoBox(form)).toBeVisible();
  await expect(todoBox(form)).toContainText("Several places nearby");
});

// "and the form has neither changed the log's place nor renamed it".
test("changing the log's place in the form hides the box", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await expect(todoBox(form)).toBeVisible();

  await placeButton(form).click();
  await choice(page, "The Bund").click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(placeButton(form)).toContainText("The Bund");
  await expect(todoBox(form)).toHaveCount(0);
});

test("renaming the place in the form hides the box, before Save", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await expect(todoBox(form)).toBeVisible();

  await renameAny(form).click();
  await renameTo(page, "Grandma's lane");
  await expect(saveButton(form)).toBeVisible();
  await expect(todoBox(form)).toHaveCount(0);
});

// ---- Choosing a candidate

// "Choosing a candidate names the place at once, as in the list, apart from the form's Save and
// Cancel: the box goes, and the place shows its new name"; "Cancel keeps it". "Title": the
// placeholder is the title the log has without one of its own.
test("choosing a candidate names the place at once; the box goes, the place, placeholder and Rename show the name, and Cancel keeps it", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");

  await chip(todoBox(form), "Jing'an Corner Café").click();
  await expect(todoBox(form)).toHaveCount(0);
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await expect(placeButton(form)).toContainText("Jing'an Corner Café");
  await expect(titleField(form)).toHaveAttribute("placeholder", "Jing'an Corner Café");
  await expect(renameButton(form, "Jing'an Corner Café")).toBeVisible();
  await expect.poll(async () => (await savedPlace(page, "corner"))?.name, "saved at once").toBe("Jing'an Corner Café");
  expect(await savedPlace(page, "corner")).toEqual({ id: "corner", lat: corner.lat, lng: corner.lng, name: "Jing'an Corner Café", providerId: "osm:N2001", source: "inferred" });

  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  expect((await savedPlace(page, "corner"))?.name, "Cancel keeps the name").toBe("Jing'an Corner Café");
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(todoButton(page)).toHaveText("To do · 5");
  await openTodo(page);
  await expect(cornerRow(page)).toHaveCount(0);
});

test("a candidate chosen, then the description changed and saved, keeps the name and saves the description", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");

  await chip(todoBox(form), "Changle Road Station").click();
  await expect(todoBox(form)).toHaveCount(0);
  await descriptionField(form).fill("Coffee before the metro");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);

  await expect.poll(async () => (await savedLog(page, "corner-1"))?.description).toBe("Coffee before the metro");
  expect(await savedPlace(page, "corner")).toEqual({ id: "corner", lat: corner.lat, lng: corner.lng, name: "Changle Road Station", providerId: "osm:N2002", source: "inferred" });
  expect((await savedLog(page, "corner-1"))?.placeId).toBe("corner");
});

// "A candidate's name is not one of the form's changes: ... back does not ask about it."
test("after choosing a candidate, back closes the form without asking", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await chip(todoBox(form), "Jing'an Corner Café").click();
  await expect(todoBox(form)).toHaveCount(0);

  await page.goBack();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  expect((await savedPlace(page, "corner"))?.name).toBe("Jing'an Corner Café");
});

// "its candidates and "Look up again" wait while the trip has work running"; "Open in maps" never
// waits (photo-import.md, "Dealing with the to-do list"). The work here is a lookup's answer for
// another place being saved.
test("while the trip saves other work, the candidates wait and 'Open in maps' does not", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { byPoint: [{ at: alley, found: [dapuqiao, xintiandi] }], afterMs: 2500 });
  await openShanghai(page, shanghaiTrip({ alley: { ...alley, lookUp: true } }));
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  const box = todoBox(await openForm(page, "corner-1"));
  await expect(chips(box)).toHaveCount(2);

  // The lookup's answer is being saved, and held.
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await expect(chip(box, "Jing'an Corner Café")).toBeDisabled();
  await expect(chip(box, "Changle Road Station")).toBeDisabled();
  await expect(openInMaps(box)).toBeVisible();
  await expect(openInMaps(box)).not.toHaveAttribute("aria-disabled", "true");
  // "It waits only while the form saves, as the trip page's "To do" waits for no other work."
  await expect(seeAll(box)).toBeEnabled();

  await releaseSaving(page);
  await expect(chip(box, "Jing'an Corner Café")).toBeEnabled();
  await expect(chip(box, "Changle Road Station")).toBeEnabled();
});

// ---- Look up again

// "Look up again", which asks about this one place as the list's "Look up again" asks about all of
// them; what looking up says shows in the box.
test("'Look up again' asks about this place only, says it is looking, then offers what was found", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: lane, found: [dapuqiao, xintiandi] }], afterMs: 1500 });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await lookUpAgainIn(box).click();
  await expect(box).toContainText("Looking up");
  const [ask] = await expectAsks(page, 1);
  expect(carried(ask, [lane]), "one ask, about the lane alone").toBe(true);

  await expect(box).toContainText("Several places nearby");
  await expect(chips(box)).toHaveText(["Xintiandi · Attraction · 45 m", "Dapuqiao Station · Station · 64 m"]);
  await expect(lookUpAgainIn(box)).toHaveCount(0);
  expect((await savedPlace(page, "alley"))?.lookUp, "the alley was not marked").toBeUndefined();
  expect((await savedPlace(page, "alley"))?.candidates).toBeUndefined();
});

test("'Look up again' that finds one place within 30 m names it: the box goes and the place shows its name", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: lane, found: [tianzifang] }] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");

  await lookUpAgainIn(todoBox(form)).click();
  await expectAsks(page, 1);
  await expect(todoBox(form)).toHaveCount(0);
  await expect(placeButton(form)).toContainText("Tianzifang");
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Tianzifang");
});

// photo-import.md, "Look up again": "When the marks cannot be saved, the error says so, nothing is
// asked and the button stays."
test("when the mark cannot be saved, the error shows, nothing is asked and 'Look up again' stays", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [tianzifang] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await page.evaluate(() => Object.assign(window, { failSaving: true }));
  await lookUpAgainIn(box).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't save the change");
  await page.waitForTimeout(500);
  expect(await poiAsks(page)).toHaveLength(0);
  await expect(lookUpAgainIn(box)).toBeVisible();
  await expect(box).toContainText("No nearby place found");
  await page.evaluate(() => Object.assign(window, { failSaving: false }));
  expect((await savedPlace(page, "lane"))?.lookUp).toBeUndefined();
});

// "its candidates and "Look up again" wait while the trip has work running".
test("while the mark saves, 'Look up again' waits and 'Open in maps' does not", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));

  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await lookUpAgainIn(box).click();
  // Pressed once, it waits while the save runs.
  await expect(lookUpAgainIn(box)).toBeVisible();
  await expect(lookUpAgainIn(box)).toBeDisabled();
  await expect(openInMaps(box)).toBeVisible();
  await expect(openInMaps(box)).not.toHaveAttribute("aria-disabled", "true");
  await page.waitForTimeout(300);
  expect(await poiAsks(page), "nothing asked before the mark is saved").toHaveLength(0);
  await releaseSaving(page);
  await expectAsks(page, 1);
});

// ---- Open in maps

// "and "Open in maps", as on the row".
test("'Open in maps' opens the same link as the list's row", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await openTodo(page);
  const rowLink = openInMaps(laneRow(page));
  const href = await rowLink.getAttribute("href");
  const target = await rowLink.getAttribute("target");
  expect(href).toBeTruthy();
  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expectBareTrip(page);

  const link = openInMaps(todoBox(await openForm(page, "lane-1")));
  await expect(link).toHaveAttribute("href", href ?? "");
  if (target !== null) await expect(link).toHaveAttribute("target", target);
});

// ---- See all to do

// "at its foot, "See all to do (N)", N being the trip page's to-do count, which closes the form and
// opens the to-do list ... the list it opens has a step of its own, so one back from it shows the map."
test("'See all to do' on an unchanged form closes it and opens the list; one back then shows the map", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await expect(todoButton(page)).toHaveText("To do · 6");
  const form = await openForm(page, "lane-1");

  await seeAll(todoBox(form)).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expectListShowing(page);
  await expect(page.getByRole("heading", { name: "Name places · 4", exact: true })).toBeVisible();
  await shot(page, "todo-in-edit-see-all.png");

  await page.goBack();
  await expectBareTrip(page);
});

// "A form with changes first asks "Discard your changes?", as back does: Discard closes it and opens
// the list, Keep editing stays."
test("'See all to do' on a changed form asks first: Keep editing stays, Discard opens the list without the changes", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await descriptionField(form).fill("Dumplings in the lane");

  await seeAll(todoBox(form)).click();
  await expect(discardDialog(page)).toBeVisible();
  await discardDialog(page).getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(descriptionField(form)).toHaveValue("Dumplings in the lane");
  await expect(todoHeading(page)).toHaveCount(0);

  await seeAll(todoBox(form)).click();
  await discardDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expectListShowing(page);
  expect((await savedLog(page, "lane-1"))?.description).toBeUndefined();

  await page.goBack();
  await expectBareTrip(page);
});

// "Closing the form this way, like any way other than back, takes the list's step with it when the
// form was opened from the list, and the list it opens has a step of its own, so one back from it
// shows the map."
test("'See all to do' from a form 'Type a name' opened leaves one step: one back from the list shows the map", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await openTodo(page);
  await typeAName(laneRow(page)).click();
  await expect(todoHeading(page)).toHaveCount(0);
  const form = formOf(page, "lane-1");
  await expect(saveButton(form)).toBeVisible();

  await seeAll(todoBox(form)).click();
  await expectListShowing(page);

  await page.goBack();
  await expectBareTrip(page);
});

// "It waits only while the form saves."
test("while the form saves, 'See all to do' waits", async ({ page }) => {
  await installSaveControl(page);
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  const box = todoBox(form);
  await expect(seeAll(box)).toBeEnabled();

  await descriptionField(form).fill("Dumplings in the lane");
  await page.evaluate(() => Object.assign(window, { holdSaving: true }));
  await saveButton(form).click();
  await page.waitForFunction(() => typeof (window as unknown as { releaseSaving?: unknown }).releaseSaving === "function");
  await expect(seeAll(box)).toBeVisible();
  await expect(seeAll(box)).toBeDisabled();
  await page.waitForTimeout(300);
  await expect(seeAll(box)).toBeDisabled();

  await releaseSaving(page);
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedLog(page, "lane-1"))?.description).toBe("Dumplings in the lane");
});

// "Discard closes it and opens the list"; "Closing the form this way ... takes the list's step with
// it when the form was opened from the list ... so one back from it shows the map."
test("Discard after 'See all to do' on a changed form 'Type a name' opened shows the list; one back shows the map", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await openTodo(page);
  await typeAName(laneRow(page)).click();
  await expect(todoHeading(page)).toHaveCount(0);
  const form = formOf(page, "lane-1");
  await expect(saveButton(form)).toBeVisible();
  await descriptionField(form).fill("Dumplings in the lane");

  await seeAll(todoBox(form)).click();
  await discardDialog(page).getByRole("button", { name: "Discard", exact: true }).click();
  await expectListShowing(page);
  expect((await savedLog(page, "lane-1"))?.description).toBeUndefined();

  await page.goBack();
  await expectBareTrip(page);
});
