// Shared steps for choosing logs from the cards and deleting them (spec/features/timeline.md,
// "Choosing logs", "Deleting logs"), and for removing photos in a log's edit form ("Editing a
// log", "Removing photos"). The trips and the bar are merge-helpers.ts's and edit-helpers.ts's.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - a long press on a log's card (a touch held still), on a phone or a desktop, a held mouse button
//   (the main one) and a right click on a desktop card, anywhere on it, its photos included, starts choosing with that log ticked.
//   A right click that starts choosing, or ticks while choosing, is the app's: its contextmenu
//   event is default-prevented. One that does not (while choosing cannot start, in the demo) is
//   left to the browser: not prevented;
// - the choosing bar holds, beside Cancel and "Merge N logs", a button "Delete", disabled while no
//   log is ticked and while the trip has work running;
// - "Delete" opens a dialog (or alertdialog) named "Delete 2 logs and 7 photos?" ("Delete 1 log and
//   1 photo?", "Delete 1 log?" when the logs hold no photos), with the line "The photos are removed
//   from this trip." when they hold any, and the buttons "Cancel" and "Delete";
// - after a delete, an element with role "status" says "2 logs deleted" ("1 log deleted") for a few
//   seconds;
// - a log's edit form has, at its foot, a button "Delete log" that opens the same dialog;
// - in the form, each of the log's photos has a button "Remove photo N" (N as in "Select photo
//   N, HH:MM"); a marked photo is dimmed and shows a button "Undo" named "Undo removing photo N".
//   A note under the photos says what Save will do, in the spec's exact words.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { bar, checkbox } from "./merge-helpers";

const onPhone = () => test.info().project.name === "phone";

/** How choosing starts from a card: a long press anywhere, or a right click on a desktop. */
export type Gesture = "long press" | "right-click";
/** The gestures each size offers: a long press on a phone; a right click or a long press on a desktop. */
export const gesturesHere = (): Gesture[] => (onPhone() ? ["long press"] : ["right-click", "long press"]);
/** The gesture tried first at this size. */
export const gestureHere = (): Gesture => (onPhone() ? "long press" : "right-click");

/**
 * A long press on `target` with one finger, held `holdMs`, sent as the browser's own touch input:
 * moving it by `move` on the way makes it a scroll instead. `whileHeld` runs after the hold, with
 * the finger still down, so what the press did can be told from what lifting it does.
 */
export async function longPress(
  page: Page,
  target: Locator,
  { holdMs = 800, move = { x: 0, y: 0 }, whileHeld }: { holdMs?: number; move?: { x: number; y: number }; whileHeld?: () => Promise<void> } = {},
): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("not on screen");
  const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  const touch = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: touch(at.x, at.y) });
  if (move.x !== 0 || move.y !== 0) {
    const steps = 10;
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: touch(at.x + (move.x * i) / steps, at.y + (move.y * i) / steps) });
      await page.waitForTimeout(16);
    }
  }
  await page.waitForTimeout(holdMs);
  try {
    if (whileHeld) await whileHeld();
  } finally {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  }
}

/** A long press or a right click on `target` (a card, or a part of it). */
export async function press(page: Page, target: Locator, gesture: Gesture): Promise<void> {
  if (gesture === "right-click") {
    await target.scrollIntoViewIfNeeded();
    await target.click({ button: "right" });
  } else await longPress(page, target);
}

/** Starts choosing with a gesture on the log's card, and checks it is ticked. */
export async function startChoosingAt(page: Page, logId: string, gesture: Gesture = gestureHere()): Promise<void> {
  await press(page, logById(page, logId), gesture);
  await expect(checkbox(page, logId)).toBeChecked();
}

/** Records, from now on, whether each right click's contextmenu event was default-prevented. */
export async function watchContextMenus(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { contextMenus: boolean[] };
    w.contextMenus = [];
    window.addEventListener("contextmenu", (e) => w.contextMenus.push(e.defaultPrevented));
  });
}
/** Whether each right click since `watchContextMenus` was default-prevented, in order. */
export const contextMenus = (page: Page): Promise<boolean[]> => page.evaluate(() => (window as unknown as { contextMenus: boolean[] }).contextMenus);

