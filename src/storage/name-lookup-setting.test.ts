import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readNameLookup, saveNameLookup } from "./index";

// Whether the app looks up place names on its own, a setting of this device like the card size
// (spec/features/timeline.md, "Card size": the trip menu's row "Look up names automatically
// On · Off"; spec/features/photo-import.md, "Name places", "Looking up names"). On until the user
// turns it off; where the device's storage cannot be read it is On, a missing capability and no
// failure; a choice that could not be kept is reported. What a user sees of it (the row, kept
// across reloads, what stops while it is Off) is in tests/e2e/both-name-lookup-setting.spec.ts and
// tests/e2e/one-name-lookup-setting.spec.ts; here only what no screen can make happen on demand.
//
// The surface, from the plan (src/storage/name-lookup-setting.ts, exported from src/storage/index.ts):
//
//   type NameLookup = "on" | "off"
//   function readNameLookup(store?: Pick<Storage, "getItem">): NameLookup
//   function saveNameLookup(value: NameLookup, store?: Pick<Storage, "setItem">): void  // throws when it cannot keep it
//
// kept under the key "travelkept.nameLookup", apart from the trips' folders, so it is never synced
// or exported.

const KEY = "travelkept.nameLookup";

/** A device's storage held in a map, so the test can read back exactly what was written. */
function memoryStore(): Pick<Storage, "getItem" | "setItem"> & { kept: Map<string, string> } {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => { kept.set(key, value); },
  };
}

describe("looking up names automatically, kept on the device", () => {
  it("is On on a device that never chose", () => {
    expect(readNameLookup(memoryStore())).toBe("on");
  });

  it("reads back Off once Off was kept, and On once On was kept again", () => {
    const store = memoryStore();
    saveNameLookup("off", store);
    expect(readNameLookup(store)).toBe("off");
    saveNameLookup("on", store);
    expect(readNameLookup(store)).toBe("on");
  });

  it("keeps the choice under its own key, apart from the trips", () => {
    const store = memoryStore();
    saveNameLookup("off", store);
    expect([...store.kept.keys()]).toEqual([KEY]);
  });

  it("reads On when what is kept is not a choice it knows", () => {
    for (const kept of ["", "OFF", "Off", "false", "0", "no", "{\"nameLookup\":\"off\"}", "null"]) {
      expect(readNameLookup({ getItem: (key: string) => (key === KEY ? kept : null) }), kept).toBe("on");
    }
  });

  it("reads On when the device's storage cannot be read", () => {
    const failing = {
      getItem: (): string | null => {
        throw new DOMException("The operation is insecure (test)", "SecurityError");
      },
    };
    expect(readNameLookup(failing)).toBe("on");
  });

  it("reports a choice that could not be kept", () => {
    const full = {
      setItem: (): void => {
        throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError");
      },
    };
    expect(() => { saveNameLookup("off", full); }).toThrow(/quota has been exceeded \(test\)/);
  });

  it("over any sequence of choices: reads back the last one kept, and On before any", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("on" as const, "off" as const), { maxLength: 8 }), (choices) => {
        const store = memoryStore();
        for (const c of choices) saveNameLookup(c, store);
        expect(readNameLookup(store)).toBe(choices.at(-1) ?? "on");
      }),
    );
  });

  it("over anything kept under its key: Off only for exactly what Off is kept as, On otherwise", () => {
    const offStore = memoryStore();
    saveNameLookup("off", offStore);
    const offText = offStore.kept.get(KEY);
    fc.assert(
      fc.property(fc.string(), (kept) => {
        const read = readNameLookup({ getItem: (key: string) => (key === KEY ? kept : null) });
        expect(read).toBe(kept === offText ? "off" : "on");
      }),
    );
  });
});
