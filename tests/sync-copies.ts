// Copies of one trip as devices hold them, and runs of edits and syncs across three devices, for the
// properties of sync's merge (spec/features/sync.md, "Conflicts"; spec/implementation-guidelines.md,
// "Properties"). Shared by the domain's merge properties and storage's check of every merge result.
import fc from "fast-check";
import {
  changeTime,
  correctClock,
  mergeTrip,
  stampChanges,
  type CameraClock,
  type ChangeTime,
  type Group,
  type GroupId,
  type LocalTime,
  type Log,
  type LogId,
  type Photo,
  type PhotoId,
  type Place,
  type PlaceId,
  type TripContents,
  type TripId,
  type Zone,
} from "../src/domain";

const TRIP = "trip-1" as TripId;
const zone: Zone = { kind: "offset", minutes: 540 };
const START = Date.UTC(2026, 9, 22, 0, 0);
/** When the first stamps were made; generated stamps lie a few seconds after it. */
const STAMPED = Date.UTC(2026, 10, 1);

const at = (minutes: number): LocalTime => ({ instant: START + minutes * 60_000, zone, zoneSource: "metadata" });
const stampField = (c: ChangeTime | undefined) => (c === undefined ? {} : { changedAt: c });

// ---- two or more copies of one trip ----

// "x" is both a place and a log, so a removal record must say which it is.
const PLACE_IDS = ["q0", "q1", "q2", "x"];
const LOG_IDS = ["l0", "l1", "l2", "l3", "x"];
// A photo's id comes from its file's hash (src/domain/import.ts), so two records of one file
// never have different ids; the same file imported on two devices is one photo id.
const PHOTO_IDS = ["f0", "f1", "f2", "f3", "f4"];
const GROUP_IDS = ["g0", "g1"];
const hashOf = (id: string) => String(PHOTO_IDS.indexOf(id)).repeat(64);
/**
 * The cameras photos name, and the corrections their clocks get (spec/features/photo-import.md,
 * "Correcting a camera's clock"). The corrections differ by less than the hour between generated
 * photos, so no correction makes two photos' times equal and a log's earliest photo is never a tie.
 */
const CAMERAS = ["SONY ILCE-6000", "Canon EOS R5"];
const CORRECTIONS = [0, 20, -25];

/** Few distinct stamps, so ties between copies are common; sometimes none, as in an older file. */
const stamp = fc.option(
  fc.integer({ min: 0, max: 3 }).map((n) => changeTime(STAMPED + n * 1000)),
  { nil: undefined, freq: 5 },
);
const removalAt = fc.integer({ min: 0, max: 3 }).map((n) => changeTime(STAMPED + n * 1000));

const placeDraft = fc.record({ name: fc.constantFrom("", "Nara Park", "Deer Park"), lat: fc.constantFrom(34.68, 34.69), lookUp: fc.boolean(), changedAt: stamp });
const logDraft = fc.record({
  placeIndex: fc.option(fc.nat(), { nil: undefined }),
  description: fc.constantFrom(undefined, "Deer", "Bowing deer"),
  timeSetByUser: fc.boolean(),
  minute: fc.constantFrom(10, 100, 200),
  changedAt: stamp,
});
const photoDraft = fc.record({
  logIndex: fc.nat(),
  minute: fc.integer({ min: 0, max: 2 }),
  located: fc.boolean(),
  camera: fc.option(fc.nat({ max: CAMERAS.length - 1 }), { nil: undefined }),
  fileTime: fc.boolean(),
  changedAt: stamp,
});
const clockDraft = fc.record({ offsetMinutes: fc.constantFrom(...CORRECTIONS), changedAt: stamp });
const groupDraft = fc.record({ name: fc.constantFrom("Tōdai-ji", "Temples"), picks: fc.array(fc.boolean(), { minLength: LOG_IDS.length, maxLength: LOG_IDS.length }), changedAt: stamp });
const each = <T>(draft: fc.Arbitrary<T>, ids: readonly string[]) => fc.array(fc.option(draft, { nil: undefined }), { minLength: ids.length, maxLength: ids.length });

