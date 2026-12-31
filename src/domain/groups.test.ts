import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  chosenCover,
  deleteLogs,
  groupCheck,
  groupNameChoices,
  groupOf,
  groupSummary,
  groupsWithStops,
  instantFromWallClock,
  keepGroups,
  makeGroup,
  removeFromGroup,
  renameGroup,
  restoreGroups,
  timeline,
  ungroup,
  type Group,
  type GroupId,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type PoiCandidate,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// Groups of logs: spec/concepts.md, "Group" and "Invariants" (a group's stops are the logs in its
// span; at least two stops; a log is a stop of at most one group; grouping changes no log, place
// or photo); spec/features/timeline.md, "Groups" ("Making a group", "A group in the timeline",
// "Removing stops", "The note and Undo", "When stops change"); spec/trip-format.md, "A group is
// read from its stops". How deleting, merging, editing, importing and correcting a clock keep a
// group's record is in delete.test.ts, merge.test.ts, edit.test.ts, import.test.ts and
// camera-clock.test.ts; the to-do list's row for a group in place-names.test.ts. What a user sees
// of it is in tests/e2e.

const plus8: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip-1" as TripId;

const at = (hour: number, minute = 0, day = 1) => ({
  instant: instantFromWallClock({ year: 2026, month: 10, day, hour, minute, second: 0 }, plus8),
  zone: plus8,
  zoneSource: "metadata" as const,
});

const poi = (name: string, distanceMeters: number): PoiCandidate => ({ name, tag: "tourism=attraction", distanceMeters, providerId: `osm:N${name.replace(/\W/g, "")}` });

const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 39.905, lng: 116.41, name: "Peninsula Hotel", source: "search" };
const gateP: Place = { id: "gate-p" as PlaceId, tripId, lat: 39.9123, lng: 116.3972, source: "inferred", candidates: [poi("Meridian Gate", 0), poi("Palace Museum", 30)] };
const hallP: Place = { id: "hall-p" as PlaceId, tripId, lat: 39.9152, lng: 116.3972, source: "inferred", candidates: [poi("Hall of Supreme Harmony", 0), poi("Palace Museum", 50)] };
const innerP: Place = { id: "inner-p" as PlaceId, tripId, lat: 39.9168, lng: 116.3972, source: "inferred", candidates: [poi("Palace Museum", 20), poi("Hall of Central Harmony", 0)] };
/** Named: its candidates are ignored (spec/concepts.md, "Place"). */
const northP: Place = { id: "north-p" as PlaceId, tripId, lat: 39.9208, lng: 116.3972, name: "Shenwu Gate", source: "inferred", candidates: [poi("Gate Café", 10)] };
const lunchP: Place = { id: "lunch-p" as PlaceId, tripId, lat: 39.925, lng: 116.403, name: "Siji Minfu", source: "search" };
const parkP: Place = { id: "park-p" as PlaceId, tripId, lat: 39.9254, lng: 116.3966, name: "Jingshan Park", source: "search" };

function log(id: string, time: ReturnType<typeof at>, createdAt: number, fields: Partial<Log> = {}): Log {
  return { id: id as LogId, tripId, time, createdAt, ...fields };
}
function photo(id: string, logId: string, time: ReturnType<typeof at>, fields: Partial<Photo> = {}): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: id.padEnd(64, "0"), time, timeSource: "metadata", coords: { kind: "absent" }, ...fields };
}

/**
 * Day 1 in Beijing, the Forbidden City seen hall by hall:
 * - hotel, Peninsula Hotel, 8:00: a photo;
 * - gate, an unnamed place (Meridian Gate, Palace Museum offered), 11:18: photos at 11:18, 11:25;
 * - hall, an unnamed place (Hall of Supreme Harmony, Palace Museum offered), 11:42: a photo;
 * - s3, an unnamed place (Palace Museum, Hall of Central Harmony offered), 12:05: a photo;
 * - s4, the same place as s3, 12:30: photos at 12:30 and, moved there by the user, 13:40;
 * - s5, no place, 13:00, written by hand: no photos;
 * - s6, Shenwu Gate, 13:27: photos at 13:27 and 13:35;
 * - lunch, Siji Minfu, 14:30: a photo;
 * - park, Jingshan Park, 16:00: a photo.
 * Photos are listed out of time order, as a trip's file may hold them.
 */
const beijing: TripContents = {
  trip: { id: tripId, name: "Beijing", homeZone: plus8 },
  places: [hotel, gateP, hallP, innerP, northP, lunchP, parkP],
  logs: [
    log("hotel", at(8), 1, { placeId: hotel.id }),
    log("gate", at(11, 18), 2, { placeId: gateP.id }),
    log("hall", at(11, 42), 3, { placeId: hallP.id }),
    log("s3", at(12, 5), 4, { placeId: innerP.id }),
    log("s4", at(12, 30), 5, { placeId: innerP.id, photosSetByUser: true }),
    log("s5", at(13), 6, { description: "Tea in the courtyard" }),
    log("s6", at(13, 27), 7, { placeId: northP.id }),
    log("lunch", at(14, 30), 8, { placeId: lunchP.id }),
    log("park", at(16), 9, { placeId: parkP.id }),
  ],
  photos: [
    photo("n1", "s6", at(13, 27)),
    photo("n2", "s6", at(13, 35)),
    photo("h1", "hotel", at(8)),
    photo("g1", "gate", at(11, 18)),
    photo("g2", "gate", at(11, 25)),
    photo("a1", "hall", at(11, 42)),
    photo("c1", "s3", at(12, 5)),
    photo("d1", "s4", at(12, 30)),
    photo("d2", "s4", at(13, 40)),
    photo("l1", "lunch", at(14, 30)),
    photo("k1", "park", at(16)),
  ],
};

