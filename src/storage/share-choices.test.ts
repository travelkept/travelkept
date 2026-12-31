import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaceId, TripId } from "../domain";
import { readShareChoices, readSharerName, saveShareChoices, saveSharerName } from "./share-choices";

// spec/features/trips.md, "Exporting a trip": "The choices are remembered per trip, on the device;
// they are not synced", "Leave out private" is "on by default", and "Your name (optional)" "is
// remembered on the device, for every trip". What a user sees of it is in
// tests/e2e/both-share-export.spec.ts; here only what no screen can make happen on demand.

/** The device's storage, as the browser's localStorage behaves. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => { items.clear(); },
    getItem: (key) => items.get(key) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (key) => { items.delete(key); },
    setItem: (key, value) => { items.set(key, value); },
  };
}

/** Storage the browser refuses to read, as in some private windows. */
function unreadable(): Storage {
  const refusing = memoryStorage();
  refusing.getItem = () => {
    throw new DOMException("The operation is insecure (test)", "SecurityError");
  };
  return refusing;
}

let storage: Storage;
beforeEach(() => {
  storage = memoryStorage();
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const kyoto = "trip-kyoto" as TripId;
const lisbon = "trip-lisbon" as TripId;
const places = (...ids: string[]) => new Set(ids as PlaceId[]);

describe("the export choices of a trip", () => {
  it("leave out private and show no place as area only until the user chooses", () => {
    const choices = readShareChoices(kyoto);
    expect(choices.leaveOutPrivate).toBe(true);
    expect([...choices.areaOnly]).toEqual([]);
  });

  it("are read back as saved", () => {
    saveShareChoices(kyoto, { leaveOutPrivate: false, areaOnly: places("inn", "shrine") });
    const choices = readShareChoices(kyoto);
    expect(choices.leaveOutPrivate).toBe(false);
    expect([...choices.areaOnly].sort()).toEqual(["inn", "shrine"]);
  });

  it("are each trip's own", () => {
    saveShareChoices(kyoto, { leaveOutPrivate: false, areaOnly: places("inn") });
    const other = readShareChoices(lisbon);
    expect(other.leaveOutPrivate).toBe(true);
    expect([...other.areaOnly]).toEqual([]);
  });

  it("are the latest saved", () => {
    saveShareChoices(kyoto, { leaveOutPrivate: false, areaOnly: places("inn") });
    saveShareChoices(kyoto, { leaveOutPrivate: true, areaOnly: places() });
    expect(readShareChoices(kyoto).leaveOutPrivate).toBe(true);
    expect([...readShareChoices(kyoto).areaOnly]).toEqual([]);
  });

  it("are the defaults when what is kept cannot be read as choices", () => {
    for (const kept of ["", "{", "null", "[]", '{"leaveOutPrivate":"no"}', '{"areaOnly":7}']) {
      saveShareChoices(lisbon, { leaveOutPrivate: false, areaOnly: places("inn") });
      // Whatever key the choices are kept under, what it holds is now this.
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key !== null) storage.setItem(key, kept);
      }
      const choices = readShareChoices(lisbon);
      expect(choices.leaveOutPrivate, kept).toBe(true);
      expect([...choices.areaOnly], kept).toEqual([]);
    }
  });

  it("are the defaults when the device's storage cannot be read", () => {
    vi.stubGlobal("localStorage", unreadable());
    expect(readShareChoices(kyoto).leaveOutPrivate).toBe(true);
  });
});

describe("the name the user shares under", () => {
  it("is empty until the user gives one", () => {
    expect(readSharerName()).toBe("");
  });

  it("is read back as saved, for every trip", () => {
    saveSharerName("Mina");
    expect(readSharerName()).toBe("Mina");
    saveShareChoices(lisbon, { leaveOutPrivate: true, areaOnly: places() });
    expect(readSharerName()).toBe("Mina");
  });

  it("can be cleared", () => {
    saveSharerName("Mina");
    saveSharerName("");
    expect(readSharerName()).toBe("");
  });

  it("is empty when the device's storage cannot be read", () => {
    vi.stubGlobal("localStorage", unreadable());
    expect(readSharerName()).toBe("");
  });
});
