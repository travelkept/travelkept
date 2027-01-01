import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addedPhotoFate,
  chosenCover,
  confirmEstimates,
  confirmTime,
  correctClock,
  editLog,
  groupsWithStops,
  importPhotos,
  instantFromWallClock,
  logsAtPlace,
  placeChoices,
  placeForCandidate,
  placeLog,
  regroupUnplaced,
  renamePlace,
  type Group,
  type GroupId,
  type Log,
  type LogEdit,
  type LogId,
  type Photo,
  type PhotoId,
  type PhotoReading,
  type Place,
  type PlaceCandidate,
  type PlaceChoice,
  type PlaceId,
  type TripContents,
  type TripId,
  type Zone,
} from "./index";

// The rules of editing a log and dealing with the to-do list: spec/features/timeline.md, "Editing
// a log"; spec/features/photo-import.md, "Dealing with the to-do list", "Marks in the timeline";
// spec/features/map.md, "Editing a place", "The same place is not added twice";
// spec/features/sync.md, "Conflicts" (edits change only the items they touch); spec/concepts.md,
// "Invariants". What a user sees of them is in tests/e2e/both-edit-log.spec.ts,
// both-move-photos.spec.ts, both-todo-actions.spec.ts and both-pin-rename.spec.ts. How later
// imports treat what the user did is in import.test.ts, "after the user's edits".

const plus9: Zone = { kind: "offset", minutes: 540 };
const tripId = "trip-1" as TripId;
const NOW = 5_000;

const at = (hour: number, minute = 0, day = 1) => ({
  instant: instantFromWallClock({ year: 2026, month: 10, day, hour, minute, second: 0 }, plus9),
  zone: plus9,
  zoneSource: "metadata" as const,
});
/**
 * A time the user typed into the form, in the log's zone. It keeps the log's zone source: the user
 * chose the time, not the zone; `timeSetByUser` is what records that the time is the user's.
 */
const typed = (hour: number, minute = 0, day = 1) => at(hour, minute, day);

// A hotel, a shop about 300 m north of it, and a pier a few km away that no log is at.
const hotel: Place = { id: "hotel" as PlaceId, tripId, lat: 34.685, lng: 135.843, name: "Hotel", source: "search" };
const shop: Place = { id: "shop" as PlaceId, tripId, lat: 34.685 + 300 / 111_195, lng: 135.843, name: "Shop", source: "search" };
const pier: Place = { id: "pier" as PlaceId, tripId, lat: 34.72, lng: 135.8, name: "Pier", source: "manual" };
/** About `meters` north of `place`. */
const northOf = (place: Place, meters: number) => ({ lat: place.lat + meters / 111_195, lng: place.lng });

const present = (p: Place) => ({ kind: "present" as const, lat: p.lat, lng: p.lng });
const absent = { kind: "absent" } as const;

function photo(id: string, logId: string, time: ReturnType<typeof at>, fields: Partial<Photo> = {}): Photo {
  return { id: id as PhotoId, tripId, logId: logId as LogId, contentHash: `hash-${id}`, time, timeSource: "metadata", coords: present(hotel), ...fields };
}
function log(id: string, time: ReturnType<typeof at>, fields: Partial<Log> = {}): Log {
  return { id: id as LogId, tripId, time, createdAt: 0, ...fields };
}

/**
 * A day at the hotel:
 * - morning, at the hotel, 9:00: three photos, the middle one estimated;
 * - lunch, at the shop, 12:00: a photo, and one estimated at 12:10;
 * - burst, with no place, 15:00 and 15:04, on the to-do list;
 * - late, with no place, 15:20, on the to-do list;
 * - copied, at the shop, 18:00, its photo's time from the file, on the to-do list;
 * - note, at the hotel, 19:00, written by hand: no photos.
 */
const trip: TripContents = {
  trip: { id: tripId, name: "Nara", homeZone: plus9 },
  places: [hotel, shop, pier],
  logs: [
    log("morning", at(9), { placeId: hotel.id }),
    log("lunch", at(12), { placeId: shop.id }),
    log("burst", at(15), { todo: ["no-place"] }),
    log("late", at(15, 20), { todo: ["no-place"] }),
    log("copied", at(18), { placeId: shop.id, todo: ["time-from-file"] }),
    log("note", at(19), { placeId: hotel.id, description: "Tea" }),
  ],
  photos: [
    photo("m1", "morning", at(9)),
    photo("m2", "morning", at(9, 10), { coords: absent, estimated: "neighbours" }),
    photo("m3", "morning", at(9, 20)),
    photo("l1", "lunch", at(12), { coords: present(shop) }),
    photo("l2", "lunch", at(12, 10), { coords: absent, estimated: "neighbours" }),
    photo("b1", "burst", at(15), { coords: absent }),
    photo("b2", "burst", at(15, 4), { coords: absent }),
    photo("z1", "late", at(15, 20), { coords: absent }),
    photo("f1", "copied", at(18), { coords: present(shop), timeSource: "file" }),
  ],
};

/** New identifiers, numbered, as the screens would make them up. */
function ids() {
  let places = 0;
  let logs = 0;
  return {
    newPlace: () => `new-place-${String(++places)}` as PlaceId,
    newLog: () => `new-log-${String(++logs)}` as LogId,
  };
}

/** `trip` with `logId` edited: everything kept unless `edit` says otherwise. */
const edited = (logId: string, edit: Partial<LogEdit> = {}, contents: TripContents = trip) =>
  editLog(contents, { logId: logId as LogId, time: { kind: "kept" }, place: { kind: "kept" }, moves: [], ...edit }, ids(), NOW);

const logIn = (c: TripContents, id: string): Log => {
  const found = c.logs.find((l) => l.id === id);
  if (!found) throw new Error(`no log ${id}`);
  return found;
};
const photoIn = (c: TripContents, id: string): Photo => {
  const found = c.photos.find((p) => p.id === id);
  if (!found) throw new Error(`no photo ${id}`);
  return found;
};
const placeIn = (c: TripContents, id: string): Place => {
  const found = c.places.find((p) => p.id === id);
  if (!found) throw new Error(`no place ${id}`);
  return found;
};
const photosOf = (c: TripContents, logId: string) => c.photos.filter((p) => p.logId === logId).map((p) => p.id).sort();
const pids = (...names: string[]) => names.map((n) => n as PhotoId);
/** `trip` with one log changed; a field given as undefined is removed. */
const withLog = (id: string, fields: { [K in keyof Log]?: Log[K] | undefined }, contents: TripContents = trip): TripContents => ({
  ...contents,
  logs: contents.logs.map((l) => (l.id === id ? (Object.fromEntries(Object.entries({ ...l, ...fields }).filter(([, v]) => v !== undefined)) as unknown as Log) : l)),
});
/** The other records of `c`, for checking an edit left them as they were. */
const others = (c: TripContents, logIds: string[]) => c.logs.filter((l) => !logIds.includes(l.id));

describe("editLog", () => {
  it("changes nothing when the form is saved unchanged", () => {
    expect(edited("morning")).toEqual(trip);
  });

  describe("time", () => {
    it("keeps a time the user sets, as given in the log's zone, and records that the user set it", () => {
      const after = edited("morning", { time: { kind: "user", time: typed(8, 30) } });
      expect(logIn(after, "morning")).toMatchObject({ time: typed(8, 30), timeSetByUser: true });
      expect(after.photos).toEqual(trip.photos);
    });

    it("keeps the log's zone source when the user types a time", () => {
      const fromCoords = withLog("morning", { time: { ...at(9), zoneSource: "coordinates" } });
      const after = edited("morning", { time: { kind: "user", time: { ...typed(8, 30), zoneSource: "coordinates" } } }, fromCoords);
      expect(logIn(after, "morning").time).toEqual({ ...typed(8, 30), zoneSource: "coordinates" });
      expect(logIn(after, "morning").timeSetByUser).toBe(true);
    });

    it("keeps a time the user sets even when it is after the log's last photo", () => {
      const after = edited("morning", { time: { kind: "user", time: typed(11) } });
      expect(logIn(after, "morning").time).toEqual(typed(11));
    });

    // timeline.md, "Editing a log": "setting its time clears 'time may be wrong'"; any other
    // reason stays.
    it("clears 'time may be wrong' when the user sets the time, leaving the 'no place' reason", () => {
      const both = withLog("copied", { placeId: undefined, todo: ["no-place", "time-from-file"] });
      const after = edited("copied", { time: { kind: "user", time: typed(17, 45) } }, both);
      expect(logIn(after, "copied").todo).toEqual(["no-place"]);
      expect(logIn(edited("copied", { time: { kind: "user", time: typed(17, 45) } }), "copied").todo ?? []).toEqual([]);
    });

    it("goes back to following the first photo when the user asks for the first photo's time", () => {
      const set = withLog("morning", { time: typed(8, 30), timeSetByUser: true });
      const after = logIn(edited("morning", { time: { kind: "photos" } }, set), "morning");
      expect(after.time.instant).toBe(at(9).instant);
      expect(after.timeSetByUser).toBeUndefined();
    });

    it("leaves a time the user set earlier as it was when the time is not touched", () => {
      const set = withLog("morning", { time: typed(8, 30), timeSetByUser: true });
      expect(logIn(edited("morning", { description: "Deer" }, set), "morning")).toMatchObject({ time: typed(8, 30), timeSetByUser: true });
    });
  });

  describe("place", () => {
    it("moves the log to a place the trip has, records that the user set it, and clears 'no place'", () => {
      const after = edited("burst", { place: { kind: "existing", id: shop.id } });
      expect(logIn(after, "burst")).toMatchObject({ placeId: shop.id, placeSetByUser: true });
      expect(logIn(after, "burst").todo ?? []).toEqual([]);
      expect(after.places).toEqual(trip.places);
      expect(after.photos).toEqual(trip.photos);
    });

    it("keeps 'time may be wrong' when the log gets a place", () => {
      const both = withLog("copied", { placeId: undefined, todo: ["no-place", "time-from-file"] });
      expect(logIn(edited("copied", { place: { kind: "existing", id: shop.id } }, both), "copied").todo).toEqual(["time-from-file"]);
    });

    // photo-import.md, "Marks in the timeline": the marks clear "when the user confirms or
    // changes its place".
    it("clears the estimated marks of the log's photos when its place changes, and no other log's", () => {
      const after = edited("morning", { place: { kind: "existing", id: shop.id } });
      expect(photoIn(after, "m2").estimated).toBeUndefined();
      expect(photoIn(after, "l2").estimated).toBe("neighbours");
    });

    it("keeps the estimated marks when the place is left as it was", () => {
      expect(photoIn(edited("morning", { description: "Deer" }), "m2").estimated).toBe("neighbours");
    });

    it("makes a point picked on the map a new hand-placed place with no name", () => {
      const point = { lat: 34.75, lng: 135.9 };
      const after = edited("burst", { place: { kind: "point", ...point } });
      const placeId = logIn(after, "burst").placeId;
      expect(placeId).toBe("new-place-1");
      expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...point, source: "manual" });
      expect(logIn(after, "burst")).toMatchObject({ placeSetByUser: true });
      expect(logIn(after, "burst").todo ?? []).toEqual([]);
    });

    // map.md, "The same place is not added twice"; timeline.md, "Editing a log": "a point within
    // a few meters of one of the trip's places that has a log is that place".
    it("uses a place that has a log when the point picked is within 25 m of it", () => {
      const after = edited("burst", { place: { kind: "point", ...northOf(shop, 15) } });
      expect(logIn(after, "burst").placeId).toBe(shop.id);
      expect(after.places).toEqual(trip.places);
    });

    it("makes a new place for a point 25 m or more from every place with a log", () => {
      const after = edited("burst", { place: { kind: "point", ...northOf(shop, 40) } });
      expect(logIn(after, "burst").placeId).toBe("new-place-1");
      expect(after.places).toHaveLength(trip.places.length + 1);
    });

    it("makes a new place for a point next to a place that has no log", () => {
      const after = edited("burst", { place: { kind: "point", ...northOf(pier, 5) } });
      expect(logIn(after, "burst").placeId).toBe("new-place-1");
    });

    it("renames the place the log is at, keeping its source and coordinates", () => {
      const after = edited("morning", { placeName: { name: "Grand Hotel" } });
      expect(placeIn(after, "hotel")).toEqual({ ...hotel, name: "Grand Hotel" });
      expect(after.logs).toEqual(trip.logs);
    });

    it("names a new place picked on the map", () => {
      const after = edited("burst", { place: { kind: "point", lat: 34.75, lng: 135.9 }, placeName: { name: "Night market" } });
      expect(placeIn(after, "new-place-1").name).toBe("Night market");
    });

    it("renames the place chosen, not the one the log left", () => {
      const after = edited("morning", { place: { kind: "existing", id: shop.id }, placeName: { name: "Corner shop" } });
      expect(placeIn(after, "shop").name).toBe("Corner shop");
      expect(placeIn(after, "hotel")).toEqual(hotel);
    });

    it("leaves the place unnamed when the new name is empty", () => {
      const after = edited("morning", { placeName: { name: undefined } });
      expect(placeIn(after, "hotel").name).toBeUndefined();
      expect(placeIn(after, "hotel").source).toBe("search");
    });

    // spec/features/timeline.md, "Editing a log", "Help with the name": "A candidate's name saved as
    // it was chosen also gives the place that candidate's provider identifier, as choosing it on the
    // to-do list does; a name typed, or changed after choosing, is the user's and leaves the
    // identifier as Rename does."
    describe("with a candidate chosen under Nearby places", () => {
      const known = { ...trip, places: trip.places.map((p) => (p.id === hotel.id ? { ...p, providerId: "osm:N500" } : p)) };
      // Held in a variable, as the form's draft gives it: the name and the candidate's identifier.
      const chosen = { name: "Kurama-dera", providerId: "osm:W8001" };

      it("gives the place the candidate's name and identifier", () => {
        const after = edited("morning", { placeName: chosen }, known);
        expect(placeIn(after, "hotel")).toEqual({ ...hotel, name: "Kurama-dera", providerId: "osm:W8001" });
      });

      it("gives an identifier to a place that had none", () => {
        expect(placeIn(edited("morning", { placeName: chosen }), "hotel").providerId).toBe("osm:W8001");
      });

      it("gives it to a new place picked on the map", () => {
        const after = edited("burst", { place: { kind: "point", lat: 34.75, lng: 135.9 }, placeName: chosen });
        expect(placeIn(after, "new-place-1")).toMatchObject({ name: "Kurama-dera", providerId: "osm:W8001" });
      });

      it("keeps the place's identifier for a name typed, with no candidate's", () => {
        const after = edited("morning", { placeName: { name: "Kurama Temple" } }, known);
        expect(placeIn(after, "hotel")).toMatchObject({ name: "Kurama Temple", providerId: "osm:N500" });
      });
    });
  });

  describe("description", () => {
    it("writes the description", () => {
      expect(logIn(edited("morning", { description: "Deer everywhere" }), "morning").description).toBe("Deer everywhere");
    });

    // sync.md, "Conflicts": edits change only the items they are about.
    it("changes only the log edited", () => {
      const after = edited("morning", { description: "Deer everywhere" });
      expect(others(after, ["morning"])).toEqual(others(trip, ["morning"]));
      expect(after.photos).toEqual(trip.photos);
      expect(after.places).toEqual(trip.places);
      expect(after.trip).toEqual(trip.trip);
    });
  });

  describe("moving photos", () => {
    it("moves photos to a new log at the log's place, timed by its earliest photo, and retimes the log they left", () => {
      const after = edited("morning", { moves: [{ photoIds: pids("m3", "m2"), to: { kind: "new" } }] });
      const made = logIn(after, "new-log-1");
      expect(made).toMatchObject({ tripId, placeId: hotel.id, time: at(9, 10), createdAt: NOW, photosSetByUser: true });
      expect(made.timeSetByUser).toBeUndefined();
      expect(photosOf(after, "new-log-1")).toEqual(["m2", "m3"]);
      expect(photosOf(after, "morning")).toEqual(["m1"]);
      expect(logIn(after, "morning")).toMatchObject({ time: at(9), photosSetByUser: true });
    });

    // timeline.md, "Editing a log", "Photos": a new log split off keeps that the user set or
    // confirmed the place, if the log it came from had that.
    it("gives a new log split from a log whose place the user set that it was set by the user", () => {
      const placed = withLog("morning", { placeSetByUser: true });
      const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "new" } }] }, placed);
      expect(logIn(after, "new-log-1")).toMatchObject({ placeId: hotel.id, placeSetByUser: true });
    });

    it("gives a new log split off in the same edit that chose the place that the user set it", () => {
      const after = edited("morning", { place: { kind: "existing", id: shop.id }, moves: [{ photoIds: pids("m3"), to: { kind: "new" } }] });
      expect(logIn(after, "new-log-1")).toMatchObject({ placeId: shop.id, placeSetByUser: true });
    });

    it("does not mark the place of a new log split from a log whose place the user did not set", () => {
      const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "new" } }] });
      expect(logIn(after, "new-log-1").placeSetByUser).toBeUndefined();
    });

    it("retimes the log the photos left to its earliest photo left", () => {
      const after = edited("morning", { moves: [{ photoIds: pids("m1"), to: { kind: "new" } }] });
      expect(logIn(after, "morning").time.instant).toBe(at(9, 10).instant);
      expect(logIn(after, "new-log-1").time.instant).toBe(at(9).instant);
    });

    it("keeps a time the user set on the log the photos left", () => {
      const set = withLog("morning", { time: typed(8, 30), timeSetByUser: true });
      const after = edited("morning", { moves: [{ photoIds: pids("m1"), to: { kind: "new" } }] }, set);
      expect(logIn(after, "morning")).toMatchObject({ time: typed(8, 30), timeSetByUser: true });
    });

    // photo-import.md, "Marks in the timeline": an estimated mark clears when the photo is moved
    // to another log.
    it("clears the estimated mark of a photo moved, and only of that photo", () => {
      const after = edited("morning", { moves: [{ photoIds: pids("m2"), to: { kind: "log", id: "lunch" as LogId } }] });
      expect(photoIn(after, "m2").estimated).toBeUndefined();
      expect(photoIn(after, "l2").estimated).toBe("neighbours");
    });

    it("gives a new log made from a log with no place its 'no place' reason", () => {
      const after = edited("burst", { moves: [{ photoIds: pids("b2"), to: { kind: "new" } }] });
      const made = logIn(after, "new-log-1");
      expect(made.placeId).toBeUndefined();
      expect(made.todo).toEqual(["no-place"]);
      expect(made.time.instant).toBe(at(15, 4).instant);
      expect(logIn(after, "burst").todo).toEqual(["no-place"]);
    });

    it("moves photos into another log, which keeps its place and its marks and follows its earliest photo", () => {
      const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "copied" as LogId } }] });
      const copied = logIn(after, "copied");
      expect(copied).toMatchObject({ placeId: shop.id, todo: ["time-from-file"], photosSetByUser: true });
      expect(copied.time.instant).toBe(at(9, 20).instant);
      expect(photosOf(after, "copied")).toEqual(["f1", "m3"]);
      expect(logIn(after, "morning")).toMatchObject({ photosSetByUser: true, time: at(9) });
    });

    it("keeps a time the user set on the log photos move into", () => {
      const set = withLog("lunch", { time: typed(12, 30), timeSetByUser: true });
      const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] }, set);
      expect(logIn(after, "lunch").time).toEqual(typed(12, 30));
    });

    // Settled assumption 6, R3: a log written by hand keeps its time, now marked as the user's,
    // and keeps vouching for its place.
    it("keeps the time of a log written by hand that photos move into, recording that the user set its time and place", () => {
      const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "note" as LogId } }] });
      expect(logIn(after, "note")).toMatchObject({ time: at(19), timeSetByUser: true, placeSetByUser: true, photosSetByUser: true, description: "Tea" });
      expect(photosOf(after, "note")).toEqual(["m3"]);
    });

    it("moves several groups of photos at once, each to its own new log", () => {
      const after = edited("morning", {
        moves: [
          { photoIds: pids("m2"), to: { kind: "new" } },
          { photoIds: pids("m3"), to: { kind: "new" } },
        ],
      });
      expect(photosOf(after, "morning")).toEqual(["m1"]);
      expect(photosOf(after, "new-log-1").length + photosOf(after, "new-log-2").length).toBe(2);
      expect(photoIn(after, "m2").logId).not.toBe(photoIn(after, "m3").logId);
    });

    // timeline.md, "Editing a log": "A log keeps at least one photo".
    it.each<[string, string, string[][]]>([
      ["all of a log's photos in one move", "morning", [["m1", "m2", "m3"]]],
      ["all of a log's photos over two moves", "morning", [["m1"], ["m2", "m3"]]],
      ["a log's only photo", "copied", [["f1"]]],
    ])("refuses to move %s", (_, logId, groups) => {
      const moves = (gs: string[][]) => gs.map((g) => ({ photoIds: pids(...g), to: { kind: "new" as const } }));
      // The same form, keeping back one photo, saves.
      const allButOne = groups.map((g, i) => (i === groups.length - 1 ? g.slice(1) : g)).filter((g) => g.length > 0);
      expect(() => edited(logId, { moves: moves(allButOne) })).not.toThrow();
      expect(() => edited(logId, { moves: moves(groups) })).toThrow();
    });

    // sync.md, "Conflicts": moving photos changes those photos and the logs they leave and join.
    it("changes only the photos moved and the logs they leave and join", () => {
      const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] });
      expect(others(after, ["morning", "lunch"])).toEqual(others(trip, ["morning", "lunch"]));
      expect(after.photos.filter((p) => p.id !== "m3")).toEqual(trip.photos.filter((p) => p.id !== "m3"));
      expect(after.places).toEqual(trip.places);
    });
  });

  it("applies the time, place, name, description and moves of one form together", () => {
    const after = edited("morning", {
      time: { kind: "user", time: typed(8, 45) },
      place: { kind: "existing", id: shop.id },
      placeName: { name: "Corner shop" },
      description: "Breakfast",
      moves: [{ photoIds: pids("m3"), to: { kind: "new" } }],
    });
    expect(logIn(after, "morning")).toMatchObject({ time: typed(8, 45), placeId: shop.id, description: "Breakfast", timeSetByUser: true, placeSetByUser: true, photosSetByUser: true });
    expect(placeIn(after, "shop").name).toBe("Corner shop");
    expect(photosOf(after, "morning")).toEqual(["m1", "m2"]);
    expect(photosOf(after, "new-log-1")).toEqual(["m3"]);
  });
});

