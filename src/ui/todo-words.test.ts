import { describe, expect, it } from "vitest";
import { leftWords } from "./todo-words";

// spec/features/photo-import.md, "A to-do list": the list's heading counts photos and places apart.
describe("leftWords", () => {
  it("says only photos when every log on the list has photos", () => {
    expect(leftWords("en", { photos: 20, places: 0 })).toBe("20 photos left");
    expect(leftWords("en", { photos: 1, places: 0 })).toBe("1 photo left");
  });
  it("says only places when no log on the list has photos", () => {
    expect(leftWords("en", { photos: 0, places: 2 })).toBe("2 places left");
    expect(leftWords("en", { photos: 0, places: 1 })).toBe("1 place left");
  });
  it("says both, photos first, when there are both", () => {
    expect(leftWords("en", { photos: 18, places: 2 })).toBe("18 photos · 2 places left");
    expect(leftWords("en", { photos: 1, places: 1 })).toBe("1 photo · 1 place left");
  });
});
