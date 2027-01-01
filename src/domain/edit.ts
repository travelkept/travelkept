/**
 * What the user does to a log by hand (spec/features/timeline.md, "Editing a log"; photo-import.md,
 * "Dealing with the to-do list"; map.md, "Editing a place"). Every function changes only the
 * records the edit is about, so a later sync can let each win on its own (sync.md, "Conflicts").
 */
import { matchingPlace, type PlaceCandidate } from "./add-place";
import { groupsAfterTypedTime, keepGroups, withGroups } from "./groups";
import { photoOf, placeFromNeighbours, type PhotoReading, type TripContents } from "./import";
import type { Log, LogId, Photo, PhotoId, Place, PlaceId, TodoReason } from "./model";
import type { LocalTime } from "./time";

/**
 * Where a log goes: a place the trip has, a point picked on the map, or a place found by the
 * search field (a search result, or what a link or coordinates give), with its name and source.
 */
export type PlaceChoice =
  | { kind: "existing"; id: PlaceId }
  | { kind: "point"; lat: number; lng: number }
  | { kind: "candidate"; place: PlaceCandidate };

/** Everything the edit form saves at once. */
export interface LogEdit {
  logId: LogId;
  /** "photos" goes back to following the log's first photo; "kept" leaves the time alone. */
  time: { kind: "kept" } | { kind: "photos" } | { kind: "user"; time: LocalTime };
  place: { kind: "kept" } | PlaceChoice;
  /**
   * Renames the place the log ends up at; an empty name leaves it unnamed. `providerId` comes with
   * a name taken from a map service's candidate and not changed since, and the place takes it; a
   * name the user wrote comes without one and the place keeps the identifier it has.
   */
  placeName?: { name: string | undefined; providerId?: string };
  /** The log's own title as typed; blank, or none typed, leaves the log without one. Left alone when absent. */
  title?: string;
  description?: string;
  /** Photos of this log to move, each group to an existing log or to a new one at the log's place. */
  /** A new log is at the source's place as the form leaves it, or at `place` when one is chosen. */
  moves: { photoIds: PhotoId[]; to: { kind: "log"; id: LogId } | { kind: "new"; place?: PlaceChoice } }[];
  /**
   * Photos chosen to add by hand, as read: new ones are made, ones already in the trip move here
   * (spec/features/timeline.md, "Adding photos"). Each stays in the log the user chose, whatever
   * its own coordinates say.
   */
  add?: PhotoReading[];
  /**
   * Photos of this log to remove from the trip (spec/features/timeline.md, "Removing photos"). A
   * log left with none, and none added, stays as a log written by hand.
   */
  remove?: PhotoId[];
}

/** What Save does with one photo chosen to add, as the form's line for it says. */
export type AddedFate =
  | { kind: "new" }
  | { kind: "here" }
  /** Chosen more than once: only its first choice counts. */
  | { kind: "twice" }
  | { kind: "moves"; from: LogId }
  /** It is, with the photos chosen with it, all that its log has: a log keeps at least one photo. */
  | { kind: "refused"; from: LogId };

/**
 * One fate per content hash chosen, in the order chosen, worked out from the trip as saved: the
 * form's own moves do not count, so a photo of the log selected to move is still "here".
 */
export function addedPhotoFate(contents: TripContents, logId: LogId, hashes: readonly string[]): AddedFate[] {
  const inTrip = new Map(contents.photos.map((p) => [p.contentHash, p]));
  const firsts = hashes.filter((h, i) => hashes.indexOf(h) === i);
  const leaving = (from: LogId) => firsts.filter((h) => inTrip.get(h)?.logId === from).length;
  return hashes.map((hash, i): AddedFate => {
    if (hashes.indexOf(hash) !== i) return { kind: "twice" };
    const have = inTrip.get(hash);
    if (!have) return { kind: "new" };
    if (have.logId === logId) return { kind: "here" };
    const left = contents.photos.filter((p) => p.logId === have.logId).length - leaving(have.logId);
    return left > 0 ? { kind: "moves", from: have.logId } : { kind: "refused", from: have.logId };
  });
}

/**
 * Applies a whole edit form. Throws for what the form never offers: a log or photo that is not
 * there, and a move that would leave a log with no photo ("a log keeps at least one photo").
 * `now` is the creation time of the logs a move makes.
 */
