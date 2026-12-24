import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cameraName, cameraTodos, cameras, correctClock, placeChange, referenceCamera, suggestCorrection } from "./camera-clock";
import type { TripContents } from "./import";
import { groupsWithStops } from "./index";
import type { Group, GroupId, Log, LogId, Photo, PhotoId, Place, PlaceId, TripId } from "./model";
import type { PhotoCoords } from "./photo-coords";
import type { LocalTime, Zone, ZoneSource } from "./time";

// The rules of spec/features/photo-import.md, "Reading metadata" (the camera as one text) and
// "Correcting a camera's clock" (the reference clock, which photos count, when a clock looks
// wrong, the to-do list's rows, "Camera clocks…", what a correction does); spec/concepts.md,
// "Invariants" (logs the user dealt with keep their photos). What a user sees of them is in
// tests/e2e/both-camera-clock.spec.ts.

const tripId = "trip-1" as TripId;
const plus8: Zone = { kind: "offset", minutes: 480 };
const taipei: Zone = { kind: "iana", name: "Asia/Taipei" };
const MINUTE = 60_000;
/** 10:00 on Saturday 3 October 2026 at +08:00. */
const BASE = Date.UTC(2026, 9, 3, 2, 0);
const NOW = 5_000;

const PHONE = "Google Pixel 8";
const SONY = "SONY ILCE-6000";
const CANON = "Canon EOS R5";

// Spot C, and spot D about 1.7 km east of it.
const C: Place = { id: "c" as PlaceId, tripId, lat: 25 + 1 / 60, lng: 121.5, name: "Longshan Temple", source: "search" };
const D: Place = { id: "d" as PlaceId, tripId, lat: 25 + 1 / 60, lng: 121 + 31 / 60, name: "Botanical Garden", source: "search" };
const atC: PhotoCoords = { kind: "present", lat: C.lat, lng: C.lng };
const atD: PhotoCoords = { kind: "present", lat: D.lat, lng: D.lng };
/** About `meters` north of spot C. */
const northOfC = (meters: number): PhotoCoords => ({ kind: "present", lat: C.lat + meters / 111_195, lng: C.lng });
const absent: PhotoCoords = { kind: "absent" };

/** Minutes after 10:00 for "10:11"; "09:45" is -15. */
const hm = (s: string) => {
  const [h = 0, m = 0] = s.split(":").map(Number);
  return (h - 10) * 60 + m;
};
const timeAt = (minutes: number, zone: Zone = plus8, zoneSource: ZoneSource = "metadata"): LocalTime => ({ instant: BASE + minutes * MINUTE, zone, zoneSource });

interface Shot {
  id: string;
  /** Minutes after 10:00. */
  at: number;
  log: string;
  camera?: string;
  coords?: PhotoCoords;
  estimated?: boolean;
  /** Its time came from the file. */
  file?: boolean;
  /** A camera's clock records no offset: its zone is the trip's. */
  tripZone?: boolean;
}
type LogSpec = Partial<Omit<Log, "id" | "placeId">> & { id: string; place?: Place };

/** A trip of these logs and photos; a log's time is its earliest photo's unless given. */
function tripOf(logs: LogSpec[], shots: Shot[], cameraClocks?: { camera: string; offsetMinutes: number }[]): TripContents {
  const photos: Photo[] = shots.map((s) => ({
    id: s.id as PhotoId,
    tripId,
    logId: s.log as LogId,
    contentHash: s.id.padEnd(64, "0"),
    time: s.tripZone ? timeAt(s.at, taipei, "trip") : timeAt(s.at),
    timeSource: s.file ? "file" : "metadata",
    coords: s.coords ?? absent,
    ...(s.camera !== undefined && { camera: s.camera }),
    ...(s.estimated && { estimated: "neighbours" as const }),
  }));
  return {
    trip: { id: tripId, name: "Taipei", homeZone: taipei, ...(cameraClocks && { cameraClocks }) },
    places: [C, D],
    logs: logs.map(({ id, place, ...fields }) => {
      const own = photos.filter((p) => p.logId === id).sort((a, b) => a.time.instant - b.time.instant);
      const time = fields.time ?? own[0]?.time;
      if (!time) throw new Error(`log ${id} needs a time`);
      return { id: id as LogId, tripId, createdAt: 0, ...(place && { placeId: place.id }), ...fields, time };
    }),
    photos,
  };
}

// ---- A day like the e2e fixtures': the phone at C 09:45 - 10:45 and at D 11:00 - 11:35, a SONY
// with no coordinates an hour behind, its five photos (really at D 11:11 - 11:23) estimated at C.

const phoneAtC = ["09:45", "10:05", "10:29", "10:45"].map((t, i): Shot => ({ id: `pc${String(i)}`, at: hm(t), log: "c", camera: PHONE, coords: atC }));
const phoneAtD = ["11:00", "11:14", "11:20", "11:35"].map((t, i): Shot => ({ id: `pd${String(i)}`, at: hm(t), log: "d", camera: PHONE, coords: atD }));
const sonyTimes = ["10:11", "10:14", "10:17", "10:20", "10:23"];
const sonyShots = (fields: Partial<Shot> = {}): Shot[] => sonyTimes.map((t, i) => ({ id: `s${String(i)}`, at: hm(t), log: "c", camera: SONY, estimated: true, tripZone: true, ...fields }));
const sonyIds = sonyTimes.map((_, i) => `s${String(i)}`);