/** The earliest of a log's photos' times, which a log the user did not time takes. */
function earliestPhotoTime(photos: readonly Photo[], logId: LogId): LocalTime | undefined {
  let earliest: LocalTime | undefined;
  for (const p of photos) if (p.logId === logId && (earliest === undefined || p.time.instant < earliest.instant)) earliest = p.time;
  return earliest;
}

/**
 * A photo whose time is its camera's clock: it names a camera and its time came from the photo.
 * Only these are corrected, and only these record the correction applied to their time
 * (spec/features/photo-import.md, "Cameras").
 */
export const onCameraClock = (p: Photo): p is Photo & { camera: string } => p.camera !== undefined && p.timeSource === "metadata";

/** A camera's correction in a trip, none counting as 0. */
export const correctionOf = (c: TripContents, camera: string): number => c.trip.cameraClocks?.find((k) => k.camera === camera)?.offsetMinutes ?? 0;

/**
 * One device's copy of the trip: a whole trip as trip.json allows it, items drawn from a shared pool
 * of identifiers with differing fields and stamps, and removal records for items it does not hold.
 */
export function tripCopy(tripId: TripId = TRIP): fc.Arbitrary<TripContents> {
  return fc
    .record({
      name: fc.constantFrom("Japan", "Nihon"),
      gap: fc.constantFrom(undefined, 0, 10),
      tripStamp: stamp,
      places: each(placeDraft, PLACE_IDS),
      logs: each(logDraft, LOG_IDS),
      photos: each(photoDraft, PHOTO_IDS),
      clocks: each(clockDraft, CAMERAS),
      groups: each(groupDraft, GROUP_IDS),
      removals: fc.array(fc.option(removalAt, { nil: undefined, freq: 2 }), { minLength: 15, maxLength: 15 }),
    })
    .map((d): TripContents => {
      const places: Place[] = PLACE_IDS.flatMap((id, i) => {
        const p = d.places[i];
        if (!p) return [];
        const naming = p.name ? { name: p.name } : p.lookUp ? { lookUp: true as const } : {};
        return [{ id: id as PlaceId, tripId, lat: p.lat, lng: 135.84, source: "search" as const, ...naming, ...stampField(p.changedAt) }];
      });
      const cameraClocks: CameraClock[] = CAMERAS.flatMap((camera, i) => {
        const k = d.clocks[i];
        return k ? [{ camera, offsetMinutes: k.offsetMinutes, ...stampField(k.changedAt) }] : [];
      });
      const corrected = (camera: string) => cameraClocks.find((k) => k.camera === camera)?.offsetMinutes ?? 0;
      const logIds = LOG_IDS.filter((_, i) => d.logs[i] !== undefined);
      const photos: Photo[] = [];
      if (logIds.length > 0) {
        for (const [i, id] of PHOTO_IDS.entries()) {
          const p = d.photos[i];
          if (!p) continue;
          if (photos.some((q) => q.contentHash === hashOf(id))) continue;
          // A copy is whole: a photo on its camera's clock carries the copy's correction of that
          // camera, applied to the time its clock showed.
          const camera = p.camera === undefined ? undefined : CAMERAS[p.camera];
          const applied = camera !== undefined && !p.fileTime ? corrected(camera) : undefined;
          photos.push({
            id: id as PhotoId,
            tripId,
            logId: logIds[p.logIndex % logIds.length] as LogId,
            contentHash: hashOf(id),
            time: at(i * 60 + p.minute + (applied ?? 0)),
            timeSource: p.fileTime ? "file" : "metadata",
            coords: p.located ? { kind: "present", lat: 34.685, lng: 135.843 } : { kind: "absent" },
            ...(camera !== undefined && { camera }),
            ...(applied !== undefined && { clockApplied: applied }),
            ...stampField(p.changedAt),
          });
        }
      }
      const logs: Log[] = LOG_IDS.flatMap((id, i) => {
        const l = d.logs[i];
        if (!l) return [];
        const derived = earliestPhotoTime(photos, id as LogId);
        const userTime = l.timeSetByUser || derived === undefined;
        const place = l.placeIndex === undefined || places.length === 0 ? undefined : places[l.placeIndex % places.length];
        // A log that takes its earliest photo's time is on the to-do list when that time came from the file.
        const fromFile = !userTime && photos.some((p) => p.logId === id && p.time.instant === derived.instant && p.timeSource === "file");
        return [
          {
            id: id as LogId,
            tripId,
            time: userTime ? at(l.minute) : derived,
            createdAt: START + i,
            ...(place && { placeId: place.id }),
            ...(fromFile && { todo: ["time-from-file" as const] }),
            ...(l.description !== undefined && { description: l.description }),
            ...(userTime && l.timeSetByUser && { timeSetByUser: true as const }),
            ...stampField(l.changedAt),
          },
        ];
      });
      const order = (a: LogId, b: LogId) => {
        const ta = logs.find((l) => l.id === a)?.time.instant ?? 0;
        const tb = logs.find((l) => l.id === b)?.time.instant ?? 0;
        return ta - tb || (a < b ? -1 : a > b ? 1 : 0);
      };
      const groups: Group[] = GROUP_IDS.flatMap((id, i) => {
        const g = d.groups[i];
        if (!g) return [];
        const listed = logs.filter((_, j) => g.picks[j]).map((l) => l.id).sort(order);
        if (listed.length < 2) return [];
        return [{ id: id as GroupId, tripId, name: g.name, logIds: listed, ...stampField(g.changedAt) }];
      });
      const held = new Set([...places.map((p) => `place:${p.id}`), ...logs.map((l) => `log:${l.id}`), ...photos.map((p) => `photo:${p.id}`), ...groups.map((g) => `group:${g.id}`)]);
      const keys = [
        ...PLACE_IDS.map((id) => ["place", id] as const),
        ...LOG_IDS.map((id) => ["log", id] as const),
        ...PHOTO_IDS.map((id) => ["photo", id] as const),
        ...GROUP_IDS.map((id) => ["group", id] as const),
      ];
      const removed = keys.flatMap(([kind, id], i) => {
        const removedAt = d.removals[i];
        return removedAt === undefined || held.has(`${kind}:${id}`) ? [] : [{ kind, id, at: removedAt }];
      });
      return {
        trip: {
          id: tripId,
          name: d.name,
          homeZone: zone,
          ...(d.gap !== undefined && { unplacedGapMinutes: d.gap }),
          ...(cameraClocks.length > 0 && { cameraClocks }),
          ...stampField(d.tripStamp),
        },
        places,
        logs,
        photos,
        ...(groups.length > 0 && { groups }),
        ...(removed.length > 0 && { removed }),
      };
    });
}