/** The choosing bar's "Delete". */
export const deleteButton = (page: Page) => bar(page).getByRole("button", { name: "Delete", exact: true });

/** The delete's confirmation, by its question. */
export const deleteDialog = (page: Page, question: string) =>
  page.getByRole("dialog", { name: question, exact: true }).or(page.getByRole("alertdialog", { name: question, exact: true }));
export const photosLine = "The photos are removed from this trip.";
export const confirmDelete = (dialog: Locator) => dialog.getByRole("button", { name: "Delete", exact: true });
export const cancelDelete = (dialog: Locator) => dialog.getByRole("button", { name: "Cancel", exact: true });

/** Opens the confirmation from the bar and checks its question. */
export async function openDelete(page: Page, question: string): Promise<Locator> {
  await expect(deleteButton(page)).toBeEnabled();
  await deleteButton(page).click();
  const dialog = deleteDialog(page, question);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The note after a delete, "2 logs deleted". */
export const deletedNote = (page: Page, text: string) => page.getByRole("status").filter({ hasText: new RegExp(`^\\s*${text}\\s*$`) });

/**
 * Waits until the browser's history holds no step for a layer, as it must once a delete has closed
 * everything over the trip (timeline.md, "Layout": "the list's step goes with it"). The app takes
 * those steps back with history.go, which lands a moment later than the screen changes; a back
 * pressed before then goes to a closed layer's step and never reaches the trips.
 */
export async function expectNoLayerSteps(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => (history.state as { layer?: unknown } | null)?.layer ?? 0), { message: "no layer's step is left in the history" }).toBe(0);
}

/** The form's "Delete log". */
export const deleteLogButton = (where: Locator) => where.getByRole("button", { name: "Delete log", exact: true });

/** The form's × on a photo, by its number. */
export const removePhoto = (where: Locator, n: number) => where.getByRole("button", { name: `Remove photo ${String(n)}`, exact: true });
export const removeButtons = (where: Locator) => where.getByRole("button", { name: /^Remove photo \d+$/ });
/** The Undo on a marked photo, by its number. */
export const undoRemove = (where: Locator, n: number) => where.getByRole("button", { name: `Undo removing photo ${String(n)}`, exact: true });
export const undoButtons = (where: Locator) => where.getByRole("button", { name: /^Undo removing photo \d+$/ });
/** The picture of a marked photo: the nearest picture around its Undo. */
export const markedPicture = (where: Locator, n: number) => undoRemove(where, n).locator("xpath=ancestor::*[.//img][1]").locator("img").first();

/** How a control uses red: its text, its border, its background; and whether its background is clear (transparent or white). */
export interface RedParts {
  text: boolean;
  border: boolean;
  background: boolean;
  clearBackground: boolean;
}

/**
 * Where a control is drawn in red (spec/features/timeline.md: the bar's "Delete" outlined in red,
 * the dialog's Delete in red, "Delete log" a red text button). A colour is red when it is clearly
 * red and not see-through; a background is clear when it is see-through or white.
 */
export const redParts = (el: Locator): Promise<RedParts> =>
  el.evaluate((e) => {
    const style = getComputedStyle(e);
    const parse = (c: string) => {
      const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c);
      if (!m) return undefined;
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    };
    const red = (c: string) => {
      const x = parse(c);
      return x !== undefined && x.a > 0.5 && x.r > 150 && x.r > x.g + 60 && x.r > x.b + 60;
    };
    const bg = parse(style.backgroundColor);
    const borderShown = parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== "none";
    return {
      text: red(style.color),
      border: borderShown && red(style.borderTopColor),
      background: red(style.backgroundColor),
      clearBackground: bg === undefined || bg.a < 0.1 || (bg.r > 240 && bg.g > 240 && bg.b > 240),
    };
  });

/**
 * A long press with the mouse on `target`: the main button held `holdMs` without moving, then let
 * go. `whileHeld` runs after the hold, with the button still down.
 */
export async function mouseHold(
  page: Page,
  target: Locator,
  { holdMs = 800, whileHeld }: { holdMs?: number; whileHeld?: () => Promise<void> } = {},
): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("not on screen");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  try {
    if (whileHeld) await whileHeld();
  } finally {
    await page.mouse.up();
  }
}