const FC = "故宫博物院";
const L = (...ids: string[]) => ids as LogId[];
const group = (id: string, name: string, ...logIds: string[]): Group => ({ id: id as GroupId, tripId, name, logIds: L(...logIds) });
const withGroups = (...groups: Group[]): TripContents => ({ ...beijing, groups });
/** `contents` with log `id` at another time, as a clock, a photo or sync can move it. */
const retimed = (contents: TripContents, id: string, time: ReturnType<typeof at>): TripContents => ({
  ...contents,
  logs: contents.logs.map((l) => (l.id === id ? { ...l, time } : l)),
});
const logIn = (c: TripContents, id: string): Log => {
  const found = c.logs.find((l) => l.id === id);
  if (!found) throw new Error(`no log ${id}`);
  return found;
};
/** Each shown group as [its id, its stops' ids], in the order given. */
const shown = (c: Pick<TripContents, "logs"> & { groups?: Group[] | undefined }) => groupsWithStops(c.groups ?? [], c.logs).map((g) => [g.group.id, g.stops.map((s) => s.id)]);
/** Each group the trip records, as [its id, name, recorded stops]. */
const recorded = (c: TripContents) => (c.groups ?? []).map((g) => [g.id, g.name, g.logIds]);
const stopsOf = (c: TripContents, id: string) => groupsWithStops(c.groups ?? [], c.logs).find((g) => g.group.id === id)?.stops ?? [];
/** Log ids in the timeline's order. */
const timelineIds = (logs: readonly Log[]) => timeline(logs).flatMap((d) => d.entries.map((e) => e.log.id));

describe("groupsWithStops", () => {
  // concepts.md, "Group": "Its span runs from the earliest recorded stop to the latest".
  it("takes every log from the earliest recorded stop to the latest, in timeline order", () => {
    expect(shown(withGroups(group("fc", FC, "gate", "s6")))).toEqual([["fc", L("gate", "hall", "s3", "s4", "s5", "s6")]]);
  });

  it("takes the stops in time order whatever order the record lists them in", () => {
    expect(shown(withGroups(group("fc", FC, "s4", "gate", "hall")))).toEqual([["fc", L("gate", "hall", "s3", "s4")]]);
  });

  // "A log that comes to lie inside the span joins", and "A log joining is not recorded".
  it("takes in a log that comes to lie inside the span, writing nothing", () => {
    const groups = [group("fc", FC, "gate", "hall", "s3", "s4", "s5", "s6")];
    const added = log("added", at(12, 45), 20, { placeId: innerP.id });
    const contents = { ...withGroups(...groups), logs: [...beijing.logs, added] };
    expect(shown(contents)).toEqual([["fc", L("gate", "hall", "s3", "s4", "added", "s5", "s6")]]);
    expect(contents.groups).toEqual(groups);
  });

  it("lets a log that joined leave when its time moves out of the span", () => {
    const contents = withGroups(group("fc", FC, "gate", "s6"));
    expect(shown(retimed(contents, "s4", at(15)))).toEqual([["fc", L("gate", "hall", "s3", "s5", "s6")]]);
  });

  // "The span moves with its stops": every stop's camera shifted two hours later.
  it("keeps the recorded stops together when they all move, taking in a log that now lies inside the span", () => {
    let contents = withGroups(group("fc", FC, "gate", "hall", "s3", "s4", "s5", "s6"));
    for (const [id, h, m] of [["gate", 13, 18], ["hall", 13, 42], ["s3", 14, 5], ["s4", 14, 30], ["s5", 15, 0], ["s6", 15, 27]] as const) contents = retimed(contents, id, at(h, m));
    expect(shown(contents)).toEqual([["fc", L("gate", "hall", "s3", "s4", "lunch", "s5", "s6")]]);
  });

  // "When the clock of only some stops' camera is corrected by hours, the span stretches over
  // everything between, and shrinks back when the correction is undone".
  it("stretches over everything between when only the middle stop moves 8 hours later, and shrinks back when it moves back", () => {
    const contents = withGroups(group("fc", FC, "gate", "hall", "s3", "s4", "s5", "s6"));
    const stretched = retimed(contents, "hall", at(19, 42));
    expect(shown(stretched)).toEqual([["fc", L("gate", "s3", "s4", "s5", "s6", "lunch", "park", "hall")]]);
    expect(shown(retimed(stretched, "hall", at(11, 42)))).toEqual(shown(contents));
  });

  it("orders stops at one instant as the timeline does, by creation then identifier", () => {
    const contents = retimed(retimed(withGroups(group("fc", FC, "gate", "s4")), "s3", at(11, 42)), "hall", at(11, 42));
    expect(shown(contents)).toEqual([["fc", L("gate", "hall", "s3", "s4")]]);
  });

  describe("spans that would overlap", () => {
    // "the group that starts first ... ends before the other's first stop; its stops after that
    // count for the other group when they lie in its span".
    it("ends the group that starts first before the other's first stop, its later stops counting for the other", () => {
      const contents = retimed(withGroups(group("x", "X", "gate", "hall", "s3"), group("y", "Y", "s4", "s5", "s6")), "s4", at(12));
      expect(shown(contents)).toEqual([
        ["x", L("gate", "hall")],
        ["y", L("s4", "s3", "s5", "s6")],
      ]);
    });

    it("undoes itself when the times move back, as it is recorded nowhere", () => {
      const before = withGroups(group("x", "X", "gate", "hall", "s3"), group("y", "Y", "s4", "s5", "s6"));
      const overlapping = retimed(before, "s4", at(12));
      expect(overlapping.groups).toEqual(before.groups);
      expect(shown(retimed(overlapping, "s4", at(12, 30)))).toEqual([
        ["x", L("gate", "hall", "s3")],
        ["y", L("s4", "s5", "s6")],
      ]);
    });

    // Starting at the same log, the one with the smaller identifier counts as starting first and
    // ends before the other's first stop, that same log: it is left with no stop, so it is not shown.
    it("between two groups starting at the same log, ends the one with the smaller identifier first", () => {
      const contents = withGroups(group("g-b", "B", "gate", "s6"), group("g-a", "A", "gate", "hall"));
      expect(shown(contents)).toEqual([["g-b", L("gate", "hall", "s3", "s4", "s5", "s6")]]);
    });

    it("ends a group before a group nested in its span, its stops after the nested one counting for none", () => {
      const contents = withGroups(group("outer", "Outer", "gate", "s6"), group("inner", "Inner", "s3", "s4"));
      expect(shown(contents)).toEqual([
        ["outer", L("gate", "hall")],
        ["inner", L("s3", "s4")],
      ]);
    });

    it("keeps a chain of three overlapping groups apart, each ending before the next one's first stop", () => {
      const contents = withGroups(group("x", "X", "gate", "s4"), group("y", "Y", "s3", "s6"), group("z", "Z", "s5", "lunch"));
      expect(shown(contents)).toEqual([
        ["x", L("gate", "hall")],
        ["y", L("s3", "s4")],
        ["z", L("s5", "s6", "lunch")],
      ]);
    });
  });

  // "A group with fewer than two stops is not shown"; concepts.md: "Has a name, always".
  it("leaves out a group with fewer than two stops in the trip, and one with an empty or blank name", () => {
    expect(shown(withGroups(group("one", "One", "gate", "gone")))).toEqual([]);
    expect(shown(withGroups(group("empty", "", "gate", "s3")))).toEqual([]);
    expect(shown(withGroups(group("blank", "   ", "gate", "s3")))).toEqual([]);
  });

  it("ignores a recorded log the trip no longer has", () => {
    expect(shown(withGroups(group("fc", FC, "gone", "hall", "s3")))).toEqual([["fc", L("hall", "s3")]]);
  });

  it("lists groups in timeline order of their first stops, and shows none for a trip without groups", () => {
    const contents = withGroups(group("late", "Late", "lunch", "park"), group("early", "Early", "hotel", "gate"));
    expect(shown(contents).map(([id]) => id)).toEqual(["early", "late"]);
    expect(shown(beijing)).toEqual([]);
  });
});