/**
 * A trip with its lists in one order, so two devices holding the same items compare equal whatever
 * order each list came in. The order of a group's listed logs is kept: that list is the group's own.
 */
export function canonical(c: TripContents) {
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const byId = <T extends { id: string }>(xs: readonly T[]) => [...xs].sort((a, b) => text(a.id, b.id));
  // The cameras' corrections are a set: one entry per camera, in no order that means anything.
  const cameraClocks = c.trip.cameraClocks && [...c.trip.cameraClocks].sort((a, b) => text(a.camera, b.camera));
  return {
    trip: cameraClocks ? { ...c.trip, cameraClocks } : c.trip,
    places: byId(c.places),
    logs: byId(c.logs),
    photos: byId(c.photos),
    groups: byId(c.groups ?? []),
    removed: [...(c.removed ?? [])].sort((a, b) => text(a.kind, b.kind) || text(a.id, b.id)),
  };
}

// ---- edits and syncs across three devices ----

type Op =
  | { kind: "rename-place"; pick: number; name: string }
  | { kind: "describe-log"; pick: number; text: string }
  | { kind: "add-log"; minute: number; newPlace: boolean; sameFile: boolean }
  | { kind: "delete-log"; pick: number }
  | { kind: "move-photo"; pick: number; to: number }
  | { kind: "photo-coords"; pick: number }
  | { kind: "rename-group"; pick: number; name: string }
  | { kind: "make-group"; pick: number; to: number }
  | { kind: "ungroup"; pick: number }
  | { kind: "rename-trip"; name: string }
  | { kind: "lookup-answers"; pick: number }
  | { kind: "place-log"; pick: number; place: number }
  | { kind: "remove-photo"; pick: number }
  | { kind: "time-log"; pick: number; minute: number }
  | { kind: "import-into-log"; pick: number; minute: number; fileTime: boolean; sameFile: boolean; camera: boolean }
  | { kind: "correct-clock"; camera: number; offsetMinutes: number };

