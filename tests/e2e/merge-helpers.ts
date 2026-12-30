// Shared steps for merging logs by hand (spec/features/timeline.md, "Merging logs"). The trip is
// written straight into the browser's file storage (as edit-helpers.ts does), so each test starts
// from an exact state; what the app saved is read back the same way.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - the trip menu ("Trip menu") has a button "Merge logs…". It is disabled (or absent) while the
//   trip has fewer than two logs that can be merged, while work runs, while a form is open, while
//   "Add a place" or "Find points with an assistant" is open, while the to-do list is open, and
//   while a point is picked. It is not in the demo's menu;
// - a log's edit form has, at its foot, a button "Merge with…" for a log that can be merged (at
//   least one photo and no place to find: a place, or none) while the trip has two or more such
//   logs, at least one of them with a place; absent otherwise. It
//   is disabled while the form has changes, and the form then shows "Save or cancel your changes
//   first";
// - while choosing (spec/features/timeline.md, "Choosing logs"), every card ([data-log-id]) holds
//   one checkbox, whose accessible name holds the log's title and time ("Yu Garden, 10:00"); its
//   checked state is the choice. Logs that cannot be merged (written by hand, without a place) get
//   one too, since they can be deleted. Tapping a phone's card, or a desktop card's title, ticks or
//   unticks it;
// - the bar holds a button "Merge N logs" ("Merge 1 log", "Merge 0 logs" are fine too while it
//   waits), disabled unless the choice can be merged, a button "Delete" and a button "Cancel".
//   One line above the buttons says why Merge waits, in the spec's exact words and with no full
//   stop: "Choose two or more logs one after another", "The Bund at 08:00 has no photos",
//   "Dumpling shop at 08:30 has no point on the map", "The Bund on Day 1 at 08:00 has no photos
//   and 1 more can't be merged", "Teahouse at 13:00 is between them", "Yu Garden at 11:00 and 2
//   more are between them", "Teahouse on Day 1 at 13:00 and 2 more are between them", "Choose at
//   least one log with a place". Logs at different places one after another can be merged, so no
//   line names places;
// - "Merge N logs" opens a dialog (or alertdialog) named "Merge N logs into one?", showing the
//   place's name, the day ("Thu 1 Oct"), the time ("10:00", with "set by you" when the user's),
//   "N photos", "N estimated" when any are, and the description; with buttons "Merge" and
//   "Cancel". While the save runs, Cancel waits and Escape and back do nothing;
// - when the chosen logs are at more than one place, the dialog holds a radio group ("Keep which
//   place?"), one radio per place in it and none when there is one place. Each radio's accessible
//   name holds the place's name, or its coordinates ("31.240, 121.486") when it has none, then
//   "N photos" (the chosen logs' photos there; "1 photo" is fine) and "from HH:MM" (its first
//   chosen log's time), as "FamilyMart · 3 photos · from 10:00". The default is checked; the
//   preview (place, "N estimated") follows the checked radio;
// - when more than one time is offered, the dialog holds a second group ("Keep which time?", a
//   fieldset with that legend or a radiogroup with that name) right after the place's and before
//   the lines on names and distance, one radio per time, in time order, none when one time is
//   offered. Each radio's accessible name is the time, with its day first when the times offered
//   are not all on one day, then where it comes from: "18:00 · set by you", "14:02 · first photo",
//   "15:10 · Wangfujing", "Tue 15 Dec · 18:00 · set by you". The default is checked; the preview's
//   time and its "set by you" follow the checked radio;
// - with the chosen place unnamed and a named place to be removed, the dialog shows the line
//   "The name Shanghai Tower goes with its place";
// - with any two places more than 1 km apart, the dialog shows the line "These places are 2.0 km
//   apart" (the farthest two, rounded up to a tenth of a km), and Merge stays enabled;
// - after the merge, a place no log is at any more has no pin, and a pin card open for it closes;
// - a failed save shows an alert, with "View details" revealing the error.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { type EditLog, type EditPhoto, utc } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";
import { startHeldShareExport } from "./share-helpers";

