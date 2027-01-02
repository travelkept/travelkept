import { describe, expect, it } from "vitest";
import { asideLines, historyNothingBetween } from "./summary-lines";

// spec/features/photo-import.md, "Choosing photos" and "After import": a folder that cannot be
// read is shown with the summary, and is not a photo "not imported".

const summary = { selected: 0, placed: 0, estimated: 0, toPlace: 0, duplicates: 0, estimatedEarlier: 0 };
const nothing = { summary, notImported: [], readErrors: [], skipped: 0 };

describe("asideLines", () => {
  it("says a folder could not be read on its own line, apart from the photos not imported", () => {
    const lines = asideLines("en", { ...nothing, readErrors: [new Error("denied")] });

    expect(lines).toEqual(["1 folder could not be read"]);
  });

  it("counts several folders, and keeps them out of the not-imported count", () => {
    const lines = asideLines("en", {
      ...nothing,
      notImported: [{ name: "a.tiff", reason: "unsupported", format: "TIFF" }],
      readErrors: [new Error("a"), new Error("b")],
      skipped: 2,
    });

    expect(lines).toEqual(["1 not imported", "2 folders could not be read", "2 files skipped: not photos"]);
  });

  it("says 1 file skipped: not a photo", () => {
    expect(asideLines("en", { ...nothing, skipped: 1 })).toEqual(["1 file skipped: not a photo"]);
  });

  // photo-import.md, "After import": earlier photos placed from the kept location history
  // ("N earlier photos placed from location history"), apart from those placed by estimate.
  it("says how many earlier photos were placed from location history", () => {
    expect(asideLines("en", { ...nothing, summary: { ...summary, fromHistory: 0, fromHistoryEarlier: 2 } })).toEqual(["2 earlier photos placed from location history"]);
  });

  it("says 1 earlier photo placed from location history", () => {
    expect(asideLines("en", { ...nothing, summary: { ...summary, fromHistoryEarlier: 1 } })).toEqual(["1 earlier photo placed from location history"]);
  });

  it("keeps earlier photos placed from location history apart from those placed by estimate, and says nothing of none", () => {
    expect(asideLines("en", { ...nothing, summary: { ...summary, estimatedEarlier: 3, fromHistoryEarlier: 1 } })).toEqual([
      "3 earlier photos placed by estimate",
      "1 earlier photo placed from location history",
    ]);
    expect(asideLines("en", { ...nothing, summary: { ...summary, fromHistory: 4, fromHistoryEarlier: 0 } })).toEqual([]);
  });
});

// spec/features/location-history.md, "The result": the span's dates without the margin.
describe("historyNothingBetween", () => {
  it("names both ends of a span of several days", () => {
    expect(historyNothingBetween("en", "2026-10-20", "2026-10-24")).toBe("Your location history has nothing between 20 Oct and 24 Oct.");
  });

  it("names the day of a span of one day", () => {
    expect(historyNothingBetween("en", "2026-10-01", "2026-10-01")).toBe("Your location history has nothing on 1 Oct.");
  });
});
