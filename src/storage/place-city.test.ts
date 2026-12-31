import { describe, expect, it } from "vitest";
import { changeTime, type PlaceId, type TripContents, type TripId } from "../domain";
import { mergeTripFiles } from "./index";
import { readTripFile, writeTripFile, type TripFile } from "./trip-file";

// A place's city in trip.json (spec/trip-format.md, "trip.json", the places row, as this change
// writes it from the PR 6 plan, revision 2, item 1): `city: { name, lat, lng }`, the city looked up
// for the point it holds, written only when there is one. Like the place's other fields, what a
// newer app added to it is kept when the file is written back.

const tripId = "trip-1" as TripId;
const plus9 = { kind: "offset", minutes: 540 } as const;
const T0 = Date.UTC(2026, 10, 1, 9, 0);
const kyoto = { name: "京都市", lat: 35.0394, lng: 135.7292 };
const contents: TripContents = {
  trip: { id: tripId, name: "Kyoto", homeZone: plus9 },
  places: [
    { id: "kinkakuji" as PlaceId, tripId, lat: 35.0394, lng: 135.7292, name: "Kinkaku-ji", source: "search", city: kyoto },
    { id: "unnamed" as PlaceId, tripId, lat: 34.99, lng: 135.76, source: "inferred" },
  ],
  logs: [],
  photos: [],
};
const file: TripFile = { contents, unknown: new Map() };

type Json = Record<string, unknown>;
const places = (json: Json) => json.places as Json[];

describe("a place's city in trip.json", () => {
  it("is written with the place as its name and the point it was looked up for, and read back", () => {
    const text = writeTripFile(file);
    expect(places(JSON.parse(text) as Json)[0]?.city).toEqual(kyoto);
    expect(readTripFile(text)).toEqual({ ok: true, file });
  });

  it("is not written for a place without one", () => {
    expect(places(JSON.parse(writeTripFile(file)) as Json)[1]).not.toHaveProperty("city");
  });

  it("is read as none from a file written before it", () => {
    const json = JSON.parse(writeTripFile(file)) as Json;
    delete places(json)[0]?.city;
    const read = readTripFile(JSON.stringify(json));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.contents.places[0]?.city).toBeUndefined();
  });

  // A city kept for a point the place no longer has is read as it is, and simply not valid.
  it("is read back as written when it was looked up for another point", () => {
    const moved: TripContents = { ...contents, places: [{ id: "kinkakuji" as PlaceId, tripId, lat: 35.05, lng: 135.7292, name: "Kinkaku-ji", source: "search", city: kyoto }] };
    const text = writeTripFile({ contents: moved, unknown: new Map() });
    expect(readTripFile(text)).toEqual({ ok: true, file: { contents: moved, unknown: new Map() } });
  });

  it("keeps what a newer app added to it when written back", () => {
    const json = JSON.parse(writeTripFile(file)) as Json;
    Object.assign(places(json)[0]?.city ?? {}, { source: "photon" });
    const read = readTripFile(JSON.stringify(json));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.file.contents).toEqual(contents);
    expect(places(JSON.parse(writeTripFile(read.file)) as Json)[0]?.city).toEqual({ ...kyoto, source: "photon" });
  });

  it.each<[string, (city: Json) => void, string]>([
    ["a city with no name", (c) => delete c.name, "places[0].city.name"],
    ["a city whose name is not text", (c) => (c.name = 3), "places[0].city.name"],
    ["a city with no latitude", (c) => delete c.lat, "places[0].city.lat"],
    ["a city whose longitude is not a number", (c) => (c.lng = "135.7"), "places[0].city.lng"],
  ])("refuses %s, naming the field", (_, edit, field) => {
    const json = JSON.parse(writeTripFile(file)) as Json;
    edit((places(json)[0]?.city ?? {}) as Json);
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain(field);
  });

  it("refuses a city that is not an object, naming the field", () => {
    const json = JSON.parse(writeTripFile(file)) as Json;
    Object.assign(places(json)[0] ?? {}, { city: "Kyoto" });
    const result = readTripFile(JSON.stringify(json));
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(result.ok ? "" : result.detail).toContain("places[0].city");
  });
});

// spec/features/sync.md, "Conflicts": the whole-item rule decides; the city is not an edit.
describe("merging two files' places with cities", () => {
  const stamp = (c: TripContents, at: number, edit: (p: TripContents["places"][number]) => TripContents["places"][number]): TripFile => ({
    contents: { ...c, trip: { ...c.trip, changedAt: changeTime(T0) }, places: c.places.map((p) => edit({ ...p, changedAt: changeTime(at) })) },
    unknown: new Map(),
  });

  it("keeps the place, city and all, from the copy whose place changed last, whichever file is first", () => {
    const looked = stamp(contents, T0, (p) => p);
    const renamed = stamp(contents, T0 + 1000, (p) =>
      p.id === "kinkakuji" ? { id: p.id, tripId, lat: p.lat, lng: p.lng, name: "Golden Pavilion", source: p.source, ...(p.changedAt ? { changedAt: p.changedAt } : {}) } : p,
    );
    for (const merged of [mergeTripFiles(looked, renamed), mergeTripFiles(renamed, looked)]) {
      const place = merged.contents.places.find((p) => p.id === "kinkakuji");
      expect(place?.name).toBe("Golden Pavilion");
      expect(place?.city).toBeUndefined();
    }
  });
});
