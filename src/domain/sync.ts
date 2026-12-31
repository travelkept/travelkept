/**
 * Sync's rule, last edit wins per item (spec/features/sync.md, "Conflicts"): each save stamps what
 * it changed (`stampChanges`), and two copies of a trip are brought into agreement item by item
 * (`mergeTrip`).
 */
import { earliest, markedForTime } from "./edit";
import { changeTime, onCameraClock, type CameraClock, type ChangeTime, type Group, type Log, type LogId, type Photo, type PhotoId, type Place, type Removal, type Trip, type TripContents } from "./model";

type Kind = Removal["kind"];
interface Item {
  id: string;
  changedAt?: ChangeTime;
}

const MINUTE_MS = 60_000;

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A value as one text whatever order its fields were set in, a field set to undefined being absent. */
export function canonicalText(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => compareText(a, b))) : v,
  );
}

function without(item: object, ...fields: string[]): object {
  return Object.fromEntries(Object.entries(item).filter(([k]) => !fields.includes(k)));
}

const stampOf = (item: { changedAt?: ChangeTime } | undefined) => item?.changedAt ?? -Infinity;

/**
 * The trip as an item of its own: each camera's correction is an item apart, stamped and merged by
 * camera.
 */
const ownFields = (item: object) => without(item, "cameraClocks");

/** What a version says apart from when it was changed and from what a merge works out again. */
function settledFields(item: object): object {
  // A time that follows the log's photos is worked out again after a merge.
  if ("createdAt" in item && !("timeSetByUser" in item)) return without(item, "changedAt", "time");
  // A looked-up city says nothing about which version is the better one.
  if ("source" in item) return without(item, "changedAt", "city");
  // So is a time on a camera's clock: compared as the clock showed it, whatever correction it has.
  if ("contentHash" in item && onCameraClock(item as Photo)) {
    const photo = item as Photo;
    const shown = photo.time.instant - (photo.clockApplied ?? 0) * MINUTE_MS;
    return without({ ...photo, time: { ...photo.time, instant: shown } }, "changedAt", "clockApplied");
  }
  return without(ownFields(item), "changedAt");
}

/**
 * Which of two versions of one item is kept: positive for `a`. The later change wins; equal times
 * go by the items' text, so the answer is the same whichever copy comes first. What a merge works
 * out again decides only last: otherwise the pick would depend on what the copies merged before
 * happened to hold.
 */
export function compareVersions(a: { changedAt?: ChangeTime }, b: { changedAt?: ChangeTime }): number {
  if (stampOf(a) !== stampOf(b)) return stampOf(a) > stampOf(b) ? 1 : -1;
  return (
    compareText(canonicalText(settledFields(a)), canonicalText(settledFields(b)))
    // Of two copies that differ only in the city looked up, the one that has it, so a sync does not
    // drop what one device found each time it meets a copy that never looked.
    || Number("city" in a) - Number("city" in b)
    || compareText(canonicalText(ownFields(a)), canonicalText(ownFields(b)))
  );
}

// ---- stamping ----

const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;

/** The removal records of both lists, the latest of each kind and id. */
function latestRemovals(...lists: (readonly Removal[] | undefined)[]): Map<string, Removal> {
  const latest = new Map<string, Removal>();
  for (const record of lists.flatMap((l) => l ?? [])) {
    const key = keyOf(record.kind, record.id);
    const held = latest.get(key);
    if (!held || record.at > held.at) latest.set(key, record);
  }
  return latest;
}

/** The item with that change time, the same object when it already has it. */
function withStamp<T extends { changedAt?: ChangeTime }>(item: T, at: ChangeTime | undefined): T {
  if (item.changedAt === at) return item;
  const next = { ...item };
  if (at === undefined) delete next.changedAt;
  else next.changedAt = at;
  return next;
}

/** A change's time: now, but always past what it changes, for a device whose clock is behind. */
const changedAfter = (now: number, ...earlier: number[]) => changeTime(Math.max(now, ...earlier.map((t) => t + 1)));

/** A group that the next save drops (spec/trip-format.md, "A group is read from its stops"). */
const fallsApart = (group: Group, logs: ReadonlySet<LogId>) => group.name.trim() === "" || group.logIds.filter((id) => logs.has(id)).length < 2;

const listedText = (group: Group, logs: ReadonlySet<LogId>) => canonicalText(group.logIds.filter((id) => logs.has(id)).sort());

/** What the app fills in by itself is no edit, so that a lookup never overrides another device's name. */
const samePlace = (a: Place, b: Place) => canonicalText(without(a, "changedAt", "candidates", "lookUp", "city")) === canonicalText(without(b, "changedAt", "candidates", "lookUp", "city"));
// `clockApplied` is worked out from the trip's corrections, and a change of it shows in the time.
const edited = (item: object) => canonicalText(without(ownFields(item), "changedAt", "clockApplied"));
const sameItem = (a: Trip | Log | Photo | CameraClock, b: Trip | Log | Photo | CameraClock) => edited(a) === edited(b);

