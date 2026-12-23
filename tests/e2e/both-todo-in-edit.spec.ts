import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import {
  boxNameInput, cancelButton, choice, chooser, descriptionField, formPlace, nameInBox, namesHint, okButton, onPhone, openTodo, placeButton, renameButton, renameHint, renameInput,
  saveButton, shot, todoButton, todoHeading,
} from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { goOffline, mapArea } from "./map-helpers";
import { busyFailure, carried, expectAsks, placeRows, poiAsks, poiFromStart, shownBackground, typeAName, type Candidate } from "./poi-helpers";

// The "To do" box in a log's edit form:
// - spec/features/timeline.md, "Editing a log", "To do": a box in the orange of the to-do list's
//   status line, in place of the place field, shown while the log, as saved, has no title of its
//   own and holds photos at a place on "Name places", and the form has neither changed the log's
//   place nor renamed it. It holds, in order: the header "Name this place · <coordinates>"; the
//   place's state in its row's words ("Several places nearby", "A place nearby, not close enough
//   to be sure", with candidates as buttons; "No nearby place found"; "Looking up", "Waiting",
//   "Waiting for network" while owed); a text input "Type a name" with OK and the hint "Names it
//   in every log there (N logs)"; a row of "Open in maps" and "Look up again" (shown when the
//   list's would be and the place has no candidates); at its foot "See all to do (N)", which
//   closes the form (asking first when it has changes) and opens the list, with a step of its own.
//   Choosing a candidate names the place at once, apart from Save and Cancel. "Type a name" names
//   it in the form, applied on Save; the box then stays gone. Candidates and "Look up again" wait
//   while the trip has work running. A candidate's name is not one of the form's changes;
// - spec/features/timeline.md, "Editing a log", "Place": while the box shows, Move is a quiet link
//   "Move to another place" under it; otherwise the field shows the name or coordinates with
//   Rename and Move;
// - spec/features/timeline.md, "Editing a log", "One form is open at a time" (except the form's own
//   "See all to do"); "Layout" (closing the form any way other than back takes the list's step);
// - spec/features/photo-import.md, "Name places" ("In the edit form", "Look up again": when the
//   marks cannot be saved, the error says so, nothing is asked and the button stays).
// The state words' every case is in src/ui/name-state.test.ts; marking one place in
// src/domain/place-names.test.ts ("limited to some places").
//
// What the form is expected to offer, by role and name: a region or group labelled "To do"; in
// it, candidate buttons named as in the list ("Jing'an Corner Café · Café · 14 m"), a text input
// "Type a name" with a button "OK", a button "Look up again", a link "Open in maps", and a button
// "See all to do (N)"; under it, a button or link "Move to another place". The field and the
// Rename input are as edit-helpers.ts says.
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
const seeAll = (where: Locator) => where.getByRole("button", { name: /^See all to do \(\d+\)$/ }).or(where.getByRole("link", { name: /^See all to do \(\d+\)$/ }));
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

