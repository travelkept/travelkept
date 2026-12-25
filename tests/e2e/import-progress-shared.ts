import { expect, type Page } from "@playwright/test";

// Steps shared by both-import-progress.spec.ts and one-import-progress.spec.ts.

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

/** Fixtures placed from their own coordinates: log A at 10:00 and 10:10, log B at 16:00 and 16:10. */
export const twoVisits = ["gps-and-zone.jpg", "visit-a-second.jpg", "large.jpg", "rotated.jpg"];

/** The counts among `states` ("3 of 12"), as numbers, checking each is out of `total`. */
export function countsOf(states: string[], total: number): number[] {
  return states
    .filter((s) => s !== "Placing photos…")
    .map((s) => {
      const match = /^(\d+) of (\d+)$/.exec(s);
      expect(match, `"${s}" reads N of M`).not.toBeNull();
      expect(Number(match?.[2]), `"${s}" counts every file`).toBe(total);
      return Number(match?.[1]);
    });
}

// ---- Saving fails while photos are placed: photo-import.md, "When something fails".

/** Makes writing trip.json fail once the page sets `failSaving`, as a full disk would. */
export async function installSaveFailure(page: Page) {
  await page.addInitScript(() => {
    type Create = (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) => Promise<FileSystemWritableFileStream>;
    const create = Object.getOwnPropertyDescriptor(FileSystemFileHandle.prototype, "createWritable")?.value as Create;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, options?: FileSystemCreateWritableOptions) {
      if (this.name === "trip.json" && (window as unknown as { failSaving?: boolean }).failSaving === true) {
        return Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError"));
      }
      return create.call(this, options);
    };
  });
}

export const failSaving = (page: Page) => page.evaluate(() => Object.assign(window, { failSaving: true }));
