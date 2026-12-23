// Shared steps for editing a log and dealing with the to-do list (spec/features/timeline.md,
// "Editing a log"; spec/features/photo-import.md, "Dealing with the to-do list";
// spec/features/map.md, "Editing a place"). A trip is written straight into the browser's file
// storage, in the layout of spec/trip-format.md, so each test starts from an exact state; what the
// app saved is read back the same way.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - a button "Edit" in the phone's sheet head and in each desktop card. While a form is open the
//   phone's sheet head shows "Cancel" and "Save" in place of "Close" (and "Edit"); on a desktop
//   the card shows "Cancel" and "Save";
// - the form's fields are labelled "Date", "Time" (the browser's own date and time inputs, read in
//   the log's zone) and "Description" (a text area). Under the time, one line: "Follows the first
//   photo until you set it." or "Set by you. It is kept when later imports add photos.", with a
//   button or link "Use the first photo's time" when the log has photos and its time is set;
// - the place is a field, a group named "Place" (a fieldset with the legend "Place", or an element
//   with role group labelled "Place"), showing the place's name or coordinates, the name to find
//   with "No point on the map", or "No place", with the buttons "Rename" (only for a place on the
//   map) and "Move" beside it. While the form shows the "To do" box (a region labelled "To do"), the
//   box is shown in the field's place and Move is a quiet link or button "Move to another place"
//   under it. Move opens
//   a dialog "Choose a place": a button "Pick a point on the map", then one choice per place with a
//   log (a button, option or radio whose name starts with the place's name and holds "2 logs" or
//   "1 log"), the current one marked (aria-current, aria-selected, aria-checked or aria-pressed);
// - picking shows "Tap the map to pick a point" with a "Cancel" button. A tap on the map puts the
//   red preview pin there (the image "Place being added", as in add-place-helpers.ts), and the bar
//   then shows the point: its coordinates with a button "Use this point"; or, for a marker tapped
//   or a point within a few metres of a place with a log, "At <name>" ("At the place at
//   <coordinates>" for one with no name) with a button "Use this place". Its words are in a polite
//   live region (aria-live="polite" or role "status"). Nothing is used until one of those buttons
//   is pressed (spec/features/map.md, "Picking a point");
// - the form's Rename opens, under the field, a text input labelled "Name" holding the place's name
//   as the form has it, with a button "OK" and the hint "Renames it in every log there (N logs)"
//   ("1 log" for one). The "To do" box holds a text input labelled "Type a name" with a button "OK"
//   and the hint "Names it in every log there (N logs)";
// - the map's pin card has a button "Rename" that opens a dialog that says "Renames it in N logs."
//   ("1 log." for one) with a field "Name" and the buttons "Rename" and "Cancel";
// - each photo of the log is a toggle (a checkbox, or a button with aria-pressed) named "Select
//   photo N, HH:MM"; with photos selected, a button "Move N to…" opens a dialog "Move N photos to"
//   ("Move 1 photo to") whose choices are buttons: "A new log at <place>" (or "A new log with no
//   place"), then the logs nearest in time, each with its title, date, times and photo count. With
//   every photo selected, "Move N to…" is disabled and "A log keeps at least one photo." shows;
// - a log with photos whose time the user set shows "set by you" beside its time, on its card and
//   in its sheet;
// - the to-do list's "No place" group holds a radio group "Group photos taken within" with radios
//   "Off", "5 min" and "30 min" (and one more, "10 min", for a gap a newer app wrote), and a hint;
//   each of its rows has "Give it a place". Each "Time may be wrong" row has "Time is right" and
//   "Edit time". An "Estimated place" group has, per log, "Confirm <place>".
import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { boxesNow } from "./layout-helpers";
import { tapAt, type Point } from "./pick-helpers";

export const onPhone = () => test.info().project.name === "phone";

