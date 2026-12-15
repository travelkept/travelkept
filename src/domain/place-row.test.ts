import { describe, expect, it } from "vitest";
import {
  instantFromWallClock, nearestPlace, placeRow, placesToFind, readPlaceInput,
  type Log, type LogId, type Place, type PlaceId, type TripContents, type TripId, type Zone,
} from "./index";

// spec/features/map.md, "Places without a point" ("On the to-do list": "Give it a place" applies to
// every log of the row and drops their place to find; "Adding a place without a point": a link with
// no point whose text carries a name; "Finding points with an assistant": the nearest place).

const tripId = "trip-1" as TripId;
const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };
const at = (day: number, hour: number) => ({ instant: instantFromWallClock({ year: 2026, month: 10, day, hour, minute: 0, second: 0 }, taipei), zone: taipei, zoneSource: "trip" as const });
const log = (id: string, time: Log["time"], fields: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time, createdAt: 0, ...fields });
const temple: Place = { id: "temple" as PlaceId, tripId, lat: 35.0158, lng: 135.6737, name: "Tenryu-ji", source: "manual" };
const station: Place = { id: "station" as PlaceId, tripId, lat: 35.0172, lng: 135.6777, source: "manual" };
const trip: TripContents = {
  trip: { id: tripId, name: "Kyoto", homeZone: taipei },
  places: [temple, station],
  logs: [
    log("a", at(20, 12), { toFind: { name: "Kissa Master" } }),
    log("b", at(21, 12), { toFind: { name: "kissa master " } }),
    log("c", at(22, 12), { toFind: { name: "Tofu stall" } }),
  ],
  photos: [],
};

describe("placeRow", () => {
  it("gives every log of the row the place, and drops their place to find", () => {
    const after = placeRow(trip, "a" as LogId, { kind: "existing", id: temple.id }, "new" as PlaceId);
    for (const id of ["a", "b"]) expect(after.logs.find((l) => l.id === id)).toMatchObject({ placeId: "temple", placeSetByUser: true });
    expect(after.logs.filter((l) => l.toFind).map((l) => l.id)).toEqual(["c"]);
  });

  it("makes one place of a point picked on the map for all the logs of the row", () => {
    const after = placeRow(trip, "a" as LogId, { kind: "point", lat: 34.9, lng: 135.7 }, "new" as PlaceId);
    expect(after.places).toHaveLength(trip.places.length + 1);
    expect(after.logs.filter((l) => l.placeId === "new").map((l) => l.id)).toEqual(["a", "b"]);
  });

  // spec/features/timeline.md, "Logs in the timeline": a log's own title stays when it gets a place.
  it("keeps the title of its own of a log of the row", () => {
    const titled = { ...trip, logs: trip.logs.map((l) => (l.id === "b" ? { ...l, title: "Coffee with Aki" } : l)) };
    for (const choice of [{ kind: "existing" as const, id: temple.id }, { kind: "point" as const, lat: 34.9, lng: 135.7 }]) {
      const after = placeRow(titled, "a" as LogId, choice, "new" as PlaceId);
      expect(after.logs.find((l) => l.id === "b")?.title).toBe("Coffee with Aki");
      expect(after.logs.find((l) => l.id === "a")).not.toHaveProperty("title");
    }
  });

  it("refuses a row that is not there", () => {
    expect(() => placeRow(trip, "zzz" as LogId, { kind: "existing", id: temple.id }, "new" as PlaceId)).toThrow();
    expect(placesToFind(trip)).toHaveLength(2);
  });
});

describe("nearestPlace", () => {
  it("is the place nearest the point, with how far", () => {
    const near = nearestPlace(trip.places, { lat: 35.0159, lng: 135.6738 });
    expect(near?.place.id).toBe("temple");
    expect(near?.meters).toBeLessThan(20);
  });

  it("is none for a trip with no places", () => {
    expect(nearestPlace([], { lat: 35, lng: 135 })).toBeUndefined();
  });
});

describe("readPlaceInput, a link with no point", () => {
  const search = "https://www.google.com/maps/search/ramen/@35.0116,135.7681,15z";

  it("keeps the name and address shared beside it, to be written down as a place to find", () => {
    expect(readPlaceInput(`Ramen Kagetsu\nRamen restaurant\nSaga, Kyoto\n${search}`)).toEqual({ kind: "no-position", name: "Ramen Kagetsu", address: "Saga, Kyoto" });
  });

  it("keeps no name for a link alone", () => {
    expect(readPlaceInput(search)).toEqual({ kind: "no-position" });
  });
});