export function editLog(contents: TripContents, edit: LogEdit, ids: { newPlace: () => PlaceId; newLog: () => LogId }, now: number): TripContents {
  const source = find(contents.logs, edit.logId, "log");
  const own = contents.photos.filter((p) => p.logId === source.id);
  const moved = new Set<PhotoId>();
  for (const move of edit.moves) {
    if (move.to.kind === "log" && move.to.id === source.id) throw new Error("photos cannot move to the log they are in");
    if (move.to.kind === "log") find(contents.logs, move.to.id, "log");
    for (const id of move.photoIds) {
      if (!own.some((p) => p.id === id)) throw new Error(`photo ${id} is not in log ${source.id}`);
      if (moved.has(id)) throw new Error(`photo ${id} is moved twice`);
      moved.add(id);
    }
  }
  const removing = new Set<PhotoId>();
  for (const id of edit.remove ?? []) {
    if (!own.some((p) => p.id === id)) throw new Error(`photo ${id} is not in log ${source.id}`);
    if (moved.has(id)) throw new Error(`photo ${id} is both moved and removed`);
    removing.add(id);
  }
  if (moved.size > 0 && moved.size >= own.length - removing.size) throw new Error("a log keeps at least one photo");

  // Photos added by hand: new ones are made, ones the trip has move here. Chosen in any order, the
  // result is the same.
  const chosen = edit.add ?? [];
  const fates = addedPhotoFate(contents, source.id, chosen.map((r) => r.contentHash));
  const fresh: Photo[] = [];
  const taken = new Map<PhotoId, LogId>();
  chosen.forEach((reading, i) => {
    const fate = fates[i];
    if (fate?.kind === "refused") throw new Error("a log keeps at least one photo");
    if (fate?.kind === "new") fresh.push(photoOf(reading, contents.trip, source.id));
    const have = contents.photos.find((p) => p.contentHash === reading.contentHash);
    if (fate?.kind === "moves" && have) taken.set(have.id, fate.from);
  });
  fresh.sort((a, b) => a.time.instant - b.time.instant || (a.contentHash < b.contentHash ? -1 : 1));
  const addedAny = fresh.length > 0 || taken.size > 0;
  // Every photo removed and none coming in: the log is left as one written by hand.
  const emptied = own.length > 0 && removing.size === own.length && !addedAny;

  // Place: the form's choice, then the name given to whichever place the log ends up at.
  let places = contents.places;
  /** The place a choice is, adding the new place it makes to `places`. */
  const placeOf = (choice: PlaceChoice): PlaceId => {
    if (choice.kind === "existing") return find(places, choice.id, "place").id;
    if (choice.kind === "point") {
      const picked = placeAtPoint(contents, choice);
      if (picked) return picked.id;
      const id = ids.newPlace();
      places = [...places, { id, tripId: contents.trip.id, lat: choice.lat, lng: choice.lng, source: "manual" }];
      return id;
    }
    // Against the places made so far too, so two choices of one result make one place.
    const found = placeForCandidate({ ...contents, places }, choice.place);
    if (found) return found.id;
    const id = ids.newPlace();
    const { lat, lng, name, providerId, source } = choice.place;
    const text = name?.trim();
    places = [...places, { id, tripId: contents.trip.id, lat, lng, source, ...(text && { name: text }), ...(providerId !== undefined && { providerId }) }];
    return id;
  };
  const placeId = edit.place.kind === "kept" ? source.placeId : placeOf(edit.place);
  const newPlaceId = placeId !== undefined && placeId !== source.placeId ? placeId : undefined;
  const placeChanged = newPlaceId !== undefined;
  if (edit.placeName && placeId !== undefined) places = renamed(places, placeId, edit.placeName.name, edit.placeName.providerId);

  // The source log itself.
  let next: Log = source;
  // A log has a place or a place to find, never both: giving it a place drops the place to find.
  if (newPlaceId !== undefined) next = { ...omit(withoutReason(next, "no-place"), "toFind"), placeId: newPlaceId, placeSetByUser: true };
  if (edit.description !== undefined && edit.description !== (source.description ?? "")) {
    const rest = omit(next, "description");
    next = edit.description === "" ? rest : { ...rest, description: edit.description };
  }
  if (edit.title !== undefined) {
    const title = edit.title.trim();
    if (title !== (source.title ?? "")) {
      const rest = omit(next, "title");
      next = title === "" ? rest : { ...rest, title };
    }
  }
  if (edit.time.kind === "user") next = { ...withoutReason(next, "time-from-file"), time: edit.time.time, timeSetByUser: true };
  if (edit.time.kind === "photos") {
    next = omit(next, "timeSetByUser");
  }

  // Moves: which log each moved photo goes to, and the logs made for the ones going to a new log.
  const destination = new Map<PhotoId, LogId>();
  const joined = new Set<LogId>();
  const made: Log[] = [];
  for (const move of edit.moves) {
    if (move.photoIds.length === 0) continue;
    let to: LogId;
    if (move.to.kind === "log") {
      to = move.to.id;
      joined.add(to);
    } else if (move.to.place) {
      // At a place the user chose for these photos: theirs, so it vouches in later imports.
      to = ids.newLog();
      made.push({
        id: to,
        tripId: contents.trip.id,
        time: earliest(own.filter((p) => move.photoIds.includes(p.id))).time,
        createdAt: now,
        placeId: placeOf(move.to.place),
        placeSetByUser: true,
        photosSetByUser: true,
      });
    } else {
      to = ids.newLog();
      // At the place the form leaves the source at; on the list for no place when it has none.
      made.push({
        id: to,
        tripId: contents.trip.id,
        time: earliest(own.filter((p) => move.photoIds.includes(p.id))).time,
        createdAt: now,
        ...(placeId !== undefined && { placeId }),
        // Still a place to find, so the new log joins the same row of the to-do list.
        ...(placeId === undefined && source.toFind && { toFind: source.toFind }),
        // The user's decision about the place goes with the photos split off.
        ...(placeId !== undefined && next.placeSetByUser && { placeSetByUser: true as const }),
        ...(placeId === undefined && (source.todo ?? []).includes("no-place") && { todo: ["no-place" as const] }),
        photosSetByUser: true,
      });
    }
    for (const id of move.photoIds) destination.set(id, to);
  }
  for (const id of taken.keys()) destination.set(id, source.id);
  if (destination.size > 0 || addedAny || removing.size > 0) next = { ...next, photosSetByUser: true };
  if (emptied) {
    // It keeps its time and place as the user's, so it vouches in later imports, and it is never
    // marked for the to-do list, as a log written by hand is not.
    next = { ...omit(next, "todo"), timeSetByUser: true, ...(next.placeId !== undefined && { placeSetByUser: true as const }) };
  }
  // A log written by hand keeps its time, and its place, as the user's once photos come into it.
  if (addedAny && own.length === 0 && edit.time.kind !== "photos") {
    next = { ...next, timeSetByUser: true, ...(next.placeId !== undefined && { placeSetByUser: true as const }) };
  }

  // A photo moved, or one whose log changed place, is no longer a guess.
  const photos = contents.photos.map((p) => {
    const to = destination.get(p.id);
    if (to === undefined && !(placeChanged && p.logId === source.id)) return p;
    const rest = omit(p, "estimated");
    return to === undefined ? rest : { ...rest, logId: to };
  });
  const allPhotos: Photo[] = [...photos.filter((p) => !removing.has(p.id)), ...fresh];

  // A time the user sets on a log with no place and no coordinates anywhere in it places it by the
  // photos around that time, as an estimate (spec/features/photo-import.md, "A time the user sets
  // on a log with no place"). Not the user's own place, so it is no voucher for later imports.
  const held = allPhotos.filter((p) => p.logId === source.id);
  if (edit.time.kind === "user" && source.placeId === undefined && !source.toFind && own.length > 0 && held.length > 0 && held.every((p) => p.coords.kind !== "present")) {
    const guess = placeFromNeighbours({ ...contents, places, logs: contents.logs.map((l) => (l.id === source.id ? next : l)), photos: allPhotos }, edit.time.time.instant);
    if (guess !== undefined) {
      next = { ...withoutReason(next, "no-place"), placeId: guess };
      for (const p of held) allPhotos[allPhotos.indexOf(p)] = { ...p, estimated: "set-time" };
    }
  }

  // Logs photos joined keep their own place and marks; one written by hand keeps its time and its
  // place as the user's, so it keeps vouching.
  const changes = new Map<LogId, Log>([[source.id, next]]);
  // The logs photos were taken from: the user moved their photos.
  const left = new Set(taken.values());
  for (const id of left) changes.set(id, { ...find(contents.logs, id, "log"), photosSetByUser: true });
  for (const id of joined) {
    const log = changes.get(id) ?? find(contents.logs, id, "log");
    const written = !contents.photos.some((p) => p.logId === id);
    changes.set(id, { ...log, photosSetByUser: true, ...(written && { timeSetByUser: true as const, ...(log.placeId !== undefined && { placeSetByUser: true as const }) }) });
  }

  // A log's time follows its earliest photo unless the user set it.
  const followed = (l: Log): Log => {
    const mine = allPhotos.filter((p) => p.logId === l.id);
    if (l.timeSetByUser || mine.length === 0) return l;
    const first = earliest(mine);
    // Adding photos is what makes "time may be wrong" come or go with the photo the time follows.
    // Removing the photo the time followed does the same.
    const touched = (addedAny && (l.id === source.id || left.has(l.id))) || (removing.size > 0 && l.id === source.id && earliest(own).id !== first.id);
    const marked = touched ? markedForTime(l, first) : l;
    return first.time.instant === marked.time.instant ? marked : { ...marked, time: first.time };
  };
  const retimes = (id: LogId) => destination.size > 0 || addedAny || (removing.size > 0 && id === source.id) || (edit.time.kind === "photos" && id === source.id);
  // A log whose chosen cover left it goes back to the rule (spec/features/timeline.md, "A log's own cover").
  const uncovered = (l: Log): Log => (changes.has(l.id) && l.cover !== undefined && !allPhotos.some((p) => p.id === l.cover && p.logId === l.id) ? omit(l, "cover") : l);
  const logs = [...contents.logs.map((l) => changes.get(l.id) ?? l), ...made].map((l) => uncovered((changes.has(l.id) || made.includes(l)) && retimes(l.id) ? followed(l) : l));

  const unchanged = logs.every((l, i) => l === contents.logs[i] || i >= contents.logs.length) && places === contents.places && allPhotos.length === contents.photos.length && allPhotos.every((p, i) => p === contents.photos[i]);
  if (unchanged && made.length === 0) return contents;
  const after: TripContents = { ...contents, places, logs, photos: allPhotos };
  return withGroups(after, edit.time.kind === "user" ? groupsAfterTypedTime(contents, after, source.id) : keepGroups(contents, after));
}