/** "2026-10-01T02:00:00Z" for 10:00 on 1 October 2026 at +08:00. */
export function utc(hhmm: string, date = "2026-10-01"): string {
  return new Date(Date.parse(`${date}T${hhmm}:00+08:00`)).toISOString().replace(".000Z", "Z");
}
const at = (hhmm: string, date?: string) => ({ instant: utc(hhmm, date), zone: "+08:00", zoneSource: "metadata" });

// Places in Taipei: a temple, a garden about 3.7 km north of it, and an old pier no log is at.
const temple = { id: "temple", lat: 25.0333, lng: 121.5, name: "Temple", source: "search" };
const garden = { id: "garden", lat: 25.0667, lng: 121.5, name: "Garden", source: "search" };
const oldPier = { id: "pier", lat: 25.1, lng: 121.6, name: "Old pier", source: "manual" };
const present = (p: { lat: number; lng: number }) => ({ kind: "present", lat: p.lat, lng: p.lng });
const absent = { kind: "absent" };

export interface EditLog {
  id: string;
  time: { instant: string; zone: string; zoneSource: string };
  createdAt: string;
  placeId?: string;
  description?: string;
  todo?: string[];
  timeSetByUser?: boolean;
  placeSetByUser?: boolean;
  photosSetByUser?: boolean;
}
export interface EditPhoto {
  id: string;
  logId: string;
  contentHash: string;
  time: { instant: string; zone: string; zoneSource: string };
  timeSource: string;
  coords: { kind: string; lat?: number; lng?: number };
  estimated?: string;
}
export interface EditTrip {
  schemaVersion: number;
  trip: { id: string; name: string; homeZone: string; unplacedGapMinutes?: number };
  places: { id: string; lat: number; lng: number; name?: string; source: string }[];
  logs: EditLog[];
  photos: EditPhoto[];
}

const log = (id: string, hhmm: string, fields: Partial<EditLog> = {}): EditLog => ({ id, time: at(hhmm), createdAt: utc("09:00"), ...fields });
let n = 0;
const photo = (id: string, logId: string, hhmm: string, fields: Partial<EditPhoto> = {}): EditPhoto => {
  n += 1;
  return { id, logId, contentHash: String(n).padStart(12, "0").padEnd(64, "a"), time: at(hhmm), timeSource: "metadata", coords: present(temple), ...fields };
};

/**
 * A day in Taipei on Thursday 1 October 2026:
 * - morning, Temple, 10:00 – 10:20: three photos, the 10:10 one estimated;
 * - lunch, Garden, 12:00: one photo;
 * - burst, no place, 15:00 – 15:04: two photos, on the to-do list;
 * - late, no place, 15:20: one photo, on the to-do list;
 * - filetime, Garden, 18:00: one photo whose time came from the file, on the to-do list;
 * - note, Temple, 19:00: written by hand, "Tea", no photos.
 * The trip's to-do count is 5 photos: 3 with no place, 1 with a file time, 1 estimated.
 */
export const editTrip: EditTrip = {
  schemaVersion: 1,
  trip: { id: "taipei-edit", name: "Taipei edits", homeZone: "Asia/Taipei" },
  places: [temple, garden, oldPier],
  logs: [
    log("morning", "10:00", { placeId: "temple" }),
    log("lunch", "12:00", { placeId: "garden" }),
    log("burst", "15:00", { todo: ["no-place"] }),
    log("late", "15:20", { todo: ["no-place"] }),
    log("filetime", "18:00", { placeId: "garden", todo: ["time-from-file"] }),
    log("note", "19:00", { placeId: "temple", description: "Tea" }),
  ],
  photos: [
    photo("m1", "morning", "10:00"),
    photo("m2", "morning", "10:10", { coords: absent, estimated: "neighbours" }),
    photo("m3", "morning", "10:20"),
    photo("l1", "lunch", "12:00", { coords: present(garden) }),
    photo("b1", "burst", "15:00", { coords: absent }),
    photo("b2", "burst", "15:04", { coords: absent }),
    photo("z1", "late", "15:20", { coords: absent }),
    photo("f1", "filetime", "18:00", { coords: present(garden), timeSource: "file" }),
  ],
};