export const onPhone = () => test.info().project.name === "phone";

const at = (hhmm: string, date?: string) => ({ instant: utc(hhmm, date), zone: "+08:00", zoneSource: "metadata" });
const day2 = "2026-10-02";

// Places in Shanghai: Yu Garden, a teahouse about 900 m west of it, and the Bund to the north.
const yu = { id: "yu", lat: 31.2272, lng: 121.4921, name: "Yu Garden", source: "search" };
const tea = { id: "tea", lat: 31.2272, lng: 121.4826, name: "Teahouse", source: "search" };
const bund = { id: "bund", lat: 31.2400, lng: 121.4900, name: "The Bund", source: "search" };
const present = (p: { lat: number; lng: number }) => ({ kind: "present", lat: p.lat, lng: p.lng });
const absent = { kind: "absent" };

export interface MergePlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  candidates?: { name: string; tag: string; distanceMeters: number; providerId: string }[];
}
export type MergeLog = EditLog & { title?: string; toFind?: { name: string; area?: string } };
export interface MergeTrip {
  schemaVersion: number;
  trip: { id: string; name: string; homeZone: string };
  places: MergePlace[];
  logs: MergeLog[];
  photos: EditPhoto[];
}

const log = (id: string, time: ReturnType<typeof at>, fields: Partial<MergeLog> = {}): MergeLog => ({ id, time, createdAt: utc("07:00"), ...fields });
let n = 100;
const photo = (id: string, logId: string, time: ReturnType<typeof at>, fields: Partial<EditPhoto> = {}): EditPhoto => {
  n += 1;
  return { id, logId, contentHash: String(n).padStart(12, "0").padEnd(64, "b"), time, timeSource: "metadata", coords: present(yu), ...fields };
};

/**
 * A day in Shanghai, Thursday 1 October 2026 (Day 1), and the next morning (Day 2):
 * - note, The Bund, 08:00, "Morning walk": written by hand, no photos;
 * - find, a place to find "Dumpling shop", 08:30: one photo without coordinates;
 * - y10, Yu Garden, 10:00: photos at 10:00 and 10:20;
 * - y11, Yu Garden, 11:00, "Zigzag bridge": photos at 11:00 and 11:10, the second estimated;
 * - y12, Yu Garden, 12:00, "Lunch nearby": a photo;
 * - tea, Teahouse, 13:00: a photo;
 * - y14, Yu Garden, 14:00: a photo;
 * - y15, Yu Garden, 15:00 set by the user: a photo at 15:20;
 * - y2, Yu Garden, 09:00 on Day 2: a photo;
 * - lost, no place, 09:30 on Day 2, on the to-do list for it: photos at 09:30 and 09:40 without
 *   coordinates (a log of photos with no place just after a named place's, the Shanghai
 *   restaurant case);
 * - lost2, no place, 10:30 on Day 2, on the to-do list for it: a photo without coordinates.
 * Nine logs can be merged; note and find cannot, though every log can be chosen (and deleted).
 * The to-do list holds the estimated photo, the place to find and the three photos with no place.
 */