/**
 * `after` with a change time on everything that differs from `base`, the version the edit started
 * from, and a removal record for everything it no longer has. Unchanged items keep the base's time,
 * whatever `after` carries, since an undo or an import can bring back an older one. With no base,
 * everything is new.
 */
export function stampChanges(base: TripContents | undefined, after: TripContents, now: number): TripContents {
  const removals = latestRemovals(base?.removed, after.removed);
  const logsBefore = new Set(base?.logs.map((l) => l.id));
  const logsAfter = new Set(after.logs.map((l) => l.id));

  // A moved photo changes the logs it leaves and joins, and an imported one the log it joins, so
  // that a delete made before cannot take it with the log (spec/features/sync.md, "Conflicts").
  const logOfPhoto = new Map(base?.photos.map((p) => [p.id, p.logId]));
  const photosChanged = new Set<string>();
  for (const photo of after.photos) {
    const from = logOfPhoto.get(photo.id);
    if (from === photo.logId) continue;
    if (from !== undefined) photosChanged.add(from);
    photosChanged.add(photo.logId);
  }

  const stamp = <T extends Item>(kind: Kind, before: readonly T[], items: readonly T[], unchanged: (was: T, is: T) => boolean): T[] => {
    const held = new Map(before.map((i) => [i.id, i]));
    return items.map((item) => {
      const was = held.get(item.id);
      if (was && unchanged(was, item)) return withStamp(item, was.changedAt);
      return withStamp(item, changedAfter(now, stampOf(was), removals.get(keyOf(kind, item.id))?.at ?? -Infinity));
    });
  };

  const stampedTrip = base && sameItem(base.trip, after.trip) ? withStamp(after.trip, base.trip.changedAt) : withStamp(after.trip, changedAfter(now, stampOf(base?.trip)));
  const clocksBefore = new Map(base?.trip.cameraClocks?.map((c) => [c.camera, c]));
  const clocks = after.trip.cameraClocks?.map((clock) => {
    const was = clocksBefore.get(clock.camera);
    return withStamp(clock, was && sameItem(was, clock) ? was.changedAt : changedAfter(now, stampOf(was)));
  });
  const trip = withClocks(stampedTrip, clocks);
  const places = stamp("place", base?.places ?? [], after.places, samePlace);
  const logs = stamp("log", base?.logs ?? [], after.logs, (was, is) => !photosChanged.has(is.id) && sameItem(was, is));
  const photos = stamp("photo", base?.photos ?? [], after.photos, sameItem);
  const groups = stamp(
    "group",
    base?.groups ?? [],
    after.groups ?? [],
    // Dropping a group, and pruning a listed log that was already gone, are not edits of it.
    (was, is) => fallsApart(is, logsAfter) || (was.name === is.name && was.cover === is.cover && listedText(was, logsBefore) === listedText(is, logsAfter)),
  );

  const remove = (kind: Kind, before: readonly Item[], items: readonly Item[]) => {
    const present = new Set(items.map((i) => i.id));
    for (const item of before) {
      if (present.has(item.id)) continue;
      const key = keyOf(kind, item.id);
      const at = changedAfter(now, stampOf(item));
      if (at > (removals.get(key)?.at ?? -Infinity)) removals.set(key, { kind, id: item.id, at });
    }
  };
  remove("place", base?.places ?? [], places);
  remove("log", base?.logs ?? [], logs);
  remove("photo", base?.photos ?? [], photos);
  remove("group", (base?.groups ?? []).filter((g) => !fallsApart(g, logsAfter)), groups);

  // A removal record an item changed later has outlived is dropped.
  const outlive = (kind: Kind, items: readonly Item[]) => {
    for (const item of items) {
      const key = keyOf(kind, item.id);
      const record = removals.get(key);
      if (record && stampOf(item) > record.at) removals.delete(key);
    }
  };
  outlive("place", places);
  outlive("log", logs);
  outlive("photo", photos);
  outlive("group", groups);
  return assemble({ trip, places, logs, photos, groups }, removals);
}

/** The trip with those cameras' corrections, the field left out when there are none. */
const withClocks = (trip: Trip, clocks: CameraClock[] | undefined): Trip => (clocks && clocks.length > 0 ? { ...trip, cameraClocks: clocks } : trip);

/** The contents from their parts, the empty optional lists left out. */
function assemble(parts: { trip: Trip; places: Place[]; logs: Log[]; photos: Photo[]; groups: Group[] }, removals: Map<string, Removal>): TripContents {
  const { groups, ...rest } = parts;
  return { ...rest, ...(groups.length > 0 && { groups }), ...(removals.size > 0 && { removed: [...removals.values()] }) };
}

// ---- merging ----

/** Every item of either copy, the kept version of those in both, in the order of their identifiers. */
function union<T extends Item>(a: readonly T[], b: readonly T[]): T[] {
  const kept = new Map(a.map((i) => [i.id, i]));
  for (const item of b) {
    const other = kept.get(item.id);
    if (!other || compareVersions(item, other) > 0) kept.set(item.id, item);
  }
  return [...kept.values()].sort((x, y) => compareText(x.id, y.id));
}