type Step = { kind: "edit"; device: number; op: Op; wait: number } | { kind: "sync"; a: number; b: number; wait: number };

export interface DeviceRun {
  /** Each device's clock, ahead or behind the true time by up to two hours. */
  skews: number[];
  /** Steps during which each device is offline and syncs with nobody. */
  offline: { from: number; steps: number }[];
  steps: Step[];
}

const device = fc.integer({ min: 0, max: 2 });
const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant("rename-place" as const), pick: fc.nat(), name: fc.constantFrom("Nara Park", "Deer Park", "Kasuga") }),
  fc.record({ kind: fc.constant("describe-log" as const), pick: fc.nat(), text: fc.constantFrom("Deer", "Rain", "Lunch") }),
  fc.record({ kind: fc.constant("add-log" as const), minute: fc.integer({ min: 0, max: 400 }), newPlace: fc.boolean(), sameFile: fc.boolean() }),
  fc.record({ kind: fc.constant("delete-log" as const), pick: fc.nat() }),
  fc.record({ kind: fc.constant("move-photo" as const), pick: fc.nat(), to: fc.nat() }),
  fc.record({ kind: fc.constant("photo-coords" as const), pick: fc.nat() }),
  fc.record({ kind: fc.constant("rename-group" as const), pick: fc.nat(), name: fc.constantFrom("Tōdai-ji", "Temples", "Nara") }),
  fc.record({ kind: fc.constant("make-group" as const), pick: fc.nat(), to: fc.nat() }),
  fc.record({ kind: fc.constant("ungroup" as const), pick: fc.nat() }),
  fc.record({ kind: fc.constant("rename-trip" as const), name: fc.constantFrom("Japan", "Nihon", "Kansai") }),
  fc.record({ kind: fc.constant("lookup-answers" as const), pick: fc.nat() }),
  fc.record({ kind: fc.constant("place-log" as const), pick: fc.nat(), place: fc.nat() }),
  fc.record({ kind: fc.constant("remove-photo" as const), pick: fc.nat() }),
  fc.record({ kind: fc.constant("time-log" as const), pick: fc.nat(), minute: fc.integer({ min: 0, max: 400 }) }),
  fc.record({ kind: fc.constant("import-into-log" as const), pick: fc.nat(), minute: fc.integer({ min: 0, max: 400 }), fileTime: fc.boolean(), sameFile: fc.boolean(), camera: fc.boolean() }),
  fc.record({ kind: fc.constant("correct-clock" as const), camera: fc.nat({ max: CAMERAS.length - 1 }), offsetMinutes: fc.constantFrom(...CORRECTIONS, 45) }),
);
const wait = fc.integer({ min: 0, max: 5 * 60_000 });
const step: fc.Arbitrary<Step> = fc.oneof(
  { arbitrary: fc.record({ kind: fc.constant("edit" as const), device, op, wait }), weight: 3 },
  { arbitrary: fc.record({ kind: fc.constant("sync" as const), a: device, b: device, wait }), weight: 2 },
);

export const deviceRun: fc.Arbitrary<DeviceRun> = fc.record({
  skews: fc.array(fc.integer({ min: -2 * 3_600_000, max: 2 * 3_600_000 }), { minLength: 3, maxLength: 3 }),
  offline: fc.array(fc.record({ from: fc.nat({ max: 30 }), steps: fc.nat({ max: 20 }) }), { minLength: 3, maxLength: 3 }),
  steps: fc.array(step, { maxLength: 40 }),
});