/** `editTrip` with some logs changed; a field given as undefined is left out. */
export function withLogs(changes: Record<string, { [K in keyof EditLog]?: EditLog[K] | undefined }>, base: EditTrip = editTrip): EditTrip {
  const change = (l: EditLog): EditLog => JSON.parse(JSON.stringify({ ...l, ...changes[l.id] })) as EditLog;
  return { ...base, logs: base.logs.map((l) => (changes[l.id] ? change(l) : l)) };
}

/** Writes the trip, with a copy of a fixture photo for each of its photos, and opens it. */
export async function openEditTrip(page: Page, trip: EditTrip = editTrip): Promise<void> {
  const copies = Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"]));
  await storeTrip(page, trip as unknown as StoredTripJson, copies);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

/** The saved trip, read straight from the browser's file storage. */
export const saved = async (page: Page): Promise<EditTrip> => (await savedTrip(page)).tripJson as unknown as EditTrip;
export const savedLog = async (page: Page, id: string): Promise<EditLog | undefined> => (await saved(page)).logs.find((l) => l.id === id);
export const savedPhoto = async (page: Page, id: string): Promise<EditPhoto | undefined> => (await saved(page)).photos.find((p) => p.id === id);

/** Where a log is read and edited: the phone's sheet, named by the log's title, or the desktop's card. */
export const surface = (page: Page, logId: string, title: string): Locator =>
  onPhone() ? page.getByRole("dialog", { name: title, exact: true }) : logById(page, logId);

export const editButton = (where: Locator) => where.getByRole("button", { name: "Edit", exact: true });
export const saveButton = (where: Locator) => where.getByRole("button", { name: "Save", exact: true });
export const cancelButton = (where: Locator) => where.getByRole("button", { name: "Cancel", exact: true });

/** Opens the log (on a phone, its sheet) and its edit form. Returns where the form is. */
export async function openEdit(page: Page, logId: string, title: string): Promise<Locator> {
  if (onPhone()) await logById(page, logId).click();
  const where = surface(page, logId, title);
  await editButton(where).click();
  await expect(saveButton(where)).toBeVisible();
  return where;
}

/** Saves the form and waits for it to close. */
export async function save(where: Locator): Promise<void> {
  await saveButton(where).click();
  await expect(saveButton(where)).toHaveCount(0);
}

export const dateField = (where: Locator) => where.getByLabel("Date", { exact: true });
export const timeField = (where: Locator) => where.getByLabel("Time", { exact: true });
export const descriptionField = (where: Locator) => where.getByLabel("Description", { exact: true });
export const followsHint = "Follows the first photo until you set it.";
export const setHint = "Set by you. It is kept when later imports add photos.";
export const firstPhotoTime = (where: Locator) =>
  where.getByRole("button", { name: "Use the first photo's time", exact: true }).or(where.getByRole("link", { name: "Use the first photo's time", exact: true }));

/** The form's place field: the place's name or coordinates, with Rename and Move. */
export const formPlace = (where: Locator) => where.getByRole("group", { name: "Place", exact: true });
/** The form's way to another place: "Move" beside the field, or "Move to another place" under the "To do" box. */
export const placeButton = (where: Locator) =>
  where
    .getByRole("button", { name: "Move", exact: true })
    .or(where.getByRole("button", { name: "Move to another place", exact: true }))
    .or(where.getByRole("link", { name: "Move to another place", exact: true }));
export const chooser = (page: Page) => page.getByRole("dialog", { name: "Choose a place", exact: true });
export const pickPoint = (page: Page) => chooser(page).getByRole("button", { name: "Pick a point on the map", exact: true });
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A place offered in "Choose a place". */
export const choice = (page: Page, place: string) => {
  const name = new RegExp(`^${escapeRe(place)}\\b`);
  return chooser(page).getByRole("button", { name }).or(chooser(page).getByRole("option", { name })).or(chooser(page).getByRole("radio", { name }));
};
/** Every place offered in "Choose a place", in order, without "Pick a point on the map". */
export const choices = (page: Page) =>
  chooser(page)
    .getByRole("button")
    .or(chooser(page).getByRole("option"))
    .or(chooser(page).getByRole("radio"))
    .filter({ hasText: /\b\d+ logs?\b/ });
/** Whether a choice is marked as the current one, for assistive technology. */
export const isMarkedCurrent = (el: Locator) =>
  el.evaluate((e) => ["aria-current", "aria-selected", "aria-checked", "aria-pressed"].some((a) => !["", "false", null].includes(e.getAttribute(a))));
export const pickBar = (page: Page) => page.getByText("Tap the map to pick a point", { exact: true });
/** The bar's button that uses a tapped point. */
export const useThisPoint = (page: Page) => page.getByRole("button", { name: "Use this point", exact: true });
/** The bar's button that uses the place a tapped marker, or a point beside it, is. */
export const useThisPlace = (page: Page) => page.getByRole("button", { name: "Use this place", exact: true });
/**
 * The picking bar, found by its words before a tap and by its Use button after one: the nearest
 * block around them that holds a Cancel button.
 */
export const pickingBar = (page: Page) =>
  pickBar(page).or(useThisPoint(page)).or(useThisPlace(page)).first().locator("xpath=ancestor::*[.//button[normalize-space(.)='Cancel']][1]");
/** The picking bar's Cancel. */
export const pickCancel = (page: Page) => pickingBar(page).getByRole("button", { name: "Cancel", exact: true });
/**
 * Picks the point at `at` while picking: taps it, sees the bar wait for "Use this point" (or "Use
 * this place", for a point at a place the trip has), and uses it, which ends picking.
 */
export async function pickPointAt(page: Page, at: Point): Promise<void> {
  await tapAt(page, at);
  const use = useThisPoint(page).or(useThisPlace(page));
  await expect(use, "the tapped point waits to be used").toBeVisible();
  await use.click();
  await expect(pickingBar(page)).toHaveCount(0);
}

/** The form's Rename, beside the place field. */
export const renameButton = (where: Locator) => where.getByRole("button", { name: "Rename", exact: true });
/** The text input the form's Rename opens under the field. */
export const renameInput = (where: Locator) => where.getByRole("textbox", { name: "Name", exact: true });
/** The OK beside an open input of the place: Rename's or the "To do" box's "Type a name". */
export const okButton = (where: Locator) => where.getByRole("button", { name: "OK", exact: true });
const logsCount = (n: number) => `${String(n)} ${n === 1 ? "log" : "logs"}`;
/** Rename's hint in the form: "Renames it in every log there (3 logs)". */
export const renameHint = (n: number) => `Renames it in every log there (${logsCount(n)})`;
/** The "To do" box's hint under "Type a name": "Names it in every log there (3 logs)". */
export const namesHint = (n: number) => `Names it in every log there (${logsCount(n)})`;
/** Renames the place in the form, as far as the form goes: Rename, the name, OK. */
export async function renameInForm(where: Locator, name: string): Promise<void> {
  await renameButton(where).click();
  await renameInput(where).fill(name);
  await okButton(where).click();
  await expect(renameInput(where)).toHaveCount(0);
}
/** The form's "To do" box (spec/features/timeline.md, "Editing a log", "To do"). */
export const formTodoBox = (where: Locator) => where.getByRole("region", { name: "To do", exact: true }).or(where.getByRole("group", { name: "To do", exact: true }));
/** The "To do" box's own "Type a name". */
export const boxNameInput = (where: Locator) => formTodoBox(where).getByRole("textbox", { name: "Type a name", exact: true });
/** Names the place from the "To do" box, as far as the form goes: the name, OK; the box goes. */
export async function nameInBox(where: Locator, name: string): Promise<void> {
  await boxNameInput(where).fill(name);
  await okButton(formTodoBox(where)).click();
  await expect(formTodoBox(where)).toHaveCount(0);
}
/** The pin card's rename step. */
export const renameStep = (page: Page) => page.getByRole("dialog").filter({ hasText: /Renames it in \d+ logs?\./ });
export async function renameTo(page: Page, name: string): Promise<void> {
  await renameStep(page).getByLabel("Name", { exact: true }).fill(name);
  await renameStep(page).getByRole("button", { name: "Rename", exact: true }).click();
  await expect(renameStep(page)).toHaveCount(0);
}

/** A photo of the form, by its time ("10:20"). */
export const photoToggle = (where: Locator, hhmm: string) => {
  const name = new RegExp(`^Select photo \\d+, ${hhmm}\\b`);
  return where.getByRole("checkbox", { name }).or(where.getByRole("button", { name }));
};
export const photoToggles = (where: Locator) => where.getByRole("checkbox", { name: /^Select photo / }).or(where.getByRole("button", { name: /^Select photo / }));
export const moveButton = (where: Locator) => where.getByRole("button", { name: /^Move \d+ to(…|\.\.\.)$/ });
export const moveDialog = (page: Page, count: number) => page.getByRole("dialog", { name: `Move ${String(count)} ${count === 1 ? "photo" : "photos"} to`, exact: true });

/** The to-do button on the trip page, "To do · 5". */
export const todoButton = (page: Page) => page.getByRole("button", { name: /^To do · \d+$/ });
export const todoHeading = (page: Page) => page.getByRole("heading", { name: "To do", exact: true });
/** A group of the to-do list, by its heading ("No place · 3"): the nearest block holding its rows. */
const todoGroup = (page: Page, heading: RegExp) => page.getByRole("heading", { name: heading }).locator("xpath=ancestor::*[.//li][1]");
export const noPlace = (page: Page) => todoGroup(page, /^No place · \d+$/);
export const timeMayBeWrong = (page: Page) => todoGroup(page, /^Time may be wrong · \d+$/);
export const estimatedPlace = (page: Page) => todoGroup(page, /^Estimated place · \d+$/);
export const gapControl = (page: Page) => page.getByRole("radiogroup", { name: "Group photos taken within" });
export async function openTodo(page: Page): Promise<void> {
  await todoButton(page).click();
  await expect(todoHeading(page)).toBeVisible();
}
export const backToTrip = (page: Page) => page.getByRole("button", { name: "Back to the trip" }).click();

/**
 * A to-do row's buttons sit on a line of their own under its photos and words, the full width of
 * the row, each with its words on one line (spec/features/photo-import.md, "Dealing with the
 * to-do list"). `controls` are the row's buttons and links to check, by name; a candidate's may
 * wrap and is left out by the caller. `words` is the row's last line of words above its buttons,
 * by default its day line.
 */
export async function expectButtonsOnOwnLine(row: Locator, controls: readonly string[], words: RegExp | string = /^Day \d+ · /): Promise<void> {
  const dayWords = row.getByText(words).last();
  for (const name of controls) {
    const control = row.getByRole(/^Open in maps$/.test(name) ? "link" : "button", { name, exact: true });
    await expect(control).toBeVisible();
    // Read together, so a list still scrolling cannot move one between the reads.
    const [day, rowBox, box] = await boxesNow(dayWords, row, control);
    if (!day || !rowBox || !box) throw new Error(`${name} or its row is not on screen`);
    expect(box.y, `${name} is under the row's words`).toBeGreaterThanOrEqual(day.y + day.height);
    expect(box.x + box.width, `${name} is inside the row`).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
    const lines = await control.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
    });
    expect(lines, `${name} keeps its words on one line`).toBe(1);
  }
  // The first button starts at the row's left, under the photos, not beside them.
  const [day, first] = await boxesNow(dayWords, row.getByRole("button").or(row.getByRole("link")).first());
  if (!day || !first) throw new Error("no first button");
  expect(first.x, "the buttons start under the photos").toBeLessThan(day.x - 20);
}

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
}
