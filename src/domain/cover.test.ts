import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  chooseCover,
  chosenCover,
  groupCover,
  instantFromWallClock,
  logCover,
  type Group,
  type GroupId,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// A cover the user chooses: spec/features/timeline.md, "A log's own cover" and "A group's own
// cover"; the automatic rule in spec/features/photo-import.md, "Marks in the timeline"; saved as
// an edit of the log or the group, spec/features/sync.md, "Conflicts". How editing, merging,
// grouping, importing, sync and the trip file keep a cover is in edit.test.ts, merge.test.ts,
// groups.test.ts, import.test.ts, sync-merge.test.ts and src/storage/trip-file.test.ts. What a
// user sees of it is in tests/e2e/both-log-cover.spec.ts, one-log-cover.spec.ts,
// both-group-cover.spec.ts and one-group-cover.spec.ts.

const plus8: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip-1" as TripId;
const NOW = 9_000;

const at = (hour: number, minute = 0) => ({
  instant: instantFromWallClock({ year: 2026, month: 10, day: 5, hour, minute, second: 0 }, plus8),
  zone: plus8,
  zoneSource: "metadata" as const,
});

const gate: Place = { id: "gate" as PlaceId, tripId, lat: 39.9123, lng: 116.3972, name: "Meridian Gate", source: "search" };
const hall: Place = { id: "hall" as PlaceId, tripId, lat: 39.9152, lng: 116.3972, name: "Hall of Supreme Harmony", source: "search" };
const park: Place = { id: "park" as PlaceId, tripId, lat: 39.9254, lng: 116.3966, name: "Jingshan Park", source: "search" };

const own = (p: Place) => ({ kind: "present" as const, lat: p.lat, lng: p.lng });
const absent = { kind: "absent" } as const;

function photo(id: string, logId: string, time: ReturnType<typeof at>, coords: Photo["coords"]): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: `hash-${id}`, time, timeSource: "metadata", coords };
}
function log(id: string, time: ReturnType<typeof at>, fields: Partial<Log> = {}): Log {
  return { id: id as LogId, tripId, time, createdAt: 0, ...fields };
}

/**
 * Day 5 in Beijing:
 * - gate, 11:00: g1 with no coordinates, g2 and g3 placed from their own (g2 is the rule's cover);
 * - hall, 11:40: a1 and a2, both with no coordinates (a1 is the rule's cover);
 * - note, 12:00, written by hand: no photos;
 * - park, 16:00: k1.
 * gate, hall and note are the stops of the group 故宫博物院; park is not a stop.
 */
const trip: TripContents = {
  trip: { id: tripId, name: "Beijing", homeZone: plus8 },
  places: [gate, hall, park],
  logs: [log("gate", at(11), { placeId: gate.id }), log("hall", at(11, 40), { placeId: hall.id }), log("note", at(12), { description: "Tea" }), log("park", at(16), { placeId: park.id })],
  photos: [
    photo("g1", "gate", at(11), absent),
    photo("g2", "gate", at(11, 10), own(gate)),
    photo("g3", "gate", at(11, 20), own(gate)),
    photo("a1", "hall", at(11, 40), absent),
    photo("a2", "hall", at(11, 50), absent),
    photo("k1", "park", at(16), own(park)),
  ],
  groups: [{ id: "fc" as GroupId, tripId, name: "故宫博物院", logIds: ["gate", "hall", "note"] as LogId[] }],
};

const P = (id: string) => id as PhotoId;
const L = (id: string) => id as LogId;
const G = "fc" as GroupId;
const withLog = (id: string, fields: Partial<Log>, contents: TripContents = trip): TripContents => ({ ...contents, logs: contents.logs.map((l) => (l.id === id ? { ...l, ...fields } : l)) });
const withGroup = (fields: Partial<Group>, contents: TripContents = trip): TripContents => ({ ...contents, groups: (contents.groups ?? []).map((g) => (g.id === G ? { ...g, ...fields } : g)) });
const logIn = (c: TripContents, id: string): Log => {
  const found = c.logs.find((l) => l.id === id);
  if (!found) throw new Error(`no log ${id}`);
  return found;
};
const groupIn = (c: TripContents): Group => {
  const found = c.groups?.find((g) => g.id === G);
  if (!found) throw new Error("no group");
  return found;
};