describe("renamePlace and logsAtPlace", () => {
  it("renames a place, keeping its coordinates and its source", () => {
    expect(placeIn(renamePlace(trip, hotel.id, "Grand Hotel"), "hotel")).toEqual({ ...hotel, name: "Grand Hotel" });
  });

  it("leaves a place unnamed when the name is empty", () => {
    const after = placeIn(renamePlace(trip, hotel.id, undefined), "hotel");
    expect(after.name).toBeUndefined();
    expect(after).toMatchObject({ lat: hotel.lat, lng: hotel.lng, source: "search" });
  });

  // sync.md, "Conflicts": "renaming a place changes the place, not the logs at it".
  it("changes only the place", () => {
    const after = renamePlace(trip, hotel.id, "Grand Hotel");
    expect(after.logs).toEqual(trip.logs);
    expect(after.photos).toEqual(trip.photos);
    expect(after.places.filter((p) => p.id !== hotel.id)).toEqual(trip.places.filter((p) => p.id !== hotel.id));
  });

  it("counts the logs at a place, none for a place no log is at", () => {
    expect(logsAtPlace(trip, hotel.id)).toBe(2);
    expect(logsAtPlace(trip, shop.id)).toBe(2);
    expect(logsAtPlace(trip, pier.id)).toBe(0);
  });
});

// "No name needed": spec/features/photo-import.md, "Name places", "No name needed" ("Naming the
// place, however it is named, ends the choice: "Rename <place>" in a log's edit form or on the pin
// card ... A name cleared later puts the place back on the list, as any cleared name does, since
// naming dropped the choice"); spec/trip-format.md, `noNameNeeded: true` ("ignored once the place
// has a name, and dropped when the place is named or its name is cleared").
describe("renaming a place the user said needs no name", () => {
  const passing: Place = { id: "passing" as PlaceId, tripId, lat: 34.7, lng: 135.85, source: "inferred", noNameNeeded: true };
  const withPassing: TripContents = {
    ...trip,
    places: [...trip.places, passing],
    logs: [...trip.logs, log("train", at(16), { placeId: passing.id })],
    photos: [...trip.photos, photo("t1", "train", at(16), { coords: present(passing) })],
  };

  it("a name drops the mark", () => {
    const after = placeIn(renamePlace(withPassing, passing.id, "Uji River"), "passing");
    expect(after).toEqual({ id: passing.id, tripId, lat: passing.lat, lng: passing.lng, source: "inferred", name: "Uji River" });
  });

  it("an empty name leaves the place unnamed and still marked", () => {
    for (const name of [undefined, ""]) {
      expect(placeIn(renamePlace(withPassing, passing.id, name), "passing").noNameNeeded).toBe(true);
    }
  });

  it("clearing the name of a named place carrying a leftover mark drops the mark", () => {
    const leftover: TripContents = { ...trip, places: trip.places.map((p) => (p.id === hotel.id ? { ...p, noNameNeeded: true as const } : p)) };
    const after = placeIn(renamePlace(leftover, hotel.id, ""), "hotel");
    expect(after.name).toBeUndefined();
    expect(Object.keys(after)).not.toContain("noNameNeeded");
  });

  it("naming it in a log's edit form drops the mark", () => {
    const after = edited("train", { placeName: { name: "Uji River" } }, withPassing);
    expect(placeIn(after, "passing")).toMatchObject({ name: "Uji River" });
    expect(Object.keys(placeIn(after, "passing"))).not.toContain("noNameNeeded");
  });

  it("an empty name in a log's edit form leaves the mark", () => {
    expect(placeIn(edited("train", { placeName: { name: undefined } }, withPassing), "passing").noNameNeeded).toBe(true);
  });
});

describe("placeLog", () => {
  const newId = "picked" as PlaceId;

  it("puts a log at a place the trip has, records it, and clears 'no place'", () => {
    const after = placeLog(trip, "burst" as LogId, { kind: "existing", id: shop.id }, newId);
    expect(logIn(after, "burst")).toMatchObject({ placeId: shop.id, placeSetByUser: true });
    expect(logIn(after, "burst").todo ?? []).toEqual([]);
    expect(after.photos).toEqual(trip.photos);
    expect(after.places).toEqual(trip.places);
    expect(others(after, ["burst"])).toEqual(others(trip, ["burst"]));
  });

  it("keeps the log's other reason", () => {
    const both = withLog("burst", { todo: ["no-place", "time-from-file"] });
    expect(logIn(placeLog(both, "burst" as LogId, { kind: "existing", id: shop.id }, newId), "burst").todo).toEqual(["time-from-file"]);
  });

  it("makes a point picked on the map a new hand-placed place with no name", () => {
    const after = placeLog(trip, "burst" as LogId, { kind: "point", lat: 34.75, lng: 135.9 }, newId);
    expect(placeIn(after, "picked")).toEqual({ id: "picked", tripId, lat: 34.75, lng: 135.9, source: "manual" });
    expect(logIn(after, "burst").placeId).toBe("picked");
  });

  it("uses a place that has a log when the point picked is within 25 m of it", () => {
    const after = placeLog(trip, "burst" as LogId, { kind: "point", ...northOf(hotel, 10) }, newId);
    expect(logIn(after, "burst").placeId).toBe(hotel.id);
    expect(after.places).toEqual(trip.places);
  });
});

describe("confirmTime", () => {
  // photo-import.md, "Dealing with the to-do list": confirming changes only the log's mark; the
  // photo's time still came from the file.
  it("clears only the log's 'time may be wrong' reason", () => {
    const both = withLog("copied", { todo: ["no-place", "time-from-file"] });
    const after = confirmTime(both, "copied" as LogId);
    const { todo: before, ...rest } = logIn(both, "copied");
    const { todo, ...now } = logIn(after, "copied");
    expect(before).toEqual(["no-place", "time-from-file"]);
    expect(todo).toEqual(["no-place"]);
    expect(now).toEqual(rest);
    expect(photoIn(after, "f1").timeSource).toBe("file");
    expect(after.photos).toEqual(both.photos);
  });

  it("leaves the log off the list once its only reason is cleared", () => {
    expect(logIn(confirmTime(trip, "copied" as LogId), "copied").todo ?? []).toEqual([]);
  });
});

describe("confirmEstimates", () => {
  it("clears the estimated marks of that log's photos, and records that the user confirmed its place", () => {
    const after = confirmEstimates(trip, "morning" as LogId);
    expect(photoIn(after, "m2").estimated).toBeUndefined();
    expect(photoIn(after, "l2").estimated).toBe("neighbours");
    expect(logIn(after, "morning")).toMatchObject({ placeId: hotel.id, placeSetByUser: true });
    expect(photosOf(after, "morning")).toEqual(["m1", "m2", "m3"]);
  });
});

describe("placeChoices", () => {
  it("offers the places that have a log, those visited nearest in time to the log first, each with its number of logs", () => {
    // burst is at 15:00: the shop was visited at 12:00 and 18:00 (3 hours off), the hotel at 9:00
    // and 19:00 (4 hours off). The pier has no log.
    expect(placeChoices(trip, "burst" as LogId)).toEqual([
      { place: shop, logs: 2 },
      { place: hotel, logs: 2 },
    ]);
    expect(placeChoices(trip, "morning" as LogId).map((c) => c.place.id)).toEqual([hotel.id, shop.id]);
  });

  // map.md, "Editing a place": a place left with no logs is not offered.
  it("leaves out a place whose logs all moved elsewhere", () => {
    const moved = withLog("note", { placeId: shop.id }, withLog("morning", { placeId: shop.id }));
    expect(placeChoices(moved, "burst" as LogId)).toEqual([{ place: shop, logs: 4 }]);
  });
});

// ---- regrouping the rows with no place (photo-import.md, "Dealing with the to-do list") ----

const at9 = (hour: number, minute = 0) => ({ year: 2026, month: 10, day: 1, hour, minute, second: 0 });
function reading(hash: string, hour: number, minute: number, coords: PhotoReading["coords"] = absent): PhotoReading {
  return { contentHash: hash, capturedAt: at9(hour, minute), offset: plus9, coords, modifiedAt: Date.UTC(2026, 10, 1) };
}
const fresh: TripContents = { trip: { id: tripId, name: "Nara", homeZone: plus9 }, places: [], logs: [], photos: [] };
/** Photos with no place at 15:00, 15:04, 15:20 and 16:00. */
const unplaced = importPhotos(fresh, [reading("u1", 15, 0), reading("u2", 15, 4), reading("u3", 15, 20), reading("u4", 16, 0)], NOW).contents;