describe("groupOf", () => {
  const contents = withGroups(group("fc", FC, "gate", "s6"));

  it("gives the group a log is a stop of, recorded or joined, with its stops", () => {
    expect(groupOf(contents, "gate" as LogId)?.group.id).toBe("fc");
    expect(groupOf(contents, "s4" as LogId)?.stops.map((s) => s.id)).toEqual(L("gate", "hall", "s3", "s4", "s5", "s6"));
  });

  it("gives none for a log in no group", () => {
    expect(groupOf(contents, "lunch" as LogId)).toBeUndefined();
    expect(groupOf(beijing, "gate" as LogId)).toBeUndefined();
  });
});

describe("groupCheck", () => {
  it("waits for two logs", () => {
    expect(groupCheck(beijing, [])).toEqual({ ok: false, why: "fewer" });
    expect(groupCheck(beijing, L("gate"))).toEqual({ ok: false, why: "fewer" });
  });

  // "The logs between": taken in, whether chosen or not.
  it("takes in the logs between the first and last chosen, in time order, saying which were not chosen", () => {
    const check = groupCheck(beijing, L("s4", "gate"));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.stops.map((l) => l.id)).toEqual(L("gate", "hall", "s3", "s4"));
    expect(check.between.map((l) => l.id)).toEqual(L("hall", "s3"));
  });

  it("has none between for logs next to each other", () => {
    expect(groupCheck(beijing, L("gate", "hall"))).toMatchObject({ ok: true, between: [] });
  });

  // "a chosen log, or one between them, is already a stop of a group ... naming the first such
  // log in the timeline".
  it("refuses a log between them that is a stop of a group, naming the first such in the timeline", () => {
    const contents = withGroups(group("g", "Inner", "s3", "s4"));
    expect(groupCheck(contents, L("s6", "gate"))).toMatchObject({ ok: false, why: "in-group", log: { id: "s3" }, group: { id: "g" } });
  });

  it("refuses a chosen log that is a stop of a group", () => {
    const contents = withGroups(group("g", "Inner", "s3", "s4"));
    expect(groupCheck(contents, L("s4", "lunch"))).toMatchObject({ ok: false, why: "in-group", log: { id: "s4" } });
    expect(groupCheck(contents, L("hall", "s3"))).toMatchObject({ ok: false, why: "in-group", log: { id: "s3" } });
  });

  it("counts a log that joined a group by lying in its span as a stop", () => {
    const contents = withGroups(group("fc", FC, "gate", "s3"));
    expect(groupCheck(contents, L("hall", "lunch"))).toMatchObject({ ok: false, why: "in-group", log: { id: "hall" }, group: { id: "fc" } });
  });

  it("lets logs next to a group, outside its span, be grouped", () => {
    const contents = withGroups(group("fc", FC, "gate", "s6"));
    expect(groupCheck(contents, L("lunch", "park"))).toMatchObject({ ok: true });
  });
});

