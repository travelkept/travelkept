import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canonical } from "../../tests/sync-copies";
import { changeTime, mergeTrip, stampChanges, validCity, type ChangeTime, type Place, type PlaceId, type TripContents, type TripId, type Zone } from "./index";

// A place's city, looked up when the share dialog opens (spec/features/sharing.md; PR 6 plan,
// revision 2, items 1 and 2): kept with the point it was looked up for, valid only while that point
// is the place's own. Like a place's offered names, it is filled in by the app, so it is not an edit:
// no change time (spec/features/sync.md, "Conflicts": "What the app fills in by itself ... is not an
// edit"). A merge decides by the whole-item rule, and a city lost that way is looked up again.

const tripId = "trip-1" as TripId;
const plus9: Zone = { kind: "offset", minutes: 540 };
const T0 = Date.UTC(2026, 10, 1, 9, 0);
const NOW = T0 + 3_600_000;
const t = (ms: number): ChangeTime => changeTime(ms);

const kinkakuji: Place = { id: "kinkakuji" as PlaceId, tripId, lat: 35.0394, lng: 135.7292, name: "Kinkaku-ji", source: "search", changedAt: t(T0) };
const kyoto = { name: "京都市", lat: kinkakuji.lat, lng: kinkakuji.lng };
const base: TripContents = { trip: { id: tripId, name: "Kyoto", homeZone: plus9, changedAt: t(T0) }, places: [kinkakuji], logs: [], photos: [] };
const withPlace = (c: TripContents, p: Place): TripContents => ({ ...c, places: [p] });
const placeIn = (c: TripContents) => c.places[0];

describe("a place's city, saved", () => {
  it("is not stamped as an edit of the place when it is filled in", () => {
    const stamped = stampChanges(base, withPlace(base, { ...kinkakuji, city: kyoto }), NOW);
    expect(placeIn(stamped)?.changedAt).toBe(T0);
    expect(placeIn(stamped)?.city).toEqual(kyoto);
  });

  it("is not stamped as an edit when it is replaced by another lookup", () => {
    const had = withPlace(base, { ...kinkakuji, city: kyoto });
    const stamped = stampChanges(had, withPlace(base, { ...kinkakuji, city: { ...kyoto, name: "Kyoto" } }), NOW);
    expect(placeIn(stamped)?.changedAt).toBe(T0);
  });

  it("still lets moving the place be an edit, and leaves its city no longer valid", () => {
    const moved = { ...kinkakuji, lat: 35.04, city: kyoto };
    const stamped = stampChanges(withPlace(base, { ...kinkakuji, city: kyoto }), withPlace(base, moved), NOW);
    expect(placeIn(stamped)?.changedAt).toBe(NOW);
    expect(validCity(moved)).toBeUndefined();
  });
});

describe("merging a place's city", () => {
  it("takes the whole later place, city and all, whichever copy is first", () => {
    const looked = withPlace(base, { ...kinkakuji, city: kyoto });
    const renamed = withPlace(base, { ...kinkakuji, name: "Golden Pavilion", changedAt: t(NOW) });
    for (const merged of [mergeTrip(looked, renamed), mergeTrip(renamed, looked)]) {
      expect(placeIn(merged)?.name).toBe("Golden Pavilion");
      // Lost with the older copy; it is looked up again when next shared.
      expect(placeIn(merged)?.city).toBeUndefined();
    }
  });

  it("keeps the city of the later copy when that copy has one", () => {
    const renamedWithCity = withPlace(base, { ...kinkakuji, name: "Golden Pavilion", changedAt: t(NOW), city: kyoto });
    for (const merged of [mergeTrip(base, renamedWithCity), mergeTrip(renamedWithCity, base)]) {
      expect(placeIn(merged)?.city).toEqual(kyoto);
    }
  });

  it("gives the same result in either order, and merging again changes nothing, whatever cities the copies hold", () => {
    const cityOf = fc.option(fc.constantFrom(kyoto, { ...kyoto, name: "Kyoto" }, { ...kyoto, lat: 35 }), { nil: undefined });
    const copy = fc.record({ city: cityOf, at: fc.constantFrom(T0, NOW), name: fc.constantFrom("Kinkaku-ji", "Golden Pavilion") }).map(({ city, at, name }) =>
      withPlace(base, { ...kinkakuji, name, changedAt: t(at), ...(city ? { city } : {}) }),
    );
    fc.assert(
      fc.property(copy, copy, (a, b) => {
        const ab = mergeTrip(a, b);
        expect(canonical(ab)).toEqual(canonical(mergeTrip(b, a)));
        expect(canonical(mergeTrip(ab, b))).toEqual(canonical(ab));
      }),
    );
  });
});

// spec/features/sync.md, "Conflicts": between copies that differ in nothing else, the one with a
// city is kept, so a sync does not drop it each time it meets a copy that never looked one up.
describe("merging copies with and without a city", () => {
  const copies = fc
    .record({ city: fc.option(fc.constantFrom(kyoto, { ...kyoto, name: "Kyoto" }), { nil: undefined }), at: fc.constantFrom(T0, NOW), name: fc.constantFrom("Kinkaku-ji", "Golden Pavilion") })
    .map(({ city, at, name }) => withPlace(base, { ...kinkakuji, name, changedAt: t(at), ...(city ? { city } : {}) }));

  it("keeps the city, whichever copy comes first", () => {
    const looked = withPlace(base, { ...kinkakuji, city: kyoto });
    for (const merged of [mergeTrip(looked, base), mergeTrip(base, looked)]) expect(placeIn(merged)?.city).toEqual(kyoto);
  });

  it("gives the same result however three copies are grouped", () => {
    fc.assert(
      fc.property(copies, copies, copies, (a, b, c) => {
        expect(canonical(mergeTrip(mergeTrip(a, b), c))).toEqual(canonical(mergeTrip(a, mergeTrip(b, c))));
      }),
    );
  });
});