const hashLog = (c: TripContents, hash: string) => c.photos.find((p) => p.contentHash === hash)?.logId;
/** Which photos share a log, by content, independent of the identifiers made up. */
const rows = (c: TripContents) =>
  c.logs
    .map((l) => c.photos.filter((p) => p.logId === l.id).map((p) => p.contentHash).sort().join(","))
    .filter((r) => r !== "")
    .sort();

describe("regroupUnplaced", () => {
  it("keeps the trip's choice of gap", () => {
    expect(regroupUnplaced(unplaced, 30, NOW + 1).trip.unplacedGapMinutes).toBe(30);
    expect(regroupUnplaced(unplaced, 0, NOW + 1).trip.unplacedGapMinutes).toBe(0);
  });

  it("chains photos with no place within 30 minutes into one row", () => {
    expect(rows(regroupUnplaced(unplaced, 30, NOW + 1))).toEqual(["u1,u2,u3", "u4"]);
  });

  it("makes each photo with no place its own row with the gap off", () => {
    const after = regroupUnplaced(unplaced, 0, NOW + 1);
    expect(rows(after)).toEqual(["u1", "u2", "u3", "u4"]);
    for (const l of after.logs) expect(l).toMatchObject({ todo: ["no-place"] });
    expect(after.logs.every((l) => l.placeId === undefined)).toBe(true);
  });

  it("splits rows again when the gap is made shorter", () => {
    const wide = regroupUnplaced(unplaced, 30, NOW + 1);
    expect(rows(regroupUnplaced(wide, 5, NOW + 2))).toEqual(["u1,u2", "u3", "u4"]);
  });

  it("leaves no log without photos", () => {
    const after = regroupUnplaced(unplaced, 30, NOW + 1);
    for (const l of after.logs) expect(after.photos.some((p) => p.logId === l.id)).toBe(true);
  });

  it("keeps the chain broken at a photo placed from its own coordinates", () => {
    const placedBetween = importPhotos(fresh, [reading("u1", 15, 0), reading("p", 15, 2, present(hotel)), reading("u2", 15, 4)], NOW).contents;
    const after = regroupUnplaced(placedBetween, 30, NOW + 1);
    expect(hashLog(after, "u1")).not.toBe(hashLog(after, "u2"));
  });

  // "only rows nobody has dealt with: a row the user placed, edited or split stays as it is".
  it.each<[string, Partial<Log>]>([
    ["split or had photos moved", { photosSetByUser: true }],
    ["timed", { timeSetByUser: true }],
    ["written on", { description: "Train" }],
    // photo-import.md, "Later imports fill in, never undo": a log with a title is the user's too.
    ["gave a title", { title: "Ferry" }],
  ])("leaves a row the user %s as it is", (_, fields) => {
    const u3 = hashLog(unplaced, "u3") ?? "";
    const dealt = withLog(u3, fields, unplaced);
    const after = regroupUnplaced(dealt, 30, NOW + 1);
    expect(logIn(after, u3)).toEqual(logIn(dealt, u3));
    expect(rows(after)).toEqual(["u1,u2", "u3", "u4"]);
  });

  // photo-import.md, "The to-do list": "a row the user placed, edited, split or chose a cover for
  // stays as it is".
  it("leaves a row the user chose a cover for as it is", () => {
    const u3 = hashLog(unplaced, "u3") ?? "";
    const cover = unplaced.photos.find((p) => p.logId === u3)?.id;
    const dealt = withLog(u3, { cover }, unplaced);
    const after = regroupUnplaced(dealt, 30, NOW + 1);
    expect(rows(after)).toEqual(["u1,u2", "u3", "u4"]);
    expect(logIn(after, u3)).toEqual(logIn(dealt, u3));
  });

  it("leaves logs that are not on the list for no place as they were", () => {
    const after = regroupUnplaced(trip, 30, NOW + 1);
    for (const id of ["morning", "lunch", "copied", "note"]) expect(logIn(after, id)).toEqual(logIn(trip, id));
    expect(photosOf(after, "morning")).toEqual(["m1", "m2", "m3"]);
  });

  // "Regrouping only chains again; it estimates nothing."
  it("estimates nothing, even for a photo between two at one place", () => {
    // burst holds one photo with no place, taken at 9:15 between two at the hotel.
    const between: TripContents = withLog("burst", { time: at(9, 15) }, {
      ...trip,
      photos: [...trip.photos.filter((p) => p.id !== "b1" && p.id !== "b2"), photo("x", "burst", at(9, 15), { coords: absent })],
    });
    const after = regroupUnplaced(between, 30, NOW + 1);
    expect(photoIn(after, "x").estimated).toBeUndefined();
    expect(after.logs.find((l) => l.id === photoIn(after, "x").logId)?.placeId).toBeUndefined();
  });
});

describe("regroupUnplaced properties", () => {
  const coords = fc.oneof(
    { weight: 3, arbitrary: fc.constant(absent) },
    { weight: 1, arbitrary: fc.constantFrom(present(hotel), present(pier)) },
  );
  const selection = fc
    .uniqueArray(
      fc.record({ hash: fc.constantFrom("a", "b", "c", "d", "e", "f", "g", "h"), hour: fc.integer({ min: 14, max: 17 }), minute: fc.constantFrom(0, 3, 4, 6, 20, 29, 31, 45), coords }),
      { selector: (r) => r.hash, maxLength: 8 },
    )
    .map((rs) => rs.map((r) => reading(r.hash, r.hour, r.minute, r.coords)));
  const gap = fc.constantFrom(0, 5, 30);
  const withGap = (minutes: number | undefined): TripContents => ({ ...fresh, trip: { ...fresh.trip, ...(minutes !== undefined && { unplacedGapMinutes: minutes }) } });

  it("gives the same trip each time for the same trip and gap", () => {
    fc.assert(
      fc.property(selection, gap, gap, (photos, from, to) => {
        const before = importPhotos(withGap(from), photos, NOW).contents;
        expect(regroupUnplaced(before, to, NOW + 1)).toEqual(regroupUnplaced(before, to, NOW + 1));
        const once = regroupUnplaced(before, to, NOW + 1);
        expect(regroupUnplaced(once, to, NOW + 2)).toEqual(once);
      }),
    );
  });

  // "Changing it regroups the rows at once, the same way an import chains them again."
  it("groups the rows as importing with that gap would have", () => {
    fc.assert(
      fc.property(selection, gap, gap, (photos, from, to) => {
        const regrouped = regroupUnplaced(importPhotos(withGap(from), photos, NOW).contents, to, NOW + 1);
        expect(rows(regrouped)).toEqual(rows(importPhotos(withGap(to), photos, NOW).contents));
      }),
    );
  });

  // principles.md, "Never trust metadata": no photo is dropped or silently placed.
  it("keeps every photo, in a log at its earliest photo's time, and places none", () => {
    fc.assert(
      fc.property(selection, gap, gap, (photos, from, to) => {
        const before = importPhotos(withGap(from), photos, NOW).contents;
        const after = regroupUnplaced(before, to, NOW + 1);
        expect(after.photos.map((p) => p.contentHash).sort()).toEqual(before.photos.map((p) => p.contentHash).sort());
        for (const p of after.photos) {
          const was = before.photos.find((q) => q.contentHash === p.contentHash);
          expect(p.estimated).toBe(was?.estimated);
          const placeBefore = before.logs.find((l) => l.id === was?.logId)?.placeId;
          expect(after.logs.find((l) => l.id === p.logId)?.placeId).toBe(placeBefore);
        }
        for (const l of after.logs) {
          const own = after.photos.filter((p) => p.logId === l.id);
          expect(own.length).toBeGreaterThan(0);
          expect(l.time.instant).toBe(Math.min(...own.map((p) => p.time.instant)));
        }
      }),
    );
  });
});

// ---- Adding photos by hand: spec/features/timeline.md, "Editing a log", "Adding photos";
// photo-import.md, "Overview" (a photo added by hand is read as an import reads it and goes where
// the user put it), "Duplicates" (one already in the trip moves), "Dealing with the to-do list",
// "Time may be wrong". What a user sees of it is in tests/e2e/both-add-photo.spec.ts; how a later
// import treats a hand-added photo is in import.test.ts, "after the user's edits".

/** What the photo provider reads from a file taken at `hour:minute` (+09:00), at the hotel. */
function picked(hash: string, hour: number, minute = 0, fields: Partial<PhotoReading> = {}): PhotoReading {
  return { contentHash: hash, capturedAt: { year: 2026, month: 10, day: 1, hour, minute, second: 0 }, offset: plus9, coords: present(hotel), modifiedAt: at(hour, minute).instant, ...fields };
}
/** A file with no capture time, saved at `hour:minute`. */
const pickedUndated = (hash: string, hour: number, minute = 0, coords: PhotoReading["coords"] = absent): PhotoReading =>
  picked(hash, hour, minute, { capturedAt: undefined, offset: undefined, coords, modifiedAt: at(hour, minute).instant });
/** The reading of a photo already in `trip`: the same content reads the same. */
const readingOf = (id: string, contents: TripContents = trip): PhotoReading => {
  const p = photoIn(contents, id);
  return { contentHash: p.contentHash, capturedAt: undefined, offset: undefined, coords: p.coords, modifiedAt: p.time.instant };
};
/** `trip` with one photo changed; a field given as undefined is removed. */
const withPhoto = (id: string, fields: { [K in keyof Photo]?: Photo[K] | undefined }, contents: TripContents = trip): TripContents => ({
  ...contents,
  photos: contents.photos.map((p) => (p.id === id ? (Object.fromEntries(Object.entries({ ...p, ...fields }).filter(([, v]) => v !== undefined)) as unknown as Photo) : p)),
});
/** `trip` with one more photo. */
const plusPhoto = (p: Photo, contents: TripContents = trip): TripContents => ({ ...contents, photos: [...contents.photos, p] });
const added = (logId: string, readings: PhotoReading[], contents: TripContents = trip, edit: Partial<LogEdit> = {}) => edited(logId, { add: readings, ...edit }, contents);
const tokyo = { kind: "present" as const, lat: 35.6812, lng: 139.7671 };
const todoOf = (c: TripContents, id: string) => [...(logIn(c, id).todo ?? [])].sort();