function clockDay({ logs = [], shots = [], sony = sonyShots(), cameraClocks }: { logs?: LogSpec[]; shots?: Shot[]; sony?: Shot[]; cameraClocks?: { camera: string; offsetMinutes: number }[] } = {}): TripContents {
  return tripOf([{ id: "c", place: C }, { id: "d", place: D }, ...logs], [...phoneAtC, ...phoneAtD, ...sony, ...shots], cameraClocks);
}

const photo = (c: TripContents, id: string): Photo => {
  const p = c.photos.find((x) => x.id === id);
  if (!p) throw new Error(`no photo ${id}`);
  return p;
};
const logOfPhoto = (c: TripContents, id: string): Log => {
  const l = c.logs.find((x) => x.id === photo(c, id).logId);
  if (!l) throw new Error(`photo ${id} is in a log that is not in the trip`);
  return l;
};
const logById = (c: TripContents, id: string) => c.logs.find((l) => l.id === id);
const photosIn = (c: TripContents, logId: string) => c.photos.filter((p) => p.logId === logId).map((p) => p.id).sort();

// ---- A camera and a reference, by minutes after 10:00, for the rules of "When a clock looks wrong".

/** Reference photos (the phone, with coordinates, at C) at `reference`, and the SONY's, with no coordinates, at `camera`. */
function lineUp(camera: number[], reference: number[], fields: Partial<Shot> = {}): TripContents {
  return tripOf(
    [...(reference.length > 0 ? [{ id: "ref", place: C }] : []), { id: "cam", todo: ["no-place"] }],
    [
      ...reference.map((m, i): Shot => ({ id: `r${String(i)}`, at: m, log: "ref", camera: PHONE, coords: atC })),
      ...camera.map((m, i): Shot => ({ id: `k${String(i)}`, at: m, log: "cam", camera: SONY, tripZone: true, ...fields })),
    ],
  );
}
const plus = (minutes: number[], by: number) => minutes.map((m) => m + by);
// Irregular, so no small shift lines up more than a few of them with themselves.
const pattern = [0, 7, 19, 31, 50];
const wide = [0, 23, 47, 71, 97];

describe("cameraName", () => {
  it.each<[string | undefined, string | undefined, string | undefined]>([
    ["SONY", "ILCE-6000", "SONY ILCE-6000"],
    // The model alone when it already begins with the make, ignoring case.
    ["Canon", "Canon EOS R5", "Canon EOS R5"],
    ["CANON", "Canon EOS R5", "Canon EOS R5"],
    ["Google", "Pixel 8", "Google Pixel 8"],
    ["NIKON CORPORATION", "NIKON D750", "NIKON CORPORATION NIKON D750"],
    // Spaces trimmed, runs of spaces made one.
    ["  Google ", " Pixel   8  ", "Google Pixel 8"],
    ["Canon ", "Canon  EOS   R5", "Canon EOS R5"],
    // One of the two alone.
    [undefined, "iPhone 15", "iPhone 15"],
    ["Apple", undefined, "Apple"],
    ["", "Pixel 8", "Pixel 8"],
    // Neither: no camera.
    [undefined, undefined, undefined],
    ["", "", undefined],
    ["  ", " ", undefined],
  ])("names make %j and model %j as %j", (make, model, name) => {
    expect(cameraName(make, model)).toBe(name);
  });

  it("is always trimmed text with single spaces, or nothing", () => {
    const text = fc.option(fc.string({ unit: fc.constantFrom("a", "B", "7", " ", "-") }), { nil: undefined });
    fc.assert(
      fc.property(text, text, (make, model) => {
        const name = cameraName(make, model);
        if (name === undefined) {
          expect(`${make ?? ""}${model ?? ""}`.trim()).toBe("");
          return;
        }
        expect(name).toBe(name.trim());
        expect(name).not.toMatch(/ {2}/);
        expect(name.length).toBeGreaterThan(0);
      }),
    );
  });
});