export const mergeTrip: MergeTrip = {
  schemaVersion: 1,
  trip: { id: "shanghai-merge", name: "Shanghai merges", homeZone: "Asia/Shanghai" },
  places: [yu, tea, bund],
  logs: [
    log("note", at("08:00"), { placeId: "bund", description: "Morning walk" }),
    log("find", at("08:30"), { toFind: { name: "Dumpling shop" } }),
    log("y10", at("10:00"), { placeId: "yu" }),
    log("y11", at("11:00"), { placeId: "yu", description: "Zigzag bridge" }),
    log("y12", at("12:00"), { placeId: "yu", description: "Lunch nearby" }),
    log("tea", at("13:00"), { placeId: "tea" }),
    log("y14", at("14:00"), { placeId: "yu" }),
    log("y15", at("15:00"), { placeId: "yu", timeSetByUser: true }),
    log("y2", at("09:00", day2), { placeId: "yu" }),
    log("lost", at("09:30", day2), { todo: ["no-place"] }),
    log("lost2", at("10:30", day2), { todo: ["no-place"] }),
  ],
  photos: [
    photo("f1", "find", at("08:30"), { coords: absent }),
    photo("a1", "y10", at("10:00")),
    photo("a2", "y10", at("10:20")),
    photo("b1", "y11", at("11:00")),
    photo("b2", "y11", at("11:10"), { coords: absent, estimated: "neighbours" }),
    photo("c1", "y12", at("12:00")),
    photo("t1", "tea", at("13:00"), { coords: present(tea) }),
    photo("d1", "y14", at("14:00")),
    photo("e1", "y15", at("15:20")),
    photo("g1", "y2", at("09:00", day2)),
    photo("m1", "lost", at("09:30", day2), { coords: absent }),
    photo("m2", "lost", at("09:40", day2), { coords: absent }),
    photo("m3", "lost2", at("10:30", day2), { coords: absent }),
  ],
};

/**
 * A trip whose only logs that can be merged have no place: the note, the place to find, lost and
 * lost2 (spec/features/timeline.md, "Merging logs": "Either is offered only while the trip has two
 * or more logs that can be merged, at least one of them with a place").
 */
export const placelessOnly: MergeTrip = {
  ...mergeTrip,
  trip: { ...mergeTrip.trip, id: "shanghai-placeless" },
  logs: mergeTrip.logs.filter((l) => ["note", "find", "lost", "lost2"].includes(l.id)),
  photos: mergeTrip.photos.filter((p) => ["find", "lost", "lost2"].includes(p.logId)),
};

/** A trip with only one log that can be merged: y10, the note and the place to find. */
export const oneMergeable: MergeTrip = {
  ...mergeTrip,
  trip: { ...mergeTrip.trip, id: "shanghai-one" },
  logs: mergeTrip.logs.filter((l) => ["note", "find", "y10"].includes(l.id)),
  photos: mergeTrip.photos.filter((p) => ["find", "y10"].includes(p.logId)),
};

// Places by the Bund: two unnamed ones an import made about 110 m apart (more than the 100 m
// within which it counts photos as one place), the first with candidates; and Shanghai Tower,
// about 2 km from them across the river.
export const bundNorth: MergePlace = {
  id: "bund-n", lat: 31.241, lng: 121.486, source: "inferred",
  candidates: [{ name: "Peace Hotel", tag: "tourism=hotel", distanceMeters: 30, providerId: "osm:W1" }],
};
export const bundSouth: MergePlace = { id: "bund-s", lat: 31.240, lng: 121.486, source: "inferred" };
export const tower: MergePlace = { id: "tower", lat: 31.2335, lng: 121.5055, name: "Shanghai Tower", source: "search" };
/** How the screens show an unnamed place: its coordinates to three places. */
export const coordsOf = (p: { lat: number; lng: number }) => `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`;

/**
 * Thursday 1 October 2026 by the Bund (spec/features/timeline.md, "Merging logs", the Bund case):
 * - n9, the north Bund spot (unnamed), 09:00: one photo, estimated;
 * - s930, the south Bund spot (unnamed), 09:30: photos at 09:30 (with coordinates) and 09:40
 *   (estimated);
 * - tower, Shanghai Tower, 10:30: one photo;
 * - yu, Yu Garden, 12:00: one photo;
 * - s14, the south Bund spot again, 14:00: one photo.
 * Every log can be merged. Merging n9 and s930 is the Bund case; s930 and tower are a named and
 * an unnamed place about 2.0 km apart, the earliest log at the unnamed one.
 */