describe("editLog adding photos", () => {
  describe("a photo new to the trip", () => {
    it("goes into the log edited, as photo-<content>, with its own time and coordinates and no estimated mark", () => {
      const after = added("lunch", [picked("new-a", 12, 20, { coords: present(shop) })]);
      const p = photoIn(after, "photo-new-a");
      expect(p).toEqual({ id: "photo-new-a", tripId, logId: "lunch", contentHash: "new-a", time: at(12, 20), timeSource: "metadata", coords: present(shop) });
      expect(photosOf(after, "lunch")).toEqual(["l1", "l2", "photo-new-a"]);
      expect(after.photos).toHaveLength(trip.photos.length + 1);
    });

    // "Each photo chosen is read as an import reads it": the same photo record an import would
    // make, in the log the user chose, with no estimate.
    it.each<[string, PhotoReading]>([
      ["a time and zone from the metadata", picked("r-meta", 12, 20)],
      ["a time with no zone, at coordinates whose zone is known", picked("r-coords", 12, 20, { offset: undefined, coordsZone: { kind: "iana", name: "Asia/Tokyo" } })],
      ["a time with no zone and no coordinates", picked("r-trip", 12, 20, { offset: undefined, coords: absent })],
      ["no time in the photo", pickedUndated("r-file", 12, 20)],
      ["coordinates the device stripped", picked("r-stripped", 12, 20, { coords: { kind: "stripped" } })],
    ])("reads a photo with %s as an import reads it", (_, r) => {
      const viaImport = importPhotos({ ...trip, places: [], logs: [], photos: [] }, [r], NOW).contents.photos[0];
      if (!viaImport) throw new Error("the import made no photo");
      const p = photoIn(added("lunch", [r]), `photo-${r.contentHash}`);
      expect(p).toEqual({ ...viaImport, id: `photo-${r.contentHash}`, logId: "lunch", estimated: undefined });
      expect(p.estimated).toBeUndefined();
    });

    // "its own coordinates, even far from the log's place: the user chose the log, so it goes
    // there and is not marked estimated. The log keeps its place".
    it("keeps a photo taken far from the log's place in that log, the log keeping its place and the trip no new place", () => {
      const after = added("morning", [picked("far", 9, 30, { coords: tokyo })]);
      expect(photoIn(after, "photo-far")).toMatchObject({ logId: "morning", coords: tokyo });
      expect(photoIn(after, "photo-far").estimated).toBeUndefined();
      expect(logIn(after, "morning").placeId).toBe(hotel.id);
      expect(after.places).toEqual(trip.places);
    });

    it("keeps a photo with no coordinates in the log chosen, not estimated", () => {
      const after = added("lunch", [picked("bare", 12, 5, { coords: absent })]);
      expect(photoIn(after, "photo-bare")).toMatchObject({ logId: "lunch", coords: absent });
      expect(photoIn(after, "photo-bare").estimated).toBeUndefined();
    });

    it("records that the user set the log's photos", () => {
      expect(logIn(added("lunch", [picked("new-a", 12, 20)]), "lunch").photosSetByUser).toBe(true);
    });

    it("adds several photos at once, each into the log edited", () => {
      const after = added("lunch", [picked("a", 12, 20), picked("b", 12, 30), picked("c", 11, 50)]);
      expect(photosOf(after, "lunch")).toEqual(["l1", "l2", "photo-a", "photo-b", "photo-c"]);
    });

    it("adds a photo chosen twice once", () => {
      const twice = added("lunch", [picked("a", 12, 20), picked("a", 12, 20)]);
      expect(twice).toEqual(added("lunch", [picked("a", 12, 20)]));
      expect(twice.photos.filter((p) => p.contentHash === "a")).toHaveLength(1);
    });
  });

  describe("the log's time", () => {
    // "The log's time follows its earliest photo unless the user set it."
    it("follows a photo added earlier than the log's first", () => {
      const after = logIn(added("lunch", [picked("early", 11, 40)]), "lunch");
      expect(after.time.instant).toBe(at(11, 40).instant);
      expect(after.timeSetByUser).toBeUndefined();
    });

    it("stays when the photo added is later than the log's first", () => {
      const after = added("lunch", [picked("later", 12, 40)]);
      expect(photosOf(after, "lunch")).toContain("photo-later");
      expect(logIn(after, "lunch").time).toEqual(at(12));
    });

    it("keeps a time the user set, though the photo added is earlier", () => {
      const set = withLog("lunch", { time: typed(12, 30), timeSetByUser: true });
      const after = added("lunch", [picked("early", 11, 40)], set);
      expect(photosOf(after, "lunch")).toContain("photo-early");
      expect(logIn(after, "lunch")).toMatchObject({ time: typed(12, 30), timeSetByUser: true });
    });

    it("applies a time the user sets in the same form, over the photos added", () => {
      const after = added("lunch", [picked("early", 11, 40)], trip, { time: { kind: "user", time: typed(13) } });
      expect(photosOf(after, "lunch")).toContain("photo-early");
      expect(logIn(after, "lunch")).toMatchObject({ time: typed(13), timeSetByUser: true });
    });

    // "A log written by hand keeps its time as the user's and keeps vouching for its place, as
    // when photos move into it."
    it("keeps the time of a log written by hand, recording that the user set its time and place", () => {
      const after = added("note", [picked("tea", 10)]);
      expect(logIn(after, "note")).toMatchObject({ time: at(19), timeSetByUser: true, placeSetByUser: true, photosSetByUser: true, placeId: hotel.id, description: "Tea" });
      expect(photosOf(after, "note")).toEqual(["photo-tea"]);
    });

    it("records no place set by the user for a log written by hand that has no place", () => {
      const placeless = withLog("note", { placeId: undefined });
      const after = logIn(added("note", [picked("tea", 10)], placeless), "note");
      expect(after).toMatchObject({ time: at(19), timeSetByUser: true });
      expect(after.placeSetByUser).toBeUndefined();
      expect(after.placeId).toBeUndefined();
    });
  });

  // timeline.md, "Adding photos": the log "is on the to-do list for 'time may be wrong' exactly
  // when its time follows a photo whose time came from the file"; "A time the user set is never on
  // the list for it." photo-import.md, "Time may be wrong": the reason also clears when a photo
  // added by hand gives the log a time of its own.
  describe("'time may be wrong'", () => {
    it("puts the log on the list when its time now follows a photo with no time of its own", () => {
      const after = added("morning", [pickedUndated("undated", 8, 30)]);
      expect(logIn(after, "morning").time.instant).toBe(at(8, 30).instant);
      expect(todoOf(after, "morning")).toEqual(["time-from-file"]);
    });

    it("leaves the log off the list when the photo with no time is not its earliest", () => {
      const after = added("morning", [pickedUndated("undated", 9, 30)]);
      expect(photosOf(after, "morning")).toContain("photo-undated");
      expect(logIn(after, "morning").todo ?? []).toEqual([]);
    });

    it("clears the reason when a photo with a time of its own becomes the log's earliest, keeping its other reason", () => {
      expect(logIn(added("copied", [picked("own", 17, 30, { coords: present(shop) })]), "copied").todo ?? []).toEqual([]);
      const both = withLog("copied", { placeId: undefined, todo: ["no-place", "time-from-file"] });
      expect(todoOf(added("copied", [picked("own", 17, 30)], both), "copied")).toEqual(["no-place"]);
    });

    it("keeps the reason when the photo with a time of its own is later than the file-time one", () => {
      const after = added("copied", [picked("own", 18, 30)]);
      expect(photosOf(after, "copied")).toContain("photo-own");
      expect(todoOf(after, "copied")).toEqual(["time-from-file"]);
    });

    it("never puts a log whose time the user set on the list", () => {
      const set = withLog("lunch", { time: typed(12, 30), timeSetByUser: true });
      const intoSet = added("lunch", [pickedUndated("undated", 11)], set);
      expect(photosOf(intoSet, "lunch")).toContain("photo-undated");
      expect(logIn(intoSet, "lunch").todo ?? []).toEqual([]);
      const intoWritten = added("note", [pickedUndated("undated", 11)]);
      expect(photosOf(intoWritten, "note")).toEqual(["photo-undated"]);
      expect(logIn(intoWritten, "note").todo ?? []).toEqual([]);
    });
  });

  // "A photo already in the trip ... is moved, not copied ... Save moves it as 'Move to…' does".
  describe("a photo already in the trip", () => {
    it("moves into the log edited as it is, not copied and not read again", () => {
      const after = added("lunch", [{ ...readingOf("m3"), coords: tokyo, modifiedAt: 0 }]);
      expect(photoIn(after, "m3")).toEqual({ ...photoIn(trip, "m3"), logId: "lunch" });
      expect(after.photos).toHaveLength(trip.photos.length);
      expect(photosOf(after, "morning")).toEqual(["m1", "m2"]);
      expect(photosOf(after, "lunch")).toEqual(["l1", "l2", "m3"]);
    });

    it("loses its estimated mark when it moves", () => {
      const after = added("lunch", [readingOf("m2")]);
      expect(photoIn(after, "m2")).toMatchObject({ logId: "lunch" });
      expect(photoIn(after, "m2").estimated).toBeUndefined();
      expect(photoIn(after, "l2").estimated).toBe("neighbours");
    });

    it("leaves the log it came from as one whose photos the user moved, following its earliest photo left", () => {
      const after = added("lunch", [readingOf("m1")]);
      expect(logIn(after, "morning")).toMatchObject({ photosSetByUser: true, placeId: hotel.id });
      expect(logIn(after, "morning").time.instant).toBe(at(9, 10).instant);
      expect(logIn(after, "lunch")).toMatchObject({ photosSetByUser: true });
      expect(logIn(after, "lunch").time.instant).toBe(at(9).instant);
    });

    it("keeps a time the user set on the log it came from", () => {
      const set = withLog("morning", { time: typed(8, 30), timeSetByUser: true });
      const after = added("lunch", [readingOf("m1")], set);
      expect(photoIn(after, "m1").logId).toBe("lunch");
      expect(logIn(after, "morning")).toMatchObject({ time: typed(8, 30), timeSetByUser: true, photosSetByUser: true });
    });

    it("moves out of a log with no place, which keeps its 'no place' reason", () => {
      const after = added("lunch", [readingOf("b2")]);
      expect(photoIn(after, "b2").logId).toBe("lunch");
      expect(logIn(after, "burst")).toMatchObject({ todo: ["no-place"], photosSetByUser: true });
    });

    it("puts the log it came from on the list when it is left following a photo with no time of its own", () => {
      const fileSecond = withPhoto("m2", { timeSource: "file", coords: present(hotel), estimated: undefined });
      const after = added("lunch", [readingOf("m1", fileSecond)], fileSecond);
      expect(logIn(after, "morning").time.instant).toBe(at(9, 10).instant);
      expect(todoOf(after, "morning")).toEqual(["time-from-file"]);
    });

    it("clears the reason on the log it came from when the file-time photo leaves it", () => {
      const twoInCopied = plusPhoto(photo("f2", "copied", at(18, 30), { coords: present(shop) }));
      const after = added("lunch", [readingOf("f1", twoInCopied)], twoInCopied);
      expect(logIn(after, "copied").time.instant).toBe(at(18, 30).instant);
      expect(logIn(after, "copied").todo ?? []).toEqual([]);
      // The log it joins follows its own earliest, 12:00, which has a time of its own.
      expect(logIn(after, "lunch").todo ?? []).toEqual([]);
    });

    it("puts the log edited on the list when the file-time photo it takes in becomes its earliest", () => {
      const twoInCopied = plusPhoto(photo("f2", "copied", at(18, 30), { coords: present(shop) }));
      const late = withLog("lunch", { time: at(19) }, withPhoto("l1", { time: at(19) }, withPhoto("l2", { time: at(19, 10) }, twoInCopied)));
      const after = added("lunch", [readingOf("f1", late)], late);
      expect(logIn(after, "lunch").time.instant).toBe(at(18).instant);
      expect(todoOf(after, "lunch")).toEqual(["time-from-file"]);
    });

    it("changes nothing when it is already in the log edited", () => {
      expect(added("morning", [readingOf("m1")])).toEqual(trip);
      expect(added("morning", [readingOf("m1"), readingOf("m3")])).toEqual(trip);
    });

    it("moves a photo chosen twice once", () => {
      const twice = added("lunch", [readingOf("m3"), readingOf("m3")]);
      expect(twice).toEqual(added("lunch", [readingOf("m3")]));
      expect(photoIn(twice, "m3").logId).toBe("lunch");
      expect(twice.photos).toHaveLength(trip.photos.length);
    });

    // "When it would leave its log with no photos (it is that log's only photo, or every photo of
    // that log is chosen), it is not added": the form never offers it, so editLog refuses it.
    it.each<[string, string[]]>([
      ["the only photo of its log", ["f1"]],
      ["every photo of its log, chosen together", ["b1", "b2"]],
    ])("refuses to take %s", (_, ids) => {
      expect(() => added("lunch", ids.map((id) => readingOf(id)))).toThrow();
      expect(() => added("lunch", ids.slice(1).map((id) => readingOf(id)))).not.toThrow();
    });

    // sync.md, "Conflicts": the edit changes only the photos it is about and the logs they leave
    // and join.
    it("changes only the photos added or moved and the logs they leave and join", () => {
      const after = added("lunch", [readingOf("m3"), picked("new-a", 12, 20)]);
      expect(photosOf(after, "lunch")).toEqual(["l1", "l2", "m3", "photo-new-a"]);
      expect(others(after, ["morning", "lunch"])).toEqual(others(trip, ["morning", "lunch"]));
      expect(after.photos.filter((p) => p.id !== "m3" && p.id !== "photo-new-a")).toEqual(trip.photos.filter((p) => p.id !== "m3"));
      expect(after.places).toEqual(trip.places);
      expect(after.trip).toEqual(trip.trip);
    });
  });

  // "'A log keeps at least one photo' counts only the photos it had."
  it("still refuses to move every photo the log had, though photos are added in the same form", () => {
    const allOut = [{ photoIds: pids("m1", "m2", "m3"), to: { kind: "new" as const } }];
    expect(() => added("morning", [picked("new-a", 9, 30)], trip, { moves: allOut })).toThrow();
  });

  // "a photo of this log selected to move is 'already in this log', and Move still takes it."
  it("moves a photo of the log chosen again, as the form's Move says", () => {
    const after = added("morning", [readingOf("m3")], trip, { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] });
    expect(photoIn(after, "m3").logId).toBe("lunch");
  });

  it("adds photos to a log edited for its time, place and description too, all in one", () => {
    const after = added("burst", [picked("new-a", 15, 2, { coords: tokyo })], trip, { place: { kind: "existing", id: shop.id }, description: "Market" });
    expect(logIn(after, "burst")).toMatchObject({ placeId: shop.id, description: "Market", photosSetByUser: true });
    expect(photosOf(after, "burst")).toEqual(["b1", "b2", "photo-new-a"]);
  });
});

describe("addedPhotoFate", () => {
  const fate = (logId: string, ...hashes: string[]) => addedPhotoFate(trip, logId as LogId, hashes);
  const h = (id: string) => photoIn(trip, id).contentHash;

  it("calls a photo the trip does not have new", () => {
    expect(fate("lunch", "new-a", "new-b")).toEqual([{ kind: "new" }, { kind: "new" }]);
  });

  it("calls a photo already in the log edited 'here'", () => {
    expect(fate("morning", h("m1"))).toEqual([{ kind: "here" }]);
  });

  it("says which log a photo already in the trip moves from", () => {
    expect(fate("lunch", h("m3"), h("b1"))).toEqual([
      { kind: "moves", from: "morning" },
      { kind: "moves", from: "burst" },
    ]);
  });

  it("refuses the only photo of its log", () => {
    expect(fate("lunch", h("f1"))).toEqual([{ kind: "refused", from: "copied" }]);
  });

  it("refuses every photo of a log chosen together, and moves one of them chosen alone", () => {
    expect(fate("lunch", h("b1"), h("b2"))).toEqual([
      { kind: "refused", from: "burst" },
      { kind: "refused", from: "burst" },
    ]);
    expect(fate("lunch", h("b2"))).toEqual([{ kind: "moves", from: "burst" }]);
  });

  it("calls a photo chosen again 'twice', once per repeat, in the order chosen", () => {
    expect(fate("lunch", "new-a", h("m3"), "new-a", h("m3"), h("l1"), h("l1"))).toEqual([
      { kind: "new" },
      { kind: "moves", from: "morning" },
      { kind: "twice" },
      { kind: "twice" },
      { kind: "here" },
      { kind: "twice" },
    ]);
  });

  it("refuses the only photo of its log though it is chosen twice", () => {
    expect(fate("lunch", h("f1"), h("f1"))).toEqual([{ kind: "refused", from: "copied" }, { kind: "twice" }]);
  });

  it("gives a log written by hand the fates of new and moving photos", () => {
    expect(fate("note", "new-a", h("m1"))).toEqual([{ kind: "new" }, { kind: "moves", from: "morning" }]);
  });
});

// Rules over every choice of photos: the form's line for each photo says what Save does, adding
// the same photos again changes nothing, and the order they were chosen in does not matter.
describe("adding photos properties", () => {
  const newPick = (hash: string) => picked(hash, 8 + (hash.charCodeAt(4) % 12), (hash.charCodeAt(4) * 7) % 60);
  const pool: PhotoReading[] = [
    ...trip.photos.map((p) => readingOf(p.id)),
    newPick("new-a"),
    newPick("new-b"),
    newPick("new-c"),
    pickedUndated("new-d", 8, 15),
    { ...newPick("new-e"), coords: tokyo },
  ];
  const target = fc.constantFrom(...trip.logs.map((l) => l.id));
  const chosen = fc.array(fc.constantFrom(...pool), { maxLength: 8 });
  /** The chosen photos the form passes to Save: none of a photo its lines refuse, chosen once or twice. */
  const offered = (logId: LogId, rs: PhotoReading[]) => {
    const fates = addedPhotoFate(trip, logId, rs.map((r) => r.contentHash));
    const refused = new Set(rs.filter((_, i) => fates[i]?.kind === "refused").map((r) => r.contentHash));
    return rs.filter((r) => !refused.has(r.contentHash));
  };
  const sortedPhotos = (c: TripContents) => ({ ...c, photos: [...c.photos].sort((a, b) => a.id.localeCompare(b.id)) });

  it("gives one fate per photo chosen, and Save does what each says", () => {
    fc.assert(
      fc.property(target, chosen, (logId, rs) => {
        const fates = addedPhotoFate(trip, logId, rs.map((r) => r.contentHash));
        expect(fates).toHaveLength(rs.length);
        const after = added(logId, offered(logId, rs));
        rs.forEach((r, i) => {
          const f = fates[i];
          const now = after.photos.filter((p) => p.contentHash === r.contentHash);
          // Never dropped, never copied: one photo per content, chosen once or twice.
          expect(now).toHaveLength(1);
          const before = trip.photos.find((p) => p.contentHash === r.contentHash);
          if (f?.kind === "new") expect(now[0]?.logId).toBe(logId);
          if (f?.kind === "here") expect(now[0]?.logId).toBe(logId);
          if (f?.kind === "moves") {
            expect(f.from).toBe(before?.logId);
            expect(now[0]?.logId).toBe(logId);
          }
          if (f?.kind === "refused") {
            expect(f.from).toBe(before?.logId);
            expect(now[0]?.logId).toBe(before?.logId);
          }
        });
        // No log is left with no photos, unless it was written by hand and none were added.
        for (const l of after.logs) {
          const had = trip.photos.some((p) => p.logId === l.id);
          if (had) expect(after.photos.some((p) => p.logId === l.id)).toBe(true);
        }
        // Every photo is in exactly one log of the trip, once.
        expect(new Set(after.photos.map((p) => p.contentHash)).size).toBe(after.photos.length);
        for (const p of after.photos) expect(after.logs.some((l) => l.id === p.logId)).toBe(true);
      }),
    );
  });

  it("changes nothing when the same photos are added again", () => {
    fc.assert(
      fc.property(target, chosen, (logId, rs) => {
        const once = added(logId, offered(logId, rs));
        expect(edited(logId, { add: offered(logId, rs) }, once)).toEqual(once);
      }),
    );
  });

  it("gives the same trip whatever order the photos were chosen in", () => {
    fc.assert(
      fc.property(
        target,
        chosen.chain((rs) => fc.tuple(fc.constant(rs), fc.shuffledSubarray(rs, { minLength: rs.length }))),
        (logId, [rs, shuffled]) => {
          expect(sortedPhotos(added(logId, offered(logId, shuffled)))).toEqual(sortedPhotos(added(logId, offered(logId, rs))));
        },
      ),
    );
  });

  // concepts.md, "Log": a log's time is its earliest photo's unless the user set it; and the log
  // is on the list for "time may be wrong" exactly when that photo's time came from the file.
  it("leaves each log it touches at its earliest photo's time, on the list for its time exactly when that photo's time came from the file", () => {
    fc.assert(
      fc.property(target, chosen, (logId, rs) => {
        const after = added(logId, offered(logId, rs));
        for (const l of after.logs) {
          const before = logIn(trip, l.id);
          if (l === before || JSON.stringify(l) === JSON.stringify(before)) continue;
          const own = after.photos.filter((p) => p.logId === l.id);
          if (l.timeSetByUser) {
            expect(l.todo ?? []).not.toContain("time-from-file");
            continue;
          }
          const earliest = [...own].sort((a, b) => a.time.instant - b.time.instant)[0];
          expect(l.time.instant).toBe(earliest?.time.instant);
          expect((l.todo ?? []).includes("time-from-file")).toBe(earliest?.timeSource === "file");
        }
      }),
    );
  });
});