describe("referenceCamera", () => {
  it("is the camera with the most photos placed from their own coordinates", () => {
    expect(referenceCamera(clockDay())).toBe(PHONE);
  });

  it("counts only photos with coordinates of their own and a time from the photo", () => {
    // The SONY has more photos, but none with coordinates; the Canon's coordinates come with file times.
    const c = tripOf(
      [{ id: "a", place: C }],
      [
        { id: "p1", at: 0, log: "a", camera: PHONE, coords: atC },
        { id: "p2", at: 10, log: "a", camera: PHONE, coords: atC },
        ...[1, 2, 3, 4, 5].map((m): Shot => ({ id: `s${String(m)}`, at: m, log: "a", camera: SONY, estimated: true })),
        ...[1, 2, 3].map((m): Shot => ({ id: `k${String(m)}`, at: m, log: "a", camera: CANON, coords: atC, file: true })),
      ],
    );
    expect(referenceCamera(c)).toBe(PHONE);
  });

  it("goes to the name first in alphabetical order on a tie", () => {
    const c = tripOf(
      [{ id: "a", place: C }],
      [
        { id: "g1", at: 0, log: "a", camera: PHONE, coords: atC },
        { id: "g2", at: 10, log: "a", camera: PHONE, coords: atC },
        { id: "i1", at: 20, log: "a", camera: "Apple iPhone 15", coords: atC },
        { id: "i2", at: 30, log: "a", camera: "Apple iPhone 15", coords: atC },
      ],
    );
    expect(referenceCamera(c)).toBe("Apple iPhone 15");
  });

  it("is none in a trip with no photo placed from its own coordinates", () => {
    expect(referenceCamera(lineUp(pattern, []))).toBeUndefined();
    // Photos with coordinates but no camera are no clock to compare with.
    const noCamera = tripOf([{ id: "a", place: C }], [{ id: "x", at: 0, log: "a", coords: atC }]);
    expect(referenceCamera(noCamera)).toBeUndefined();
  });
});

describe("suggestCorrection", () => {
  it("suggests the shift that lines the camera's photos up with the phone's: an hour behind is +60", () => {
    expect(suggestCorrection(clockDay(), SONY)).toBe(60);
    expect(suggestCorrection(lineUp(pattern, plus(pattern, 60)), SONY)).toBe(60);
  });

  it("suggests a negative correction for a camera that is ahead", () => {
    expect(suggestCorrection(lineUp(pattern, plus(pattern, -45)), SONY)).toBe(-45);
  });

  it("needs at least 3 photos lined up", () => {
    expect(suggestCorrection(lineUp([0, 30], [60, 90]), SONY)).toBeUndefined();
    expect(suggestCorrection(lineUp([0, 7, 19], [60, 67, 79]), SONY)).toBe(60);
  });

  it("needs at least a fifth of the camera's photos with a time from the photo lined up", () => {
    // Three line up; the rest, a day later, line up with nothing at that shift.
    const later = (n: number) => Array.from({ length: n }, (_, k) => 1800 + 20 * k);
    expect(suggestCorrection(lineUp([0, 7, 19, ...later(12)], [60, 67, 79]), SONY)).toBe(60);
    expect(suggestCorrection(lineUp([0, 7, 19, ...later(13)], [60, 67, 79]), SONY)).toBeUndefined();
  });

  it("does not count the camera's photos whose time came from the file", () => {
    const c = lineUp([0, 7, 19], [60, 67, 79]);
    const fromFile = Array.from({ length: 20 }, (_, k): Photo => ({ ...photo(c, "k0"), id: `f${String(k)}` as PhotoId, contentHash: `f${String(k)}`.padEnd(64, "0"), timeSource: "file", time: timeAt(5000 + k) }));
    expect(suggestCorrection({ ...c, photos: [...c.photos, ...fromFile] }, SONY)).toBe(60);
  });

  it("needs more than twice as many lined up as with no shift", () => {
    // Two of the camera's photos already line up with phone photos taken at their recorded times.
    expect(suggestCorrection(lineUp(wide.slice(0, 4), [...plus(wide.slice(0, 4), 60), 0, 23]), SONY)).toBeUndefined();
    expect(suggestCorrection(lineUp(wide, [...plus(wide, 60), 0, 23]), SONY)).toBe(60);
  });

  it("needs the shift to be 10 minutes or more", () => {
    expect(suggestCorrection(lineUp(wide, plus(wide, 8)), SONY)).toBeUndefined();
    expect(suggestCorrection(lineUp(wide, plus(wide, 9)), SONY)).toBeUndefined();
    expect(suggestCorrection(lineUp(wide, plus(wide, -9)), SONY)).toBeUndefined();
    expect(suggestCorrection(lineUp(wide, plus(wide, 10)), SONY)).toBe(10);
    expect(suggestCorrection(lineUp(wide, plus(wide, -10)), SONY)).toBe(-10);
  });

  it("suggests nothing when the photos line up as well in two ways more than 30 minutes apart", () => {
    expect(suggestCorrection(lineUp(pattern, [...plus(pattern, 60), ...plus(pattern, -60)]), SONY)).toBeUndefined();
  });

  it("takes the middle of tying shifts, the earlier of the two middle ones for an even number", () => {
    // Phone photos at +60 and +63 of each camera photo: the shifts from about 55 to 68 all tie.
    expect(suggestCorrection(lineUp(pattern, [...plus(pattern, 60), ...plus(pattern, 63)]), SONY)).toBe(61);
  });

  it("tries shifts up to 48 hours either way", () => {
    expect(suggestCorrection(lineUp(pattern, plus(pattern, 47 * 60)), SONY)).toBe(47 * 60);
    expect(suggestCorrection(lineUp(pattern, plus(pattern, -47 * 60)), SONY)).toBe(-47 * 60);
    expect(suggestCorrection(lineUp(pattern, plus(pattern, 49 * 60)), SONY)).toBeUndefined();
  });

  it("lines up a camera photo with coordinates only with phone photos within 100 m of it", () => {
    // One more phone photo, far from any shift, so the phone stays the reference.
    const far = lineUp(pattern, [...plus(pattern, 60), 9000], { coords: northOfC(1000) });
    expect(suggestCorrection(far, SONY)).toBeUndefined();
    const near = lineUp(pattern, [...plus(pattern, 60), 9000], { coords: northOfC(50) });
    expect(suggestCorrection(near, SONY)).toBe(60);
  });

  it("compares only with the reference's photos placed from their own coordinates", () => {
    // The phone's photos at the shifted times have no coordinates; its one with coordinates is far away in time.
    const c = tripOf(
      [{ id: "ref", place: C }, { id: "cam", todo: ["no-place"] }],
      [
        { id: "anchor", at: 9000, log: "ref", camera: PHONE, coords: atC },
        ...plus(pattern, 60).map((m, i): Shot => ({ id: `r${String(i)}`, at: m, log: "ref", camera: PHONE, estimated: true })),
        ...pattern.map((m, i): Shot => ({ id: `k${String(i)}`, at: m, log: "cam", camera: SONY })),
      ],
    );
    expect(suggestCorrection(c, SONY)).toBeUndefined();
  });

  it("suggests nothing without a reference clock, and nothing for the reference itself", () => {
    expect(suggestCorrection(lineUp(pattern, []), SONY)).toBeUndefined();
    expect(suggestCorrection(clockDay(), PHONE)).toBeUndefined();
  });

  it("suggests the camera's correction plus the shift still needed", () => {
    // Corrected by +30 already, its photos are still half an hour behind.
    const c = clockDay({ sony: sonyShots().map((s) => ({ ...s, at: s.at + 30 })), cameraClocks: [{ camera: SONY, offsetMinutes: 30 }] });
    expect(suggestCorrection(c, SONY)).toBe(60);
  });

  it("suggests nothing for a camera none of whose photos is in the trip", () => {
    expect(suggestCorrection(clockDay(), CANON)).toBeUndefined();
  });
});

