import { describe, expect, it } from "vitest";
import { lookupTrouble, namingFailures, namingLines } from "./summary-lines";

// spec/features/photo-import.md, "After import": the summary says how many new places it named from
// points of interest and how many it left to name; offline, that new places were left unnamed.
// Every new place left without a name counts to name: with candidates, with none, not asked about
// offline or after a failure, or named but not saved.

describe("namingLines", () => {
  it("says nothing when no place was asked about", () => {
    expect(namingLines({ named: 0, toName: 0 })).toEqual([]);
  });

  it("counts named places and places to name, in the singular and the plural", () => {
    expect(namingLines({ named: 1, toName: 1, toNamePhotos: 1 })).toEqual(["Named 1 new place from nearby points of interest", "1 place to name · 1 photo"]);
    expect(namingLines({ named: 2, toName: 3, toNamePhotos: 7 })).toEqual(["Named 2 new places from nearby points of interest", "3 places to name · 7 photos"]);
  });

  it("says the device was offline", () => {
    expect(namingLines({ named: 0, toName: 0, offline: true })).toEqual(["You were offline, so new places were left unnamed"]);
  });

  it("leaves a failure to the error notice, keeping what was named before it", () => {
    expect(namingLines({ named: 1, toName: 0, error: new Error("down") })).toEqual(["Named 1 new place from nearby points of interest"]);
  });

  it("shows a failed lookup and a failed save of the names as different errors", () => {
    const down = new Error("down");
    const full = new Error("disk full");
    expect(namingFailures({ named: 0, toName: 0 })).toEqual([]);
    expect(namingFailures({ named: 1, toName: 0, error: down })).toEqual([{ what: "Couldn't look up place names", error: down, said: "Couldn't look up place names: something went wrong with the map service." }]);
    expect(namingFailures({ named: 0, toName: 0, saveError: full })).toEqual([{ what: "Couldn't save the names of new places", error: full }]);
    expect(namingLines({ named: 0, toName: 0, saveError: full })).toEqual([]);
  });

  it("says offline both that new places were left unnamed and how many there are to name", () => {
    const lines = namingLines({ named: 0, toName: 2, toNamePhotos: 3, offline: true });
    expect(lines).toContain("You were offline, so new places were left unnamed");
    expect(lines).toContain("2 places to name · 3 photos");
    expect(lines).toHaveLength(2);
  });

  it("counts the places left to name beside a failed lookup", () => {
    expect(namingLines({ named: 1, toName: 2, toNamePhotos: 2, error: new Error("down") })).toEqual(["Named 1 new place from nearby points of interest", "2 places to name · 2 photos"]);
  });

  it("counts the places left to name when their names could not be saved", () => {
    expect(namingLines({ named: 0, toName: 2, toNamePhotos: 4, saveError: new Error("disk full") })).toEqual(["2 places to name · 4 photos"]);
  });
});

// spec/features/map.md, "A busy service": a failed lookup is said in plain words, the service's own
// answer only in the details.
describe("a failed lookup in plain words", () => {
  const named = (name: string) => Object.assign(new Error("Overpass answered 502: # 502 Gateway Timeout (test)"), { name });

  it("says the map service is busy, didn't answer, or went wrong", () => {
    expect(lookupTrouble(named("BusyError"))).toBe("the map service is busy");
    expect(lookupTrouble(named("TimeoutError"))).toBe("the map service didn't answer");
    expect(lookupTrouble(named("Error"))).toBe("something went wrong with the map service");
    expect(lookupTrouble("not an error")).toBe("something went wrong with the map service");
  });

  it("says where the places it left went when there are any, and never the service's own answer", () => {
    const busy = named("BusyError");
    const [left] = namingFailures({ named: 0, toName: 2, toNamePhotos: 3, error: busy });
    expect(left?.said).toBe("Couldn't look up place names: the map service is busy. These places are on the to-do list under Name places. Try Look up again later.");
    expect(left?.error).toBe(busy);
    const [none] = namingFailures({ named: 1, toName: 0, error: busy });
    expect(none?.said).toBe("Couldn't look up place names: the map service is busy.");
    expect(none?.said).not.toContain("502");
  });
});
