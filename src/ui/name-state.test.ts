import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Place, PlaceId, PoiCandidate, TripId } from "../domain";
import type { LookupStatus } from "./lookup-schedule";
import { nameStateWords } from "./name-state";

// The state line of a place to name, the same words on its row of "Name places" and in a log's
// edit form ("To do" box): spec/features/photo-import.md, "Dealing with the to-do list", "Name
// places" (with candidates, "Several places nearby" or, with a single candidate farther than 30 m,
// "A place nearby, not close enough to be sure"; without, "No suggested names", or, while a
// lookup is owed, what looking up says about it); spec/features/timeline.md, "Editing a log",
// "To do" ("the place's state in the words of its row in the list"). What a user sees of it is in
// tests/e2e/both-todo-in-edit.spec.ts and both-lookup-names.spec.ts.
//
// Signature, from src/ui/name-state.ts:
//
//   function nameStateWords(language: Language, place: Place, lookup: LookupStatus): string

const tripId = "trip-1" as TripId;
const place = (fields: Partial<Place> = {}): Place => ({ id: "spot" as PlaceId, tripId, lat: 31.2, lng: 121.46, source: "inferred", ...fields });
const candidate = (name: string, distanceMeters: number): PoiCandidate => ({ name, tag: "amenity=cafe", distanceMeters, providerId: `osm:N${name.replace(/\W/g, "")}` });

const idle: LookupStatus = { kind: "idle" };
const looking: LookupStatus = { kind: "looking", places: 3 };
const waiting: LookupStatus = { kind: "waiting", why: "busy", found: 0, left: 3, at: Date.UTC(2026, 11, 19, 9, 1) };
const offline: LookupStatus = { kind: "offline" };
const statuses = [idle, looking, waiting, offline];

const several = "Several places nearby";
const notSure = "A place nearby, not close enough to be sure";
const likely = "A place nearby";
const noneFound = "No suggested names";

