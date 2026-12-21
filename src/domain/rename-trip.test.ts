import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { renameTrip, type LogId, type PhotoId, type PlaceId, type TripContents, type TripId } from "./index";

// Renaming a trip: spec/features/trips.md, "Renaming a trip" ("surrounding spaces are dropped";
// "Saving changes only the trip's name ... the identifier, logs, places and photos stay as they
// were"). What a user sees of it is in tests/e2e/both-rename-trip.spec.ts.

const tripId = "trip-1" as TripId;
const time = { instant: Date.UTC(2026, 9, 22, 4, 0), zone: { kind: "offset", minutes: 540 }, zoneSource: "metadata" } as const;
const contents: TripContents = {
  trip: { id: tripId, name: "Japan", homeZone: { kind: "iana", name: "Asia/Tokyo" } },
  places: [{ id: "place-1" as PlaceId, tripId, lat: 35.0, lng: 135.7, name: "Kinkaku-ji", source: "search" }],
  logs: [{ id: "log-1" as LogId, tripId, time, createdAt: 0, placeId: "place-1" as PlaceId }],
  photos: [{ id: "photo-1" as PhotoId, tripId, logId: "log-1" as LogId, contentHash: "a".repeat(64), time, timeSource: "metadata", coords: { kind: "absent" } }],
};

describe("renameTrip", () => {
  it("gives the trip the new name", () => {
    expect(renameTrip(contents, "Kyoto in autumn").trip.name).toBe("Kyoto in autumn");
  });

  it("drops the spaces around the name", () => {
    expect(renameTrip(contents, "  Kyoto in autumn \t").trip.name).toBe("Kyoto in autumn");
  });

  it("keeps spaces inside the name", () => {
    expect(renameTrip(contents, "Kyoto  &  Nara").trip.name).toBe("Kyoto  &  Nara");
  });

  it("changes nothing but the name, for any name that leaves something", () => {
    const name = fc.tuple(fc.stringMatching(/^\s*$/), fc.string({ minLength: 1 }).filter((s) => s.trim() !== ""), fc.stringMatching(/^\s*$/)).map((parts) => parts.join(""));
    fc.assert(
      fc.property(name, (n) => {
        const renamed = renameTrip(contents, n);
        expect(renamed).toEqual({ ...contents, trip: { ...contents.trip, name: n.trim() } });
      }),
    );
  });

  it("leaves the trip it is given as it was", () => {
    const before = structuredClone(contents);
    renameTrip(contents, "Kyoto");
    expect(contents).toEqual(before);
  });

  it("refuses a name that leaves nothing", () => {
    expect(() => renameTrip(contents, "   ")).toThrow();
  });
});
