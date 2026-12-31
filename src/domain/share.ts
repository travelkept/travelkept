/**
 * Sharing a trip as a file (spec/features/trips.md, "Exporting a trip" and "Import a trip"): what
 * a share export holds, how a file is merged into the device's version, and what replacing would
 * lose.
 */
import { keepGroups, withGroups } from "./groups";
import type { TripContents } from "./import";
import type { Group, Log, LogId, Photo, PhotoId, Place, PlaceId, Removal } from "./model";
import { keepPrivate } from "./private";
import { mergeTrip } from "./sync";
import { byTime } from "./timeline";

/** What the export sheet chose. */
export interface ShareChoices {
  leaveOutPrivate: boolean;
  areaOnly: ReadonlySet<PlaceId>;
}

export interface Shared {
  /** The trip as the file holds it. */
  contents: TripContents;
  /** Something was left out (spec/trip-format.md, "trip.json"). */
  partial: boolean;
  /** The photos of logs at an area-only place, whose copies must be rewritten. */
  approximatePhotos: PhotoId[];
}

/** Cells per degree of latitude: a cell is 0.01° high, about 1.1 km. */
const CELLS_PER_DEGREE = 100;

/**
 * The centre of the cell the point is in: the same for every point in it, so the file says no more
 * than the cell. A cell is as wide as it is high, by distance, and a whole number of them goes
 * round each row, so none is cut short at the antimeridian.
 */
export function approximatePoint({ lat, lng }: { lat: number; lng: number }): { lat: number; lng: number } {
  const row = Math.min(Math.max(Math.floor(lat * CELLS_PER_DEGREE), -90 * CELLS_PER_DEGREE), 90 * CELLS_PER_DEGREE - 1);
  const centre = (2 * row + 1) / (2 * CELLS_PER_DEGREE);
  const cells = Math.max(1, Math.floor(360 * CELLS_PER_DEGREE * Math.cos((centre * Math.PI) / 180)));
  const width = 360 / cells;
  const column = ((Math.floor((lng + 180) / width) % cells) + cells) % cells;
  return { lat: centre, lng: (column + 0.5) * width - 180 };
}

const privateLogs = (logs: readonly Log[]) => new Set(logs.filter((l) => l.private).map((l) => l.id));

/**
 * The logs a share export leaves out with private things: the private ones, and those whose photos
 * are all private, since a log's place and time come from them (spec/features/trips.md, "What is
 * left out").
 */
function leftOutLogs({ logs, photos }: TripContents): Set<LogId> {
  const withPublic = new Set(photos.filter((p) => !p.private).map((p) => p.logId));
  const withPhotos = new Set(photos.map((p) => p.logId));
  return new Set(logs.filter((l) => l.private || (withPhotos.has(l.id) && !withPublic.has(l.id))).map((l) => l.id));
}

/** A private log's photos count as private. */
export function privateCount({ logs, photos }: TripContents): { logs: number; photos: number } {
  const hidden = privateLogs(logs);
  return { logs: hidden.size, photos: photos.filter((p) => p.private || hidden.has(p.logId)).length };
}

/** The photos the file will hold. */
export function sharedPhotos({ logs, photos }: TripContents, { leaveOutPrivate }: ShareChoices): Photo[] {
  if (!leaveOutPrivate) return photos;
  // A log left out only for its photos has none that are not private.
  const hidden = privateLogs(logs);
  return photos.filter((p) => !p.private && !hidden.has(p.logId));
}

function unmarked<T extends { private?: true }>(item: T): T {
  if (!item.private) return item;
  const copy = { ...item };
  delete copy.private;
  return copy;
}

function areaOnlyPlace(place: Place): Place {
  const rough: Place = { ...place, ...approximatePoint(place), approximate: true };
  delete rough.providerId;
  delete rough.candidates;
  // A lookup at the rounded point would offer the wrong names.
  delete rough.lookUp;
  return rough;
}

function areaOnlyPhoto(photo: Photo): Photo {
  if (photo.coords.kind !== "present") return photo;
  return { ...photo, coords: { kind: "present", ...approximatePoint(photo.coords), approximate: true } };
}