describe("makeGroup", () => {
  const id = "fc" as GroupId;

  it("records the chosen logs and those between, in time order, under the name", () => {
    const after = makeGroup(beijing, L("s4", "gate"), FC, id);
    expect(after.groups).toEqual([{ id, tripId, name: FC, logIds: L("gate", "hall", "s3", "s4") }]);
    expect(shown(after)).toEqual([["fc", L("gate", "hall", "s3", "s4")]]);
  });

  // concepts.md, "Group": "Grouping changes no log, place or photo"; "Any logs can be grouped".
  it("changes no log, place, photo or the trip, whatever the logs are", () => {
    const after = makeGroup(beijing, L("hall", "lunch"), FC, id);
    expect(after.trip).toEqual(beijing.trip);
    expect(after.logs).toEqual(beijing.logs);
    expect(after.places).toEqual(beijing.places);
    expect(after.photos).toEqual(beijing.photos);
  });

  it("keeps the trip's other groups", () => {
    const other = group("park", "Jingshan", "lunch", "park");
    const groups = makeGroup(withGroups(other), L("gate", "hall"), FC, id).groups ?? [];
    expect(groups).toHaveLength(2);
    expect(groups).toContainEqual(other);
    expect(groups).toContainEqual({ id, tripId, name: FC, logIds: L("gate", "hall") });
  });

  it("refuses what groupCheck refuses, and a blank name", () => {
    expect(() => makeGroup(beijing, L("gate"), FC, id)).toThrow();
    expect(() => makeGroup(withGroups(group("g", "Inner", "s3", "s4")), L("gate", "s6"), FC, id)).toThrow();
    expect(() => makeGroup(beijing, L("gate", "hall"), "", id)).toThrow();
    expect(() => makeGroup(beijing, L("gate", "hall"), "  ", id)).toThrow();
  });

  it("leaves the trip it was given as it was", () => {
    const copy = structuredClone(beijing);
    makeGroup(beijing, L("gate", "s6"), FC, id);
    expect(beijing).toEqual(copy);
  });
});

describe("renameGroup and ungroup", () => {
  const fc1 = group("fc", FC, "gate", "hall", "s3", "s4", "s5", "s6");
  const other = group("park", "Jingshan", "lunch", "park");
  const contents = withGroups(fc1, other);

  it("renames a group, keeping its stops and the other groups", () => {
    const after = renameGroup(contents, fc1.id, "Palace Museum");
    expect(after.groups).toHaveLength(2);
    expect(after.groups).toContainEqual({ ...fc1, name: "Palace Museum" });
    expect(after.groups).toContainEqual(other);
    expect(shown(after)).toEqual(shown(contents));
  });

  // "Ungroup removes the group at once, leaving its stops as they were".
  it("removes the group and nothing else, its stops left as they were", () => {
    const after = ungroup(contents, fc1.id);
    expect(after.groups ?? []).toEqual([other]);
    expect(after.logs).toEqual(contents.logs);
    expect(after.places).toEqual(contents.places);
    expect(after.photos).toEqual(contents.photos);
    expect(groupOf(after, "gate" as LogId)).toBeUndefined();
  });

  it("leaves no group when the last one goes", () => {
    expect(ungroup(withGroups(fc1), fc1.id).groups ?? []).toEqual([]);
  });
});

/** New group identifiers, numbered, as the screens would make them up. */
function newIds() {
  let n = 0;
  return () => `new-${String(++n)}` as GroupId;
}

describe("removeFromGroup", () => {
  // Recorded only at its ends: the logs between had joined. "Each part records the stops it holds then".
  const fcEnds = group("fc", FC, "gate", "s6");
  const contents = withGroups(fcEnds);

  it("splits a group at a stop removed from its middle into two groups of the same name, each recording the stops it holds", () => {
    const after = removeFromGroup(contents, L("s3"), newIds());
    expect(recorded(after)).toEqual([
      ["fc", FC, L("gate", "hall")],
      ["new-1", FC, L("s4", "s5", "s6")],
    ]);
    expect(shown(after)).toEqual([
      ["fc", L("gate", "hall")],
      ["new-1", L("s4", "s5", "s6")],
    ]);
    expect(groupOf(after, "s3" as LogId)).toBeUndefined();
  });

  it("shortens a group at a stop removed from its end, keeping its identifier", () => {
    const after = removeFromGroup(contents, L("gate"), newIds());
    expect(recorded(after)).toEqual([["fc", FC, L("hall", "s3", "s4", "s5", "s6")]]);
    expect(groupOf(after, "gate" as LogId)).toBeUndefined();
  });

  it("leaves a side with one stop ungrouped", () => {
    const after = removeFromGroup(contents, L("hall"), newIds());
    expect(after.groups?.map((g) => [g.name, g.logIds])).toEqual([[FC, L("s3", "s4", "s5", "s6")]]);
    expect(groupOf(after, "gate" as LogId)).toBeUndefined();
    expect(groupOf(after, "hall" as LogId)).toBeUndefined();
  });

  it("removes several stops at once, keeping each part of two stops or more", () => {
    const after = removeFromGroup(contents, L("s5", "hall"), newIds());
    expect(after.groups?.map((g) => [g.name, g.logIds])).toEqual([[FC, L("s3", "s4")]]);
    for (const id of ["gate", "hall", "s5", "s6"]) expect(groupOf(after, id as LogId), id).toBeUndefined();
  });

  it("removes the group when no part keeps two stops", () => {
    const two = withGroups(group("pair", "Pair", "gate", "hall"));
    expect(removeFromGroup(two, L("hall"), newIds()).groups ?? []).toEqual([]);
  });

  it("changes no log, place or photo, and no other group", () => {
    const other = group("park", "Jingshan", "lunch", "park");
    const after = removeFromGroup(withGroups(fcEnds, other), L("s3"), newIds());
    expect(after.logs).toEqual(beijing.logs);
    expect(after.places).toEqual(beijing.places);
    expect(after.photos).toEqual(beijing.photos);
    expect(after.groups).toContainEqual(other);
  });
});

