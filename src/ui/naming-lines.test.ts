import { describe, expect, it } from "vitest";
import { lookupTrouble, namingFailures, namingLines } from "./summary-lines";

// spec/features/photo-import.md, "After import": the summary says how many new places it named from
// points of interest and how many it left to name; offline, that new places were left unnamed.
// Every new place left without a name counts to name: with candidates, with none, not asked about
// offline or after a failure, or named but not saved. "when the service was busy or did not
// answer, a line, not an error: "The place-lookup service is busy, so the app will look again for the
// places left to name" ("didn't answer" in place of "is busy") ...; when the lookup failed for
// another reason, the error in plain words".
//
// NamingOutcome (src/ui/run-import.ts) gains `busy?: "busy" | "timeout"`, set in place of `error`
// when the lookup failed with a BusyError or a TimeoutError; `error` is only for other failures.

describe("namingLines", () => {
  it("says nothing when no place was asked about", () => {
    expect(namingLines("en", { named: 0, toName: 0 })).toEqual([]);
  });

  it("counts named places and places to name, in the singular and the plural", () => {
    expect(namingLines("en", { named: 1, toName: 1, toNamePhotos: 1 })).toEqual(["Named 1 new place from nearby points of interest", "1 place to name · 1 photo"]);
    expect(namingLines("en", { named: 2, toName: 3, toNamePhotos: 7 })).toEqual(["Named 2 new places from nearby points of interest", "3 places to name · 7 photos"]);
  });

  it("says the device was offline", () => {
    expect(namingLines("en", { named: 0, toName: 0, offline: true })).toEqual(["You were offline, so new places were left unnamed"]);
  });

  it("leaves a failure to the error notice, keeping what was named before it", () => {
    expect(namingLines("en", { named: 1, toName: 0, error: new Error("down") })).toEqual(["Named 1 new place from nearby points of interest"]);
  });

  it("shows a failed lookup and a failed save of the names as different errors", () => {
    const down = new Error("down");
    const full = new Error("disk full");
    expect(namingFailures({ named: 0, toName: 0 })).toEqual([]);
    expect(namingFailures({ named: 1, toName: 0, error: down })).toEqual([{ what: "Couldn't look up place names", error: down, said: "Couldn't look up place names: something went wrong with the map service." }]);
    expect(namingFailures({ named: 0, toName: 0, saveError: full })).toEqual([{ what: "Couldn't save the names of new places", error: full }]);
    expect(namingLines("en", { named: 0, toName: 0, saveError: full })).toEqual([]);
  });

  it("says offline both that new places were left unnamed and how many there are to name", () => {
    const lines = namingLines("en", { named: 0, toName: 2, toNamePhotos: 3, offline: true });
    expect(lines).toContain("You were offline, so new places were left unnamed");
    expect(lines).toContain("2 places to name · 3 photos");
    expect(lines).toHaveLength(2);
  });

  it("counts the places left to name beside a failed lookup", () => {
    expect(namingLines("en", { named: 1, toName: 2, toNamePhotos: 2, error: new Error("down") })).toEqual(["Named 1 new place from nearby points of interest", "2 places to name · 2 photos"]);
  });

  it("says in a line, not an error, that the service was busy and the app will look again", () => {
    const outcome = { named: 1, toName: 2, toNamePhotos: 3, busy: "busy" } as const;
    expect(namingLines("en", outcome)).toEqual([
      "Named 1 new place from nearby points of interest",
      "2 places to name · 3 photos",
      "The place-lookup service is busy, so the app will look again for the places left to name",
    ]);
    expect(namingFailures(outcome)).toEqual([]);
  });

  it("says in a line, not an error, that the service didn't answer and the app will look again", () => {
    const outcome = { named: 0, toName: 2, toNamePhotos: 2, busy: "timeout" } as const;
    expect(namingLines("en", outcome)).toEqual(["2 places to name · 2 photos", "The place-lookup service didn't answer, so the app will look again for the places left to name"]);
    expect(namingFailures(outcome)).toEqual([]);
  });

  it("counts the places left to name when their names could not be saved", () => {
    expect(namingLines("en", { named: 0, toName: 2, toNamePhotos: 4, saveError: new Error("disk full") })).toEqual(["2 places to name · 4 photos"]);
  });
});