/** The trip every device starts from: two places, four logs, four photos (three from two cameras never corrected) and a group. */
function startingTrip(): TripContents {
  const photo = (id: string, logId: string, minutes: number, camera?: string): Photo => ({
    id: id as PhotoId,
    tripId: TRIP,
    logId: logId as LogId,
    contentHash: hashOf(id),
    time: at(minutes),
    timeSource: "metadata",
    coords: { kind: "absent" },
    ...(camera !== undefined && { camera, clockApplied: 0 }),
  });
  return {
    trip: { id: TRIP, name: "Japan", homeZone: zone },
    places: [
      { id: "q0" as PlaceId, tripId: TRIP, lat: 34.685, lng: 135.843, name: "Nara Park", source: "search" },
      { id: "q1" as PlaceId, tripId: TRIP, lat: 34.689, lng: 135.84, source: "inferred", lookUp: true },
    ],
    logs: [
      { id: "l0" as LogId, tripId: TRIP, time: at(0), createdAt: START, placeId: "q0" as PlaceId },
      { id: "l1" as LogId, tripId: TRIP, time: at(60), createdAt: START + 1, placeId: "q1" as PlaceId },
      { id: "l2" as LogId, tripId: TRIP, time: at(120), createdAt: START + 2 },
      { id: "l3" as LogId, tripId: TRIP, time: at(180), createdAt: START + 3, timeSetByUser: true },
    ],
    photos: [photo("f0", "l0", 0), photo("f1", "l0", 5, CAMERAS[0]), photo("f2", "l1", 60, CAMERAS[1]), photo("f3", "l2", 120, CAMERAS[0])],
    groups: [{ id: "g0" as GroupId, tripId: TRIP, name: "Tōdai-ji", logIds: ["l0", "l1", "l2"] as LogId[] }],
  };
}

const pickFrom = <T>(xs: readonly T[], n: number): T | undefined => (xs.length === 0 ? undefined : xs[n % xs.length]);

/**
 * A log's time after its photos changed: its earliest photo's, unless the user set it, and on the
 * to-do list for "time may be wrong" exactly when that photo's time came from the file
 * (spec/features/timeline.md, "Editing a log").
 */
function retime(c: TripContents, logIds: readonly LogId[]): TripContents {
  return {
    ...c,
    logs: c.logs.map((l) => {
      if (!logIds.includes(l.id) || l.timeSetByUser) return l;
      const earliest = earliestPhotoTime(c.photos, l.id);
      if (!earliest) return l;
      const fromFile = c.photos.some((p) => p.logId === l.id && p.time.instant === earliest.instant && p.timeSource === "file");
      const others = (l.todo ?? []).filter((r) => r !== "time-from-file");
      const todo = fromFile ? [...others, "time-from-file" as const] : others;
      const next: Log = { ...l, time: earliest };
      delete next.todo;
      return todo.length > 0 ? { ...next, todo } : next;
    }),
  };
}

