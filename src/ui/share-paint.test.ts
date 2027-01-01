import { describe, expect, it } from "vitest";
import { cutShort, fitText } from "./share-paint";

// A tile on a shared trip route is narrow (spec/features/sharing.md, "Reading it on a phone").
const upTo = (n: number) => (shown: string) => shown.length <= n;

describe("a text too long for its box", () => {
  it("is cut short with an ellipsis", () => {
    expect(cutShort("Hall of Supreme Harmony", upTo(10))).toBe("Hall of S…");
    expect(cutShort("Lama Temple", upTo(20))).toBe("Lama Temple");
  });

  it("keeps a merged point's '+N' whole", () => {
    expect(cutShort("Gate of Supreme Harmony +1", upTo(14))).toBe("Gate of Su… +1");
    expect(cutShort("+3", upTo(5))).toBe("+3");
  });
});

describe("a tile's label", () => {
  const box = { x: 0, y: 0, width: 300, height: 50 };
  // Half its size for each letter, near enough to a real font.
  const widthAt = (shown: string, size: number) => (shown.length * size) / 2;

  it("is set smaller, down to seven tenths, before it is cut", () => {
    const fit = fitText({ role: "tile-label", text: "Gate of Heavenly Pu", box }, widthAt);
    expect(fit.shown).toBe("Gate of Heavenly Pu");
    expect(fit.size).toBeLessThan(39 * 0.8);
    expect(fit.size).toBeGreaterThanOrEqual(39 * 0.7 - 1);
  });

  it("is cut once it is still too long at that size", () => {
    expect(fitText({ role: "tile-label", text: "Palace of Earthly Tranquility +2", box }, widthAt).shown).toMatch(/… \+2$/);
  });
});