// spec/features/map.md, "A busy service": a failed lookup is said in one plain sentence, with the
// service's status code at most; photo-import.md, "After import": only a failure that is not
// busyness is an error, "Couldn't look up place names: something went wrong with the map service.
// These places are on the to-do list under Name places." (the second part only when some are left).
describe("a failed lookup in plain words", () => {
  const named = (name: string) => Object.assign(new Error("Overpass answered 502: # 502 Gateway Timeout (test)"), { name });

  it("says the map service is busy, didn't answer, or went wrong", () => {
    expect(lookupTrouble(named("BusyError"))).toBe("the map service is busy");
    expect(lookupTrouble(named("TimeoutError"))).toBe("the map service didn't answer");
    expect(lookupTrouble(named("Error"))).toBe("something went wrong with the map service");
    expect(lookupTrouble("not an error")).toBe("something went wrong with the map service");
  });

  it("says where the places it left went when there are any, without sending the user to look up again", () => {
    const down = Object.assign(new Error("Overpass answered 500"), { name: "Error" });
    const [left] = namingFailures({ named: 0, toName: 2, toNamePhotos: 3, error: down });
    expect(left?.said).toBe("Couldn't look up place names: something went wrong with the map service. These places are on the to-do list under Name places.");
    expect(left?.error).toBe(down);
    const [none] = namingFailures({ named: 1, toName: 0, error: down });
    expect(none?.said).toBe("Couldn't look up place names: something went wrong with the map service.");
    expect(none?.said).not.toContain("500");
  });

  it("never sends the user to \"Look up again\": the app looks again for those places itself", () => {
    for (const name of ["BusyError", "TimeoutError", "Error"]) {
      for (const f of namingFailures({ named: 0, toName: 3, error: named(name) })) expect(f.said ?? "").not.toMatch(/Look up again/);
    }
  });
});

// Looking up names automatically turned off in Settings (spec/features/timeline.md, "Looking
// up names automatically", the row "Look up names automatically  On · Off"; spec/features/photo-import.md, "After
// import"; spec/features/location-history.md, "The result", whose naming lines are an import's):
// the summary counts the new places left to name, as ever, and says why none was looked up in a
// line, not an error: "Place names weren't looked up: turned off in Settings.". Off is checked
// before the network, so the outcome says Off and not offline.
//
// NamingOutcome (src/ui/run-import.ts) gains, from the plan, `off?: true`.
describe("namingLines with looking up names turned off", () => {
  const offLine = "Place names weren't looked up: turned off in Settings.";

  it("says the names weren't looked up because it is turned off, beside how many places are left to name", () => {
    const lines = namingLines("en", { named: 0, toName: 2, toNamePhotos: 3, off: true });
    expect(lines).toContain(offLine);
    expect(lines).toContain("2 places to name · 3 photos");
    expect(lines).toHaveLength(2);
  });

  it("says it for one place too, in the singular count", () => {
    const lines = namingLines("en", { named: 0, toName: 1, toNamePhotos: 1, off: true });
    expect(lines).toContain(offLine);
    expect(lines).toContain("1 place to name · 1 photo");
  });

  it("is a line, never an error", () => {
    expect(namingFailures({ named: 0, toName: 2, toNamePhotos: 2, off: true })).toEqual([]);
  });

  it("says nothing of being offline or of a busy service when it is turned off", () => {
    for (const line of namingLines("en", { named: 0, toName: 2, toNamePhotos: 2, off: true })) {
      expect(line).not.toMatch(/offline|busy|didn't answer|look again/);
    }
  });

  // Revision 1, "Changing while something runs": turned Off partway, the places an earlier ask
  // answered hold candidates and count to name like the rest, with the Off line.
  it("says it when it was turned off partway, the places asked about and those not all counted to name", () => {
    const lines = namingLines("en", { named: 0, toName: 12, toNamePhotos: 12, off: true });
    expect(lines).toEqual(expect.arrayContaining(["12 places to name · 12 photos", offLine]));
  });

  it("says nothing of it when it is On", () => {
    expect(namingLines("en", { named: 0, toName: 2, toNamePhotos: 2 })).not.toContain(offLine);
    expect(namingLines("en", { named: 0, toName: 2, toNamePhotos: 2, offline: true })).not.toContain(offLine);
  });
});

// spec/features/photo-import.md, "After import": the summary says "how many places it kept apart
// from a place a short walk away, on "Places to check" ("1 place to check")", after the places named
// and left to name; "The one exception ... the summary counts it as a place to check, not among the
// places named". NamingOutcome gains `toCheck: number` (src/ui/run-import.ts, from the plan).
describe("namingLines for places kept apart", () => {
  it("says 1 place to check, after the places left to name", () => {
    expect(namingLines("en", { named: 0, toName: 1, toNamePhotos: 2, toCheck: 1 })).toEqual(["1 place to name · 2 photos", "1 place to check"]);
  });

  it("says places to check in the plural", () => {
    expect(namingLines("en", { named: 0, toName: 0, toCheck: 2 })).toEqual(["2 places to check"]);
  });

  it("says nothing of places to check when none was kept apart", () => {
    expect(namingLines("en", { named: 0, toName: 1, toNamePhotos: 1, toCheck: 0 })).toEqual(["1 place to name · 1 photo"]);
  });

  it("says nothing of places to check offline, when none could be", () => {
    expect(namingLines("en", { named: 0, toName: 0, offline: true, toCheck: 0 })).toEqual(["You were offline, so new places were left unnamed"]);
  });
});