describe("logCover", () => {
  // photo-import.md, "Marks in the timeline": "otherwise the log's earliest photo placed from its
  // own coordinates, or its earliest photo when it has none".
  it("is the earliest photo placed from its own coordinates when none is chosen", () => {
    expect(logCover(trip, L("gate"))).toBe("g2");
  });

  it("is the earliest photo when none has coordinates of its own", () => {
    expect(logCover(trip, L("hall"))).toBe("a1");
  });

  // "the photo the user chose as the log's cover while it is in the log".
  it("is the chosen cover while that photo is in the log", () => {
    expect(logCover(withLog("gate", { cover: P("g3") }), L("gate"))).toBe("g3");
    expect(logCover(withLog("gate", { cover: P("g1") }), L("gate"))).toBe("g1");
  });

  // trip-format.md, "A cover is read from its photos": one naming no photo of the log "is
  // ignored, so the cover follows the automatic rule".
  it("follows the rule when the chosen cover names a photo of another log or no photo at all", () => {
    expect(logCover(withLog("gate", { cover: P("k1") }), L("gate"))).toBe("g2");
    expect(logCover(withLog("gate", { cover: P("gone") }), L("gate"))).toBe("g2");
  });

  it("is none for a log without photos", () => {
    expect(logCover(trip, L("note"))).toBeUndefined();
    expect(logCover(withLog("note", { cover: P("g2") }), L("note"))).toBeUndefined();
  });
});

describe("chosenCover", () => {
  it("is none for a log or a group the user chose no cover for", () => {
    expect(chosenCover(trip, { log: L("gate") })).toBeUndefined();
    expect(chosenCover(trip, { group: G })).toBeUndefined();
  });

  it("is the chosen cover while its photo is in the log, or in the group's stops", () => {
    expect(chosenCover(withLog("gate", { cover: P("g3") }), { log: L("gate") })).toBe("g3");
    expect(chosenCover(withGroup({ cover: P("a2") }), { group: G })).toBe("a2");
  });

  // trip-format.md, "A cover is read from its photos".
  it("is none when the chosen cover names a photo not in the log, or not in the group's stops", () => {
    expect(chosenCover(withLog("gate", { cover: P("a1") }), { log: L("gate") })).toBeUndefined();
    expect(chosenCover(withLog("gate", { cover: P("gone") }), { log: L("gate") })).toBeUndefined();
    expect(chosenCover(withGroup({ cover: P("k1") }), { group: G })).toBeUndefined();
    expect(chosenCover(withGroup({ cover: P("gone") }), { group: G })).toBeUndefined();
  });
});

describe("groupCover", () => {
  // timeline.md, "A group's own cover": "otherwise it is its first stop's cover, chosen or by the rule".
  it("is its first stop's cover by the rule when nothing is chosen", () => {
    expect(groupCover(trip, G)).toBe("g2");
  });

  it("is its first stop's chosen cover when the group has none of its own", () => {
    expect(groupCover(withLog("gate", { cover: P("g3") }), G)).toBe("g3");
  });

  it("is the photo chosen for the group while it is in one of its stops, over the first stop's chosen cover", () => {
    expect(groupCover(withGroup({ cover: P("a2") }), G)).toBe("a2");
    expect(groupCover(withGroup({ cover: P("a2") }, withLog("gate", { cover: P("g3") })), G)).toBe("a2");
  });

  // "A group's cover naming a photo not in its stops is ignored".
  it("follows its first stop's cover when the group's chosen cover is not in its stops", () => {
    expect(groupCover(withGroup({ cover: P("k1") }), G)).toBe("g2");
    expect(groupCover(withGroup({ cover: P("gone") }), G)).toBe("g2");
  });

  it("is none for a group whose stops have no photos", () => {
    const notes: TripContents = {
      ...trip,
      logs: [...trip.logs, log("n1", at(18)), log("n2", at(19))],
      groups: [{ id: G, tripId, name: "Notes", logIds: [L("n1"), L("n2")] }],
    };
    expect(groupCover(notes, G)).toBeUndefined();
  });
});

