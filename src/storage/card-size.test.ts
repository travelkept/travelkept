import { describe, expect, it } from "vitest";
import { readCardSize, saveCardSize } from "./card-size";

// spec/features/timeline.md, "Layout", "On a phone", "Card size": the size is kept on this device;
// where the device keeps nothing it is Medium, and a choice that could not be kept is reported.
// What a user sees of it (each size, kept across trips and reloads) is in
// tests/e2e/phone-card-size.spec.ts; here only what no screen can make happen on demand.
describe("card size kept on the device", () => {
  it("reads Medium when what is kept is not a size it knows", () => {
    for (const kept of ["huge", "", "Small", "LARGE", "{\"size\":\"small\"}", "null"]) {
      expect(readCardSize({ getItem: () => kept }), kept).toBe("medium");
    }
  });

  it("reads Medium when the device's storage cannot be read", () => {
    const failing = {
      getItem: (): string | null => {
        throw new DOMException("The operation is insecure (test)", "SecurityError");
      },
    };
    expect(readCardSize(failing)).toBe("medium");
  });

  it("reports a choice that could not be kept", () => {
    const full = {
      setItem: (): void => {
        throw new DOMException("The quota has been exceeded (test)", "QuotaExceededError");
      },
    };
    expect(() => { saveCardSize("small", full); }).toThrow(/quota has been exceeded \(test\)/);
  });
});
