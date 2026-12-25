import { describe, expect, it } from "vitest";
import { forgetAccount, readAccount, saveAccount } from "./index";

// spec/features/sync.md, "Signing in": the account is remembered on the device, its token never,
// and signing out forgets it. Like the card size, a device setting: kept under one key, never
// synced or exported. What a user sees of it (reload, sign out) is in
// tests/e2e/both-sign-in.spec.ts; here only what no screen can make happen on demand.

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** A device's storage held in a map, so the test can read back exactly what was written. */
function memoryStore(): Store & { kept: Map<string, string> } {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => { kept.set(key, value); },
    removeItem: (key) => { kept.delete(key); },
  };
}

describe("the account remembered on the device", () => {
  it("is none on a device that remembers nothing", () => {
    expect(readAccount(memoryStore())).toBeUndefined();
  });

  it("is the email saved, under travelkept.account and nothing else", () => {
    const store = memoryStore();
    saveAccount("ana@example.com", store);
    expect(readAccount(store)).toBe("ana@example.com");
    expect([...store.kept.keys()]).toEqual(["travelkept.account"]);
    expect(store.kept.get("travelkept.account")).toBe("ana@example.com");
  });

  it("is the latest email saved, when another account signs in", () => {
    const store = memoryStore();
    saveAccount("ana@example.com", store);
    saveAccount("bob@example.com", store);
    expect(readAccount(store)).toBe("bob@example.com");
    expect([...store.kept.keys()]).toEqual(["travelkept.account"]);
  });

  it("is none once forgotten, leaving the device's other settings", () => {
    const store = memoryStore();
    store.setItem("travelkept.cardSize", "small");
    saveAccount("ana@example.com", store);
    forgetAccount(store);
    expect(readAccount(store)).toBeUndefined();
    expect([...store.kept.keys()]).toEqual(["travelkept.cardSize"]);
  });

  it("is none when the device's storage cannot be read", () => {
    const failing = {
      getItem: (): string | null => {
        throw new DOMException("The operation is insecure (test)", "SecurityError");
      },
    };
    expect(readAccount(failing)).toBeUndefined();
  });
});