describe("chooseCover", () => {
  // timeline.md, "A log's own cover": "Choosing a cover ... is saved at once as an edit of the log".
  it("chooses a photo of the log as its cover, stamping the log as changed and nothing else", () => {
    const after = chooseCover(trip, { log: L("gate") }, P("g3"), NOW);
    expect(logIn(after, "gate")).toEqual({ ...logIn(trip, "gate"), cover: "g3", changedAt: NOW });
    expect(after.logs.filter((l) => l.id !== "gate")).toEqual(trip.logs.filter((l) => l.id !== "gate"));
    expect(after.photos).toEqual(trip.photos);
    expect(after.places).toEqual(trip.places);
    expect(after.groups).toEqual(trip.groups);
    expect(after.trip).toEqual(trip.trip);
    expect(logCover(after, L("gate"))).toBe("g3");
  });

  // "a 'Use automatic cover' button, which returns the log to the rule".
  it("goes back to the rule when given no photo, stamping the log as changed", () => {
    const chosen = withLog("gate", { cover: P("g3") });
    const after = chooseCover(chosen, { log: L("gate") }, undefined, NOW);
    expect("cover" in logIn(after, "gate")).toBe(false);
    expect(logIn(after, "gate").changedAt).toBe(NOW);
    expect(logCover(after, L("gate"))).toBe("g2");
  });

  it("refuses a photo that is not in the log", () => {
    expect(() => chooseCover(trip, { log: L("gate") }, P("a1"), NOW)).toThrow();
    expect(() => chooseCover(trip, { log: L("gate") }, P("gone"), NOW)).toThrow();
  });

  // timeline.md, "A group's own cover"; sync.md, "Conflicts": "doing so for a group changes the group".
  it("chooses a photo of any stop as the group's cover, stamping the group and no log", () => {
    const after = chooseCover(trip, { group: G }, P("a2"), NOW);
    expect(groupIn(after)).toEqual({ ...groupIn(trip), cover: "a2", changedAt: NOW });
    expect(after.logs).toEqual(trip.logs);
    expect(after.photos).toEqual(trip.photos);
    expect(groupCover(after, G)).toBe("a2");
    // The stop's own cover is its own: "The other tiles of its card keep each stop's own cover".
    expect(logCover(after, L("hall"))).toBe("a1");
  });

  it("returns a group to its first stop's cover when given no photo", () => {
    const after = chooseCover(withGroup({ cover: P("a2") }), { group: G }, undefined, NOW);
    expect("cover" in groupIn(after)).toBe(false);
    expect(groupIn(after).changedAt).toBe(NOW);
    expect(groupCover(after, G)).toBe("g2");
  });

  it("refuses for a group a photo of a log that is not one of its stops", () => {
    expect(() => chooseCover(trip, { group: G }, P("k1"), NOW)).toThrow();
    expect(() => chooseCover(trip, { group: G }, P("gone"), NOW)).toThrow();
  });

  it("makes the chosen photo the cover, and going back restores the rule, for every photo of every log", () => {
    const withPhotos = trip.logs.filter((l) => trip.photos.some((p) => p.logId === l.id));
    const choice = fc.constantFrom(...withPhotos).chain((l) => fc.tuple(fc.constant(l.id), fc.constantFrom(...trip.photos.filter((p) => p.logId === l.id).map((p) => p.id))));
    fc.assert(
      fc.property(choice, ([logId, photoId]) => {
        const chosen = chooseCover(trip, { log: logId }, photoId, NOW);
        expect(logCover(chosen, logId)).toBe(photoId);
        expect(chosenCover(chosen, { log: logId })).toBe(photoId);
        const back = chooseCover(chosen, { log: logId }, undefined, NOW + 1);
        expect(logCover(back, logId)).toBe(logCover(trip, logId));
        expect(chosenCover(back, { log: logId })).toBeUndefined();
      }),
    );
  });
});