/** What one edit on a device does to its copy, as the app's edits do it, at `now` on its clock; the stamps come after. */
function apply(o: Op, c: TripContents, tag: string, now: number): TripContents {
  switch (o.kind) {
    case "rename-place": {
      const place = pickFrom(c.places, o.pick);
      if (!place) return c;
      const named: Place = { ...place, name: o.name };
      delete named.lookUp;
      delete named.candidates;
      delete named.noNameNeeded;
      return { ...c, places: c.places.map((p) => (p.id === place.id ? named : p)) };
    }
    case "describe-log": {
      const log = pickFrom(c.logs, o.pick);
      if (!log) return c;
      return { ...c, logs: c.logs.map((l) => (l.id === log.id ? { ...l, description: o.text } : l)) };
    }
    case "add-log": {
      const again = hashOf("f1");
      const sameFile = o.sameFile && !c.photos.some((p) => p.contentHash === again);
      const logId = `${tag}-log` as LogId;
      const placeId = `${tag}-place` as PlaceId;
      const time = at(o.minute);
      const photo: Photo = {
        id: (sameFile ? "f1" : `${tag}-photo`) as PhotoId,
        tripId: c.trip.id,
        logId,
        contentHash: sameFile ? again : tag.replace(/[^0-9]/g, "").padEnd(64, "e"),
        time,
        timeSource: "metadata",
        coords: { kind: "present", lat: 34.7, lng: 135.8 },
      };
      const log: Log = { id: logId, tripId: c.trip.id, time, createdAt: time.instant, ...(o.newPlace && { placeId }) };
      const place: Place = { id: placeId, tripId: c.trip.id, lat: 34.7, lng: 135.8, source: "inferred", lookUp: true };
      return { ...c, places: o.newPlace ? [...c.places, place] : c.places, logs: [...c.logs, log], photos: [...c.photos, photo] };
    }
    case "delete-log": {
      const log = pickFrom(c.logs, o.pick);
      if (!log) return c;
      const logs = c.logs.filter((l) => l.id !== log.id);
      const emptied = log.placeId !== undefined && !logs.some((l) => l.placeId === log.placeId);
      return { ...c, logs, photos: c.photos.filter((p) => p.logId !== log.id), places: emptied ? c.places.filter((p) => p.id !== log.placeId) : c.places };
    }
    case "move-photo": {
      const photo = pickFrom(c.photos, o.pick);
      const to = pickFrom(c.logs, o.to);
      if (!photo || !to || to.id === photo.logId) return c;
      const moved = { ...c, photos: c.photos.map((p) => (p.id === photo.id ? { ...p, logId: to.id } : p)) };
      return retime(moved, [photo.logId, to.id]);
    }
    case "photo-coords": {
      const photo = pickFrom(c.photos, o.pick);
      if (!photo) return c;
      const coords = photo.coords.kind === "present" ? ({ kind: "absent" } as const) : ({ kind: "present", lat: 34.69, lng: 135.84 } as const);
      return { ...c, photos: c.photos.map((p) => (p.id === photo.id ? { ...p, coords } : p)) };
    }
    case "rename-group": {
      const group = pickFrom(c.groups ?? [], o.pick);
      if (!group) return c;
      return { ...c, groups: (c.groups ?? []).map((g) => (g.id === group.id ? { ...g, name: o.name } : g)) };
    }
    case "make-group": {
      const a = pickFrom(c.logs, o.pick);
      const b = pickFrom(c.logs, o.to);
      const listed = new Set((c.groups ?? []).flatMap((g) => g.logIds));
      if (!a || !b || a.id === b.id || listed.has(a.id) || listed.has(b.id)) return c;
      const logIds = [a, b].sort((x, y) => x.time.instant - y.time.instant).map((l) => l.id);
      return { ...c, groups: [...(c.groups ?? []), { id: `${tag}-group` as GroupId, tripId: c.trip.id, name: "New group", logIds }] };
    }
    case "ungroup": {
      const group = pickFrom(c.groups ?? [], o.pick);
      if (!group) return c;
      return { ...c, groups: (c.groups ?? []).filter((g) => g.id !== group.id) };
    }
    case "rename-trip":
      return { ...c, trip: { ...c.trip, name: o.name } };
    case "lookup-answers": {
      const place = pickFrom(c.places, o.pick);
      if (!place || place.name !== undefined || !place.lookUp) return c;
      const answered: Place = { ...place, candidates: [{ name: "Deer Park", tag: "leisure=park", distanceMeters: 12, providerId: "osm:N1" }] };
      delete answered.lookUp;
      return { ...c, places: c.places.map((p) => (p.id === place.id ? answered : p)) };
    }
    // The user points a log at a place the trip already has.
    case "place-log": {
      const log = pickFrom(c.logs, o.pick);
      const place = pickFrom(c.places, o.place);
      if (!log || !place || log.placeId === place.id) return c;
      const placed: Log = { ...log, placeId: place.id, placeSetByUser: true };
      delete placed.toFind;
      const todo = (log.todo ?? []).filter((r) => r !== "no-place");
      delete placed.todo;
      return { ...c, logs: c.logs.map((l) => (l.id === log.id ? (todo.length > 0 ? { ...placed, todo } : placed) : l)) };
    }
    // The user removes one photo in a log's edit form; a log keeps at least one photo.
    case "remove-photo": {
      const photo = pickFrom(c.photos, o.pick);
      if (!photo || !c.photos.some((p) => p.logId === photo.logId && p.id !== photo.id)) return c;
      return retime({ ...c, photos: c.photos.filter((p) => p.id !== photo.id) }, [photo.logId]);
    }
    // The user types a log's time.
    case "time-log": {
      const log = pickFrom(c.logs, o.pick);
      if (!log) return c;
      const timed: Log = { ...log, time: at(o.minute), timeSetByUser: true };
      const todo = (log.todo ?? []).filter((r) => r !== "time-from-file");
      delete timed.todo;
      return { ...c, logs: c.logs.map((l) => (l.id === log.id ? (todo.length > 0 ? { ...timed, todo } : timed) : l)) };
    }
    // An import adds a photo to a log the trip has; sometimes a file deleted before, imported again.
    case "import-into-log": {
      const log = pickFrom(c.logs, o.pick);
      if (!log) return c;
      const again = hashOf("f2");
      const sameFile = o.sameFile && !c.photos.some((p) => p.contentHash === again);
      // An import shifts a camera's new photo by the camera's correction on this device, and records it.
      const camera = o.camera ? CAMERAS[0] : undefined;
      const applied = camera !== undefined && !o.fileTime ? correctionOf(c, camera) : undefined;
      const photo: Photo = {
        id: (sameFile ? "f2" : `${tag}-import`) as PhotoId,
        tripId: c.trip.id,
        logId: log.id,
        contentHash: sameFile ? again : tag.replace(/[^0-9]/g, "").padEnd(64, "a"),
        time: at(o.minute + (applied ?? 0)),
        timeSource: o.fileTime ? "file" : "metadata",
        coords: { kind: "absent" },
        ...(camera !== undefined && { camera }),
        ...(applied !== undefined && { clockApplied: applied }),
      };
      return retime({ ...c, photos: [...c.photos, photo] }, [log.id]);
    }
    // The user corrects a camera's clock, as "Correct a camera's clock" saves it.
    case "correct-clock":
      return correctClock(c, CAMERAS[o.camera] ?? "", o.offsetMinutes, now);
  }
}