// "The note and Undo": "Undo puts the groups back as they were before, their names and their stops".
describe("restoreGroups", () => {
  const fcEnds = group("fc", FC, "gate", "s6");
  const other = group("park", "Jingshan", "lunch", "park");
  const contents = withGroups(fcEnds, other);

  it("puts the groups back as they were before a split", () => {
    const split = removeFromGroup(contents, L("s3", "s4"), newIds());
    const undone = restoreGroups(split, contents.groups);
    expect(undone.groups).toEqual(contents.groups);
    expect(shown(undone)).toEqual(shown(contents));
    expect(undone.logs).toEqual(contents.logs);
  });

  it("puts a group back after Ungroup", () => {
    const undone = restoreGroups(ungroup(contents, fcEnds.id), contents.groups);
    expect(undone.groups).toEqual(contents.groups);
  });

  it("leaves no group when there were none before", () => {
    expect(restoreGroups(contents, undefined).groups ?? []).toEqual([]);
  });
});

// "When stops change": the recording rule any change keeps. Removing a log here stands for any
// change that does (a delete, a merge, an import, a clock correction).
describe("keepGroups", () => {
  const without = (c: TripContents, ...ids: string[]): TripContents => ({ ...c, logs: c.logs.filter((l) => !ids.includes(l.id)), photos: c.photos.filter((p) => !ids.includes(p.logId)) });
  const kept = (before: TripContents, after: TripContents) => (keepGroups(before, after) ?? []).map((g) => [g.id, g.name, g.logIds]);

  it("keeps the groups as they were when nothing they record changed", () => {
    const contents = withGroups(group("fc", FC, "gate", "s6"));
    expect(keepGroups(contents, contents)).toEqual(contents.groups);
    expect(keepGroups(beijing, beijing) ?? []).toEqual([]);
  });

  it("drops a recorded stop whose log is gone from the record", () => {
    const before = withGroups(group("fc", FC, "gate", "hall", "s3", "s4"));
    expect(kept(before, without(before, "hall"))).toEqual([["fc", FC, L("gate", "s3", "s4")]]);
  });

  // A group made from 2 chosen logs records the 2 between too; its first stop deleted, the rest stay.
  it("keeps the rest of a four-stop group made from two chosen logs when its recorded first stop goes", () => {
    const made = makeGroup(beijing, L("gate", "s4"), FC, "fc" as GroupId);
    const after = without(made, "gate");
    expect(kept(made, after)).toEqual([["fc", FC, L("hall", "s3", "s4")]]);
  });

  // "when it was the first or last recorded stop, the stop next to it inside the span is recorded
  // in its place, so the logs that had joined stay".
  it("records the stop next to a recorded first stop that goes, so the logs that had joined stay", () => {
    const before = withGroups(group("fc", FC, "gate", "s6"));
    const after = { ...without(before, "gate"), groups: keepGroups(before, without(before, "gate")) };
    expect(recorded(after)).toEqual([["fc", FC, L("hall", "s6")]]);
    expect(shown(after)).toEqual([["fc", L("hall", "s3", "s4", "s5", "s6")]]);
  });

  it("records the stop next to a recorded last stop that goes, a log that had joined", () => {
    const before = withGroups(group("fc", FC, "gate", "s6"));
    expect(kept(before, without(before, "s6"))).toEqual([["fc", FC, L("gate", "s5")]]);
  });

  it("records the nearest stop left when the end and the stops next to it go together", () => {
    const before = withGroups(group("fc", FC, "gate", "s6"));
    expect(kept(before, without(before, "gate", "hall", "s6"))).toEqual([["fc", FC, L("s3", "s5")]]);
  });

  it("drops a group with fewer than two recorded stops left in the trip, leaving its other logs", () => {
    const before = withGroups(group("pair", "Pair", "gate", "hall"), group("fc", FC, "s3", "s4", "s6"));
    const after = without(before, "hall");
    expect(kept(before, after)).toEqual([["fc", FC, L("s3", "s4", "s6")]]);
    expect(after.logs.map((l) => l.id)).toContain("gate");
  });

  it("drops a group with no name", () => {
    const before = withGroups(group("blank", "  ", "gate", "s6"));
    expect(kept(before, before)).toEqual([]);
  });

  // "A group with fewer than two stops is not shown ... It goes from the trip when fewer than two
  // of its recorded stops are left in the trip"; overlap is "recorded nowhere".
  it("keeps a group that shows fewer than two stops only because spans overlap", () => {
    const before = withGroups(group("x", "X", "gate", "hall", "s3"), group("y", "Y", "s4", "s5", "s6"));
    const after = retimed(before, "s4", at(11, 20));
    expect(shown(after).map(([id]) => id)).toEqual(["y"]);
    expect(keepGroups(before, after)).toEqual(before.groups);
  });

  // "nothing is recorded meanwhile" while a clock stretches the span.
  it("records nothing when a recorded stop only moves", () => {
    const before = withGroups(group("fc", FC, "gate", "hall", "s3"));
    expect(keepGroups(before, retimed(before, "hall", at(19, 42)))).toEqual(before.groups);
  });
});