/** Renames a place, keeping its coordinates and its source. An empty name leaves it unnamed. */
export function renamePlace(contents: TripContents, placeId: PlaceId, name: string | undefined): TripContents {
  find(contents.places, placeId, "place");
  return { ...contents, places: renamed(contents.places, placeId, name) };
}

/** How many logs are at a place: what renaming it renames. */
export function logsAtPlace(contents: TripContents, placeId: PlaceId): number {
  return contents.logs.filter((l) => l.placeId === placeId).length;
}

/** Gives a log with no place its place from the to-do list, and clears its "no place" reason. */
export function placeLog(contents: TripContents, logId: LogId, place: PlaceChoice, newPlaceId: PlaceId): TripContents {
  const refuse = (): never => {
    throw new Error("placing a log makes no new log");
  };
  return editLog(contents, { logId, time: { kind: "kept" }, place, moves: [] }, { newPlace: () => newPlaceId, newLog: refuse }, 0);
}

/** "Time is right": clears the log's "time may be wrong" reason. The photos keep their file time. */
export function confirmTime(contents: TripContents, logId: LogId): TripContents {
  return changeLog(contents, logId, (l) => withoutReason(l, "time-from-file"));
}

/**
 * "Confirm <place>": the log's estimated photos stop being guesses, and the place becomes the
 * user's, so it vouches in later imports.
 */