/**
 * The trip as a share export holds it (spec/trip-format.md, "Where the folders live"): without
 * what is left out, without private marks or where it was imported from, and with the places shown
 * as area only rounded. A partial trip records no deletions, so nothing left out reads as deleted.
 */
export function shareContents(contents: TripContents, choices: ShareChoices): Shared {
  const hidden = choices.leaveOutPrivate ? leftOutLogs(contents) : new Set<LogId>();
  const logs = contents.logs.filter((l) => !hidden.has(l.id));
  const photos = sharedPhotos(contents, choices);
  const partial = logs.length < contents.logs.length || photos.length < contents.photos.length;
  const used = new Set(logs.map((l) => l.placeId));
  const onlyHidden = new Set(contents.logs.filter((l) => hidden.has(l.id) && !used.has(l.placeId)).map((l) => l.placeId));
  const areaLogs = new Set(logs.filter((l) => l.placeId !== undefined && choices.areaOnly.has(l.placeId)).map((l) => l.id));

  const trip = { ...contents.trip };
  delete trip.importedFrom;
  const after: TripContents = {
    ...contents,
    trip,
    places: contents.places.filter((p) => !onlyHidden.has(p.id)).map((p) => (choices.areaOnly.has(p.id) ? areaOnlyPlace(p) : p)),
    logs: logs.map(unmarked),
    photos: photos.map((p) => unmarked(areaLogs.has(p.logId) ? areaOnlyPhoto(p) : p)),
  };
  if (partial) delete after.removed;
  return {
    contents: withGroups(after, keepGroups(contents, after)),
    partial,
    approximatePhotos: photos.filter((p) => areaLogs.has(p.logId)).map((p) => p.id),
  };
}

interface Item {
  id: string;
  changedAt?: number;
}

const stampOf = (item: Item) => item.changedAt ?? -Infinity;
const byId = <T extends { id: string }>(items: readonly T[]) => new Map(items.map((i) => [i.id, i]));

/** The stops the file's later version of a group lacks only because their logs are not in the file. */
function keepLeftOutStops(group: Group, device: Group, inFile: ReadonlySet<LogId>, logs: readonly Log[]): Group {
  const listed = new Set(group.logIds);
  const left = device.logIds.filter((id) => !inFile.has(id) && !listed.has(id));
  if (left.length === 0) return group;
  const all = [...group.logIds, ...left];
  const known = logs.filter((l) => all.includes(l.id)).sort(byTime);
  const present = new Set(known.map((l) => l.id));
  return { ...group, logIds: [...known.map((l) => l.id), ...all.filter((id) => !present.has(id))] };
}

/**
 * The device's version with a file's merged into it (spec/features/sync.md, "Conflicts"): sync's
 * rules, except that nothing the device holds is deleted, the device's copy is kept at the same
 * change time, and what the export changed (rounded points, private marks, stops left out) never
 * takes the place of the device's own.
 */