// spec/concepts.md, "Invariants": "A log has a place or a place to find, never both: giving it a
// place drops its place to find." spec/features/timeline.md, "Editing a log" (Place, and Photos:
// a new log made by "Move to…" keeps "its place to find if it had one"); spec/features/map.md,
// "Places without a point".
describe("a log with a place to find", () => {
  const stall = { name: "Tofu stall", area: "Saga" };
  // burst, with its two photos and no place, as if written by hand with a place to find.
  const finding = withLog("burst", { todo: undefined, toFind: stall });

  it("keeps its place to find when the form changes something else", () => {
    expect(logIn(edited("burst", { description: "Fried tofu" }, finding), "burst").toFind).toEqual(stall);
  });

  it("drops its place to find when the form gives it a place the trip has", () => {
    const after = edited("burst", { place: { kind: "existing", id: shop.id } }, finding);
    expect(logIn(after, "burst")).toMatchObject({ placeId: shop.id, placeSetByUser: true });
    expect(logIn(after, "burst")).not.toHaveProperty("toFind");
  });

  it("drops its place to find when the form gives it a point picked on the map", () => {
    const after = edited("burst", { place: { kind: "point", lat: 34.75, lng: 135.9 } }, finding);
    expect(logIn(after, "burst").placeId).toBe("new-place-1");
    expect(logIn(after, "burst")).not.toHaveProperty("toFind");
  });

  it("drops its place to find when the to-do list gives it a place", () => {
    const existing = placeLog(finding, "burst" as LogId, { kind: "existing", id: shop.id }, "picked" as PlaceId);
    expect(logIn(existing, "burst")).toMatchObject({ placeId: shop.id, placeSetByUser: true });
    expect(logIn(existing, "burst")).not.toHaveProperty("toFind");
    const point = placeLog(finding, "burst" as LogId, { kind: "point", lat: 34.75, lng: 135.9 }, "picked" as PlaceId);
    expect(logIn(point, "burst")).toMatchObject({ placeId: "picked" });
    expect(logIn(point, "burst")).not.toHaveProperty("toFind");
  });

  it("gives a new log made by moving its photos the same place to find, so it joins the same row", () => {
    const after = edited("burst", { moves: [{ photoIds: pids("b2"), to: { kind: "new" } }] }, finding);
    const made = logIn(after, "new-log-1");
    expect(made.toFind).toEqual(stall);
    expect(made.placeId).toBeUndefined();
    expect(logIn(after, "burst").toFind).toEqual(stall);
  });

  it("gives a new log split off in the same edit that gave it a place that place, and no place to find", () => {
    const after = edited("burst", { place: { kind: "existing", id: shop.id }, moves: [{ photoIds: pids("b2"), to: { kind: "new" } }] }, finding);
    const made = logIn(after, "new-log-1");
    expect(made.placeId).toBe(shop.id);
    expect(made).not.toHaveProperty("toFind");
  });

  it("never leaves a log with both a place and a place to find, whatever place the form gives", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constantFrom(...trip.places.map((p) => ({ kind: "existing" as const, id: p.id }))),
          fc.record({ kind: fc.constant("point" as const), lat: fc.double({ min: 34, max: 35, noNaN: true }), lng: fc.double({ min: 135, max: 136, noNaN: true }) }),
        ),
        (place) => {
          const after = edited("burst", { place, moves: [{ photoIds: pids("b2"), to: { kind: "new" } }] }, finding);
          expect(after.logs.filter((l) => l.placeId !== undefined && l.toFind !== undefined)).toEqual([]);
        },
      ),
    );
  });
});

// ---- A log's own title: spec/features/timeline.md, "Editing a log" ("Title": "An empty or blank
// title is no title, and a title is kept as typed otherwise, spaces at its ends aside"; "Photos": a
// new log made by Move "has no title of its own"); spec/concepts.md, "Log". What a user sees of it
// is in tests/e2e/both-log-title.spec.ts.
describe("a log's own title", () => {
  const titled = withLog("burst", { title: "捷運上" });

  it("writes the title typed", () => {
    expect(logIn(edited("morning", { title: "Breakfast walk" }), "morning").title).toBe("Breakfast walk");
  });

  it("keeps the title as typed apart from spaces at its ends", () => {
    expect(logIn(edited("morning", { title: "  Deer  park \n" }), "morning").title).toBe("Deer  park");
  });

  it.each([
    ["an empty title", ""],
    ["a title of spaces only", "   "],
  ])("removes the title for %s", (_, title) => {
    expect(logIn(edited("burst", { title }, titled), "burst")).not.toHaveProperty("title");
  });

  it("writes no title for a blank one on a log without a title", () => {
    expect(logIn(edited("morning", { title: " " }), "morning")).not.toHaveProperty("title");
  });

  it("leaves the title as it was when the form saves no title", () => {
    expect(logIn(edited("burst", { description: "Red line" }, titled), "burst").title).toBe("捷運上");
    expect(logIn(edited("burst", { place: { kind: "existing", id: shop.id } }, titled), "burst").title).toBe("捷運上");
  });

  // sync.md, "Conflicts": edits change only the items they are about.
  it("changes only the log edited", () => {
    const after = edited("morning", { title: "Breakfast walk" });
    expect(others(after, ["morning"])).toEqual(others(trip, ["morning"]));
    expect(after.photos).toEqual(trip.photos);
    expect(after.places).toEqual(trip.places);
  });

  it("gives no title to a new log split off from a titled log, which keeps its own", () => {
    const after = edited("burst", { moves: [{ photoIds: pids("b2"), to: { kind: "new" } }] }, titled);
    expect(logIn(after, "new-log-1")).not.toHaveProperty("title");
    expect(logIn(after, "burst").title).toBe("捷運上");
  });

  it("gives no title to a new log split off in the same edit that gave the log its title", () => {
    const after = edited("morning", { title: "Breakfast walk", moves: [{ photoIds: pids("m3"), to: { kind: "new" } }] });
    expect(logIn(after, "new-log-1")).not.toHaveProperty("title");
    expect(logIn(after, "morning").title).toBe("Breakfast walk");
  });

  it("keeps the title of a log photos move into or out of", () => {
    const lunch = withLog("lunch", { title: "Picnic" });
    const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] }, lunch);
    expect(logIn(after, "lunch").title).toBe("Picnic");
    const out = edited("lunch", { moves: [{ photoIds: pids("l2"), to: { kind: "new" } }] }, lunch);
    expect(logIn(out, "lunch").title).toBe("Picnic");
  });

  // photo-import.md, "Dealing with the to-do list", "No place": giving the log a place keeps what
  // the user wrote on it.
  it("keeps the title when the to-do list gives the log a place", () => {
    expect(logIn(placeLog(titled, "burst" as LogId, { kind: "point", lat: 34.75, lng: 135.9 }, "picked" as PlaceId), "burst").title).toBe("捷運上");
    expect(logIn(placeLog(titled, "burst" as LogId, { kind: "existing", id: shop.id }, "picked" as PlaceId), "burst").title).toBe("捷運上");
  });

  it("over any title typed: keeps it trimmed, or none when it is blank", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.stringMatching(/^[ \t\n]*$/), fc.string().map((s) => `  ${s} `)), (title) => {
        const after = logIn(edited("burst", { title }, titled), "burst");
        const kept = title.trim();
        if (kept === "") expect(after).not.toHaveProperty("title");
        else expect(after.title).toBe(kept);
      }),
    );
  });
});

// ---- Removing photos in the form: spec/features/timeline.md, "Editing a log", "Removing photos"
// (and "Photos": moving never leaves a log with no photos); spec/concepts.md, "Invariants" (photos
// leave a trip only when the user removes them and saves). What a user sees of it is in
// tests/e2e/both-remove-photos.spec.ts.

const removed = (logId: string, photoIds: string[], contents: TripContents = trip, edit: Partial<LogEdit> = {}) => edited(logId, { remove: pids(...photoIds), ...edit }, contents);

describe("editLog removing photos", () => {
  it("takes the photos marked out of the trip, and leaves the log's other photos", () => {
    const after = removed("morning", ["m2"]);
    expect(after.photos.some((p) => p.id === "m2")).toBe(false);
    expect(photosOf(after, "morning")).toEqual(["m1", "m3"]);
    expect(after.photos).toHaveLength(trip.photos.length - 1);
  });

  // "The log counts as one whose photos the user set".
  it("records that the user set the log's photos", () => {
    expect(logIn(removed("morning", ["m3"]), "morning").photosSetByUser).toBe(true);
  });

  // "The log stays, with its title, place or place to find, and description."
  it("keeps the log, with its title, place and description", () => {
    const titled = withLog("morning", { title: "Breakfast", description: "Toast" });
    expect(logIn(removed("morning", ["m1"], titled), "morning")).toMatchObject({ title: "Breakfast", description: "Toast", placeId: hotel.id });
  });

  it("keeps a log's place to find", () => {
    const toFind = withLog("burst", { toFind: { name: "Noodle bar" } });
    expect(logIn(removed("burst", ["b1"], toFind), "burst").toFind).toEqual({ name: "Noodle bar" });
  });

  // sync.md, "Conflicts": an edit changes only what it touches.
  it("changes no other log, photo or place", () => {
    const after = removed("morning", ["m1", "m2"]);
    expect(others(after, ["morning"])).toEqual(others(trip, ["morning"]));
    expect(after.photos).toEqual(trip.photos.filter((p) => !["m1", "m2"].includes(p.id)));
    expect(after.places).toEqual(trip.places);
    expect(after.trip).toEqual(trip.trip);
  });

  describe("the log's time, with photos left", () => {
    // "Its time follows its earliest photo left ... unless the user set it".
    it("follows the earliest photo left", () => {
      const after = logIn(removed("morning", ["m1"]), "morning");
      expect(after.time.instant).toBe(at(9, 10).instant);
      expect(after.timeSetByUser).toBeUndefined();
    });

    it("keeps a time the user set", () => {
      const set = withLog("morning", { time: typed(8, 30), timeSetByUser: true });
      expect(logIn(removed("morning", ["m1"], set), "morning")).toMatchObject({ time: typed(8, 30), timeSetByUser: true });
    });

    it("applies a time set in the same form", () => {
      expect(logIn(removed("morning", ["m1"], trip, { time: { kind: "user", time: typed(8, 45) } }), "morning")).toMatchObject({ time: typed(8, 45), timeSetByUser: true });
    });

    // "With every photo marked and photos being added": the photo being added is the one left.
    it("follows the earliest photo being added when every photo the log had is removed", () => {
      const after = removed("lunch", ["l1", "l2"], trip, { add: [picked("new-a", 12, 30), picked("new-b", 12, 40)] });
      expect(photosOf(after, "lunch")).toEqual(["photo-new-a", "photo-new-b"]);
      const lunch = logIn(after, "lunch");
      expect(lunch.time.instant).toBe(at(12, 30).instant);
      // Not a log written by hand: its time follows its photos.
      expect(lunch.timeSetByUser).toBeUndefined();
      expect(lunch.placeSetByUser).toBeUndefined();
    });

    it("follows a photo being added that is earlier than every photo left", () => {
      const after = logIn(removed("morning", ["m1"], trip, { add: [picked("early", 8, 50)] }), "morning");
      expect(after.time.instant).toBe(at(8, 50).instant);
    });
  });

  // "'time may be wrong' comes or clears with that photo, as when photos are added".
  describe("'time may be wrong'", () => {
    it("clears when the photo whose time came from the file is removed and one with its own time is left", () => {
      const both = plusPhoto(photo("f2", "copied", at(18, 30), { coords: present(shop) }));
      const after = removed("copied", ["f1"], both);
      expect(logIn(after, "copied").time.instant).toBe(at(18, 30).instant);
      expect(logIn(after, "copied").todo ?? []).toEqual([]);
    });

    it("keeps the log's other reason when it clears", () => {
      const both = withLog("copied", { placeId: undefined, todo: ["no-place", "time-from-file"] }, plusPhoto(photo("f2", "copied", at(18, 30), { coords: absent })));
      expect(todoOf(removed("copied", ["f1"], both), "copied")).toEqual(["no-place"]);
    });

    it("comes when the earliest photo left has its time from the file", () => {
      const fileTime = withPhoto("l2", { timeSource: "file" });
      const after = removed("lunch", ["l1"], fileTime);
      expect(logIn(after, "lunch").time.instant).toBe(at(12, 10).instant);
      expect(todoOf(after, "lunch")).toEqual(["time-from-file"]);
    });

    it("never comes for a log whose time the user set", () => {
      const fileTime = withLog("lunch", { time: typed(12, 5), timeSetByUser: true }, withPhoto("l2", { timeSource: "file" }));
      expect(logIn(removed("lunch", ["l1"], fileTime), "lunch").todo ?? []).toEqual([]);
    });
  });

  // "A log left with no photos (every photo marked, none added) keeps the time it had, or the one
  // set in the form, and is then a log written by hand".
  describe("a log left with no photos", () => {
    it("keeps the time it had, now the user's, with every photo gone", () => {
      const after = removed("morning", ["m1", "m2", "m3"]);
      expect(photosOf(after, "morning")).toEqual([]);
      expect(after.photos).toHaveLength(trip.photos.length - 3);
      expect(logIn(after, "morning")).toMatchObject({ time: at(9), timeSetByUser: true, photosSetByUser: true, placeId: hotel.id });
    });

    it("takes a time set in the same form", () => {
      const after = removed("morning", ["m1", "m2", "m3"], trip, { time: { kind: "user", time: typed(8, 15) } });
      expect(logIn(after, "morning")).toMatchObject({ time: typed(8, 15), timeSetByUser: true });
    });

    // "it vouches for its place at its time in later imports as such a log does".
    it("vouches for its place, as a log written by hand does", () => {
      expect(logIn(removed("morning", ["m1", "m2", "m3"]), "morning").placeSetByUser).toBe(true);
    });

    it("records no place set by the user when it has no place", () => {
      const after = logIn(removed("burst", ["b1", "b2"]), "burst");
      expect(after.placeId).toBeUndefined();
      expect(after.placeSetByUser).toBeUndefined();
      expect(after.timeSetByUser).toBe(true);
    });

    // "it has no to-do reasons (a log written by hand is never marked)".
    it.each<[string, string, string[]]>([
      ["'no place'", "burst", ["b1", "b2"]],
      ["'time may be wrong'", "copied", ["f1"]],
    ])("drops %s", (_, logId, photoIds) => {
      expect(logIn(removed(logId, photoIds), logId).todo ?? []).toEqual([]);
    });

    it("drops a reason a newer app wrote, and every reason at once", () => {
      const marked = withLog("copied", { placeId: undefined, todo: ["no-place", "time-from-file", "other"] });
      expect(logIn(removed("copied", ["f1"], marked), "copied").todo ?? []).toEqual([]);
    });

    it("keeps its title, description and place to find", () => {
      const toFind = withLog("late", { title: "Night market", description: "Snacks", toFind: { name: "Night market" } });
      expect(logIn(removed("late", ["z1"], toFind), "late")).toMatchObject({ title: "Night market", description: "Snacks", toFind: { name: "Night market" } });
    });
  });

  describe("what the form cannot ask", () => {
    it("throws for a photo not in the log", () => {
      expect(() => removed("morning", ["l1"])).toThrow();
      expect(() => removed("morning", ["nowhere"])).toThrow();
    });

    it("throws for a photo both removed and moved", () => {
      expect(() => removed("morning", ["m3"], trip, { moves: [{ photoIds: pids("m3"), to: { kind: "new" } }] })).toThrow();
    });

    // "Moving never leaves a log with no photos: with ... all of those not being removed [selected], Move waits."
    it("throws when the photos moved are every photo not removed", () => {
      expect(() => removed("morning", ["m1"], trip, { moves: [{ photoIds: pids("m2", "m3"), to: { kind: "new" } }] })).toThrow();
      expect(() => removed("morning", ["m1"], trip, { moves: [{ photoIds: pids("m2", "m3"), to: { kind: "log", id: "lunch" as LogId } }] })).toThrow();
    });

    it("moves and removes together when a photo is left", () => {
      const after = removed("morning", ["m1"], trip, { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] });
      expect(photosOf(after, "morning")).toEqual(["m2"]);
      expect(photoIn(after, "m3").logId).toBe("lunch");
      expect(after.photos.some((p) => p.id === "m1")).toBe(false);
    });
  });
});

