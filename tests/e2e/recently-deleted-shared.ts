import { expect, type Locator, type Page } from "@playwright/test";
import { rowMenu, menuItem } from "./trip-list-shared";

// Steps shared by both-recently-deleted.spec.ts and one-recently-deleted.spec.ts.
//
// What the screens are expected to offer, by role and name, so the implementation follows them:
// - under the trip list, when Recently deleted holds a trip, a button or link "Recently deleted · N"
//   that is not one of the list's rows (its listitems stay one per trip);
// - on the new-trip form, when Recently deleted holds a trip, a button or link "Recently deleted"
//   (a count after it, " · N", is allowed);
// - the screen: a heading "Recently deleted", the back control "Back to trips", one listitem per
//   trip, most recently deleted first, each with the trip's cover drawn grey (a CSS filter), its
//   name, its span, "N days left" and the buttons "Restore" and "Delete now"; an entry for a trip
//   that cannot be read is the list's unreadable row ("Couldn't read this trip", "View details")
//   with the same; an entry whose deleted.json cannot be read says "Can't tell when it was
//   deleted" instead of the days, with "View details"; one from a newer version shows no days and
//   no "Restore";
// - the Delete trip confirm (a dialog): "Delete <name>?" ("Delete this trip?" for a trip that
//   cannot be read), "It moves to Recently deleted on this device, where you can restore it for 30
//   days."; buttons "Cancel", "Export first", "Delete"; nothing of a kept location history;
// - the Delete now confirm (a dialog): "Delete <name> for good?" ("Delete this trip for good?"),
//   "It is removed for good from this device. This cannot be undone." and, when a location history
//   file is kept for the trip, readable or not, "The location history kept for it goes too.";
//   buttons "Cancel" and "Delete now";
// - failures in an alert: "Couldn't delete the trip" and "Couldn't restore the trip";
// - an address naming a trip in Recently deleted: a status "That trip is in Recently deleted".

export const moveWords = "It moves to Recently deleted on this device, where you can restore it for 30 days.";
export const historyWords = "The location history kept for it goes too.";
export const forGoodWords = "It is removed for good from this device. This cannot be undone.";
export const binnedNotice = "That trip is in Recently deleted";
/** The confirms' titles for a trip that cannot be read, which has no name to give. */
export const unnamedAsk = "Delete this trip?";
export const unnamedForGood = "Delete this trip for good?";
export const unknownWhen = "Can't tell when it was deleted";

/** The time the tests run at, and deletedAt values counted back from it. */
export const now = new Date("2026-12-20T10:00:00Z");
export const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

/** deleted.json as trip-format.md "deleted.json" has it. */
export const deletedFile = (deletedAt: string, more: Record<string, unknown> = {}) => JSON.stringify({ schemaVersion: 1, deletedAt, ...more });

/** A kept location history for `id`, as the app keeps it (trip-format.md, "Where the folders live"). */
export const keptFile = (id: string) => ({ [`.history/${id}.json`]: JSON.stringify({ days: [{ first: "2026-10-20", last: "2026-10-24" }], history: { stays: [], points: [] } }) });

const binName = (count?: number) => (count === undefined ? /^Recently deleted · \d+$/ : new RegExp(`^Recently deleted · ${String(count)}$`));

/** The list's way to Recently deleted, "Recently deleted · N". */
export const binRow = (page: Page, count?: number) => page.getByRole("button", { name: binName(count) }).or(page.getByRole("link", { name: binName(count) }));

/** The new-trip form's way to Recently deleted. */
export const binLink = (page: Page) => page.getByRole("button", { name: /^Recently deleted( · \d+)?$/ }).or(page.getByRole("link", { name: /^Recently deleted( · \d+)?$/ }));

export const binHeading = (page: Page) => page.getByRole("heading", { name: "Recently deleted", exact: true });

export const newTripHeading = (page: Page) => page.getByRole("heading", { name: "New trip" });

/** An entry on the Recently deleted screen, by the text it holds. */
export const binEntry = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });

export const binEntries = (page: Page) => page.getByRole("listitem");

export async function openBin(page: Page) {
  await binRow(page).click();
  await expect(binHeading(page)).toBeVisible();
}

/** Opens "Delete trip" from the row's menu on the list and gives the confirm. */
export async function askToBinFromRow(page: Page, name: string): Promise<Locator> {
  await rowMenu(page, name).click();
  await menuItem(page, "Delete trip").click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

/** Taps "Delete now" on an entry and gives the confirm. */
export async function askToDeleteNow(entry: Locator): Promise<Locator> {
  await entry.getByRole("button", { name: "Delete now", exact: true }).click();
  const confirm = entry.page().getByRole("dialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

export const pressButton = (where: Locator, name: string) => where.getByRole("button", { name, exact: true }).click();

/** Whether the element, or one around it inside its listitem, is drawn without colour. */
export const drawnGrey = (el: Locator) =>
  el.evaluate((e) => {
    for (let x: Element | null = e; x && x.tagName !== "LI"; x = x.parentElement) if (/grayscale\((1|100%)\)|saturate\(0\)/.test(getComputedStyle(x).filter)) return true;
    return false;
  });

/**
 * Makes every write of a deleted.json fail while `window.failBin` is true, as a full disk would. The
 * file handle is made first, as the browser does, so a first write that fails can leave an empty
 * file behind. It stands in for the browser's file storage, not for any of the app's code.
 */
export async function installBinWriteControl(page: Page) {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const control = window as unknown as { failBin?: boolean };
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "deleted.json" && control.failBin === true) return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      return create.call(this, options);
    };
  });
}

export const failBinWrites = (page: Page, fail: boolean) => page.evaluate((f) => Object.assign(window, { failBin: f }), fail);
