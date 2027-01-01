/**
 * Places a short walk apart (spec/features/photo-import.md, "Places a short walk apart", "Places to
 * check"): points of interest keep apart what the distance rule put together, never the other way.
 * Asking the service is a provider's job; this decides what its answers mean.
 */
import { distanceMeters } from "./distance";
import { placeLog } from "./edit";
import { Plan, byShotTime, vouches, type ImportResult, type TripContents } from "./import";
import { mergeChosen } from "./merge";
import type { Log, LogId, Photo, Place, PlaceId, PoiCandidate } from "./model";
import { isCloseEnough } from "./place-names";

/** The one point of interest clearly at a point: exactly one within the naming rule's distance. */
export function clearNearest(candidates: readonly PoiCandidate[]): PoiCandidate | undefined {
  const close = candidates.filter(isCloseEnough);
  return close.length === 1 ? close[0] : undefined;
}

type Known = { kind: "known"; poi: string } | { kind: "none" } | { kind: "ask" };

/**
 * What the trip already says of a place's clear nearest point of interest, as its provider
 * identifier: "none" when it has no clear one and is not to be asked about, "ask" when only the
 * service can tell.
 */
export function knownNearest(place: Place): Known {
  if (place.providerId !== undefined) return { kind: "known", poi: place.providerId };
  // A named place's candidates are ignored (spec/concepts.md, "Place").
  if (place.name) return { kind: "ask" };
  if (place.candidates && place.candidates.length > 0) {
    const clear = clearNearest(place.candidates);
    return clear ? { kind: "known", poi: clear.providerId } : { kind: "none" };
  }
  return place.lookUp === true && place.noNameNeeded !== true ? { kind: "ask" } : { kind: "none" };
}

/** What was found near the visits' points, by their index, and near places. */
export interface ApartAnswers {
  joins: ReadonlyMap<number, readonly PoiCandidate[]>;
  places: ReadonlyMap<PlaceId, readonly PoiCandidate[]>;
}

/**
 * Gives each visit of `joins` a place of its own where it and the place it was put at each have one
 * clear nearest point of interest and the two differ. Only the visit's photos move. Returns
 * `contents` itself when nothing is split.
 */
export function splitApart(contents: TripContents, joins: ImportResult["joins"], answers: ApartAnswers, newPlaceId: () => PlaceId, newLogId: () => LogId): TripContents {
  const byPoi = new Map<string, Place>();
  const target = new Map<string, PlaceId>();
  joins.forEach((join, i) => {
    const existing = contents.places.find((p) => p.id === join.placeId);
    const visit = clearNearest(answers.joins.get(i) ?? []);
    if (!existing || !visit) return;
    const answer = answers.places.get(existing.id);
    const known = knownNearest(existing);
    const poi = answer ? clearNearest(answer)?.providerId : known.kind === "known" ? known.poi : undefined;
    if (poi === undefined || poi === visit.providerId) return;
    let place = byPoi.get(visit.providerId);
    if (!place) {
      place = { id: newPlaceId(), tripId: existing.tripId, lat: join.lat, lng: join.lng, name: visit.name, providerId: visit.providerId, source: "inferred", apartFrom: existing.id };
      byPoi.set(visit.providerId, place);
    }
    for (const id of join.photoIds) target.set(id, place.id);
  });
  if (byPoi.size === 0) return contents;

  const logs = new Map(contents.logs.map((l) => [l.id, l]));
  const made: Log[] = [];
  const moved = new Map<string, LogId>();
  const retimed = (log: Log, held: readonly Photo[]): Log => {
    const [first] = [...held].sort(byShotTime);
    return first && !log.timeSetByUser ? { ...log, time: first.time } : log;
  };
  for (const source of contents.logs) {
    const own = contents.photos.filter((p) => p.logId === source.id);
    const leaving = new Map<PlaceId, Photo[]>();
    for (const p of [...own].sort(byShotTime)) {
      const to = target.get(p.id);
      if (to !== undefined) leaving.set(to, [...(leaving.get(to) ?? []), p]);
    }
    if (leaving.size === 0) continue;
    const staying = own.filter((p) => !target.has(p.id));
    // A log holding nothing else moves itself, so no log is left without its photos.
    let whole = staying.length === 0;
    for (const [placeId, photos] of leaving) {
      if (whole) {
        logs.set(source.id, retimed({ ...source, placeId }, photos));
        whole = false;
        continue;
      }
      const [first] = photos;
      if (!first) continue;
      const log: Log = { id: newLogId(), tripId: source.tripId, time: first.time, createdAt: source.createdAt, placeId };
      made.push(log);
      for (const p of photos) moved.set(p.id, log.id);
    }
    if (staying.length > 0) logs.set(source.id, retimed(source, staying));
  }
  return {
    ...contents,
    places: [...contents.places, ...byPoi.values()],
    logs: [...contents.logs.map((l) => logs.get(l.id) ?? l), ...made],
    photos: contents.photos.map((p) => {
      const logId = moved.get(p.id);
      return logId ? { ...p, logId } : p;
    }),
  };
}