describe("removing photos properties", () => {
  const morningPhotos = ["m1", "m2", "m3"];
  const choice = fc.subarray(morningPhotos, { minLength: 1 });

  // principles.md: no photo is dropped but those the user removed; concepts.md, "Invariants".
  it("removes exactly the photos marked, leaving every other photo as it was", () => {
    fc.assert(
      fc.property(choice, (gone) => {
        const after = removed("morning", gone);
        expect(after.photos).toEqual(trip.photos.filter((p) => !gone.includes(p.id)));
      }),
    );
  });

  it("leaves the log at its earliest photo left, or at its own time, the user's, with none left", () => {
    fc.assert(
      fc.property(choice, (gone) => {
        const morning = logIn(removed("morning", gone), "morning");
        const left = trip.photos.filter((p) => p.logId === "morning" && !gone.includes(p.id));
        if (left.length === 0) {
          expect(morning).toMatchObject({ time: at(9), timeSetByUser: true });
        } else {
          expect(morning.time.instant).toBe(Math.min(...left.map((p) => p.time.instant)));
          expect(morning.timeSetByUser).toBeUndefined();
        }
        expect(morning.photosSetByUser).toBe(true);
      }),
    );
  });

  it("gives the same trip whatever order the photos were marked in", () => {
    fc.assert(
      fc.property(choice, (gone) => {
        expect(removed("morning", [...gone].reverse())).toEqual(removed("morning", gone));
      }),
    );
  });
});

// photo-import.md, "Placing photos", "A time the user sets on a log with no place"; timeline.md,
// "Editing a log" ("Time"). What a user sees of it is in tests/e2e/both-place-after-time.spec.ts.
describe("a time the user sets on a log with no place", () => {
  /**
   * A morning:
   * - stay, at the hotel: photos from their own coordinates at 10:00 and 10:40;
   * - stop, at the shop: a photo from its own coordinates at 11:00;
   * - shot, with no place, a title and a description: a screenshot with no coordinates whose time
   *   came from the file, 20:00, on the to-do list for both reasons.
   */
  const day: TripContents = {
    trip: { id: tripId, name: "Nara", homeZone: plus9 },
    places: [hotel, shop, pier],
    logs: [
      log("stay", at(10), { placeId: hotel.id }),
      log("stop", at(11), { placeId: shop.id }),
      log("shot", at(20), { title: "Ticket", description: "Booking code", todo: ["no-place", "time-from-file"] }),
    ],
    photos: [
      photo("h1", "stay", at(10)),
      photo("h2", "stay", at(10, 40)),
      photo("s1", "stop", at(11), { coords: present(shop) }),
      photo("x1", "shot", at(20), { coords: absent, timeSource: "file" }),
    ],
  };
  const dayLog = (id: string, fields: Parameters<typeof withLog>[1], contents: TripContents = day) => withLog(id, fields, contents);
  const dayPhoto = (id: string, fields: Parameters<typeof withPhoto>[1], contents: TripContents = day) => withPhoto(id, fields, contents);
  const dayPlusPhoto = (p: Photo, contents: TripContents = day) => plusPhoto(p, contents);
  const setTime = (hour: number, minute = 0) => ({ time: { kind: "user" as const, time: typed(hour, minute) } });
  /** `day` with the shot's time set by the user at `hour:minute`, everything else kept. */
  const timed = (hour: number, minute = 0, contents: TripContents = day, edit: Partial<LogEdit> = {}) => edited("shot", { ...setTime(hour, minute), ...edit }, contents);
  const plusLog = (l: Log, contents: TripContents = day): TripContents => ({ ...contents, logs: [...contents.logs, l] });
  const withoutPhoto = (id: string, contents: TripContents = day): TripContents => ({ ...contents, photos: contents.photos.filter((p) => p.id !== id) });
  const expectUnplaced = (after: TripContents, logId = "shot") => {
    expect(logIn(after, logId).placeId).toBeUndefined();
    expect(todoOf(after, logId)).toContain("no-place");
    expect(after.photos.filter((p) => p.logId === logId).every((p) => p.estimated === undefined)).toBe(true);
  };

  it("places the log where the photos just before and after the time set agree, as an estimate from that time", () => {
    const after = timed(10, 20);
    const shot = logIn(after, "shot");
    expect(shot).toMatchObject({ placeId: hotel.id, title: "Ticket", description: "Booking code", time: typed(10, 20), timeSetByUser: true });
    expect(shot.placeSetByUser).toBeUndefined();
    expect(todoOf(after, "shot")).toEqual([]);
    expect(photoIn(after, "x1")).toMatchObject({ logId: "shot", estimated: "set-time", coords: absent, timeSource: "file", time: at(20) });
    // It stays its own log; the neighbour's log, and every other record, are as they were.
    expect(after.logs).toHaveLength(day.logs.length);
    expect(others(after, ["shot"])).toEqual(others(day, ["shot"]));
    expect(after.photos.filter((p) => p.id !== "x1")).toEqual(day.photos.filter((p) => p.id !== "x1"));
    expect(after.places).toEqual(day.places);
  });

  it("places the log when its neighbours are exactly an hour apart", () => {
    const hourApart = dayPhoto("h2", { time: at(11) }, dayPhoto("s1", { time: at(11, 30) }, day));
    expect(logIn(timed(10, 30, hourApart), "shot").placeId).toBe(hotel.id);
    expect(photoIn(timed(10, 30, hourApart), "x1").estimated).toBe("set-time");
  });

  it("places nothing when its neighbours are more than an hour apart", () => {
    const tooFar = dayPhoto("h2", { time: at(11, 1) }, dayPhoto("s1", { time: at(11, 30) }, day));
    expectUnplaced(timed(10, 30, tooFar));
  });

  it("places nothing with a neighbour on one side only", () => {
    expectUnplaced(timed(9, 30));
  });

  it("places nothing when the neighbours are at different places", () => {
    expectUnplaced(timed(10, 50));
  });

  // "The photos' own times do not count, only the time the user set."
  it("goes by the time the user set, not the photos' own times", () => {
    const fileBetweenHotel = dayPhoto("x1", { time: at(10, 20) }, dayLog("shot", { time: at(10, 20) }));
    expectUnplaced(timed(10, 50, fileBetweenHotel));
    const fileBetweenPlaces = dayPhoto("x1", { time: at(10, 50) }, dayLog("shot", { time: at(10, 50) }));
    expect(logIn(timed(10, 20, fileBetweenPlaces), "shot").placeId).toBe(hotel.id);
  });

  it("counts a log written by hand as a neighbour at its own time, on one side or both, putting no photos into it", () => {
    const tea = log("tea", at(10, 30), { placeId: hotel.id, description: "Tea" });
    const oneSide = plusLog(tea, withoutPhoto("h2"));
    const afterOne = timed(10, 20, oneSide);
    expect(logIn(afterOne, "shot").placeId).toBe(hotel.id);
    expect(photosOf(afterOne, "tea")).toEqual([]);
    expect(logIn(afterOne, "tea")).toEqual(tea);

    const early = log("early", at(9, 50), { placeId: hotel.id });
    const bothSides = plusLog(early, plusLog(tea, { ...day, logs: day.logs.filter((l) => l.id !== "stay"), photos: day.photos.filter((p) => p.logId !== "stay") }));
    const afterBoth = timed(10, 10, bothSides);
    expect(logIn(afterBoth, "shot").placeId).toBe(hotel.id);
    expect(photoIn(afterBoth, "x1")).toMatchObject({ logId: "shot", estimated: "set-time" });
    expect(others(afterBoth, ["shot"])).toEqual(others(bothSides, ["shot"]));
  });

  it("counts a log whose place the user set as a neighbour at its own time", () => {
    // A log at the hotel at 10:35 whose only photo has no coordinates: it vouches only because the
    // user set its place.
    const fixed = (fields: Partial<Log>) =>
      dayPlusPhoto(photo("y1", "fixed", at(10, 35), { coords: absent }), plusLog(log("fixed", at(10, 35), { placeId: hotel.id, ...fields }), withoutPhoto("h2")));
    expect(logIn(timed(10, 20, fixed({ placeSetByUser: true })), "shot").placeId).toBe(hotel.id);
    expectUnplaced(timed(10, 20, fixed({})));
  });

  it.each<[string, Partial<Photo>]>([
    ["an estimated photo", { coords: absent, estimated: "neighbours" }],
    ["a photo whose time came from the file", { timeSource: "file" }],
  ])("does not count %s as a neighbour", (_, fields) => {
    // Without h2, the next neighbour after 10:20 is the shop's photo at 11:00.
    expectUnplaced(timed(10, 20, dayPhoto("h2", fields)));
  });

  it("places a log whose photo's coordinates were stripped, as having none", () => {
    expect(logIn(timed(10, 20, dayPhoto("x1", { coords: { kind: "stripped" } })), "shot").placeId).toBe(hotel.id);
  });

  it("places a log whose photo with no coordinates has a time of its own", () => {
    const fromMetadata = dayPhoto("x1", { timeSource: "metadata" }, dayLog("shot", { todo: ["no-place"] }));
    const after = timed(10, 20, fromMetadata);
    expect(logIn(after, "shot").placeId).toBe(hotel.id);
    expect(photoIn(after, "x1").estimated).toBe("set-time");
  });

  it("marks every photo of the log, including one with no coordinates added in the same save", () => {
    const after = timed(10, 20, day, { add: [pickedUndated("new-shot", 21)] });
    expect(logIn(after, "shot").placeId).toBe(hotel.id);
    expect(photoIn(after, "x1").estimated).toBe("set-time");
    expect(photoIn(after, "photo-new-shot")).toMatchObject({ logId: "shot", estimated: "set-time" });
  });

  it("places nothing when the log holds a photo with coordinates of its own", () => {
    const withCoords = dayPlusPhoto(photo("x2", "shot", at(20, 5), { coords: present(pier), timeSource: "file" }));
    expectUnplaced(timed(10, 20, withCoords));
  });

  it("places the log when the photo with coordinates moves out in the same save", () => {
    const withCoords = dayPlusPhoto(photo("x2", "shot", at(20, 5), { coords: present(pier), timeSource: "file" }));
    const after = timed(10, 20, withCoords, { moves: [{ photoIds: pids("x2"), to: { kind: "new" } }] });
    expect(logIn(after, "shot").placeId).toBe(hotel.id);
    expect(photosOf(after, "shot")).toEqual(["x1"]);
    expect(photoIn(after, "x1").estimated).toBe("set-time");
    expect(photoIn(after, "x2").estimated).toBeUndefined();
  });

  it("places nothing when a photo with coordinates is added in the same save", () => {
    expectUnplaced(timed(10, 20, day, { add: [picked("far", 21, 0, { coords: present(pier) })] }));
  });

  it("places nothing for a log with a place to find, which keeps it", () => {
    const finding = dayLog("shot", { todo: ["time-from-file"], toFind: { name: "Tofu stall" } });
    const after = timed(10, 20, finding);
    expect(logIn(after, "shot")).toMatchObject({ toFind: { name: "Tofu stall" } });
    expect(logIn(after, "shot").placeId).toBeUndefined();
    expect(photoIn(after, "x1").estimated).toBeUndefined();
  });

  it("leaves a log that has a place where it is, its photos not estimated", () => {
    const atPier = dayLog("shot", { placeId: pier.id, todo: ["time-from-file"] });
    const after = timed(10, 20, atPier);
    expect(logIn(after, "shot").placeId).toBe(pier.id);
    expect(photoIn(after, "x1").estimated).toBeUndefined();
  });

  it("puts the log at a place chosen in the same save, as the user's, not estimated", () => {
    const after = timed(10, 20, day, { place: { kind: "existing", id: shop.id } });
    expect(logIn(after, "shot")).toMatchObject({ placeId: shop.id, placeSetByUser: true });
    expect(photoIn(after, "x1").estimated).toBeUndefined();
  });

  it("places nothing when the save does not set the time", () => {
    // The time the user set earlier, and the file's time, both sit between the hotel's photos.
    const setEarlier = dayLog("shot", { time: typed(10, 20), timeSetByUser: true, todo: ["no-place"] });
    expectUnplaced(edited("shot", { description: "Gate" }, setEarlier));
    const fileBetween = dayPhoto("x1", { time: at(10, 20) }, dayLog("shot", { time: at(10, 20) }));
    expectUnplaced(edited("shot", { time: { kind: "photos" } }, fileBetween));
  });

  it.each<[string, PhotoReading[]]>([
    ["no photos", []],
    ["a photo with no coordinates added in the same save", [pickedUndated("memo-shot", 21)]],
  ])("places nothing for a log written by hand with %s", (_, add) => {
    const memo = plusLog(log("memo", at(21), { description: "Remember the gate" }));
    const after = edited("memo", { ...setTime(10, 20), add }, memo);
    expect(logIn(after, "memo").placeId).toBeUndefined();
    expect(after.photos.filter((p) => p.logId === "memo").every((p) => p.estimated === undefined)).toBe(true);
  });

  // "Once placed, the log has a place, so a later change of its time ... does not place it again
  // or take its place away".
  it("keeps the place and the marks when the time of a log it placed is changed again", () => {
    const placed = timed(10, 20);
    for (const time of [{ kind: "user" as const, time: typed(10, 50) }, { kind: "photos" as const }]) {
      const after = edited("shot", { time }, placed);
      expect(logIn(after, "shot").placeId).toBe(hotel.id);
      expect(photoIn(after, "x1").estimated).toBe("set-time");
    }
  });

  // photo-import.md: "'Time is right' on the to-do list confirms the file's time, which is not a
  // time the user set, so it places nothing either."
  it("places nothing when the to-do list confirms the file's time", () => {
    const fileBetween = dayPhoto("x1", { time: at(10, 20) }, dayLog("shot", { time: at(10, 20) }));
    const after = confirmTime(fileBetween, "shot" as LogId);
    expect(logIn(after, "shot").placeId).toBeUndefined();
    expect(todoOf(after, "shot")).toEqual(["no-place"]);
    expect(photoIn(after, "x1").estimated).toBeUndefined();
  });

  // "one at exactly that time ... counts as before it".
  it("counts a photo at the very time set as before it", () => {
    expect(logIn(timed(10, 0), "shot").placeId).toBe(hotel.id);
    // At 10:40 the hotel's last photo is before, the shop's after: they disagree.
    expectUnplaced(timed(10, 40));
    // At 11:00 the shop's photo is before, and nothing after.
    expectUnplaced(timed(11, 0));
  });

  it("places nothing when a photo with coordinates moves in from another log in the same save", () => {
    const second = dayPlusPhoto(photo("s2", "stop", at(11, 10), { coords: present(shop) }));
    // The shot takes the shop's photo by "Add photo" (it is already in the trip, so it moves).
    expectUnplaced(timed(10, 20, second, { add: [readingOf("s2", second)] }));
  });

  /** `day` with the shot already placed at the hotel from a time the user set at 10:20, and the hotel's 10:00 photo gone. */
  const placedAlone = (): TripContents => withoutPhoto("h1", timed(10, 20));
  it("does not count a log it placed as a neighbour", () => {
    expect(logIn(placedAlone(), "shot").placeId).toBe(hotel.id);
    // Another screenshot set to 10:30 has the shot (10:20) before it only if the shot vouched.
    const two = dayPlusPhoto(photo("y1", "shot2", at(21), { coords: absent, timeSource: "file" }), plusLog(log("shot2", at(21), { todo: ["no-place", "time-from-file"] }), placedAlone()));
    expectUnplaced(edited("shot2", setTime(10, 30), two), "shot2");
    // Nor does an import count it for a photo with no coordinates.
    const imported = importPhotos(placedAlone(), [picked("z9", 10, 30, { coords: absent })], 1).contents;
    expect(photoIn(imported, "photo-z9").estimated).toBeUndefined();
  });

  it("leaves a log it placed alone in later imports and clock corrections", () => {
    const placed = timed(10, 20);
    // A photo with no coordinates between the hotel's photos joins the hotel's log, not the shot.
    const imported = importPhotos(placed, [picked("z8", 10, 25, { coords: absent })], 1).contents;
    expect(photoIn(imported, "photo-z8")).toMatchObject({ logId: "stay", estimated: "neighbours" });
    expect(imported.photos.filter((p) => p.logId === "shot")).toEqual(placed.photos.filter((p) => p.logId === "shot"));
    expect(logIn(imported, "shot")).toEqual(logIn(placed, "shot"));
    // A photo with a time of its own, placed from the time set, stays where it is when its camera's clock is corrected.
    const camShot = dayPhoto("x1", { timeSource: "metadata", camera: "Cam" });
    const placedCam = timed(10, 20, camShot);
    expect(photoIn(placedCam, "x1").estimated).toBe("set-time");
    const corrected = correctClock(placedCam, "Cam", 120, 1);
    expect(photoIn(corrected, "x1")).toMatchObject({ logId: "shot", estimated: "set-time" });
    expect(logIn(corrected, "shot").placeId).toBe(hotel.id);
  });

  it("over any time set: places the log exactly when it falls between two neighbours at one place", () => {
    // The hotel's photos are at 10:00 and 10:40, the shop's at 11:00; a photo at the very time set counts as before it.
    const minutes = fc.integer({ min: 8 * 60, max: 13 * 60 });
    fc.assert(
      fc.property(minutes, (m) => {
        const after = timed(Math.floor(m / 60), m % 60);
        const between = m >= 600 && m < 640;
        expect(logIn(after, "shot").placeId).toBe(between ? hotel.id : undefined);
        expect(photoIn(after, "x1").estimated).toBe(between ? "set-time" : undefined);
        expect(logIn(after, "shot")).toMatchObject({ time: typed(Math.floor(m / 60), m % 60), timeSetByUser: true, title: "Ticket" });
        expect(after.logs).toHaveLength(day.logs.length);
      }),
    );
  });
});