export const placesTrip: MergeTrip = {
  schemaVersion: 1,
  trip: { id: "bund-merge", name: "Bund merges", homeZone: "Asia/Shanghai" },
  places: [bundSouth, tower, bundNorth, yu],
  logs: [
    log("n9", at("09:00"), { placeId: "bund-n" }),
    log("s930", at("09:30"), { placeId: "bund-s" }),
    log("tower", at("10:30"), { placeId: "tower" }),
    log("yu", at("12:00"), { placeId: "yu" }),
    log("s14", at("14:00"), { placeId: "bund-s" }),
  ],
  photos: [
    photo("p1", "n9", at("09:00"), { coords: absent, estimated: "neighbours" }),
    photo("p2", "s930", at("09:30"), { coords: present(bundSouth) }),
    photo("p3", "s930", at("09:40"), { coords: absent, estimated: "neighbours" }),
    photo("p4", "tower", at("10:30"), { coords: present(tower) }),
    photo("p5", "yu", at("12:00")),
    photo("p6", "s14", at("14:00"), { coords: present(bundSouth) }),
  ],
};

// Places in Beijing: the Forbidden City; Wangfujing, about 1.2 km east; Quanjude, a roast duck
// restaurant on Wangfujing street about 300 m south of it; Nanluoguxiang and the Drum Tower, to the north.
const palace = { id: "palace", lat: 39.9163, lng: 116.3972, name: "Forbidden City", source: "search" };
const wangfujing = { id: "wangfujing", lat: 39.9139, lng: 116.4103, name: "Wangfujing", source: "search" };
const quanjude = { id: "quanjude", lat: 39.9112, lng: 116.4118, name: "Quanjude", source: "search" };
const hutong = { id: "hutong", lat: 39.9372, lng: 116.4031, name: "Nanluoguxiang", source: "search" };
const drum = { id: "drum", lat: 39.9417, lng: 116.3956, name: "Drum Tower", source: "search" };
export const dec15 = "2026-12-15";
const dec16 = "2026-12-16";

/**
 * Tuesday 15 December 2026 in Beijing (Day 1), and the next morning (Day 2): the merge in Beijing
 * that showed "Tue 15 Dec · 18:00 set by you" with no way to keep the photos' time
 * (spec/features/timeline.md, "Merging logs", "Confirming").
 * - palace, Forbidden City, 14:02: photos at 14:02 and 14:40;
 * - wfj, Wangfujing, 15:10: a photo;
 * - duck, Quanjude, 18:00 set by the user: a photo at 18:05;
 * - hutong, Nanluoguxiang, 10:00 on Day 2, titled "Breakfast in the hutong": a photo;
 * - drum, Drum Tower, 10:00 on Day 2 too, made after hutong: a photo at the same instant.
 * Every log can be merged; each is at its own place.
 */
export const beijingTrip: MergeTrip = {
  schemaVersion: 1,
  trip: { id: "beijing-merge", name: "Beijing merges", homeZone: "Asia/Shanghai" },
  places: [palace, wangfujing, quanjude, hutong, drum],
  logs: [
    log("palace", at("14:02", dec15), { placeId: "palace" }),
    log("wfj", at("15:10", dec15), { placeId: "wangfujing" }),
    log("duck", at("18:00", dec15), { placeId: "quanjude", timeSetByUser: true }),
    log("hutong", at("10:00", dec16), { placeId: "hutong", title: "Breakfast in the hutong", createdAt: utc("10:05", dec16) }),
    log("drum", at("10:00", dec16), { placeId: "drum", createdAt: utc("10:06", dec16) }),
  ],
  photos: [
    photo("bp1", "palace", at("14:02", dec15), { coords: present(palace) }),
    photo("bp2", "palace", at("14:40", dec15), { coords: present(palace) }),
    photo("bw1", "wfj", at("15:10", dec15), { coords: present(wangfujing) }),
    photo("bd1", "duck", at("18:05", dec15), { coords: present(quanjude) }),
    photo("bh1", "hutong", at("10:00", dec16), { coords: present(hutong) }),
    photo("bt1", "drum", at("10:00", dec16), { coords: present(drum) }),
  ],
};