/** A place an import kept apart, and the place it was kept apart from. */
export interface PlaceToCheck {
  place: Place;
  other: Place;
  meters: number;
}

type Listed = Pick<TripContents, "places" | "logs"> & { photos: readonly Pick<Photo, "logId">[] };

/** The rows of "Places to check", in the order of the place kept apart's first log. */
export function placesToCheck(contents: Listed): PlaceToCheck[] {
  const withPhotos = new Set(contents.photos.map((p) => p.logId));
  return contents.places
    .flatMap((place) => {
      const other = contents.places.find((p) => p.id === place.apartFrom);
      const [first] = contents.logs.filter((l) => l.placeId === place.id && withPhotos.has(l.id)).sort(byTime);
      return other && first ? [{ first, row: { place, other, meters: distanceMeters(place.lat, place.lng, other.lat, other.lng) } }] : [];
    })
    .sort((a, b) => byTime(a.first, b.first))
    .map(({ row }) => row);
}

/** "Keep apart": the two stay two places, and nothing is left to check. */
export function keepApart(contents: TripContents, placeId: PlaceId): TripContents {
  if (!contents.places.some((p) => p.id === placeId && p.apartFrom !== undefined)) return contents;
  return { ...contents, places: contents.places.map((p) => (p.id === placeId ? checked(p) : p)) };
}

/**
 * "Same place": every log of the other place moves to `keep` as a move of a log's place does, the
 * other place goes, and each moved log joins a log there as a visit would.
 */
export function joinPlaces(contents: TripContents, placeId: PlaceId, keep: PlaceId): TripContents {
  const apartFrom = contents.places.find((p) => p.id === placeId)?.apartFrom;
  if (apartFrom === undefined || (keep !== placeId && keep !== apartFrom)) throw new Error(`place ${placeId} cannot be joined into ${keep}`);
  const gone = keep === placeId ? apartFrom : placeId;
  const moved = contents.logs.filter((l) => l.placeId === gone).sort(byTime);
  const repointed = moved.reduce((c, l) => placeLog(c, l.id, { kind: "existing", id: keep }, keep), contents);
  let result: TripContents = { ...repointed, places: repointed.places.filter((p) => p.id !== gone).map((p) => (p.id === placeId ? checked(p) : p)) };

  const waiting = new Set(moved.map((l) => l.id));
  for (const { id } of moved) {
    waiting.delete(id);
    const into = logToJoin(result, id, keep, waiting);
    if (into !== undefined) result = mergeChosen(result, [id, into], keep).contents;
  }
  return result;
}

/**
 * The log at `placeId` the moved log `id` joins, by the rule for a visit's photos ("One log per
 * visit"). Moved logs still `waiting` their turn are left aside, as later visits are in an import.
 */
function logToJoin(contents: TripContents, id: LogId, placeId: PlaceId, waiting: ReadonlySet<LogId>): LogId | undefined {
  const log = contents.logs.find((l) => l.id === id);
  if (!log || log.timeSetByUser) return undefined;
  const aside = new Set([id, ...waiting]);
  const plan = new Plan({ ...contents, logs: contents.logs.filter((l) => !aside.has(l.id)), photos: contents.photos.filter((p) => !aside.has(p.logId)) }, [], 0);
  const visit = contents.photos.filter((p) => p.logId === id && vouches(p)).sort(byShotTime);
  return plan.joinableLog(visit, placeId, plan.stops([]));
}

/** The place without its mark of being kept apart, absent rather than undefined. */
function checked(place: Place): Place {
  const next = { ...place };
  delete next.apartFrom;
  return next;
}

/** Orders logs by instant, then by creation, then by id, as the timeline does. */
function byTime(a: Log, b: Log): number {
  return a.time.instant - b.time.instant || a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