test("a log at a place with candidates shows the To do box in the place field's place, with its row's words and candidates", async ({ page }) => {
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
  // With candidates there is nothing to look up again.
  await expect(lookUpAgainIn(box)).toHaveCount(0);
  await expect(boxNameInput(form)).toBeVisible();

  // In the field's place: no field, no Rename or Move beside it; "Move to another place" under the box.
  await expect(renameButton(form)).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Move", exact: true })).toHaveCount(0);
  await expect(placeButton(form)).toHaveText("Move to another place");
  // Both measured in one frame, as the card may still be scrolling into view.
  const gap = await form.evaluate((el) => {
    const boxEl = el.querySelector('[aria-label="To do"]');
    const move = [...el.querySelectorAll("button")].find((b) => b.textContent === "Move to another place");
    return (move?.getBoundingClientRect().top ?? -Infinity) - (boxEl?.getBoundingClientRect().bottom ?? Infinity);
  });
  expect(gap, "Move to another place is under the box").toBeGreaterThanOrEqual(-0.5);
  // A quiet link: regular weight and smaller than the page's text, as "See all to do" is.
  const quiet = await placeButton(form).evaluate((el) => {
    const style = getComputedStyle(el);
    return { weight: Number(style.fontWeight), size: parseFloat(style.fontSize), bodySize: parseFloat(getComputedStyle(document.body).fontSize) };
  });
  expect(quiet.weight, "regular weight").toBeLessThanOrEqual(400);
  expect(quiet.size, "smaller than the page's text").toBeLessThan(quiet.bodySize);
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
test("the box is not shown for a titled log, a log at a named place, or a log without photos: the field shows with Move", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page, shanghaiTrip({ logs: [{ id: "lane-note", time: at(dec4, "16:00"), createdAt: stamp, placeId: "lane", description: "Bought tea" }] }));
  await openTodo(page);
  await expect(laneRow(page), "the lane is on the list").toBeVisible();
  await page.getByRole("button", { name: "Back to the trip" }).click();
  await expectBareTrip(page);
  for (const id of ["noodles", "bund-1", "tea", "lane-note"]) {
    const form = await openForm(page, id);
    await expect(formPlace(form), id).toBeVisible();
    await expect(placeButton(form), id).toHaveText("Move");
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
test("choosing a place with 'Move to another place' hides the box", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await expect(todoBox(form)).toBeVisible();

  await placeButton(form).click();
  await expect(chooser(page)).toBeVisible();
  await choice(page, "The Bund").click();
  await expect(chooser(page)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("The Bund");
  await expect(todoBox(form)).toHaveCount(0);
  await expect(placeButton(form)).toHaveText("Move");
});

// "OK, or Enter, names the place as Rename does: in the form ... The box then goes ...; the field
// shows the typed name with Rename and Move."
test("naming the place with the box's 'Type a name' and OK hides the box before Save; the field shows the name with Rename and Move", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await expect(todoBox(form)).toBeVisible();

  await boxNameInput(form).fill("Grandma's lane");
  await okButton(todoBox(form)).click();
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await expect(todoBox(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Grandma's lane");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
  expect((await savedPlace(page, "lane"))?.name, "nothing saved before Save").toBeUndefined();
});

// ---- Choosing a candidate

// "Choosing a candidate names the place at once, as in the list, apart from the form's Save and
// Cancel: the box goes, and the place shows its new name"; "Cancel keeps it". "Title": the
// placeholder is the title the log has without one of its own.
test("choosing a candidate names the place at once; the box goes, the field and placeholder show the name with Rename and Move, and Cancel keeps it", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");

  await chip(todoBox(form), "Jing'an Corner Café").click();
  await expect(todoBox(form)).toHaveCount(0);
  await expect(saveButton(form), "the form stays open").toBeVisible();
  await expect(formPlace(form)).toContainText("Jing'an Corner Café");
  await expect(titleField(form)).toHaveAttribute("placeholder", "Jing'an Corner Café");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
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

test("'Look up again' that finds one place within 30 m offers it, and choosing it names the place", async ({ page }) => {
  await poiFromStart(page, { byPoint: [{ at: lane, found: [tianzifang] }] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");

  await lookUpAgainIn(todoBox(form)).click();
  await expectAsks(page, 1);
  await expect(todoBox(form)).toContainText("A place nearby");
  await expect(chips(todoBox(form))).toHaveText(["Tianzifang · Attraction · 12 m"]);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
  await todoBox(form).scrollIntoViewIfNeeded();
  await shot(page, "place-section-one-close.png");

  await chip(todoBox(form), "Tianzifang").click();
  await expect(todoBox(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Tianzifang");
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

// ---- The box in the field's place: its header, "Type a name", and its order

/** Whether `a` comes before `b` in the page. */
const precedes = async (a: Locator, b: Locator) =>
  a.evaluate((x, y) => (x.compareDocumentPosition(y as Node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, await b.elementHandle());
/**
 * Where `a` and `b` are, read in one go from the same frame. Read one after the other, a list still
 * scrolling to the open log (smoothly) moves `b` between the two reads, by a few pixels.
 */
const rects = async (a: Locator, b: Locator) => {
  const other = await b.elementHandle();
  return a.evaluate((ea, eb) => [ea, eb].map((e) => { const r = e.getBoundingClientRect(); return { y: r.y, height: r.height }; }), other);
};
/** `a` ends above where `b` starts. */
async function expectAbove(a: Locator, b: Locator, what: string): Promise<void> {
  const [ra, rb] = await rects(a, b);
  if (!ra || !rb) throw new Error("not on screen");
  expect(ra.y + ra.height, what).toBeLessThanOrEqual(rb.y + 1);
}
/** `a` and `b` share a line. */
async function expectSameRow(a: Locator, b: Locator, what: string): Promise<void> {
  const [ra, rb] = await rects(a, b);
  if (!ra || !rb) throw new Error("not on screen");
  expect(ra.y < rb.y + rb.height && rb.y < ra.y + ra.height, what).toBe(true);
}
const header = (box: Locator) => box.getByText(/^Name this place · /i);
/** The box's "Type a name", given the box. */
const nameInput = (box: Locator) => box.getByRole("textbox", { name: "Type a name", exact: true });

// "the header "Name this place · 40.009, 116.463", with the place's coordinates".
test("the box's header names the place's coordinates", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "corner-1"));
  await expect(header(box)).toHaveText(/^Name this place · 31\.216, 121\.456$/i);
});

// "It holds, in order": the header; the state and the candidates; "Type a name" with OK, and under
// it the hint; a row of "Open in maps" and "Look up again"; at its foot "See all to do (N)".
test("the box holds, in order, the header, the state, 'Type a name' with OK and its hint, 'Open in maps' and 'Look up again' in a row, and 'See all to do'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));
  const state = box.getByText("No nearby place found", { exact: true });
  const input = nameInput(box);
  const ok = okButton(box);
  const hint = box.getByText(namesHint(3), { exact: true });
  const order: [string, Locator][] = [
    ["header", header(box)], ["state", state], ["Type a name", input], ["OK", ok], ["hint", hint], ["Open in maps", openInMaps(box)], ["Look up again", lookUpAgainIn(box)], ["See all to do", seeAll(box)],
  ];
  for (const [name, el] of order) await expect(el, name).toBeVisible();
  for (const [i, [after, b]] of order.entries()) {
    const previous = order[i - 1];
    if (!previous) continue;
    const [before, a] = previous;
    expect(await precedes(a, b), `${before} before ${after}`).toBe(true);
  }
  await expectAbove(header(box), state, "the header above the state");
  await expectAbove(state, input, "the state above 'Type a name'");
  await expectSameRow(input, ok, "OK beside 'Type a name'");
  await expectAbove(input, hint, "the hint under 'Type a name'");
  await expectAbove(hint, openInMaps(box), "the smaller buttons under the hint");
  await expectSameRow(openInMaps(box), lookUpAgainIn(box), "'Open in maps' and 'Look up again' in one row");
  await expectAbove(openInMaps(box), seeAll(box), "'See all to do' at the foot");
  await expectAbove(lookUpAgainIn(box), seeAll(box), "'See all to do' at the foot");
});

test("with candidates, the box holds the header, the state, the candidates, then 'Type a name'", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "corner-1"));
  const state = box.getByText("Several places nearby", { exact: true });
  expect(await precedes(header(box), state), "header before the state").toBe(true);
  expect(await precedes(state, chips(box).first()), "the state before the candidates").toBe(true);
  expect(await precedes(chips(box).last(), nameInput(box)), "the candidates before 'Type a name'").toBe(true);
  expect(await precedes(nameInput(box), openInMaps(box)), "'Type a name' before 'Open in maps'").toBe(true);
  await expectAbove(header(box), chips(box).first(), "the header above the candidates");
  await expectAbove(chips(box).last(), nameInput(box), "the candidates above 'Type a name'");
  await box.scrollIntoViewIfNeeded();
  await shot(page, "place-section-several.png");
});

test("the box with no nearby place found is as wide as the form's fields (screenshot)", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  const box = todoBox(form);
  await expect(header(box)).toHaveText(/^Name this place · 31\.208, 121\.464$/i);
  await expect(nameInput(box)).toBeVisible();
  // In the field's place, as wide as the form's other fields, however little it holds.
  const [boxWidth, fieldWidth] = [(await box.boundingBox())?.width ?? 0, (await descriptionField(form).boundingBox())?.width ?? 0];
  expect(Math.abs(boxWidth - fieldWidth), "as wide as the description").toBeLessThan(1);
  await box.scrollIntoViewIfNeeded();
  await shot(page, "place-section-none.png");
});

// "the hint "Names it in every log there (3 logs)", counted as Rename's".
test("the box's hint counts the logs at the place: '3 logs' for the lane, '1 log' for the corner", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  // The lane has lane-1, Noodles and lane-2.
  await expect(todoBox(await openForm(page, "lane-1"))).toContainText(namesHint(3));
  await cancelButton(formOf(page, "lane-1")).click();
  await expect(saveButton(formOf(page, "lane-1"))).toHaveCount(0);
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();

  const box = todoBox(await openForm(page, "corner-1"));
  await expect(box).toContainText(namesHint(1));
  await expect(box).not.toContainText("1 logs");
});

// "OK waits while nothing but spaces is typed."
test("the box's OK waits while nothing or only spaces are typed", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const box = todoBox(await openForm(page, "lane-1"));
  await expect(nameInput(box)).toHaveValue("");
  await expect(okButton(box)).toBeDisabled();
  await nameInput(box).fill("   ");
  await expect(okButton(box)).toBeDisabled();
  await nameInput(box).fill("  Lane  ");
  await expect(okButton(box)).toBeEnabled();
});

// "OK, or Enter, names the place as Rename does: in the form, applied on Save, undone by Cancel."
test("Enter in the box names the place in the form, like OK, without saving it", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");
  await boxNameInput(form).press("Enter");

  await expect(todoBox(form)).toHaveCount(0);
  await expect(saveButton(form), "Enter does not save the form").toBeVisible();
  await expect(formPlace(form)).toContainText("Grandma's lane");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "lane"))?.name, "nothing saved before Save").toBeUndefined();
});