describe("cameras, as 'Camera clocks…' lists them", () => {
  it("lists the reference first, then the others in the order of their first photos, each with its photo count", () => {
    const c = clockDay({ logs: [{ id: "k", place: C }], shots: [{ id: "canon", at: hm("09:00"), log: "k", camera: CANON, estimated: true }] });
    expect(cameras(c).map(({ camera, photoCount, reference }) => ({ camera, photoCount, reference }))).toEqual([
      { camera: PHONE, photoCount: 8, reference: true },
      { camera: CANON, photoCount: 1, reference: false },
      { camera: SONY, photoCount: 5, reference: false },
    ]);
  });

  it("counts every photo naming the camera, those with a time from the file too, and leaves out photos with no camera", () => {
    const c = clockDay({
      logs: [{ id: "f", todo: ["time-from-file", "no-place"] }],
      shots: [
        { id: "sf", at: hm("18:00"), log: "f", camera: SONY, file: true },
        { id: "none", at: hm("18:30"), log: "f" },
      ],
    });
    expect(cameras(c).find((x) => x.camera === SONY)?.photoCount).toBe(6);
    expect(cameras(c)).toHaveLength(2);
  });

  it("gives each camera's correction, none for a camera never corrected, 0 for a clock said to be right", () => {
    const c = clockDay({
      logs: [{ id: "k", place: C }],
      shots: [{ id: "canon", at: hm("09:00"), log: "k", camera: CANON, estimated: true }],
      cameraClocks: [{ camera: CANON, offsetMinutes: 0 }, { camera: PHONE, offsetMinutes: -5 }],
    });
    const byName = new Map(cameras(c).map((x) => [x.camera, x]));
    expect(byName.get(SONY)?.correction).toBeUndefined();
    expect(byName.get(CANON)?.correction).toBe(0);
    // The reference shows its correction too.
    expect(byName.get(PHONE)).toMatchObject({ reference: true, correction: -5 });
  });

  it("is empty when no photo names a camera", () => {
    expect(cameras(tripOf([{ id: "a", place: C }], [{ id: "x", at: 0, log: "a", coords: atC }]))).toEqual([]);
  });
});