describe("groupNameChoices", () => {
  const stops = L("gate", "hall", "s3", "s4", "s5", "s6").map((id) => logIn(beijing, id));
  const found = [poi("Jingshan Park", 300), poi("Palace Museum", 10), poi("Forbidden City", 40)];

  // "first the names of the stops' places and the points of interest their unnamed places were
  // offered, the ones named or offered for the most stops first; then what looking up ... finds,
  // nearest first"; "up to six names ..., each once".
  it("offers the names for the most stops first, then the names found nearest first, each once, at most six", () => {
    const names = groupNameChoices(beijing, stops, found);
    expect(names).toHaveLength(6);
    expect(new Set(names).size).toBe(6);
    // Palace Museum is offered for four stops, Hall of Central Harmony for two (s3 and s4 share a place).
    expect(names.slice(0, 2)).toEqual(["Palace Museum", "Hall of Central Harmony"]);
    expect(new Set(names.slice(2, 5))).toEqual(new Set(["Meridian Gate", "Hall of Supreme Harmony", "Shenwu Gate"]));
    // Palace Museum was found too, and is offered once; Jingshan Park, the farthest, does not fit.
    expect(names[5]).toBe("Forbidden City");
  });

  it("ignores the candidates of a named place", () => {
    expect(groupNameChoices(beijing, stops, [])).not.toContain("Gate Café");
  });

  it("offers only the names found, nearest first, when no stop has a place", () => {
    const notes = [log("n1", at(9), 30), log("n2", at(10), 31)];
    expect(groupNameChoices({ ...beijing, logs: [...beijing.logs, ...notes] }, notes, found)).toEqual(["Palace Museum", "Forbidden City", "Jingshan Park"]);
  });

  it("offers nothing with no places and nothing found", () => {
    const notes = [log("n1", at(9), 30), log("n2", at(10), 31)];
    expect(groupNameChoices({ ...beijing, logs: [...beijing.logs, ...notes] }, notes, [])).toEqual([]);
  });
});