test("a name given in the box applies on Save, in every log at the place, and takes it off the list", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  await expect(todoButton(page)).toHaveText("To do · 6");
  const form = await openForm(page, "lane-1");
  await nameInBox(form, "Grandma's lane");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);

  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Grandma's lane");
  for (const id of ["lane-1", "noodles", "lane-2"]) expect((await savedLog(page, id))?.placeId, id).toBe("lane");
  await expect(logById(page, "lane-1")).toContainText("Grandma's lane");
  await expect(logById(page, "lane-2")).toContainText("Grandma's lane");
  // The lane's three photos are no longer to do.
  await expect(todoButton(page)).toHaveText("To do · 3");
});

test("Cancel undoes a name given in the box: nothing is saved and the box shows again", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await nameInBox(form, "Grandma's lane");
  await cancelButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
  if (onPhone()) await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(page.getByText("Grandma's lane")).toHaveCount(0);

  const again = await openForm(page, "lane-1");
  await expect(todoBox(again)).toBeVisible();
  await expect(boxNameInput(again)).toHaveValue("");
});

// "A name typed and not confirmed is one of the form's changes: Save applies it as OK would".
test("a name typed in the box but not confirmed is applied by Save", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Grandma's lane");
});

// "Typed text goes with the box: once a candidate chosen, or a lookup, names the place, Save keeps that name."
test("text typed in the box, then a candidate chosen: Save keeps the candidate's name", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "corner-1");
  await boxNameInput(form).fill("Typed corner");
  await chip(todoBox(form), "Jing'an Corner Café").click();
  await expect(todoBox(form)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "corner"))?.name).toBe("Jing'an Corner Café");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "corner"))?.name, "the typed text is not applied").toBe("Jing'an Corner Café");
});