describe("cameraTodos, the to-do list's 'Camera clock may be wrong' rows", () => {
  it("has a row for a camera with a suggestion, saying how far off it is and which photos would change place", () => {
    expect(cameraTodos(clockDay())).toEqual([{ camera: SONY, shiftMinutes: 60, change: { moved: 5, from: C.id, to: D.id } }]);
  });

  it("has no row for a camera whose correction is recorded, a correction of none included", () => {
    expect(cameraTodos(clockDay({ cameraClocks: [{ camera: SONY, offsetMinutes: 0 }] }))).toEqual([]);
    const corrected = clockDay({ sony: sonyShots().map((s) => ({ ...s, at: s.at + 30 })), cameraClocks: [{ camera: SONY, offsetMinutes: 30 }] });
    expect(cameraTodos(corrected)).toEqual([]);
  });

  it("has no row for the reference, nor for a camera with no suggestion", () => {
    expect(cameraTodos(lineUp([0, 30], [60, 90]))).toEqual([]);
    expect(cameraTodos(lineUp(pattern, []))).toEqual([]);
  });

  it("runs in the order of the cameras' first photos", () => {
    // A Canon, also an hour behind, whose first photo is before the SONY's.
    const canon = ["10:10", "10:13", "10:16", "10:19", "10:23"].map((t, i): Shot => ({ id: `k${String(i)}`, at: hm(t), log: "c", camera: CANON, estimated: true }));
    const rows = cameraTodos(clockDay({ shots: canon }));
    expect(rows.map((r) => r.camera)).toEqual([CANON, SONY]);
  });

  it("says when photos with no place now would be placed", () => {
    const c = clockDay({ logs: [{ id: "u", todo: ["no-place"] }], sony: sonyShots({ log: "u", estimated: false }) });
    expect(cameraTodos(c)).toEqual([{ camera: SONY, shiftMinutes: 60, change: { moved: 5, from: null, to: D.id } }]);
  });

  it("says no photo changes place for a camera whose photos have coordinates of their own", () => {
    // The SONY's photos were taken at D with coordinates; they stay at their places whatever the clock.
    const c = clockDay({ logs: [{ id: "own", place: D }], sony: sonyShots({ log: "own", coords: atD, estimated: false }) });
    const [row] = cameraTodos(c);
    expect(row?.camera).toBe(SONY);
    expect(row?.shiftMinutes).toBe(60);
    expect(row?.change.moved).toBe(0);
  });
});

describe("placeChange", () => {
  it("counts the camera's photos that change place, with the one place they leave and the one they go to", () => {
    const before = clockDay();
    expect(placeChange(before, correctClock(before, SONY, 60, NOW), SONY)).toEqual({ moved: 5, from: C.id, to: D.id });
  });

  it("gives no place pair when the photos come from more than one", () => {
    // Two at C by estimate, three with no place: all five go to D.
    const sony = sonyShots().map((s, i) => (i < 2 ? s : { ...s, log: "u", estimated: false }));
    const before = clockDay({ logs: [{ id: "u", todo: ["no-place"] }], sony });
    const change = placeChange(before, correctClock(before, SONY, 60, NOW), SONY);
    expect(change.moved).toBe(5);
    expect(change.from).toBeUndefined();
    expect(change.to).toBeUndefined();
  });

  it("gives null for no place after", () => {
    const before = clockDay();
    // Eleven hours ahead: before the phone's first photo, with nothing to place them by.
    expect(placeChange(before, correctClock(before, SONY, -660, NOW), SONY)).toEqual({ moved: 5, from: C.id, to: null });
  });

  it("is nothing moved for the same trip", () => {
    expect(placeChange(clockDay(), clockDay(), SONY).moved).toBe(0);
  });
});