describe("groupSummary", () => {
  const contents = withGroups(group("fc", FC, "gate", "s6"));
  const stops = () => stopsOf(contents, "fc");

  // "its time from its first stop's time to the latest end among its stops' times".
  it("runs from the first stop's time to the latest end among its stops, wherever that stop is", () => {
    const summary = groupSummary(contents, stops());
    expect(summary.start).toEqual(at(11, 18));
    // s4's photo at 13:40 ends later than s6's last at 13:35.
    expect(summary.end).toEqual(at(13, 40));
  });

  it("counts stops and photos, a stop without photos included", () => {
    expect(groupSummary(contents, stops())).toMatchObject({ stops: 6, photos: 8 });
  });

  it("ends at a later stop's time the user set, shown alone", () => {
    const set = { ...withGroups(group("g", "G", "s3", "lunch")), logs: beijing.logs.map((l) => (l.id === "lunch" ? { ...l, time: at(15), timeSetByUser: true as const } : l)) };
    const summary = groupSummary(set, stopsOf(set, "g"));
    // Its photo at 14:30 does not count: a time the user set is shown alone.
    expect(summary.end).toEqual(at(15));
  });

  // "a mosaic of up to four photos, the covers of stops spread from its first to its last".
  it("takes up to four photos for the mosaic, one per stop, in time order, from the first stop with photos to the last", () => {
    const { mosaic } = groupSummary(contents, stops());
    expect(mosaic).toHaveLength(4);
    const stopOf = (p: Photo) => p.logId;
    const owners = mosaic.map(stopOf);
    expect(new Set(owners).size).toBe(4);
    expect(owners[0]).toBe("gate");
    expect(owners[3]).toBe("s6");
    const order = timelineIds(stops());
    expect([...owners].sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(owners);
  });

  it("takes one photo per stop with photos when there are fewer than four", () => {
    const pair = withGroups(group("g", "G", "s5", "s6"));
    expect(groupSummary(pair, stopsOf(pair, "g")).mosaic.map((p) => p.logId)).toEqual(L("s6"));
  });

  // "2 stops without photos"; "A group without photos has no mosaic".
  it("has no photos and no mosaic for stops without photos", () => {
    const notes = [log("n1", at(9), 30), log("n2", at(10), 31)];
    const c = { ...beijing, logs: [...beijing.logs, ...notes], groups: [group("g", "Notes", "n1", "n2")] };
    expect(groupSummary(c, stopsOf(c, "g"))).toMatchObject({ stops: 2, photos: 0, mosaic: [] });
  });
});

// "All photos": "every photo of its stops, in time order of its stops and each stop's photos in its own order".
const MINUTE = 60_000;
const base = at(9).instant;
/** Logs at minutes of the day (some at one instant), and groups recording any of them. */
const arbitraryTrip = fc
  .record({
    minutes: fc.array(fc.integer({ min: 0, max: 600 }), { minLength: 2, maxLength: 10 }),
    groups: fc.array(fc.record({ picks: fc.array(fc.nat(), { maxLength: 4 }), named: fc.constantFrom("A", "B", "C", " ") }), { maxLength: 4 }),
  })
  .map(({ minutes, groups }): TripContents => {
    const logs = minutes.map((m, i) => log(`l${String(i)}`, { ...at(9), instant: base + m * MINUTE }, i % 3));
    return {
      ...beijing,
      places: [],
      photos: [],
      logs,
      groups: groups.map((g, k) => ({
        id: `g${String(k)}` as GroupId,
        tripId,
        name: g.named,
        // Now and then a log the trip no longer has.
        logIds: [...new Set(g.picks.map((p) => (p % (logs.length + 1) === logs.length ? "gone" : `l${String(p % (logs.length + 1))}`)))] as LogId[],
      })),
    };
  });
/** One named group over a trip's logs, recording at least two of them. */
const oneGroup = fc
  .record({ minutes: fc.array(fc.integer({ min: 0, max: 600 }), { minLength: 2, maxLength: 10 }), seed: fc.array(fc.nat(), { minLength: 2, maxLength: 5 }) })
  .map(({ minutes, seed }): TripContents => {
    const logs = minutes.map((m, i) => log(`l${String(i)}`, { ...at(9), instant: base + m * MINUTE }, i));
    const picked = [...new Set(seed.map((s) => `l${String(s % logs.length)}`))];
    const logIds = (picked.length >= 2 ? picked : ["l0", "l1"]) as LogId[];
    return { ...beijing, places: [], photos: [], logs, groups: [{ id: "g" as GroupId, tripId, name: "G", logIds }] };
  });
const permuted = <T,>(items: readonly T[]) => fc.shuffledSubarray([...items], { minLength: items.length, maxLength: items.length });

describe("for every trip of logs and groups", () => {
  // concepts.md, "Invariants": "a group shows with at least two stops, and a log is a stop of at
  // most one group"; "a group is always one run of logs in time order, with nothing of its own between them".
  it("shows each group with two stops or more, as one run of the timeline, and each log in one group at most", () => {
    fc.assert(
      fc.property(arbitraryTrip, (contents) => {
        const order = timelineIds(contents.logs);
        const result = groupsWithStops(contents.groups ?? [], contents.logs);
        const seen = new Set<string>();
        let lastFirst = -1;
        for (const { group: g, stops } of result) {
          expect(stops.length).toBeGreaterThanOrEqual(2);
          expect(g.name.trim()).not.toBe("");
          const first = stops[0];
          if (!first) throw new Error("a group with no stops");
          const at0 = order.indexOf(first.id);
          expect(stops.map((s) => s.id)).toEqual(order.slice(at0, at0 + stops.length));
          expect(at0).toBeGreaterThan(lastFirst);
          lastFirst = at0;
          for (const s of stops) {
            expect(seen.has(s.id)).toBe(false);
            seen.add(s.id);
          }
        }
      }),
    );
  });

  it("gives the same stops whatever order the groups and the logs come in", () => {
    fc.assert(
      fc.property(
        arbitraryTrip.chain((c) => fc.record({ c: fc.constant(c), groups: permuted(c.groups ?? []), logs: permuted(c.logs) })),
        ({ c, groups, logs }) => {
          expect(shown({ logs, groups })).toEqual(shown(c));
        },
      ),
    );
  });

  // Worked out each time and recorded nowhere: recording what shows changes nothing.
  it("shows the same again when the stops it shows are recorded", () => {
    fc.assert(
      fc.property(arbitraryTrip, (contents) => {
        const result = groupsWithStops(contents.groups ?? [], contents.logs);
        const recordedNow = result.map(({ group: g, stops }) => ({ ...g, logIds: stops.map((s) => s.id) }));
        expect(shown({ logs: contents.logs, groups: recordedNow })).toEqual(shown(contents));
      }),
    );
  });

  it("shows a lone group as every log from its earliest recorded stop to its latest", () => {
    fc.assert(
      fc.property(oneGroup, (contents) => {
        const order = timelineIds(contents.logs);
        const idx = (contents.groups?.[0]?.logIds ?? []).map((id) => order.indexOf(id));
        expect(shown(contents)).toEqual([["g", order.slice(Math.min(...idx), Math.max(...idx) + 1)]]);
      }),
    );
  });

  it("keeps the groups as they were when nothing changed", () => {
    fc.assert(
      fc.property(arbitraryTrip, (contents) => {
        const kept = keepGroups(contents, contents) ?? [];
        // Only what the file would drop goes: a blank name, fewer than two recorded logs in the trip.
        const present = new Set(contents.logs.map((l) => l.id));
        const expected = (contents.groups ?? []).filter((g) => g.name.trim() !== "" && g.logIds.filter((id) => present.has(id)).length >= 2).map((g) => g.id);
        expect(kept.map((g) => g.id)).toEqual(expected);
      }),
    );
  });
});

describe("for every choice of logs to group or remove", () => {
  const withChoice = fc
    .array(fc.integer({ min: 0, max: 600 }), { minLength: 2, maxLength: 10 })
    .map((minutes): TripContents => ({ ...beijing, places: [], photos: [], logs: minutes.map((m, i) => log(`l${String(i)}`, { ...at(9), instant: base + m * MINUTE }, i)) }))
    .chain((contents) => fc.record({ contents: fc.constant(contents), chosen: fc.subarray(contents.logs.map((l) => l.id), { minLength: 2 }) }));

  it("groups every log from the first chosen to the last, changing no log", () => {
    fc.assert(
      fc.property(withChoice, ({ contents, chosen }) => {
        const order = timelineIds(contents.logs);
        const idx = chosen.map((id) => order.indexOf(id));
        const run = order.slice(Math.min(...idx), Math.max(...idx) + 1);
        const after = makeGroup(contents, chosen, "G", "g" as GroupId);
        expect(after.groups?.[0]?.logIds).toEqual(run);
        expect(shown(after)).toEqual([["g", run]]);
        expect(after.logs).toEqual(contents.logs);
        // Ungrouping changes none back.
        const undone = ungroup(after, "g" as GroupId);
        expect(undone.logs).toEqual(contents.logs);
        expect(shown(undone)).toEqual([]);
      }),
    );
  });

  it("leaves each run of stops left by a removal, of two stops or more, a group of the same name recording that run", () => {
    fc.assert(
      fc.property(
        withChoice.chain(({ contents, chosen }) => {
          const made = makeGroup(contents, chosen, "G", "g" as GroupId);
          const stops = made.groups?.[0]?.logIds ?? [];
          return fc.record({ made: fc.constant(made), stops: fc.constant(stops), removed: fc.subarray(stops, { minLength: 1 }) });
        }),
        ({ made, stops, removed }) => {
          const runs: LogId[][] = [[]];
          for (const id of stops) {
            if (removed.includes(id)) runs.push([]);
            else runs.at(-1)?.push(id);
          }
          const expected = runs.filter((r) => r.length >= 2);
          const after = removeFromGroup(made, removed, newIds());
          expect((after.groups ?? []).map((g) => g.logIds)).toEqual(expected);
          expect((after.groups ?? []).every((g) => g.name === "G")).toBe(true);
          expect(shown(after).map(([, s]) => s)).toEqual(expected);
          expect(restoreGroups(after, made.groups).groups).toEqual(made.groups);
        },
      ),
    );
  });
});

// spec/features/timeline.md, "A group's own cover": it is "the photo the user chose for it ...,
// while that photo is in one of the group's stops". A cover is read as chosenCover reads it: one
// naming a photo not in the stops is ignored (spec/trip-format.md, "A cover is read from its photos").
describe("a group's own cover", () => {
  const P = (id: string) => id as PhotoId;
  const G = (id: string) => id as GroupId;
  const covered = (cover: string, ...logIds: string[]): Group => ({ ...group("fc", FC, ...logIds), cover: P(cover) });

  // "Ungroup removes the group with its cover"; "The note and Undo": "Undo puts the groups back as
  // they were before, their names, their stops and their chosen covers".
  it("goes with the group on Ungroup and comes back with Undo", () => {
    const contents = withGroups(covered("a1", "gate", "s6"));
    const gone = ungroup(contents, G("fc"));
    expect(gone.groups ?? []).toEqual([]);
    const undone = restoreGroups(gone, contents.groups);
    expect(undone.groups).toEqual(contents.groups);
    expect(chosenCover(undone, { group: G("fc") })).toBe("a1");
  });

  // "Removing stops": "A chosen cover stays with the part whose stops hold its photo, and the other
  // part's cover follows the rule".
  it("stays with the earlier part when a group divides and its photo is there", () => {
    const after = removeFromGroup(withGroups(covered("a1", "gate", "s6")), L("s3"), newIds());
    expect(chosenCover(after, { group: G("fc") })).toBe("a1");
    expect(chosenCover(after, { group: G("new-1") })).toBeUndefined();
  });

  it("stays with the later part when a group divides and its photo is there", () => {
    const after = removeFromGroup(withGroups(covered("d2", "gate", "s6")), L("s3"), newIds());
    expect(chosenCover(after, { group: G("new-1") })).toBe("d2");
    expect(chosenCover(after, { group: G("fc") })).toBeUndefined();
  });

  it("follows the rule when the stop holding its photo is removed from the group", () => {
    const after = removeFromGroup(withGroups(covered("c1", "gate", "s6")), L("s3"), newIds());
    for (const g of after.groups ?? []) expect(chosenCover(after, { group: g.id }), g.id).toBeUndefined();
  });

  it("is put back by Undo after a division", () => {
    const contents = withGroups(covered("d2", "gate", "s6"));
    const undone = restoreGroups(removeFromGroup(contents, L("s3"), newIds()), contents.groups);
    expect(undone.groups).toEqual(contents.groups);
  });

  // "When the photo leaves the group": "its log deleted ... or moved out of the span by its time".
  it("follows the rule when the log holding its photo is deleted", () => {
    const { contents } = deleteLogs(withGroups(covered("a1", "gate", "s6")), L("hall"));
    expect(chosenCover(contents, { group: G("fc") })).toBeUndefined();
  });

  it("follows the rule when the log holding its photo moves out of the span by its time", () => {
    const contents = retimed(withGroups(covered("a1", "gate", "s6")), "hall", at(17));
    expect(stopsOf(contents, "fc").map((s) => s.id)).not.toContain("hall");
    expect(chosenCover(contents, { group: G("fc") })).toBeUndefined();
  });

  it("is kept when another stop is deleted", () => {
    const { contents } = deleteLogs(withGroups(covered("a1", "gate", "s6")), L("s3"));
    expect(chosenCover(contents, { group: G("fc") })).toBe("a1");
  });
});

// "A group in the timeline": the mosaic is "first the group's cover, then the covers of stops spread
// from its first to its last, each stop's cover as its own card would show it, the one the user chose
// or else the rule's ..., a photo already shown skipped".
describe("groupSummary's mosaic and the stops' covers", () => {
  const P = (id: string) => id as PhotoId;
  const own = { kind: "present" as const, lat: 39.92, lng: 116.39 };
  const base = withGroups(group("fc", FC, "gate", "s6"));
  const contents: TripContents = {
    ...base,
    logs: base.logs.map((l) => (l.id === "gate" ? { ...l, cover: P("g2") } : l.id === "s4" ? { ...l, cover: P("d2") } : l)),
    // n2 is placed from its own coordinates and n1 is not: s6's cover by the rule is n2.
    photos: base.photos.map((p) => (p.id === "n2" ? { ...p, coords: own } : p)),
  };
  const mosaic = () => groupSummary(contents, stopsOf(contents, "fc")).mosaic;

  it("starts on the first stop's chosen cover when the group has none of its own", () => {
    expect(mosaic()[0]?.contentHash).toBe("g2".padEnd(64, "0"));
  });

  it("shows each stop by its own cover, the chosen one or the rule's, not its earliest photo", () => {
    const tiles = mosaic();
    expect(tiles.at(-1)?.contentHash).toBe("n2".padEnd(64, "0"));
    for (const tile of tiles) {
      if (tile.logId === "s4") expect(tile.contentHash).toBe("d2".padEnd(64, "0"));
      if (tile.logId === "gate") expect(tile.contentHash).toBe("g2".padEnd(64, "0"));
    }
  });

  it("shows no photo twice", () => {
    const hashes = mosaic().map((p) => p.contentHash);
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  // "first the group's cover": a photo that is no stop's cover, and one that is a later stop's.
  it.each(["a1", "d2"])("starts on the group's chosen cover, %s, and shows it once", (chosen) => {
    const tiles = groupSummary(contents, stopsOf(contents, "fc"), P(chosen)).mosaic.map((p) => p.id);
    expect(tiles).toHaveLength(4);
    expect(tiles[0]).toBe(chosen);
    expect(new Set(tiles).size).toBe(4);
    expect(tiles.at(-1)).toBe("n2");
  });
});
