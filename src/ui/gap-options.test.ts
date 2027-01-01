import { describe, expect, it } from "vitest";
import { gapHint, gapOptions } from "./gap-options";

describe("gapOptions", () => {
  it("offers off, 5 and 30 minutes, with 5 chosen until the user chooses", () => {
    expect(gapOptions("en", undefined)).toEqual([
      { minutes: 0, label: "Off", selected: false },
      { minutes: 5, label: "5 min", selected: true },
      { minutes: 30, label: "30 min", selected: false },
    ]);
    expect(gapOptions("en", 0).map((o) => o.selected)).toEqual([true, false, false]);
  });

  // A newer app may have written another gap; it stays chosen, shown as one more option.
  it("shows a gap this app does not offer as one more option, chosen", () => {
    expect(gapOptions("en", 10)).toEqual([
      { minutes: 0, label: "Off", selected: false },
      { minutes: 5, label: "5 min", selected: false },
      { minutes: 10, label: "10 min", selected: true },
      { minutes: 30, label: "30 min", selected: false },
    ]);
  });
});

describe("gapHint", () => {
  it("says what the gap does", () => {
    expect(gapHint("en", 5)).toBe("Photos with no place taken within 5 minutes of each other share one row.");
    expect(gapHint("en", 0)).toBe("Every photo with no place is its own row.");
  });
});