describe("correctClock", () => {
  it("records the correction and moves the camera's photos by it, keeping their zone", () => {
    const after = correctClock(clockDay(), SONY, 60, NOW);
    expect(after.trip.cameraClocks).toEqual([{ camera: SONY, offsetMinutes: 60 }]);
    for (const [i, id] of sonyIds.entries()) {
      expect(photo(after, id).time).toEqual({ instant: BASE + (hm(sonyTimes[i] ?? "") + 60) * MINUTE, zone: taipei, zoneSource: "trip" });
    }
  });

  it("places the camera's estimated photos again at their new times, from their new neighbours", () => {
    const after = correctClock(clockDay(), SONY, 60, NOW);
    for (const id of sonyIds) {
      expect(logOfPhoto(after, id).id).toBe("d");
      expect(photo(after, id).estimated).toBe("neighbours");
    }
    expect(photosIn(after, "c")).toEqual(["pc0", "pc1", "pc2", "pc3"]);
    // Each log's time follows its earliest photo.
    expect(logById(after, "c")?.time.instant).toBe(BASE + hm("09:45") * MINUTE);
    expect(logById(after, "d")?.time.instant).toBe(BASE + hm("11:00") * MINUTE);
  });

  it("places the camera's photos with no place, and removes the log an import made that is left empty", () => {
    const before = clockDay({ logs: [{ id: "u", todo: ["no-place"] }], sony: sonyShots({ log: "u", estimated: false }) });
    const after = correctClock(before, SONY, 60, NOW);
    for (const id of sonyIds) {
      expect(logOfPhoto(after, id).id).toBe("d");
      expect(photo(after, id).estimated).toBe("neighbours");
    }
    expect(logById(after, "u")).toBeUndefined();
  });

  it("removes a log that held only the camera's estimated photos once they move", () => {
    const before = clockDay({ logs: [{ id: "e", place: C }], sony: sonyShots({ log: "e" }) });
    const after = correctClock(before, SONY, 60, NOW);
    expect(logById(after, "e")).toBeUndefined();
    for (const id of sonyIds) expect(logOfPhoto(after, id).id).toBe("d");
  });

  it("leaves photos with nothing to place them by with no place, chained into a row", () => {
    // Eleven hours ahead: the day before, with no phone photo around them.
    const after = correctClock(clockDay(), SONY, -660, NOW);
    const logs = new Set(sonyIds.map((id) => photo(after, id).logId));
    expect(logs.size).toBe(1);
    const row = logOfPhoto(after, "s0");
    expect(row.placeId).toBeUndefined();
    expect(row.todo).toContain("no-place");
    for (const id of sonyIds) expect(photo(after, id).estimated).toBeUndefined();
    expect(photosIn(after, "c")).toEqual(["pc0", "pc1", "pc2", "pc3"]);
  });

  it("moves only the camera's photos with a time from the photo: not other cameras', not those with no camera, not file times", () => {
    const before = clockDay({
      logs: [{ id: "f", todo: ["time-from-file", "no-place"] }],
      shots: [
        { id: "canon", at: hm("10:15"), log: "c", camera: CANON, estimated: true },
        { id: "nocam", at: hm("10:16"), log: "c", estimated: true },
        { id: "sfile", at: hm("10:18"), log: "f", camera: SONY, file: true },
      ],
    });
    const after = correctClock(before, SONY, 60, NOW);
    for (const id of ["canon", "nocam", "sfile", "pc0", "pd3"]) {
      expect(photo(after, id).time, id).toEqual(photo(before, id).time);
      expect(photo(after, id).logId, id).toBe(photo(before, id).logId);
    }
    expect(photo(after, "canon").estimated).toBe("neighbours");
  });

  it("keeps a camera photo with coordinates of its own in its log, moving its time", () => {
    const before = clockDay({ logs: [{ id: "own", place: D }], shots: [{ id: "sown", at: hm("10:12"), log: "own", camera: SONY, coords: atD, tripZone: true }] });
    const after = correctClock(before, SONY, 60, NOW);
    expect(photo(after, "sown").logId).toBe("own");
    expect(photo(after, "sown").time.instant).toBe(BASE + hm("11:12") * MINUTE);
    expect(logById(after, "own")?.time.instant).toBe(BASE + hm("11:12") * MINUTE);
  });

  it.each<[string, Partial<Log>]>([
    ["placed or confirmed", { placeSetByUser: true }],
    ["moved photos in or out of", { photosSetByUser: true }],
    ["wrote a description on", { description: "Tea at the temple" }],
    // photo-import.md, "Later imports fill in, never undo": "written a description or a title on".
    ["wrote a title on", { title: "Tea ceremony" }],
  ])("takes no photo from a log the user %s, though their times move", (_, dealt) => {
    const before = clockDay({ logs: [{ id: "k", place: C, ...dealt }], sony: sonyShots({ log: "k" }) });
    const after = correctClock(before, SONY, 60, NOW);
    expect(photosIn(after, "k")).toEqual([...sonyIds].sort());
    expect(photo(after, "s0").time.instant).toBe(BASE + hm("11:11") * MINUTE);
    // Its time follows its earliest photo.
    expect(logById(after, "k")?.time.instant).toBe(BASE + hm("11:11") * MINUTE);
  });

  it("keeps a log time the user set", () => {
    const set = timeAt(hm("10:00"), plus8, "user");
    const before = clockDay({ logs: [{ id: "k", place: C, photosSetByUser: true, timeSetByUser: true, time: set }], sony: sonyShots({ log: "k" }) });
    expect(logById(correctClock(before, SONY, 60, NOW), "k")?.time).toEqual(set);
  });

  it("moves the photos by the difference from the correction they already have", () => {
    const once = correctClock(clockDay(), SONY, 60, NOW);
    const twice = correctClock(once, SONY, 90, NOW);
    expect(twice.trip.cameraClocks).toEqual([{ camera: SONY, offsetMinutes: 90 }]);
    expect(photo(twice, "s0").time.instant).toBe(BASE + hm("11:41") * MINUTE);
  });

  it("records a correction of none for a clock said to be right, changing no photo", () => {
    const before = clockDay();
    const after = correctClock(before, SONY, 0, NOW);
    expect(after.trip.cameraClocks).toEqual([{ camera: SONY, offsetMinutes: 0 }]);
    expect(after.photos).toEqual(before.photos);
    expect(after.logs).toEqual(before.logs);
  });

  it("keeps the other cameras' corrections", () => {
    const after = correctClock(clockDay({ cameraClocks: [{ camera: CANON, offsetMinutes: -30 }] }), SONY, 60, NOW);
    expect(after.trip.cameraClocks).toEqual(expect.arrayContaining([{ camera: CANON, offsetMinutes: -30 }, { camera: SONY, offsetMinutes: 60 }]));
    expect(after.trip.cameraClocks).toHaveLength(2);
  });

  it("can correct the reference's clock", () => {
    const after = correctClock(clockDay(), PHONE, 5, NOW);
    expect(after.trip.cameraClocks).toEqual([{ camera: PHONE, offsetMinutes: 5 }]);
    expect(photo(after, "pc0").time.instant).toBe(BASE + hm("09:50") * MINUTE);
    // Photos placed from their own coordinates stay in their logs.
    expect(photo(after, "pc0").logId).toBe("c");
  });

  // Never drop a photo (spec/principles.md, "Never trust metadata"); a photo belongs to exactly one log.
  it("keeps every photo in a log of the trip, whatever the correction, and moves the camera's photos by exactly it", () => {
    const before = clockDay({ logs: [{ id: "note", place: C, description: "Tea", time: timeAt(hm("12:00")) }] });
    fc.assert(
      fc.property(fc.integer({ min: -48 * 60, max: 48 * 60 }), (offset) => {
        const after = correctClock(before, SONY, offset, NOW);
        expect(after.photos.map((p) => p.id).sort()).toEqual(before.photos.map((p) => p.id).sort());
        const logIds = new Set(after.logs.map((l) => l.id));
        for (const p of after.photos) expect(logIds.has(p.logId)).toBe(true);
        for (const p of before.photos) {
          const moved = p.camera === SONY ? offset * MINUTE : 0;
          expect(photo(after, p.id).time).toEqual({ ...p.time, instant: p.time.instant + moved });
        }
        expect(after.trip.cameraClocks).toEqual([{ camera: SONY, offsetMinutes: offset }]);
        // A log the user wrote stays; no log the import made is left empty.
        expect(logById(after, "note")).toBeDefined();
        for (const l of after.logs) if (l.id !== "note") expect(after.photos.some((p) => p.logId === l.id), l.id).toBe(true);
      }),
      { numRuns: 60 },
    );
  });
});