/** A group of radios in the dialog, by its legend: a fieldset or a radiogroup. */
const choiceGroup = (dialog: Locator, name: string) => dialog.getByRole("group", { name, exact: true }).or(dialog.getByRole("radiogroup", { name, exact: true }));
/** The dialog's choice of place, "Keep which place?"; absent for one place. */
export const placeGroup = (dialog: Locator) => choiceGroup(dialog, "Keep which place?");
/** The dialog's choice of place: one radio per place. */
export const placeChoices = (dialog: Locator) => placeGroup(dialog).getByRole("radio");
/** The radio for a place, by its name or coordinates. */
export const placeChoice = (dialog: Locator, label: string) => placeGroup(dialog).getByRole("radio", { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`) });
/** The dialog's choice of time, "Keep which time?"; absent when one time is offered. */
export const timeGroup = (dialog: Locator) => choiceGroup(dialog, "Keep which time?");
/** The dialog's choice of time: one radio per time, in time order. */
export const timeChoices = (dialog: Locator) => timeGroup(dialog).getByRole("radio");
/** The radio for a time, by its whole words: "18:00 · set by you". */
export const timeChoice = (dialog: Locator, words: string) => timeGroup(dialog).getByRole("radio", { name: words, exact: true });
/** The dialog's preview of the merged log: its text without the choices and the buttons. */
export const previewText = (dialog: Locator): Promise<string> =>
  dialog.evaluate((el) => {
    const copy = el.cloneNode(true) as Element;
    for (const x of copy.querySelectorAll("fieldset, [role=radiogroup], [role=group], button")) x.remove();
    return copy.textContent.replace(/\s+/g, " ");
  });

/** Writes the trip, with a copy of a fixture photo for each of its photos, and opens it. */
export async function openMergeTrip(page: Page, trip: MergeTrip = mergeTrip): Promise<void> {
  const copies = Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"]));
  await storeTrip(page, trip as unknown as StoredTripJson, copies);
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}

export const saved = async (page: Page): Promise<MergeTrip> => (await savedTrip(page)).tripJson as unknown as MergeTrip;
export const savedLog = async (page: Page, id: string): Promise<MergeLog | undefined> => (await saved(page)).logs.find((l) => l.id === id);
/** The names of the photo files in the saved trip's folder. */
export const photoFiles = async (page: Page): Promise<string[]> => Object.keys((await savedTrip(page)).photos).sort();

export const cards = (page: Page) => page.locator("[data-log-id]");
export const checkbox = (page: Page, logId: string) => logById(page, logId).getByRole("checkbox");
export const allCheckboxes = (page: Page) => cards(page).getByRole("checkbox");

export const tripMenu = (page: Page) => page.getByRole("button", { name: "Trip menu" });
const menuEntry = (page: Page, name: RegExp) => page.getByRole("button", { name }).or(page.getByRole("menuitem", { name }));
export const mergeMenuItem = (page: Page) => menuEntry(page, /^Merge logs(…|\.\.\.)$/);
export const menuItem = (page: Page, label: string) => menuEntry(page, new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(…|\\.\\.\\.)?$`));

/** Starts choosing from the trip menu. */
export async function startMerging(page: Page): Promise<void> {
  await tripMenu(page).click();
  await mergeMenuItem(page).click();
  await expect(mergeButton(page)).toBeVisible();
}

/**
 * Opens the trip menu and checks that the item is not offered: absent, or disabled. Closes the
 * menu. The menu must open, unless its button is disabled (then nothing in it is offered) or
 * `covered` says something open on purpose lies over it, as a phone's to-do list does. With
 * `behind`, the menu is under an open dialog, as the export sheet of a held export: it is opened
 * and closed by events, as work already running would find it.
 */