// ---- Groups: spec/features/timeline.md, "When stops change": a stop leaves when the user gives it
// a time, in its edit form, "with a log that is not a stop of the group between it and the group's
// other stops"; "A stop corrected by a few minutes past the group's end, with nothing in the way,
// stays and the span follows it"; a log edited into the span joins, and a log split off a stop
// that lands between the stops joins. What groups are is in groups.test.ts.

describe("editing a stop of a group", () => {
  const group = (id: string, ...logIds: string[]): Group => ({ id: id as GroupId, tripId, name: `Group ${id}`, logIds: logIds as LogId[] });
  const grouped = (...groups: Group[]): TripContents => ({ ...trip, groups });
  const shown = (c: TripContents) => groupsWithStops(c.groups ?? [], c.logs).map((g) => [g.group.id, g.stops.map((s) => s.id)]);
  const timed = (logId: string, hour: number, minute: number, contents: TripContents) => edited(logId, { time: { kind: "user", time: typed(hour, minute) } }, contents);

  it("keeps the end of a two-stop group corrected past it with nothing between, the span following", () => {
    const contents = grouped(group("g", "morning", "lunch"));
    const later = timed("lunch", 12, 30, contents);
    expect(later.groups).toEqual(contents.groups);
    expect(shown(later)).toEqual([["g", ["morning", "lunch"]]]);
    const earlier = timed("morning", 8, 30, contents);
    expect(earlier.groups).toEqual(contents.groups);
    expect(shown(earlier)).toEqual([["g", ["morning", "lunch"]]]);
  });

  it("lets a stop given a time past another log leave the group, which keeps the rest", () => {
    const after = timed("burst", 18, 30, grouped(group("g", "morning", "lunch", "burst")));
    expect(after.groups?.map((g) => g.logIds)).toEqual([["morning", "lunch"]]);
    expect(shown(after)).toEqual([["g", ["morning", "lunch"]]]);
  });

  it("removes a two-stop group whose end leaves past another log", () => {
    const after = timed("lunch", 15, 10, grouped(group("g", "morning", "lunch")));
    expect(after.groups ?? []).toEqual([]);
  });

  it("keeps a stop given a time inside the span, among the other stops", () => {
    const after = timed("morning", 13, 0, grouped(group("g", "morning", "lunch", "burst")));
    expect(shown(after)).toEqual([["g", ["lunch", "morning", "burst"]]]);
    expect([...(after.groups?.[0]?.logIds ?? [])].sort()).toEqual(["burst", "lunch", "morning"]);
  });

  it("lets a log given a time inside the span join, recording nothing, and leave when its time moves out", () => {
    const contents = grouped(group("g", "morning", "lunch", "burst"));
    const inside = timed("copied", 10, 0, contents);
    expect(inside.groups).toEqual(contents.groups);
    expect(shown(inside)).toEqual([["g", ["morning", "copied", "lunch", "burst"]]]);
    const out = timed("copied", 17, 0, inside);
    expect(out.groups).toEqual(contents.groups);
    expect(shown(out)).toEqual([["g", ["morning", "lunch", "burst"]]]);
  });

  // "a log split off a stop ("Move to… A new log") that lands between the stops"; "A log split off
  // the last stop that lands after it is not a stop".
  it("lets a log split off a stop join when it lands between the stops, and not when it lands after the last", () => {
    const contents = grouped(group("g", "morning", "lunch"));
    const between = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "new" } }] }, contents);
    expect(shown(between)).toEqual([["g", ["morning", "new-log-1", "lunch"]]]);
    expect(between.groups).toEqual(contents.groups);
    const after = edited("lunch", { moves: [{ photoIds: pids("l2"), to: { kind: "new" } }] }, contents);
    expect(shown(after)).toEqual([["g", ["morning", "lunch"]]]);
  });
});

// spec/features/timeline.md, "A log's own cover": "A chosen cover stays chosen only while its photo
// is in the log. When the photo leaves (removed in the edit form, moved to another log, moved into
// a new log by "Move to…", or taken into another log by "Add photo"), the log goes back to the rule".
describe("editing a log with a chosen cover", () => {
  const covered = (id: string, cover: string, contents: TripContents = trip) => withLog(id, { cover: cover as PhotoId }, contents);

  it("keeps the chosen cover through an edit that leaves its photo in the log", () => {
    expect(logIn(edited("morning", { description: "Deer", title: "Breakfast" }, covered("morning", "m3")), "morning").cover).toBe("m3");
    expect(logIn(removed("morning", ["m1"], covered("morning", "m3")), "morning").cover).toBe("m3");
    expect(logIn(edited("morning", { moves: [{ photoIds: pids("m1"), to: { kind: "log", id: "lunch" as LogId } }] }, covered("morning", "m3")), "morning").cover).toBe("m3");
  });

  // "Editing a log", "Removing photos": "When a removed photo was the log's chosen cover, the log's
  // cover follows the rule again".
  it("goes back to the rule when the chosen cover is removed", () => {
    expect(logIn(removed("morning", ["m3"], covered("morning", "m3")), "morning").cover).toBeUndefined();
  });

  // "A log whose chosen cover Save moves out, to another log or to a new one, follows the rule
  // again, and the log the photo joins keeps its own cover".
  it("goes back to the rule when the chosen cover moves to another log, which keeps its own cover", () => {
    const contents = covered("lunch", "l2", covered("morning", "m3"));
    const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] }, contents);
    expect(logIn(after, "morning").cover).toBeUndefined();
    expect(logIn(after, "lunch").cover).toBe("l2");
  });

  it("gives the log the photo joins no cover of its own when it had none", () => {
    const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] }, covered("morning", "m3"));
    expect(logIn(after, "lunch").cover).toBeUndefined();
  });

  // "Moving photos": a new log "has no title of its own and no chosen cover, even when a moved photo
  // was the log's chosen cover".
  it("gives a new log split off no chosen cover, even when the chosen cover moved into it", () => {
    const after = edited("morning", { moves: [{ photoIds: pids("m2", "m3"), to: { kind: "new" } }] }, covered("morning", "m3"));
    expect(logIn(after, "morning").cover).toBeUndefined();
    expect(logIn(after, "new-log-1").cover).toBeUndefined();
  });

  it("keeps the chosen cover of a log split when the chosen cover stays", () => {
    const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "new" } }] }, covered("morning", "m1"));
    expect(logIn(after, "morning").cover).toBe("m1");
    expect(logIn(after, "new-log-1").cover).toBeUndefined();
  });

  // "Adding photos": Save moves it as "Move to…" does, "and when it was that log's chosen cover,
  // that log's cover follows the rule again".
  it("sends the log a photo is taken from by Add photo back to the rule when it was its chosen cover", () => {
    const contents = covered("lunch", "l1", covered("morning", "m3"));
    const after = added("lunch", [readingOf("m3", contents)], contents);
    expect(photoIn(after, "m3").logId).toBe("lunch");
    expect(logIn(after, "morning").cover).toBeUndefined();
    expect(logIn(after, "lunch").cover).toBe("l1");
  });

  it("keeps the chosen cover of the log a photo is taken from when it was another photo", () => {
    const contents = covered("morning", "m1");
    const after = added("lunch", [readingOf("m3", contents)], contents);
    expect(logIn(after, "morning").cover).toBe("m1");
  });

  // concepts.md, "Invariants": a log with "a cover of their choosing is theirs too". An edit that
  // never touches the cover leaves every other log's chosen cover as it was.
  it("leaves every other log's chosen cover as it was", () => {
    const contents = covered("lunch", "l2", covered("burst", "b2"));
    const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "new" } }], remove: pids("m1") }, contents);
    expect(logIn(after, "lunch").cover).toBe("l2");
    expect(logIn(after, "burst").cover).toBe("b2");
  });
});

// spec/features/timeline.md, "A group's own cover": "the photo removed in its log's edit form or
// moved to a log that is not a stop ... Moving the photo to another stop of the same group keeps it".
describe("editing a stop of a group with a chosen cover", () => {
  const coveredGroup = (cover: string): TripContents => ({ ...trip, groups: [{ id: "g" as GroupId, tripId, name: "Nara", logIds: ["morning", "lunch"] as LogId[], cover: cover as PhotoId }] });
  // As it is read: a group's cover naming a photo not in its stops is ignored (spec/trip-format.md,
  // "A cover is read from its photos").
  const groupCoverOf = (c: TripContents) => chosenCover(c, { group: "g" as GroupId });

  it("keeps the group's cover through an edit that leaves its photo in a stop", () => {
    expect(groupCoverOf(edited("morning", { description: "Deer" }, coveredGroup("m3")))).toBe("m3");
    expect(groupCoverOf(removed("morning", ["m1"], coveredGroup("m3")))).toBe("m3");
  });

  it("keeps the group's cover when its photo moves to another stop of the group", () => {
    const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "lunch" as LogId } }] }, coveredGroup("m3"));
    expect(groupCoverOf(after)).toBe("m3");
  });

  it("drops the group's cover when its photo is removed", () => {
    expect(groupCoverOf(removed("morning", ["m3"], coveredGroup("m3")))).toBeUndefined();
  });

  it("drops the group's cover when its photo moves to a log that is not a stop", () => {
    const after = edited("morning", { moves: [{ photoIds: pids("m3"), to: { kind: "log", id: "note" as LogId } }] }, coveredGroup("m3"));
    // The note, written by hand, keeps its time at 19:00, after the group's span.
    expect(groupCoverOf(after)).toBeUndefined();
  });

  it("drops the group's cover when Add photo takes its photo into a log that is not a stop", () => {
    const contents = coveredGroup("l1");
    const after = added("note", [readingOf("l1", contents)], contents);
    expect(photoIn(after, "l1").logId).toBe("note");
    expect(groupCoverOf(after)).toBeUndefined();
  });
});

// spec/features/timeline.md, "Editing a log", "Searching for the place to move to": "a result with
// the provider identifier of a place the trip has is that place, even one left with no logs, so the
// trip never holds one place twice; otherwise the nearest place that has a log within a few meters
// (25 m) is, unless both have provider identifiers and they differ" (map.md, "The same place is not
// added twice", without "Add as a new place").
describe("placeForCandidate", () => {
  /** `trip` with providers' identifiers on some of its places. */
  const withIds = (ids: Record<string, string>, contents: TripContents = trip): TripContents => ({
    ...contents,
    places: contents.places.map((p) => {
      const providerId = ids[p.id];
      return providerId ? { ...p, providerId } : p;
    }),
  });
  const result = (at: { lat: number; lng: number }, fields: Partial<PlaceCandidate> = {}): PlaceCandidate => ({ ...at, name: "Found", source: "search", ...fields });

  it("is the place with the result's provider identifier, however far from it the result is", () => {
    const contents = withIds({ hotel: "osm:N500" });
    // A few km from the hotel, beside the pier.
    expect(placeForCandidate(contents, result(northOf(pier, 5), { providerId: "osm:N500" }))?.id).toBe(hotel.id);
  });

  it("is the place with the result's provider identifier even when no log is at it", () => {
    const contents = withIds({ pier: "osm:W77" });
    expect(placeForCandidate(contents, result(northOf(hotel, 2000), { providerId: "osm:W77" }))?.id).toBe(pier.id);
  });

  it("is a place with a log within 25 m when the result has an identifier and the place none", () => {
    expect(placeForCandidate(trip, result(northOf(shop, 15), { providerId: "osm:N42" }))?.id).toBe(shop.id);
  });

  it("is a place with a log within 25 m for a point from a link or coordinates", () => {
    expect(placeForCandidate(trip, { ...northOf(hotel, 10), source: "manual" })?.id).toBe(hotel.id);
  });

  it("is none for a result within 25 m of a place no log is at, with no identifier in common", () => {
    expect(placeForCandidate(trip, result(northOf(pier, 5), { providerId: "osm:N42" }))).toBeUndefined();
    expect(placeForCandidate(trip, { ...northOf(pier, 5), source: "manual" })).toBeUndefined();
  });

  it("is none for a result within 25 m of a place with a log when both have identifiers and they differ", () => {
    const contents = withIds({ shop: "osm:N1" });
    expect(placeForCandidate(contents, result(northOf(shop, 10), { providerId: "osm:N2" }))).toBeUndefined();
  });

  it("is none for a result 25 m or more from every place with a log", () => {
    expect(placeForCandidate(trip, result(northOf(shop, 40), { providerId: "osm:N42" }))).toBeUndefined();
  });

  it("is the nearest of two places with a log within 25 m", () => {
    // A kiosk 20 m north of the shop, with a log of its own.
    const kiosk: Place = { id: "kiosk" as PlaceId, tripId, ...northOf(shop, 20), name: "Kiosk", source: "manual" };
    const contents: TripContents = { ...trip, places: [...trip.places, kiosk], logs: [...trip.logs, log("snack", at(13), { placeId: kiosk.id })] };
    expect(placeForCandidate(contents, result(northOf(shop, 14)))?.id).toBe(kiosk.id);
    expect(placeForCandidate(contents, result(northOf(shop, 6)))?.id).toBe(shop.id);
  });

  it("is a place of the trip, whatever the candidate", () => {
    // Points up to 60 m north of one of the places, so that some fall within 25 m and some do not.
    const candidate = fc.record({
      near: fc.constantFrom(hotel, shop, pier),
      meters: fc.double({ min: 0, max: 60, noNaN: true }),
      providerId: fc.option(fc.constantFrom("osm:N500", "osm:N1", "osm:N2"), { nil: undefined }),
      source: fc.constantFrom("search" as const, "manual" as const),
    }).map(({ near, meters, ...rest }): PlaceCandidate => ({ ...northOf(near, meters), ...rest }));
    const contents = withIds({ hotel: "osm:N500", shop: "osm:N1" });
    fc.assert(
      fc.property(candidate, (c) => {
        const found = placeForCandidate(contents, c);
        if (found) expect(contents.places).toContainEqual(found);
      }),
    );
  });
});