// ---- Cases the coverage audit found untested.

// "Which photos count": "Times are compared and corrected to the minute." A photo's seconds are
// what its clock shows to the minute, so they never make a suggestion or a correction a part of a
// minute, and a correction keeps them.
describe("times with seconds", () => {
  /** `minutes` with these seconds added, one per photo, cycling. */
  const withSeconds = (minutes: number[], seconds: number[]) => minutes.map((m, i) => m + (seconds[i % seconds.length] ?? 0) / 60);

  it("suggests a whole number of minutes when the photos' times carry seconds", () => {
    // The camera's first photo says 10:00:45, the phone's beside it 11:00:10.
    const c = lineUp(withSeconds(pattern, [45, 50, 5, 59, 30]), withSeconds(plus(pattern, 60), [10, 0, 55, 1, 30]));
    expect(suggestCorrection(c, SONY)).toBe(60);
  });

  it("suggests the same whole minutes whatever seconds the times carry", () => {
    const secs = fc.array(fc.integer({ min: 0, max: 59 }), { minLength: 5, maxLength: 5 });
    fc.assert(
      fc.property(secs, secs, (camera, reference) => {
        const c = lineUp(withSeconds(pattern, camera), withSeconds(plus(pattern, 60), reference));
        expect(suggestCorrection(c, SONY)).toBe(60);
      }),
      { numRuns: 80 },
    );
  });

  it("moves photos taken at 10:11:45 by whole minutes, keeping their seconds", () => {
    const sony = sonyShots().map((s) => ({ ...s, at: s.at + 45 / 60 }));
    const before = clockDay({ sony });
    const suggestion = suggestCorrection(before, SONY);
    expect(suggestion).toBe(60);
    const after = correctClock(before, SONY, 60, NOW);
    for (const id of sonyIds) {
      const moved = photo(after, id).time.instant - photo(before, id).time.instant;
      expect(moved, id).toBe(60 * MINUTE);
      expect(new Date(photo(after, id).time.instant).getUTCSeconds(), id).toBe(45);
    }
  });

  it("moves every photo by exactly the whole minutes of the correction, its seconds kept", () => {
    const sony = sonyShots().map((s, i) => ({ ...s, at: s.at + (i * 13) / 60 }));
    const before = clockDay({ sony });
    fc.assert(
      fc.property(fc.integer({ min: -48 * 60, max: 48 * 60 }), (offset) => {
        const after = correctClock(before, SONY, offset, NOW);
        for (const id of sonyIds) {
          expect(photo(after, id).time.instant - photo(before, id).time.instant).toBe(offset * MINUTE);
        }
      }),
      { numRuns: 40 },
    );
  });
});

// "A camera all of whose photos have a time from the file is still listed, but has no first photo
// and nothing to move."
describe("a camera whose photos all have a time from the file", () => {
  const fileOnly = () =>
    clockDay({
      logs: [{ id: "f1", todo: ["time-from-file", "no-place"] }, { id: "f2", todo: ["time-from-file", "no-place"] }],
      shots: [
        { id: "k1", at: hm("18:00"), log: "f1", camera: CANON, file: true },
        { id: "k2", at: hm("19:00"), log: "f2", camera: CANON, file: true },
      ],
    });

  it("is listed with all its photos counted, and no first photo", () => {
    const canon = cameras(fileOnly()).find((x) => x.camera === CANON);
    expect(canon).toBeDefined();
    expect(canon?.photoCount).toBe(2);
    expect(canon?.firstPhoto).toBeUndefined();
    expect(canon?.reference).toBe(false);
  });

  it("is offered no suggestion and has no to-do row", () => {
    expect(suggestCorrection(fileOnly(), CANON)).toBeUndefined();
    expect(cameraTodos(fileOnly()).map((r) => r.camera)).not.toContain(CANON);
  });

  it("has nothing to move: a correction is recorded, and no photo or log changes", () => {
    const before = fileOnly();
    const after = correctClock(before, CANON, 60, NOW);
    expect(after.trip.cameraClocks).toEqual([{ camera: CANON, offsetMinutes: 60 }]);
    expect(after.photos).toEqual(before.photos);
    expect(after.logs).toEqual(before.logs);
    expect(placeChange(before, after, CANON).moved).toBe(0);
  });
});