/**
 * Runs the edits and syncs, each device stamping with its own skewed clock, then brings every
 * device back online and syncs each pair once around the ring. Gives every device's copy at the
 * end and every merge made on the way.
 */
export function runDevices(run: DeviceRun): { devices: TripContents[]; merges: TripContents[] } {
  const first = stampChanges(undefined, startingTrip(), STAMPED);
  const devices = [first, first, first];
  const merges: TripContents[] = [];
  const offline = (d: number, i: number) => {
    const window = run.offline[d];
    return window !== undefined && i >= window.from && i < window.from + window.steps;
  };
  const copy = (d: number): TripContents => devices[d] ?? first;
  const sync = (a: number, b: number) => {
    const merged = mergeTrip(copy(a), copy(b));
    merges.push(merged);
    devices[a] = merged;
    devices[b] = merged;
  };
  let clock = STAMPED + 60_000;
  run.steps.forEach((s, i) => {
    clock += s.wait;
    if (s.kind === "edit") {
      const before = copy(s.device);
      const now = clock + (run.skews[s.device] ?? 0);
      devices[s.device] = stampChanges(before, apply(s.op, before, `d${String(s.device)}-${String(i)}`, now), now);
    } else if (s.a !== s.b && !offline(s.a, i) && !offline(s.b, i)) {
      sync(s.a, s.b);
    }
  });
  sync(0, 1);
  sync(1, 2);
  sync(2, 0);
  return { devices, merges };
}
