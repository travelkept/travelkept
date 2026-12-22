import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deletedNote, deleteQuestion, removeNote } from "./delete-words";

// The words of deleting logs and removing photos: spec/features/timeline.md, "Deleting logs"
// ("Confirming", "After") and "Editing a log", "Removing photos". What a user sees of them is in
// tests/e2e/both-delete-logs.spec.ts and both-remove-photos.spec.ts.

// "'Delete 2 logs and 7 photos?', counting the chosen logs and the photos they hold ('Delete 1 log
// and 1 photo?', and 'Delete 1 log?' when they hold no photos)".
describe("deleteQuestion", () => {
  it("counts the logs and the photos they hold", () => {
    expect(deleteQuestion(2, 7)).toBe("Delete 2 logs and 7 photos?");
    expect(deleteQuestion(1, 5)).toBe("Delete 1 log and 5 photos?");
    expect(deleteQuestion(3, 1)).toBe("Delete 3 logs and 1 photo?");
  });

  it("says one log and one photo in the singular", () => {
    expect(deleteQuestion(1, 1)).toBe("Delete 1 log and 1 photo?");
  });

  it("names no photos when the logs hold none", () => {
    expect(deleteQuestion(1, 0)).toBe("Delete 1 log?");
    expect(deleteQuestion(4, 0)).toBe("Delete 4 logs?");
  });

  it("always asks about every log, and names photos exactly when there are any", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), fc.integer({ min: 0, max: 5000 }), (logs, photos) => {
        const words = deleteQuestion(logs, photos);
        expect(words.startsWith(`Delete ${String(logs)} ${logs === 1 ? "log" : "logs"}`)).toBe(true);
        expect(words.endsWith("?")).toBe(true);
        expect(words.includes("photo")).toBe(photos > 0);
      }),
    );
  });
});

// "a note shows for a few seconds over the map ... '2 logs deleted' ('1 log deleted')".
describe("deletedNote", () => {
  it("counts the logs deleted", () => {
    expect(deletedNote(2)).toBe("2 logs deleted");
    expect(deletedNote(12)).toBe("12 logs deleted");
  });

  it("says one log in the singular", () => {
    expect(deletedNote(1)).toBe("1 log deleted");
  });
});

// "A note under the photos says what Save will do, '1 photo will be removed when you save.' ('3
// photos will…'), or, when every photo the log had is marked and no photo is being added, 'All 2
// photos will be removed. The log stays, without photos.' ... With every photo marked and photos
// being added, the note says '2 photos will be removed when you save.' as for some." ("The photo
// will be removed. The log stays, without photos." for a log's only photo.)
// removeNote(removed, had, adding): photos marked, photos the log had, photos being added.
describe("removeNote", () => {
  it("says nothing while no photo is marked", () => {
    expect(removeNote(0, 3, 0)).toBeUndefined();
    expect(removeNote(0, 3, 2)).toBeUndefined();
  });

  it("says how many photos Save will remove", () => {
    expect(removeNote(1, 3, 0)).toBe("1 photo will be removed when you save.");
    expect(removeNote(3, 5, 0)).toBe("3 photos will be removed when you save.");
  });

  it("says the log stays without photos when every photo it had is marked and none is added", () => {
    expect(removeNote(2, 2, 0)).toBe("All 2 photos will be removed. The log stays, without photos.");
    expect(removeNote(3, 3, 0)).toBe("All 3 photos will be removed. The log stays, without photos.");
  });

  // "('The photo will be removed. The log stays, without photos.' for a log's only photo)".
  it("says the photo will be removed and the log stays when its only photo is marked", () => {
    expect(removeNote(1, 1, 0)).toBe("The photo will be removed. The log stays, without photos.");
  });

  it("counts the photos as for some when every photo is marked but photos are being added", () => {
    expect(removeNote(2, 2, 1)).toBe("2 photos will be removed when you save.");
    expect(removeNote(1, 1, 2)).toBe("1 photo will be removed when you save.");
  });

  it("speaks of the log staying without photos exactly when it will have none", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 0, max: 50 }), fc.integer({ min: 0, max: 5 }), (had, extra, adding) => {
        const marked = Math.min(had, extra + 1);
        const words = removeNote(marked, had, adding) ?? "";
        expect(words.includes("The log stays, without photos.")).toBe(marked === had && adding === 0);
        // The count is said, except for a log's only photo, which is "The photo".
        if (marked === 1 && had === 1 && adding === 0) expect(words.startsWith("The photo ")).toBe(true);
        else expect(words).toContain(String(marked));
      }),
    );
  });
});