export function confirmEstimates(contents: TripContents, logId: LogId): TripContents {
  const log = find(contents.logs, logId, "log");
  const photos = contents.photos.map((p) => {
    if (p.logId !== logId || p.estimated === undefined) return p;
    return omit(p, "estimated");
  });
  return { ...changeLog({ ...contents, photos }, logId, (l) => (log.placeId === undefined ? l : { ...l, placeSetByUser: true })) };
}

/**
 * The places a log can be moved to: those with a log, nearest in time first by how close their
 * nearest log is to this one, with how many logs each has. A place left with no logs is not offered,
 * as the map does not show it (spec/features/map.md, "Editing a place").
 */
export function placeChoices(contents: TripContents, logId: LogId): { place: Place; logs: number }[] {
  const at = find(contents.logs, logId, "log").time.instant;
  const nearest = new Map<PlaceId, { apart: number; logs: number }>();
  for (const l of contents.logs) {
    if (l.placeId === undefined) continue;
    const apart = Math.abs(l.time.instant - at);
    const seen = nearest.get(l.placeId);
    nearest.set(l.placeId, { apart: Math.min(apart, seen?.apart ?? Infinity), logs: (seen?.logs ?? 0) + 1 });
  }
  return contents.places
    .flatMap((place) => {
      const seen = nearest.get(place.id);
      return seen ? [{ place, logs: seen.logs, apart: seen.apart }] : [];
    })
    .sort((a, b) => a.apart - b.apart || (a.place.id < b.place.id ? -1 : 1))
    .map(({ place, logs }) => ({ place, logs }));
}

