import { describe, expect, it } from "vitest";
import type { Zone } from "../domain";
import { placeZone } from "./place-zone";

// spec/features/map.md, "Adding a place": the date and time are "read in the place's own zone (from
// its coordinates, as a photo's are, else the trip's home zone)".
describe("placeZone", () => {
  const home: Zone = { kind: "iana", name: "Asia/Taipei" };
  const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };

  it("is the zone at the place's coordinates", () => {
    expect(placeZone({ lat: 34.99, lng: 135.78 }, () => tokyo, home)).toEqual({ zone: tokyo, zoneSource: "coordinates" });
  });

  it("is the trip's home zone when the coordinates give none", () => {
    expect(placeZone({ lat: 34.99, lng: 135.78 }, () => undefined, home)).toEqual({ zone: home, zoneSource: "trip" });
  });
});