// "... and back asks about it."
test("back with a name typed in the box but not confirmed asks 'Discard your changes?'; Keep editing keeps it", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");

  await page.goBack();
  await expect(discardDialog(page)).toBeVisible();
  await discardDialog(page).getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(boxNameInput(form)).toHaveValue("Grandma's lane");
  await expect(saveButton(form)).toBeVisible();
});

// "Escape there cancels the form, as it does from any of the form's fields."
test("Escape in the box's 'Type a name' cancels the form, saving nothing", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await boxNameInput(form).fill("Grandma's lane");
  await boxNameInput(form).press("Escape");

  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(discardDialog(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  expect((await savedPlace(page, "lane"))?.name).toBeUndefined();
});

// "The box then goes ... and stays gone even if Rename then empties the name"; Rename's input holds
// "a name given earlier in the form"; "An empty name leaves the place unnamed, shown by its coordinates."
test("after naming in the box, Rename holds that name, and emptying it shows the coordinates without bringing the box back", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "lane-1");
  await nameInBox(form, "Grandma's lane");

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("Grandma's lane");
  await expect(form).toContainText(renameHint(3));
  await renameInput(form).fill("");
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);

  await expect(todoBox(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("31.208, 121.464");
  await expect(formPlace(form)).not.toContainText("Grandma's lane");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");
});

// "shown while the log, as saved, has no title of its own": a titled log at an unnamed place shows
// the field, by its coordinates, with Rename and Move; Rename holds the place's own name, none.
test("a titled log at an unnamed place shows the field by its coordinates with Rename and Move, not the box", async ({ page }) => {
  await poiFromStart(page, { otherwise: [] });
  await openShanghai(page);
  const form = await openForm(page, "noodles");
  await expect(todoBox(form)).toHaveCount(0);
  await expect(boxNameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("31.208, 121.464");
  await expect(renameButton(form)).toBeVisible();
  await expect(placeButton(form)).toHaveText("Move");

  await renameButton(form).click();
  await expect(renameInput(form)).toHaveValue("");
  await expect(form).toContainText(renameHint(3));
  await renameInput(form).fill("Noodle lane");
  await okButton(form).click();
  await expect(renameInput(form)).toHaveCount(0);
  await expect(formPlace(form)).toContainText("Noodle lane");
  await saveButton(form).click();
  await expect(saveButton(form)).toHaveCount(0);
  await expect.poll(async () => (await savedPlace(page, "lane"))?.name).toBe("Noodle lane");
});
