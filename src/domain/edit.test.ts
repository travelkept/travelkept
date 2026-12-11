import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  confirmEstimates,
  confirmTime,
  editLog,
  importPhotos,
  instantFromWallClock,
  logsAtPlace,
  placeChoices,
  placeLog,
  regroupUnplaced,
  renamePlace,
  type Log,
  type LogEdit,
  type LogId,
  type Photo,
  type PhotoId,
  type PhotoReading,
  type Place,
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
  ])("leaves a row the user %s as it is", (_, fields) => {
    const u3 = hashLog(unplaced, "u3") ?? "";
    const dealt = withLog(u3, fields, unplaced);
    const after = regroupUnplaced(dealt, 30, NOW + 1);
    expect(logIn(after, u3)).toEqual(logIn(dealt, u3));
    expect(rows(after)).toEqual(["u1,u2", "u3", "u4"]);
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