function mergeWithoutDeleting(device: TripContents, file: TripContents): TripContents {
  // What the device deleted at or after the file's version stays deleted, as in sync.
  const deletedHere = (kind: Removal["kind"], item: Item) => (device.removed ?? []).some((r) => r.kind === kind && r.id === item.id && r.at >= stampOf(item));
  /** The file's items that win: those changed later than the device's, and those new to it. */
  const incoming = <T extends Item>(kind: Removal["kind"], items: readonly T[], own: (item: T) => T | undefined, restore: (theirs: T, mine: T) => T): T[] =>
    items.flatMap((theirs) => {
      const mine = own(theirs);
      if (!mine) return deletedHere(kind, theirs) ? [] : [theirs];
      return stampOf(theirs) > stampOf(mine) ? [restore(theirs, mine)] : [];
    });

  const ownLogs = byId(device.logs);
  const logs = incoming("log", file.logs, (l) => ownLogs.get(l.id), (theirs, mine): Log => (mine.private ? { ...theirs, private: true } : theirs));
  const logIds = new Set([...device.logs, ...logs].map((l) => l.id));

  const ownPhotos = byId(device.photos);
  const byHash = new Map(device.photos.map((p) => [p.contentHash, p]));
  const photos = incoming("photo", file.photos, (p) => ownPhotos.get(p.id) ?? byHash.get(p.contentHash), (theirs, mine): Photo => {
    const rough = theirs.coords.kind === "present" && theirs.coords.approximate && mine.coords.kind === "present" && !mine.coords.approximate;
    return { ...theirs, ...(rough && { coords: mine.coords }), ...(mine.private && { private: true }) };
    // A photo whose log is not there is not taken: it went with a log deleted on the device.
  }).filter((p) => logIds.has(p.logId));

  const used = new Set([...device.logs, ...logs].map((l) => l.placeId));
  const ownPlaces = byId(device.places);
  // A place a log still points at comes with it, deleted before or not.
  const places = [
    ...incoming("place", file.places, (p) => ownPlaces.get(p.id), (theirs, mine) => {
      if (!theirs.approximate || mine.approximate) return theirs;
      const exact: Place = { ...theirs, lat: mine.lat, lng: mine.lng };
      delete exact.approximate;
      if (mine.providerId !== undefined) exact.providerId = mine.providerId;
      if (mine.candidates) exact.candidates = mine.candidates;
      if (mine.lookUp && exact.name === undefined) exact.lookUp = true;
      return exact;
    }),
    ...file.places.filter((p) => !ownPlaces.has(p.id) && used.has(p.id) && deletedHere("place", p)),
  ];

  const ownGroups = byId(device.groups ?? []);
  const groups = incoming("group", file.groups ?? [], (g) => ownGroups.get(g.id), (theirs) => theirs);

  const ownClocks = new Map(device.trip.cameraClocks?.map((c) => [c.camera, c]));
  const clocks = (file.trip.cameraClocks ?? []).filter((c) => {
    const mine = ownClocks.get(c.camera);
    return !mine || (c.changedAt ?? -Infinity) > (mine.changedAt ?? -Infinity);
  });
  const trip = { ...(stampOf(file.trip) > stampOf(device.trip) ? file.trip : device.trip), cameraClocks: clocks };

  // With no removal records, sync's merge removes nothing.
  const own = { ...device };
  delete own.removed;
  const merged = mergeTrip(own, { trip, places, logs, photos, ...(groups.length > 0 && { groups }) });

  const inFile = new Set(file.logs.map((l) => l.id));
  const later = byId(groups);
  const kept = merged.groups?.map((g) => {
    const mine = ownGroups.get(g.id);
    return mine && later.has(g.id) ? keepLeftOutStops(g, mine, inFile, merged.logs) : g;
  });

  // Where the trip was imported from is the device's to say.
  const result: TripContents = { ...merged, trip: { ...merged.trip }, ...(device.removed && { removed: device.removed }) };
  delete result.trip.importedFrom;
  if (device.trip.importedFrom) result.trip.importedFrom = device.trip.importedFrom;
  // The file may have moved a photo out of a log private on the device.
  return keepPrivate(device, withGroups(result, kept));
}

/** A partial file and a whole one merge alike, since neither deletes anything. */
export const mergeShared: (device: TripContents, file: TripContents, partial: boolean) => TripContents = mergeWithoutDeleting;

/** What replacing the device's version with the file's loses, for the confirm. */
export function missingFrom(device: TripContents, file: TripContents): { logs: number; photos: number; approximatePlaces: number } {
  const logs = new Set(file.logs.map((l) => l.id));
  const photos = new Set(file.photos.map((p) => p.contentHash));
  const rough = new Set(file.places.filter((p) => p.approximate).map((p) => p.id));
  return {
    logs: device.logs.filter((l) => !logs.has(l.id)).length,
    photos: device.photos.filter((p) => !photos.has(p.contentHash)).length,
    approximatePlaces: device.places.filter((p) => !p.approximate && rough.has(p.id)).length,
  };
}
