import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { estimateLine, sizeWords } from "./share-words";

// The size the export sheet says: spec/features/trips.md, "Exporting a trip": "its estimated size,
// counting only the photos the file will hold ...: '152 photos · about 45 MB'". A megabyte is a
// million bytes, as phones and computers show file sizes. What a user sees of it is in
// tests/e2e/both-share-export.spec.ts.

const MB = 1_000_000;

describe("sizeWords", () => {
  it("says about so many megabytes, rounded to a whole one", () => {
    expect(sizeWords(45 * MB)).toBe("about 45 MB");
    expect(sizeWords(44.6 * MB)).toBe("about 45 MB");
    expect(sizeWords(45.4 * MB)).toBe("about 45 MB");
    expect(sizeWords(1 * MB)).toBe("about 1 MB");
  });

  it("says under 1 MB for less than a megabyte, nothing included", () => {
    expect(sizeWords(0)).toBe("under 1 MB");
    expect(sizeWords(1)).toBe("under 1 MB");
    expect(sizeWords(MB - 1)).toBe("under 1 MB");
  });

  it("says gigabytes, to one decimal, from a thousand megabytes", () => {
    expect(sizeWords(1000 * MB)).toBe("about 1 GB");
    expect(sizeWords(1540 * MB)).toBe("about 1.5 GB");
    expect(sizeWords(12_340 * MB)).toBe("about 12.3 GB");
  });

  it("never says a smaller size for a larger file", () => {
    const value = (words: string) => {
      if (words === "under 1 MB") return 0;
      const [, n, unit] = /^about ([\d.]+) (MB|GB)$/.exec(words) ?? [];
      if (n === undefined) throw new Error(`not a size: ${words}`);
      return Number(n) * (unit === "GB" ? 1000 : 1);
    };
    fc.assert(
      fc.property(fc.nat({ max: 50_000 * MB }), fc.nat({ max: 50_000 * MB }), (a, b) => {
        const [small, large] = a <= b ? [a, b] : [b, a];
        expect(value(sizeWords(small))).toBeLessThanOrEqual(value(sizeWords(large)));
      }),
    );
  });
});

describe("estimateLine", () => {
  it("counts the photos and says the size", () => {
    expect(estimateLine(152, 45 * MB)).toBe("152 photos · about 45 MB");
  });

  it("says one photo in the singular", () => {
    expect(estimateLine(1, 300_000)).toBe("1 photo · under 1 MB");
  });

  it("says no photos for a file with none", () => {
    expect(estimateLine(0, 4_000)).toBe("0 photos · under 1 MB");
  });
});