/**
 * The place a suggestion from the search field is (spec/features/timeline.md, "Searching for the
 * place to move to"): the trip's place with its provider identifier, even one left with no logs,
 * so the trip never holds one place twice; else the nearest place with a log within a few meters,
 * unless both have provider identifiers and they differ.
 */
export function placeForCandidate(contents: TripContents, candidate: PlaceCandidate): Place | undefined {
  const sameId = candidate.providerId === undefined ? undefined : contents.places.find((p) => p.providerId === candidate.providerId);
  if (sameId) return sameId;
  const withLogs = contents.places.filter((p) => logsAtPlace(contents, p.id) > 0);
  return matchingPlace(withLogs, candidate)?.place;
}

/**
 * The place a picked point is, when it is within a few meters of one the trip has a log at: the
 * user picked that place's own spot. Places with no log are not matched, as the map shows none.
 */
export function placeAtPoint(contents: TripContents, point: { lat: number; lng: number }): Place | undefined {
  const withLogs = contents.places.filter((p) => logsAtPlace(contents, p.id) > 0);
  return matchingPlace(withLogs, { ...point, source: "manual" })?.place;
}

function renamed(places: Place[], placeId: PlaceId, name: string | undefined, providerId?: string): Place[] {
  const text = name?.trim();
  return places.map((p) => {
    if (p.id !== placeId) return p;
    const rest = omit(p, "name");
    // Naming a place takes it off the to-do list and ends a "No name needed" choice; so does
    // clearing a name, which puts the place back on the list. An empty name for a place that had
    // none changes nothing, so a marked place stays marked.
    if (text) return { ...omit(omit(omit(rest, "candidates"), "lookUp"), "noNameNeeded"), name: text, ...(providerId !== undefined && { providerId }) };
    return p.name ? omit(rest, "noNameNeeded") : rest;
  });
}

function changeLog(contents: TripContents, logId: LogId, change: (l: Log) => Log): TripContents {
  find(contents.logs, logId, "log");
  return { ...contents, logs: contents.logs.map((l) => (l.id === logId ? change(l) : l)) };
}

/** The log without one reason; with no reason left it is off the to-do list. */
function withoutReason(l: Log, reason: TodoReason): Log {
  if (!l.todo?.includes(reason)) return l;
  const rest = omit(l, "todo");
  const left = l.todo.filter((r) => r !== reason);
  return left.length > 0 ? { ...rest, todo: left } : rest;
}

/** The log with one more reason, at the end of its list. */
function withReason(l: Log, reason: TodoReason): Log {
  return l.todo?.includes(reason) ? l : { ...l, todo: [...(l.todo ?? []), reason] };
}

/** The log on the to-do list for "time may be wrong" exactly when the photo its time follows has a file's time. */
export function markedForTime(l: Log, first: Photo): Log {
  return first.timeSource === "file" ? withReason(l, "time-from-file") : withoutReason(l, "time-from-file");
}

/** The photo that comes first, by time and then by content as the import orders them. */
export function earliest(photos: Photo[]): Photo {
  const [first, ...rest] = photos;
  if (!first) throw new Error("no photos");
  return rest.reduce((a, b) => (b.time.instant < a.time.instant || (b.time.instant === a.time.instant && b.contentHash < a.contentHash) ? b : a), first);
}

/** The record without one optional field, which is how a field is made absent rather than undefined. */
function omit<T extends object, K extends keyof T>(record: T, key: K): Omit<T, K> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)) as Omit<T, K>;
}

function find<T extends { id: string }>(items: readonly T[], id: string, what: string): T {
  const found = items.find((i) => i.id === id);
  if (!found) throw new Error(`no ${what} ${id}`);
  return found;
}