export async function expectMenuItemWaits(page: Page, item: Locator, { covered = false, behind = false }: { covered?: boolean; behind?: boolean } = {}): Promise<void> {
  const menu = tripMenu(page);
  if (behind) {
    if (await menu.isDisabled()) return;
    await menu.dispatchEvent("click");
    await expect.poll(async () => (await item.count()) === 0 || (await item.first().isDisabled()), { message: "the menu item waits" }).toBe(true);
    await menu.dispatchEvent("click");
    return;
  }
  if (covered) {
    const opened = await menu.click({ timeout: 3000 }).then(() => true, () => false);
    if (!opened) return;
  } else {
    await expect(menu).toBeVisible();
    if (await menu.isDisabled()) return;
    await menu.click();
  }
  await expect.poll(async () => (await item.count()) === 0 || (await item.first().isDisabled()), { message: "the menu item waits" }).toBe(true);
  await page.keyboard.press("Escape");
}

/**
 * Starts an export of the trip from the trip menu that never finishes: its sheet opens, then from
 * now on reading a stored file waits forever and Export starts building, so the trip has work
 * running until the test ends, with the sheet open over it. Read nothing saved after this.
 */
export async function startHeldExport(page: Page): Promise<void> {
  await startHeldShareExport(page);
}

/** Opens the trip menu, checks that the item is offered and can be chosen, and closes the menu. */
export async function expectMenuItemOffered(page: Page, item: Locator): Promise<void> {
  await tripMenu(page).click();
  await expect(item).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(item).toBeHidden();
}

export const mergeWith = (where: Locator) => where.getByRole("button", { name: /^Merge with(…|\.\.\.)$/ });
export const saveOrCancelFirst = "Save or cancel your changes first";

/** The bar's "Merge N logs". */
export const mergeButton = (page: Page) => page.getByRole("button", { name: /^Merge \d+ logs?$/ });
/** The bar: the nearest block holding "Merge N logs" and a Cancel button. */
export const bar = (page: Page) => mergeButton(page).locator("xpath=ancestor::*[.//button[normalize-space()='Cancel']][1]");
export const barCancel = (page: Page) => bar(page).getByRole("button", { name: "Cancel", exact: true });
export const reason = (page: Page, text: string) => page.getByText(text, { exact: true });
export const chooseTwoOrMore = "Choose two or more logs one after another";
export const chooseOneWithPlace = "Choose at least one log with a place";

const confirmDialog = (page: Page, count: number) => {
  const name = `Merge ${String(count)} logs into one?`;
  return page.getByRole("dialog", { name, exact: true }).or(page.getByRole("alertdialog", { name, exact: true }));
};

/** Ticks a log by its checkbox. */
export async function tick(page: Page, logId: string): Promise<void> {
  await checkbox(page, logId).click();
  await expect(checkbox(page, logId)).toBeChecked();
}

/** Chooses the logs, starting from the trip menu. */
export async function choose(page: Page, ...logIds: string[]): Promise<void> {
  await startMerging(page);
  for (const id of logIds) await tick(page, id);
}

/** Opens the confirmation for the chosen logs. */
export async function openConfirm(page: Page, count: number): Promise<Locator> {
  await expect(mergeButton(page)).toHaveText(`Merge ${String(count)} logs`);
  await mergeButton(page).click();
  const dialog = confirmDialog(page, count);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Choosing is over: no checkboxes and no bar. */
export async function expectNotChoosing(page: Page): Promise<void> {
  await expect(allCheckboxes(page)).toHaveCount(0);
  await expect(mergeButton(page)).toHaveCount(0);
}

/** Makes writing trip.json wait while the page has `holdSaving`, or fail while it has `failSaving`. */
export async function installSaveControl(page: Page): Promise<void> {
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

/** Whether an element is drawn dimmed: its own opacity, or an ancestor's, below 1. */
export const isDimmed = (el: Locator) =>
  el.evaluate((e) => {
    for (let x: Element | null = e; x; x = x.parentElement) if (Number(getComputedStyle(x).opacity) < 1) return true;
    return false;
  });

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(name), animations: "disabled" });
}
