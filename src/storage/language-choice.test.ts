import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readLanguageChoice, saveLanguageChoice, type LanguageChoice } from "./language-choice";

// spec/platform.md, "The interface language": the choice is "kept on this device for every trip,
// never synced or exported, as the card size is ... where the device keeps nothing, it is
// Automatic each time the app opens". What a user sees of it (chosen, applied at once, kept across
// reloads and trips) is in tests/e2e/both-language-choice.spec.ts; here only what no screen can
// make happen on demand.

/** A device's storage held in memory. */
function memory(): Pick<Storage, "getItem" | "setItem"> {
  const kept = new Map<string, string>();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); } };
}

describe("language choice kept on the device", () => {
  it("reads Automatic on a device that never chose", () => {
    expect(readLanguageChoice(memory())).toBe("auto");
  });

  it("reads Automatic when what is kept is not a choice it knows", () => {
    for (const kept of ["", "zh-TW", "zh-Hant-TW", "zh", "EN", "Auto", "fr", "zh-Hans", "{\"language\":\"en\"}", "null"]) {
      expect(readLanguageChoice({ getItem: () => kept }), kept).toBe("auto");
    }
  });

  it("reads Automatic when the device's storage cannot be read", () => {
    const failing = {
      getItem: (): string | null => {
        throw new DOMException("The operation is insecure (test)", "SecurityError");
      },
    };
    expect(readLanguageChoice(failing)).toBe("auto");
  });

  it("reads back every choice it kept", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom<LanguageChoice>("auto", "en", "zh-Hant"), { minLength: 1, maxLength: 5 }), (choices) => {
        const store = memory();
        for (const choice of choices) saveLanguageChoice(choice, store);
        expect(readLanguageChoice(store)).toBe(choices[choices.length - 1]);
      }),
    );
  });

  it("throws when the choice cannot be kept, for the screen to carry on with it unkept", () => {
    const full = {
      setItem: (): void => {
        throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError");
      },
    };
    expect(() => { saveLanguageChoice("zh-Hant", full); }).toThrow(/quota has been exceeded \(test\)/);
  });

  // Kept apart from the card size: choosing one leaves the other as it was.
  it("keeps the choice under its own name, leaving the device's other settings as they were", () => {
    const store = memory();
    store.setItem("travelkept.cardSize", "small");
    saveLanguageChoice("zh-Hant", store);
    expect(store.getItem("travelkept.cardSize")).toBe("small");
  });
});