// "What a correction does": logs the user has dealt with keep their photos, as "Later imports fill
// in, never undo" defines it: "placed, confirmed, edited, ...". Setting a log's time is editing it.
it("takes no photo from a log whose only mark from the user is a time they set", () => {
  const set = timeAt(hm("10:00"), plus8, "user");
  const before = clockDay({ logs: [{ id: "k", place: C, timeSetByUser: true, time: set }], sony: sonyShots({ log: "k" }) });
  const after = correctClock(before, SONY, 60, NOW);
  expect(photosIn(after, "k")).toEqual([...sonyIds].sort());
  for (const id of sonyIds) expect(photo(after, id).time.instant - photo(before, id).time.instant).toBe(60 * MINUTE);
  expect(logById(after, "k")?.time).toEqual(set);
});

// ---- Groups: spec/features/timeline.md, "When stops change": "when ... a camera's clock is
// corrected for photos of the group, the stops keep together and the span follows them, taking in
// whatever log now lies inside it. When the clock of only some stops' camera is corrected by
// hours, the span stretches over everything between, and shrinks back when the correction is
// undone; nothing is recorded meanwhile"; a recorded first stop a correction removes is replaced
// by the stop next to it inside the span. What groups are is in groups.test.ts.

describe("correctClock and groups", () => {
  const grouped = (contents: TripContents, ...logIds: string[]): TripContents => ({ ...contents, groups: [{ id: "g" as GroupId, tripId, name: "Taipei walk", logIds: logIds as LogId[] } satisfies Group] });
  const shown = (c: TripContents) => groupsWithStops(c.groups ?? [], c.logs).map((g) => [g.group.id, g.stops.map((s) => s.id)]);

  it("keeps the stops together when every stop's camera is corrected, taking in a log that now lies inside the span", () => {
    const before = grouped(
      tripOf(
        [{ id: "a", place: C }, { id: "b", place: D }, { id: "c", place: C }, { id: "m", place: D }],
        [
          { id: "a1", at: hm("10:00"), log: "a", camera: SONY, coords: atC },
          { id: "b1", at: hm("10:20"), log: "b", camera: SONY, coords: atD },
          { id: "c1", at: hm("10:40"), log: "c", camera: SONY, coords: atC },
          { id: "m1", at: hm("11:30"), log: "m", camera: PHONE, coords: atD },
        ],
      ),
      "a", "b", "c",
    );
    const after = correctClock(before, SONY, 60, NOW);
    expect(after.groups).toEqual(before.groups);
    expect(shown(after)).toEqual([["g", ["a", "b", "m", "c"]]]);
  });

  it("stretches the span over everything between when only the middle stop's camera is corrected by hours, and shrinks it back when undone", () => {
    const before = grouped(
      tripOf(
        [{ id: "a", place: C }, { id: "b", place: D }, { id: "c", place: C }, { id: "m", place: D }, { id: "n", place: C }],
        [
          { id: "a1", at: hm("10:00"), log: "a", camera: PHONE, coords: atC },
          { id: "b1", at: hm("10:20"), log: "b", camera: SONY, coords: atD },
          { id: "c1", at: hm("10:40"), log: "c", camera: PHONE, coords: atC },
          { id: "m1", at: hm("12:00"), log: "m", camera: PHONE, coords: atD },
          { id: "n1", at: hm("15:00"), log: "n", camera: PHONE, coords: atC },
        ],
      ),
      "a", "b", "c",
    );
    const stretched = correctClock(before, SONY, 8 * 60, NOW);
    expect(stretched.groups).toEqual(before.groups);
    expect(shown(stretched)).toEqual([["g", ["a", "c", "m", "n", "b"]]]);
    const undone = correctClock(stretched, SONY, 0, NOW);
    expect(undone.groups).toEqual(before.groups);
    expect(shown(undone)).toEqual([["g", ["a", "b", "c"]]]);
  });

  it("records the stop next to a recorded first stop the correction empties and removes", () => {
    const before = grouped(
      clockDay({ logs: [{ id: "e", place: C }, { id: "x", place: D }], sony: sonyShots({ log: "e" }), shots: [{ id: "x1", at: hm("11:50"), log: "x", camera: PHONE, coords: atD }] }),
      "e", "x",
    );
    const after = correctClock(before, SONY, 60, NOW);
    expect(logById(after, "e")).toBeUndefined();
    expect(after.groups?.map((g) => g.logIds)).toEqual([["d", "x"]]);
    expect(shown(after)).toEqual([["g", ["d", "x"]]]);
  });
});