/** Each camera's later correction, in the order of the cameras' names. */
function mergeClocks(a: readonly CameraClock[], b: readonly CameraClock[]): CameraClock[] {
  const byCamera = (clocks: readonly CameraClock[]) => clocks.map((clock) => ({ ...clock, id: clock.camera }));
  return union(byCamera(a), byCamera(b)).map((clock) => without(clock, "id") as CameraClock);
}

/**
 * A photo at its camera's correction: one whose time has another, taken or imported on a device
 * that had not seen the camera's latest, moves by the difference. Its own time and place stay.
 */
function atCorrection(photo: Photo, corrections: ReadonlyMap<string, number>): Photo {
  if (photo.camera === undefined || !onCameraClock(photo)) return photo;
  const correction = corrections.get(photo.camera) ?? 0;
  const difference = correction - (photo.clockApplied ?? 0);
  if (difference === 0) return photo;
  return { ...photo, time: { ...photo.time, instant: photo.time.instant + difference * MINUTE_MS }, clockApplied: correction };
}

/** A log the user did not time takes its earliest photo's time and mark, as an edit of its photos gives them. */
function followPhotos(log: Log, photos: readonly Photo[]): Log {
  const mine = photos.filter((p) => p.logId === log.id);
  if (log.timeSetByUser || mine.length === 0) return log;
  const first = earliest(mine);
  const marked = markedForTime(log, first);
  return canonicalText(first.time) === canonicalText(marked.time) ? marked : { ...marked, time: first.time };
}

/**
 * Two copies of one trip brought into agreement, the same whichever comes first: item by item the
 * later change wins, and a removal at or after an item's change removes it. What is left is then
 * made whole, stamping nothing. Every removal record stays, even one an item has outlived, since an
 * item removed with its log must still meet it. Two different trips are never merged.
 */
export function mergeTrip(a: TripContents, b: TripContents): TripContents {
  if (a.trip.id !== b.trip.id) throw new Error(`trips "${a.trip.id}" and "${b.trip.id}" are different trips and cannot be merged`);
  const removals = latestRemovals(a.removed, b.removed);
  const removedSince = (kind: Kind, item: Item) => {
    const record = removals.get(keyOf(kind, item.id));
    return record !== undefined && record.at >= stampOf(item);
  };
  const logs = union(a.logs, b.logs).filter((l) => !removedSince("log", l));
  // A place a surviving log points at is kept, and so is its removal record, which removes it once
  // no log does: dropping the record would make the result depend on the order of merges.
  const used = new Set(logs.map((l) => l.placeId));
  const places = union(a.places, b.places).filter((p) => used.has(p.id) || !removedSince("place", p));
  const logIds = new Set(logs.map((l) => l.id));

  // A photo belongs to a log (spec/concepts.md, "Invariants"), and no two records share a content.
  const byHash = new Map<string, Photo>();
  for (const photo of union(a.photos, b.photos)) {
    if (removedSince("photo", photo)) continue;
    if (!logIds.has(photo.logId)) {
      // Recorded, or a copy from before the photo moved into the deleted log would bring it back.
      removals.set(keyOf("photo", photo.id), { kind: "photo", id: photo.id, at: changeTime(photo.changedAt ?? 0) });
      continue;
    }
    const other = byHash.get(photo.contentHash);
    if (!other || compareVersions(photo, other) > 0) byHash.set(photo.contentHash, photo);
  }
  // Before the logs follow their photos, so that they follow the corrected times.
  const clocks = mergeClocks(a.trip.cameraClocks ?? [], b.trip.cameraClocks ?? []);
  const corrections = new Map(clocks.map((c) => [c.camera, c.offsetMinutes]));
  const photos = [...byHash.values()].map((p) => atCorrection(p, corrections)).sort((x, y) => compareText(x.id, y.id));

  // A chosen cover naming a duplicate dropped names the copy kept (spec/features/sync.md,
  // "Conflicts"). Where that one is in another log or group, it is read as no choice.
  const keptCopy = new Map(union(a.photos, b.photos).flatMap((p): [PhotoId, PhotoId][] => {
    const kept = byHash.get(p.contentHash);
    return kept && kept.id !== p.id ? [[p.id, kept.id]] : [];
  }));
  const followCopy = <T extends Log | Group>(item: T): T => {
    const cover = item.cover && keptCopy.get(item.cover);
    return cover === undefined ? item : { ...item, cover };
  };

  const groups = union(a.groups ?? [], b.groups ?? []).filter((g) => !removedSince("group", g));

  return assemble(
    {
      trip: withClocks(compareVersions(a.trip, b.trip) >= 0 ? a.trip : b.trip, clocks),
      places,
      logs: logs.map((l) => followCopy(followPhotos(l, photos))),
      photos,
      // Listed logs that are gone stay listed: every reader ignores them, and another copy may still
      // bring such a log back.
      groups: groups.map(followCopy),
    },
    new Map([...removals].sort(([x], [y]) => compareText(x, y))),
  );
}