// spec/features/timeline.md, "Editing a log", "Searching for the place to move to": "Otherwise it
// is a new place, made on Save, named as the result or the shared link names it and editable with
// Rename before Save; a search result's place takes its provider identifier and the source
// `search`, one read from a link or coordinates the source `manual`. A result with no name ... makes
// an unnamed place".
describe("editLog with a suggestion chosen in 'Choose a place'", () => {
  const far = { lat: 34.75, lng: 135.9 };
  const searched: PlaceCandidate = { ...far, name: "Kasuga Taisha", providerId: "osm:W9001", source: "search" };
  const fromLink: PlaceCandidate = { ...far, name: "Nishiki Market", source: "manual" };
  const bare: PlaceCandidate = { ...far, source: "manual" };

  it("makes a search result a new place with its name, provider identifier and the source search", () => {
    const after = edited("morning", { place: { kind: "candidate", place: searched } });
    expect(logIn(after, "morning")).toMatchObject({ placeId: "new-place-1", placeSetByUser: true });
    expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, name: "Kasuga Taisha", providerId: "osm:W9001", source: "search" });
    expect(after.places).toHaveLength(trip.places.length + 1);
  });

  it("makes a point read from a link a new hand-placed place with the link's name", () => {
    const after = edited("morning", { place: { kind: "candidate", place: fromLink } });
    expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, name: "Nishiki Market", source: "manual" });
  });

  it("makes bare coordinates a new hand-placed place with no name", () => {
    const after = edited("morning", { place: { kind: "candidate", place: bare } });
    expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, source: "manual" });
  });

  it("gives a log with no place a place and clears 'no place'", () => {
    const after = edited("burst", { place: { kind: "candidate", place: searched } });
    expect(logIn(after, "burst")).toMatchObject({ placeId: "new-place-1", placeSetByUser: true });
    expect(logIn(after, "burst").todo ?? []).toEqual([]);
  });

  it("moves the log to the trip's place the result is, making no new place", () => {
    const known: TripContents = { ...trip, places: trip.places.map((p) => (p.id === shop.id ? { ...p, providerId: "osm:W9001" } : p)) };
    const after = edited("morning", { place: { kind: "candidate", place: searched } }, known);
    expect(logIn(after, "morning")).toMatchObject({ placeId: shop.id, placeSetByUser: true });
    expect(after.places).toEqual(known.places);
  });

  it("moves the log to a place no log is at when the result has its provider identifier", () => {
    const known: TripContents = { ...trip, places: trip.places.map((p) => (p.id === pier.id ? { ...p, providerId: "osm:W9001" } : p)) };
    const after = edited("morning", { place: { kind: "candidate", place: searched } }, known);
    expect(logIn(after, "morning").placeId).toBe(pier.id);
    expect(after.places).toEqual(known.places);
  });

  it("moves the log to a place with a log within 25 m of a point from a link", () => {
    const after = edited("burst", { place: { kind: "candidate", place: { ...northOf(shop, 10), name: "Shop entrance", source: "manual" } } });
    expect(logIn(after, "burst").placeId).toBe(shop.id);
    expect(after.places).toEqual(trip.places);
  });

  it("names the new place as renamed before Save, keeping its source and provider identifier", () => {
    const after = edited("morning", { place: { kind: "candidate", place: searched }, placeName: { name: "Kasuga shrine" } });
    expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, name: "Kasuga shrine", providerId: "osm:W9001", source: "search" });
  });

  it("makes no new place and changes nothing else when the same suggestion is saved twice", () => {
    const once = edited("morning", { place: { kind: "candidate", place: searched } });
    const twice = editLog(once, { logId: "morning" as LogId, time: { kind: "kept" }, place: { kind: "candidate", place: searched }, moves: [] }, ids(), NOW);
    expect(twice).toEqual(once);
  });
});

// spec/features/timeline.md, "Editing a log", "A new log at another place": photos moved on Save
// into a new log at the place chosen in "Choose a place", made as "A new log" is but at that place,
// which is the user's, with no "to do" mark for no place and no place to find. A suggestion or a
// picked point is that place or a new one by the rules of moving the log itself ("Searching for the
// place to move to"), the new place made on Save.
describe("editLog moving photos to a new log at another place", () => {
  const far = { lat: 34.75, lng: 135.9 };
  const searched: PlaceCandidate = { ...far, name: "Kasuga Taisha", providerId: "osm:W9001", source: "search" };
  const fromLink: PlaceCandidate = { ...far, name: "Nishiki Market", source: "manual" };
  const bare: PlaceCandidate = { ...far, source: "manual" };
  const moved = (photoIds: string[], place: PlaceChoice) => ({ photoIds: pids(...photoIds), to: { kind: "new" as const, place } });
  // burst, with its two photos and no place, as if written down with a place to find.
  const finding = withLog("burst", { todo: undefined, toFind: { name: "Tofu stall", area: "Saga" } });

  it.each<[string, PlaceChoice]>([
    ["a place the trip has", { kind: "existing", id: shop.id }],
    ["a point picked on the map", { kind: "point", ...far }],
    ["a search result", { kind: "candidate", place: searched }],
  ])("moves the photos into a new log at %s, the user's, timed by its earliest photo", (_, place) => {
    const after = edited("morning", { moves: [moved(["m3", "m2"], place)] });
    const made = logIn(after, "new-log-1");
    expect(made).toMatchObject({ tripId, time: at(9, 10), createdAt: NOW, placeSetByUser: true, photosSetByUser: true });
    expect(made.placeId).not.toBe(hotel.id);
    expect(made.timeSetByUser).toBeUndefined();
    expect(made.todo ?? []).toEqual([]);
    expect(made).not.toHaveProperty("toFind");
    expect(photosOf(after, "new-log-1")).toEqual(["m2", "m3"]);
    expect(photosOf(after, "morning")).toEqual(["m1"]);
    expect(logIn(after, "morning")).toMatchObject({ placeId: hotel.id, time: at(9), photosSetByUser: true });
  });

  it("puts the new log at the place the trip has that was chosen, making no place", () => {
    const after = edited("morning", { moves: [moved(["m3"], { kind: "existing", id: shop.id })] });
    expect(logIn(after, "new-log-1").placeId).toBe(shop.id);
    expect(after.places).toEqual(trip.places);
  });

  it("gives photos moved from a log on the list for no place a new log with no 'no place' mark", () => {
    const after = edited("burst", { moves: [moved(["b2"], { kind: "existing", id: hotel.id })] });
    const made = logIn(after, "new-log-1");
    expect(made).toMatchObject({ placeId: hotel.id, placeSetByUser: true, photosSetByUser: true });
    expect(made.todo ?? []).toEqual([]);
    expect(made.time.instant).toBe(at(15, 4).instant);
    expect(logIn(after, "burst").todo).toEqual(["no-place"]);
  });

  it.each<[string, PlaceChoice]>([
    ["a place the trip has", { kind: "existing", id: shop.id }],
    ["a point picked on the map", { kind: "point", ...far }],
    ["a search result", { kind: "candidate", place: searched }],
  ])("gives photos moved from a log with a place to find a new log at %s with none to find", (_, place) => {
    const after = edited("burst", { moves: [moved(["b2"], place)] }, finding);
    const made = logIn(after, "new-log-1");
    expect(made.placeId).toBeDefined();
    expect(made).not.toHaveProperty("toFind");
    expect(made.todo ?? []).toEqual([]);
    expect(logIn(after, "burst").toFind).toEqual({ name: "Tofu stall", area: "Saga" });
  });

  describe("a point picked on the map", () => {
    it("makes a new hand-placed unnamed place at the point, made on Save", () => {
      const after = edited("morning", { moves: [moved(["m3"], { kind: "point", ...far })] });
      expect(logIn(after, "new-log-1").placeId).toBe("new-place-1");
      expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, source: "manual" });
      expect(after.places).toHaveLength(trip.places.length + 1);
    });

    it("is the trip's place with a log within a few meters, making no place", () => {
      const after = edited("morning", { moves: [moved(["m3"], { kind: "point", ...northOf(shop, 10) })] });
      expect(logIn(after, "new-log-1").placeId).toBe(shop.id);
      expect(after.places).toEqual(trip.places);
    });
  });

  describe("a suggestion from the search field", () => {
    it("makes a search result a new place with its name, provider identifier and the source search", () => {
      const after = edited("morning", { moves: [moved(["m3"], { kind: "candidate", place: searched })] });
      expect(logIn(after, "new-log-1").placeId).toBe("new-place-1");
      expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, name: "Kasuga Taisha", providerId: "osm:W9001", source: "search" });
    });

    it("makes a point read from a link a new hand-placed place with the link's name", () => {
      const after = edited("morning", { moves: [moved(["m3"], { kind: "candidate", place: fromLink })] });
      expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, name: "Nishiki Market", source: "manual" });
    });

    it("makes bare coordinates a new hand-placed place with no name", () => {
      const after = edited("morning", { moves: [moved(["m3"], { kind: "candidate", place: bare })] });
      expect(placeIn(after, "new-place-1")).toEqual({ id: "new-place-1", tripId, ...far, source: "manual" });
    });

    it("is the trip's place with the result's provider identifier, even one no log is at", () => {
      const known: TripContents = { ...trip, places: trip.places.map((p) => (p.id === pier.id ? { ...p, providerId: "osm:W9001" } : p)) };
      const after = edited("morning", { moves: [moved(["m3"], { kind: "candidate", place: searched })] }, known);
      expect(logIn(after, "new-log-1").placeId).toBe(pier.id);
      expect(after.places).toEqual(known.places);
    });

    it("is the trip's place with a log within 25 m of a point from a link", () => {
      const after = edited("burst", { moves: [moved(["b2"], { kind: "candidate", place: { ...northOf(shop, 10), name: "Shop entrance", source: "manual" } })] });
      expect(logIn(after, "new-log-1").placeId).toBe(shop.id);
      expect(after.places).toEqual(trip.places);
    });

    it("is the place placeForCandidate says it is, or a new one when it says none", () => {
      const withIds: TripContents = { ...trip, places: trip.places.map((p) => (p.id === hotel.id ? { ...p, providerId: "osm:N500" } : p)) };
      const candidate = fc.record({
        near: fc.constantFrom(hotel, shop, pier),
        meters: fc.double({ min: 0, max: 60, noNaN: true }),
        name: fc.option(fc.constantFrom("Found", "Stall"), { nil: undefined }),
        providerId: fc.option(fc.constantFrom("osm:N500", "osm:N1"), { nil: undefined }),
        source: fc.constantFrom("search" as const, "manual" as const),
      }).map(({ near, meters, ...rest }): PlaceCandidate => ({ ...northOf(near, meters), ...rest }));
      fc.assert(
        fc.property(candidate, (c) => {
          const after = edited("morning", { moves: [moved(["m3"], { kind: "candidate", place: c })] }, withIds);
          const expected = placeForCandidate(withIds, c);
          expect(logIn(after, "new-log-1").placeId).toBe(expected?.id ?? "new-place-1");
          expect(after.places).toHaveLength(withIds.places.length + (expected ? 0 : 1));
        }),
      );
    });

    it("makes one place when two moves in one edit go to the same search result", () => {
      const after = edited("morning", {
        moves: [moved(["m2"], { kind: "candidate", place: searched }), moved(["m3"], { kind: "candidate", place: searched })],
      });
      expect(after.places).toHaveLength(trip.places.length + 1);
      expect(photoIn(after, "m2").logId).not.toBe(photoIn(after, "m3").logId);
      const placeOfPhoto = (id: string) => logIn(after, photoIn(after, id).logId).placeId;
      expect(placeOfPhoto("m2")).toBe("new-place-1");
      expect(placeOfPhoto("m3")).toBe("new-place-1");
    });

    it("makes one place when the log and photos moved from it go to the same search result", () => {
      const after = edited("morning", { place: { kind: "candidate", place: searched }, moves: [moved(["m3"], { kind: "candidate", place: searched })] });
      expect(after.places).toHaveLength(trip.places.length + 1);
      expect(logIn(after, "morning").placeId).toBe(logIn(after, "new-log-1").placeId);
    });
  });

  // concepts.md, "Invariants": the trip never holds one place twice; timeline.md, "A new log at
  // another place": the new log is at the chosen place, the user's, with no 'no place' mark.
  it("makes the new log at a place of the trip, the user's and unmarked, whatever the log and the choice", () => {
    const choice = fc.oneof(
      fc.constantFrom(hotel, shop, pier).map((p): PlaceChoice => ({ kind: "existing", id: p.id })),
      fc.record({ near: fc.constantFrom(hotel, shop, pier), meters: fc.double({ min: 0, max: 60, noNaN: true }) }).map(({ near, meters }): PlaceChoice => ({ kind: "point", ...northOf(near, meters) })),
      fc.constantFrom(searched, fromLink, bare).map((place): PlaceChoice => ({ kind: "candidate", place })),
    );
    const source = fc.constantFrom<[string, string]>(["morning", "m3"], ["lunch", "l2"], ["burst", "b2"]);
    fc.assert(
      fc.property(source, choice, ([logId, photoId], place) => {
        const after = edited(logId, { moves: [moved([photoId], place)] });
        const made = logIn(after, "new-log-1");
        expect(after.places.map((p) => p.id)).toContain(made.placeId);
        expect(made).toMatchObject({ placeSetByUser: true, photosSetByUser: true, time: photoIn(trip, photoId).time });
        expect(made.todo ?? []).not.toContain("no-place");
        expect(new Set(after.places.map((p) => p.id)).size).toBe(after.places.length);
      }),
    );
  });
});