describe("nameStateWords", () => {
  describe("a place with candidates", () => {
    it("says several places nearby for two or more", () => {
      expect(nameStateWords("en", place({ candidates: [candidate("Jing'an Café", 14), candidate("Changle Road Station", 26)] }), idle)).toBe(several);
    });

    it("says several places nearby for two or more all farther than 30 m", () => {
      expect(nameStateWords("en", place({ candidates: [candidate("Xintiandi", 45), candidate("Dapuqiao Station", 64)] }), idle)).toBe(several);
    });

    it("says a place nearby, not close enough to be sure, for a single candidate farther than 30 m", () => {
      expect(nameStateWords("en", place({ candidates: [candidate("Night Market", 60)] }), idle)).toBe(notSure);
    });

    // "Until the rule is tuned the app names no place on its own": a single candidate at 30 m or
    // nearer is offered as the likely one, and one just beyond is not close enough to be sure.
    it("says a place nearby for a single candidate within 30 m, the one the app no longer takes on its own", () => {
      expect(nameStateWords("en", place({ candidates: [candidate("Ximen Station", 12)] }), idle)).toBe(likely);
      expect(nameStateWords("en", place({ candidates: [candidate("Edge Café", 30)] }), idle)).toBe(likely);
    });

    it("says not close enough to be sure for a single candidate just beyond 30 m", () => {
      expect(nameStateWords("en", place({ candidates: [candidate("Beyond Café", 30.5)] }), idle)).toBe(notSure);
    });

    // A row with candidates offers them, whatever looking up is doing.
    it("says what its candidates are, whatever looking up is doing and even when owed a lookup", () => {
      for (const lookup of statuses) {
        expect(nameStateWords("en", place({ candidates: [candidate("A", 10), candidate("B", 20)], lookUp: true }), lookup)).toBe(several);
        expect(nameStateWords("en", place({ candidates: [candidate("Far", 80)] }), lookup)).toBe(notSure);
      }
    });
  });

  describe("a place without candidates", () => {
    it("says no suggested names when none were kept or the list is empty", () => {
      expect(nameStateWords("en", place(), idle)).toBe(noneFound);
      expect(nameStateWords("en", place({ candidates: [] }), idle)).toBe(noneFound);
    });

    // A place owed nothing says nothing of looking up, while other places are looked up.
    it("says no suggested names when owed no lookup, whatever looking up is doing", () => {
      for (const lookup of statuses) expect(nameStateWords("en", place(), lookup)).toBe(noneFound);
    });

    // "One status line": "those rows say "Looking up""; "the rows say "Waiting""; "the rows say
    // "Waiting for network"".
    it("says what looking up says of it while it is owed a lookup", () => {
      const owed = place({ lookUp: true });
      expect(nameStateWords("en", owed, looking)).toBe("Looking up");
      expect(nameStateWords("en", owed, waiting)).toBe("Waiting");
      expect(nameStateWords("en", owed, { ...waiting, why: "timeout", found: 2 })).toBe("Waiting");
      expect(nameStateWords("en", owed, { ...waiting, why: "failed" })).toBe("Waiting");
      expect(nameStateWords("en", owed, offline)).toBe("Waiting for network");
    });

    // Revision 1 of the plan for turning automatic lookups off: a row without candidates and
    // owed no lookup says "No suggested names" whether or not the place was ever asked about,
    // since places made while lookups are off never were; "No nearby place found" claimed a
    // search. The edit form's "Nearby places" keeps its own words, as it did look.
    it("never says no nearby place was found, which would claim a search that may not have been made", () => {
      for (const lookup of statuses) {
        expect(nameStateWords("en", place(), lookup)).not.toMatch(/nearby place found/i);
        expect(nameStateWords("en", place({ lookUp: true }), lookup)).not.toMatch(/nearby place found/i);
      }
    });

    it("says no suggested names when owed a lookup but looking up has nothing to say", () => {
      expect(nameStateWords("en", place({ lookUp: true }), idle)).toBe(noneFound);
      expect(nameStateWords("en", place({ lookUp: true, candidates: [] }), idle)).toBe(noneFound);
    });
  });

  it("over any place and status: always one of the row's words, and the candidate words exactly when it has candidates", () => {
    const arbitraryCandidates = fc.array(fc.double({ min: 0, max: 500, noNaN: true }), { maxLength: 6 }).map((ds) => ds.map((d, i) => candidate(`C${String(i)}`, d)));
    const arbitraryStatus = fc.constantFrom(...statuses);
    fc.assert(
      fc.property(arbitraryCandidates, fc.boolean(), arbitraryStatus, (candidates, owed, lookup) => {
        const words = nameStateWords("en", place({ candidates, ...(owed ? { lookUp: true as const } : {}) }), lookup);
        if (candidates.length > 1) expect(words).toBe(several);
        else if (candidates.length === 1) expect(words).toBe((candidates[0]?.distanceMeters ?? 0) <= 30 ? likely : notSure);
        else expect([noneFound, "Looking up", "Waiting", "Waiting for network"]).toContain(words);
        if (!owed && candidates.length === 0) expect(words).toBe(noneFound);
      }),
    );
  });
});

// photo-import.md, "One status line": the user's own lookup while automatic lookups are Off. Rows
// say nothing of looking up once it got no answer, and only the places it asks about say "Looking up".
describe("nameStateWords for the user's own lookup while automatic lookups are Off", () => {
  const owed = place({ lookUp: true });

  it("says no suggested names once it got no answer or found no network", () => {
    for (const why of ["busy", "timeout", "failed"] as const) expect(nameStateWords("en", owed, { kind: "stopped", why })).toBe(noneFound);
    expect(nameStateWords("en", owed, { kind: "no-network" })).toBe(noneFound);
  });

  it("says looking up only for a place it asks about", () => {
    expect(nameStateWords("en", owed, { kind: "looking", places: 1, only: new Set([owed.id]) })).toBe("Looking up");
    expect(nameStateWords("en", owed, { kind: "looking", places: 1, only: new Set(["another" as PlaceId]) })).toBe(noneFound);
  });
});
