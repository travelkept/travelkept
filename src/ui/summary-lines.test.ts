import { describe, expect, it } from "vitest";
import { asideLines } from "./summary-lines";

// spec/features/photo-import.md, "Choosing photos" and "After import": a folder that cannot be
// read is shown with the summary, and is not a photo "not imported".

const summary = { selected: 0, placed: 0, estimated: 0, toPlace: 0, duplicates: 0, estimatedEarlier: 0 };
const nothing = { summary, notImported: [], readErrors: [], skipped: 0 };

describe("asideLines", () => {
  it("says a folder could not be read on its own line, apart from the photos not imported", () => {
    const lines = asideLines({ ...nothing, readErrors: [new Error("denied")] });

    expect(lines).toEqual(["1 folder could not be read"]);
  });

  it("counts several folders, and keeps them out of the not-imported count", () => {
    const lines = asideLines({
      ...nothing,
      notImported: [{ name: "a.heic", reason: "unsupported", format: "HEIC" }],
      readErrors: [new Error("a"), new Error("b")],
      skipped: 2,
    });

    expect(lines).toEqual(["1 not imported", "2 folders could not be read", "2 files skipped: not photos"]);
  });

  it("says 1 file skipped: not a photo", () => {
    expect(asideLines({ ...nothing, skipped: 1 })).toEqual(["1 file skipped: not a photo"]);
  });
});
