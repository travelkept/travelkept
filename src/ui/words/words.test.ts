import { describe, expect, it } from "vitest";
import { en } from "./en";
import { wordsFor, type Words } from "./index";
import { zhHant } from "./zh-hant";

// spec/platform.md, "The interface language": every word the app itself shows follows the
// interface language, from the app's catalogue of words. The Chinese catalogue has an entry for
// every English one, and holds no English: only the names that are not the app's words may stay
// in Latin letters.
//
// Entries are strings, or functions for values filled in and plurals. A function's arguments are
// numbers or strings, in order, so each can be called here with sample numbers.

/** Latin-letter words a Chinese entry may hold: the app's name. */
const allowedLatin = [/TravelKept/g];

/** One catalogue entry, found by its path of keys. */
interface Entry {
  path: string;
  value: unknown;
}

function entries(tree: unknown, prefix = ""): Entry[] {
  if (typeof tree !== "object" || tree === null) return [{ path: prefix, value: tree }];
  return Object.entries(tree).flatMap(([key, value]) => entries(value, prefix ? `${prefix}.${key}` : key));
}

/** Sample arguments for a function entry: each of these numbers for every argument. */
const samples = [0, 1, 2, 12];

/** What an entry shows: the string, or the function's output for each sample. */
function shown(entry: Entry): string[] {
  const { value } = entry;
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    const fn = value as (...args: number[]) => unknown;
    return samples.map((n) => {
      const out = fn(...Array.from({ length: fn.length }, () => n));
      if (typeof out !== "string") throw new Error(`${entry.path}(${String(n)}) gave ${typeof out}, not text`);
      return out;
    });
  }
  throw new Error(`${entry.path} is ${typeof value}, neither text nor a function`);
}

const enEntries = entries(en);
const zhEntries = entries(zhHant);

describe("the catalogue of words", () => {
  it("gives each language its own catalogue", () => {
    expect(wordsFor("en")).toBe(en);
    expect(wordsFor("zh-Hant")).toBe(zhHant);
    // Both catalogues have the one shape, so a missing Chinese entry fails the type check too.
    const chinese: Words = zhHant;
    expect(chinese).toBe(zhHant);
  });

  it("has words to check", () => {
    expect(enEntries.length).toBeGreaterThan(0);
  });

  it("has a Chinese entry for every English one, and no other, at every depth", () => {
    expect(zhEntries.map((e) => e.path).sort()).toEqual(enEntries.map((e) => e.path).sort());
  });

  it("makes each Chinese entry the same kind as the English, a function taking as many values", () => {
    const kind = (v: unknown) => (typeof v === "function" ? `function/${String((v as (...a: unknown[]) => unknown).length)}` : typeof v);
    const zhKinds = Object.fromEntries(zhEntries.map((e) => [e.path, kind(e.value)]));
    expect(zhKinds).toEqual(Object.fromEntries(enEntries.map((e) => [e.path, kind(e.value)])));
  });

  it.each([
    ["English", enEntries],
    ["Chinese", zhEntries],
  ])("leaves no %s entry empty, and fills every value in", (_language, all) => {
    const bad = all.flatMap((e) => shown(e).filter((s) => s.trim() === "" || /undefined|NaN|\[object/.test(s)).map((s) => `${e.path}: ${JSON.stringify(s)}`));
    expect(bad).toEqual([]);
  });

  it("writes no Chinese entry with a word in Latin letters, the app's name aside", () => {
    const latin = zhEntries.flatMap((e) =>
      shown(e)
        .map((s) => allowedLatin.reduce((rest, a) => rest.replace(a, ""), s))
        .filter((s) => /[A-Za-z]/.test(s))
        .map((s) => `${e.path}: ${s}`),
    );
    expect(latin).toEqual([]);
  });
});
