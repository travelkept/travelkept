/**
 * Turning selected photos into logs and places (spec/features/photo-import.md). Reading the files
 * is the photo provider's job; this decides what the readings mean.
 */
import type { EstimateKind, Log, LogId, Photo, PhotoId, Place, PlaceId, TodoReason, Trip, TripContents } from "./model";
import type { PhotoCoords } from "./photo-coords";
import { distanceMeters } from "./distance";
import { keepGroups, withGroups } from "./groups";
import { instantFromWallClock, localDate, resolveZone, type LocalTime, type WallClock, type Zone } from "./time";

/** What the photo provider read from one file. Nothing here has been decided yet. */
export interface PhotoReading {
  /** Identifies the content, so the same photo imported twice is recognised. */
  contentHash: string;
  /** The capture time as the camera's clock showed it, if the metadata had one. */
  capturedAt?: WallClock | undefined;
  /** The zone offset recorded with the capture time, if any. */
  offset?: Zone | undefined;
  coords: PhotoCoords;
  /** The zone at the photo's coordinates, looked up by the provider. */
  coordsZone?: Zone | undefined;
  /** The file's modification instant; stands in for a missing capture time. */
  modifiedAt: number;
  /** The camera its metadata names, make and model as one text (`cameraName`), if any. */
  camera?: string | undefined;
}

export type { TripContents };

export interface ImportResult {
  /**
   * The whole trip after the import: new photos, logs and places, photos of earlier imports moved
   * into the log they now belong to, and logs left with no photos removed. Records the import did
   * not change are the same objects, in the same order; new ones follow in time order.
   */
  contents: TripContents;
  /** The photos this import added, in time order: the ones whose copies need writing. */
  newPhotoIds: PhotoId[];
  /**
   * The visits the distance rule put at a place of the trip or of an earlier visit, each with the
   * point a new place would have taken, for "Places a short walk apart" to look at.
   */
  joins: { placeId: PlaceId; photoIds: PhotoId[]; lat: number; lng: number }[];
  /** Counts of photos, never of logs (spec/features/photo-import.md, "After import"). */
  summary: {
    selected: number;
    /** New photos placed from their own coordinates. */
    placed: number;
    /** New photos without coordinates, placed from the photos around them. */
    estimated: number;
    /** New photos left without a place, on the to-do list. */
    toPlace: number;
    /** Photos already in the trip, or selected twice. */
    duplicates: number;
    /** Photos earlier imports left without a place that this one placed by estimate. */
    estimatedEarlier: number;
  };
}

// TODO: first guesses, to tune on a real trip (spec/open-questions.md, "Close enough").
/** Consecutive photos this close in place and time are one visit; the gap is also how close a visit must be to join a log at its place. */
export const VISIT_STEP_METERS = 50;
const VISIT_GAP_MS = 30 * 60_000;
/** A visit with a photo this close to an existing place is at that place. */
const NEARBY_METERS = 100;
/**
 * Neighbours at one place further apart than this may be a leaving and a coming back, as the
 * hotel in the morning and again at night, so nothing between them is estimated.
 */
const NEIGHBOURS_GAP_MS = 60 * 60_000;
/**
 * Photos that cannot be placed and are this close in time share a log, unless the trip says
 * otherwise. Shorter than a visit's gap since nothing tells apart photos taken while moving
 * (spec/open-questions.md, "The gap that groups unplaceable photos").
 */
const DEFAULT_UNPLACED_GAP_MINUTES = 5;
const unplacedGapMs = (trip: Trip) => (trip.unplacedGapMinutes ?? DEFAULT_UNPLACED_GAP_MINUTES) * 60_000;

/**
 * Adds photos to a trip (spec/features/photo-import.md, "Placing photos"): one log per visit, at
 * an existing place nearby or a new inferred one, or the log already at that place when the user
 * went nowhere else in between; a photo without coordinates into the log of its
 * neighbours' visit when they agree, marked estimated; the rest into to-do logs chained in time.
 * Photos an earlier import left unplaced are looked at again, and only those: what an earlier
 * import decided otherwise stays. `now` becomes each new log's creation time.
 *
 * Identifiers come from the photo's content, and photos are handled in time order whatever order
 * they were selected in, so the same selection always gives the same result.
 */
export function importPhotos(contents: TripContents, readings: PhotoReading[], now: number): ImportResult {
  const { trip } = contents;
  const known = new Set(contents.photos.map((p) => p.contentHash));
  const fresh = new Map<string, PhotoReading>();
  for (const r of readings) if (!known.has(r.contentHash)) fresh.set(r.contentHash, r);
  const added = [...fresh.values()].map((r) => newShot(r, trip)).sort(byShotTime);

  const plan = new Plan(contents, added, now);

  // Visits: photos whose place and time can both be trusted. Every visit's place is decided before
  // any joins, so whether a visit may join a log can see what this import's later visits vouch for.
  const joins: ImportResult["joins"] = [];
  const placed = visits(added.filter(vouches)).map((visit) => {
    const points = visit.flatMap((p) => (p.coords.kind === "present" ? [p.coords] : []));
    const near = plan.nearby(points);
    const [first] = points;
    if (near && first) joins.push({ placeId: near.id, photoIds: visit.map((p) => p.id), lat: first.lat, lng: first.lng });
    return { visit, placeId: (near ?? plan.placeAt(visit)).id };
  });
  const stops = plan.stops(placed);
  for (const { visit, placeId } of placed) {
    const logId = plan.joinableLog(visit, placeId, stops) ?? plan.newLog(visit, { placeId });
    for (const p of visit) plan.put(p, logId);
  }

  // A time from the file is often when the photo was copied, so the photo stays apart: its own log,
  // never estimated, never vouching, never chained.
  for (const p of added.filter((x) => x.timeSource === "file")) {
    const placeId = p.coords.kind === "present" ? plan.placeNear([p]).id : undefined;
    const todo: TodoReason[] = [...(placeId ? [] : ["no-place" as const]), "time-from-file"];
    plan.put(p, plan.newLog([p], { placeId, todo }));
  }

  // Photos without coordinates: new ones, and those earlier imports left on the to-do list.
  placeWithoutCoordinates(plan, [...contents.photos.filter((p) => plan.retried(p)), ...added.filter((p) => p.timeSource === "metadata" && p.coords.kind !== "present")]);

  const after = plan.result();
  const isNew = new Set<PhotoId>(added.map((p) => p.id));
  const newPhotos = after.photos.filter((p) => isNew.has(p.id));
  return {
    contents: after,
    newPhotoIds: added.map((p) => p.id),
    joins,
    summary: {
      selected: readings.length,
      placed: newPhotos.filter((p) => p.coords.kind === "present").length,
      estimated: newPhotos.filter((p) => p.estimated !== undefined).length,
      toPlace: newPhotos.filter((p) => p.coords.kind !== "present" && p.estimated === undefined).length,
      duplicates: readings.length - added.length,
      estimatedEarlier: contents.photos.filter((p) => p.estimated === undefined && plan.estimates(p)).length,
    },
  };
}

/**
 * Sets the trip's gap and chains the photos with no place again, as an import with that gap would
 * (spec/features/photo-import.md, "Dealing with the to-do list"). Only rows nobody has dealt with
 * change. It places nothing and estimates nothing: that is an import's job, and a gap change must
 * not move a photo anywhere but into another row with no place. `now` becomes the creation time of
 * any row it has to make.
 */
export function regroupUnplaced(contents: TripContents, gapMinutes: number, now: number): TripContents {
  const chosen: TripContents = { ...contents, trip: { ...contents.trip, unplacedGapMinutes: gapMinutes } };
  const plan = new Plan(chosen, [], now);
  plan.chain(contents.photos.filter((p) => plan.retried(p)).sort(byShotTime), plan.vouchers());
  return plan.result();
}

/**
 * Places photos again, as an import places the ones it left unplaced, once a camera's clock
 * correction has changed their times (spec/features/photo-import.md, "Correcting a camera's
 * clock"). `wanted` picks the photos; of those, only the ones an import may place again count: the
 * ones it left with no place, and the ones it estimated, whatever the log's place, since their
 * estimate rested on a time that was wrong. Photos in logs the user dealt with, and photos placed
 * from their own coordinates, stay. A log an import made that is left with no photos is removed.
 */
export function placeAgain(contents: TripContents, wanted: (p: Photo) => boolean, now: number): TripContents {
  const plan = new Plan(contents, [], now);
  placeWithoutCoordinates(plan, contents.photos.filter((p) => wanted(p) && (plan.retried(p) || plan.estimatedAgain(p))).sort(byShotTime));
  return plan.result();
}

/**
 * Puts photos with no coordinates of their own where their neighbours say, or chains them into
 * rows with no place (spec/features/photo-import.md, "No coordinates", "Photos that cannot be
 * placed"). `unplaced` is in no particular order.
 */
function placeWithoutCoordinates(plan: Plan, unplaced: Shot[]): void {
  const vouchers = plan.vouchers();
  plan.chain(estimateFromNeighbours(plan, unplaced, vouchers), vouchers);
}

/**
 * Puts the photos the photos around them agree on at that place, marked estimated, and returns the
 * others in time order, to be placed some other way or chained into rows with no place.
 * `unplaced` is in no particular order.
 */
export function estimateFromNeighbours(plan: Plan, unplaced: Shot[], vouchers: Vouchers): Shot[] {
  const stillUnplaced: Shot[] = [];
  // Between two logs the user wrote, the photos of one gap share a log of their own at that place.
  const betweenWritten = new Map<number, LogId>();
  const newBetween = (p: Shot, at: { placeId: PlaceId; gap: number }): LogId => {
    const logId = plan.newLog([p], { placeId: at.placeId });
    betweenWritten.set(at.gap, logId);
    return logId;
  };
  for (const p of [...unplaced].sort(byShotTime)) {
    const estimate = vouchers.agreeAround(keyOf(p));
    if (!estimate) {
      stillUnplaced.push(p);
      continue;
    }
    plan.put(p, "logId" in estimate ? estimate.logId : betweenWritten.get(estimate.gap) ?? newBetween(p, estimate), "neighbours");
  }
  return stillUnplaced;
}

const keyOf = (p: Shot) => ({ instant: p.time.instant, key: p.contentHash });

/**
 * The place the photos just before and just after a moment agree on, by the rule an import uses
 * for a photo with no coordinates, so a time the user sets places a log exactly as an import
 * would (spec/features/photo-import.md, "A time the user sets on a log with no place"). A voucher
 * at exactly `instant` counts as before it.
 */
export function placeFromNeighbours(contents: TripContents, instant: number): PlaceId | undefined {
  return new Plan(contents, [], 0).vouchers().agreeAround({ instant, key: AFTER_EVERY_KEY })?.placeId;
}

/** Sorts after every voucher's key (content hashes and log identifiers), so a tie in time puts the voucher first. */
const AFTER_EVERY_KEY = "\uffff";

/** A photo, new ones before this import gives them a log. */
export type Shot = Omit<Photo, "logId"> & { logId?: LogId };

/** The ways an import places a photo by estimate: "other" is only ever read from a newer app. */
type Estimate = Exclude<EstimateKind, "other">;

/** A photo vouches for a place when it was placed from its own coordinates, at a time it carries. */
export const vouches = (p: Shot) => p.coords.kind === "present" && p.timeSource === "metadata" && p.estimated === undefined;

/** The decisions of one import, applied to the trip only at the end. */
export class Plan {
  private readonly places: Place[];
  /** The place this pass made at each photo's point, by the photo's content. */
  private readonly madeAt = new Map<string, Place>();
  private readonly logById: Map<LogId, Log>;
  private readonly created: Log[] = [];
  /** The log each photo this import put somewhere goes to, and how its place was estimated, if it was. */
  private readonly moves = new Map<PhotoId, { logId: LogId; estimate?: Estimate }>();
  private readonly takenIds: Set<string>;
  /** Existing logs a chain of unplaced photos has kept, so a split row does not keep one twice. */
  private readonly kept = new Set<LogId>();

  constructor(
    private readonly before: TripContents,
    private readonly added: Shot[],
    private readonly now: number,
  ) {
    this.places = [...before.places];
    this.logById = new Map(before.logs.map((l) => [l.id, l]));
    this.takenIds = new Set(before.logs.map((l) => l.id));
  }

  /**
   * The place nearest to any of `points` within a short walk, among the trip's and those this pass
   * has made so far, if there is one. It makes none.
   */
  nearby(points: readonly { lat: number; lng: number }[]): Place | undefined {
    let best: { place: Place; meters: number } | undefined;
    for (const place of this.places) {
      const meters = Math.min(...points.map((c) => distanceMeters(c.lat, c.lng, place.lat, place.lng)));
      if (meters > NEARBY_METERS) continue;
      if (!best || meters < best.meters || (meters === best.meters && place.id < best.place.id)) best = { place, meters };
    }
    return best?.place;
  }

  /** The existing place nearest to any of `photos`, if within a short walk, else a new inferred one. */
  placeNear(photos: Shot[]): Place {
    return this.nearby(photos.flatMap((p) => (p.coords.kind === "present" ? [p.coords] : []))) ?? this.placeAt(photos);
  }

  /**
   * An inferred place at the first of `photos` that has coordinates, whatever places are nearby.
   * Asked again for the same first photo, as for the first part of a visit cut in two, it is the
   * same place.
   */
  placeAt(photos: Shot[]): Place {
    const [first] = photos.flatMap((p) => (p.coords.kind === "present" ? [p.coords] : []));
    const [head] = photos;
    if (!first || !head) throw new Error("a new place needs a photo with coordinates");
    const made = this.madeAt.get(head.contentHash);
    if (made) return made;
    // The trip may hold a place this photo started in an earlier pass, before it was placed again.
    let id = `place-${head.contentHash}`;
    for (let n = 2; this.places.some((p) => p.id === id); n++) id = `place-${head.contentHash}-${String(n)}`;
    const place: Place = { id: id as PlaceId, tripId: this.before.trip.id, lat: first.lat, lng: first.lng, source: "inferred" };
    this.places.push(place);
    this.madeAt.set(head.contentHash, place);
    return place;
  }

  /**
   * The log a visit joins rather than starting its own (spec/features/photo-import.md, "One log per
   * visit"): a log at its place, from an earlier import or from a visit of this one already put,
   * holding a photo that vouches with nothing in `stops` between the two vouching for another
   * place, and either within the visit's gap of it or on the log's day. A log's day is the local
   * date of its earliest photo that vouches, so a log whose time is in doubt takes no visit. Visits
   * are put in time order, so a photo this import has just put into a log carries the next visit
   * into it too. A log whose time the user set never takes one. When two logs qualify the one
   * nearest in time takes the visit, the earlier on a tie: logs are never merged with each other.
   * `standIns` are photos of the trip given a point for this pass only, as location history gives
   * them: they vouch as photos with coordinates would, so a visit joins the log an earlier one of
   * them just started. `elsewhere` also rules a photo of a log out when it says the user went
   * somewhere else between that photo and the visit, which `stops` cannot: location history's
   * stays vouch for no place of the trip.
   */
  joinableLog(
    visit: Shot[],
    placeId: PlaceId,
    stops: Stops,
    standIns: readonly Shot[] = [],
    elsewhere: (from: Shot, to: Shot, placeId: PlaceId) => boolean = () => false,
  ): LogId | undefined {
    const [first, last] = [visit[0], visit.at(-1)];
    if (!first || !last) return undefined;
    const start = first.time.instant;
    const end = last.time.instant;
    const visitDay = localDate(first.time);
    const candidates = [...this.before.photos, ...this.added, ...standIns].flatMap((p) => {
      const logId = this.logIdOf(p);
      const log = logId && this.logById.get(logId);
      return log && log.placeId === placeId && !log.timeSetByUser && vouches(p) ? [{ p, log }] : [];
    });
    const earliest = new Map<LogId, Shot>();
    for (const { p, log } of candidates) {
      const e = earliest.get(log.id);
      if (!e || byShotTime(p, e) < 0) earliest.set(log.id, p);
    }
    let best: { log: Log; apart: number } | undefined;
    for (const { p, log } of candidates) {
      const t = p.time.instant;
      const apart = t < start ? start - t : t > end ? t - end : 0;
      const logFirst = earliest.get(log.id);
      const sameDay = logFirst !== undefined && localDate(logFirst.time) === visitDay;
      if (apart > VISIT_GAP_MS && !sameDay) continue;
      if (t < start ? stops.elsewhereBetween(t, start, placeId) || elsewhere(p, first, placeId) : t > end && (stops.elsewhereBetween(end, t, placeId) || elsewhere(last, p, placeId))) continue;
      if (!best || apart < best.apart || (apart === best.apart && byTime(log, best.log) < 0)) best = { log, apart };
    }
    return best?.log.id;
  }

  /**
   * Where the user was, at each moment something vouches for it: photos of the trip placed from
   * their own coordinates, this import's visits at the places `placed` gives them, and logs the
   * user placed by hand.
   */
  stops(placed: { visit: Shot[]; placeId: PlaceId }[]): Stops {
    const existing = this.before.photos.filter(vouches).flatMap((p) => {
      const placeId = this.logById.get(p.logId)?.placeId;
      return placeId ? [{ instant: p.time.instant, placeId }] : [];
    });
    const added = placed.flatMap(({ visit, placeId }) => visit.map((p) => ({ instant: p.time.instant, placeId })));
    const byUser = this.userPlaced().map((l) => ({ instant: l.time.instant, placeId: l.placeId }));
    return new Stops([...existing, ...added, ...byUser]);
  }

  /**
   * Logs that vouch for their place at their own time: ones with a place and no photos, which the
   * user wrote by hand, and ones whose place the user set or confirmed (spec/features/photo-import.md,
   * "No coordinates"). A written log never takes photos from an import, which is what keeps it
   * vouching; one with photos can still take them, and keeps its place.
   */
  private userPlaced(): (Log & { placeId: PlaceId; written: boolean })[] {
    const withPhotos = new Set(this.before.photos.map((p) => p.logId));
    return this.before.logs.flatMap((l) => {
      const written = !withPhotos.has(l.id);
      return l.placeId && (written || l.placeSetByUser) ? [{ ...l, placeId: l.placeId, written }] : [];
    });
  }

  /** Puts photos that cannot be placed into logs, a chain each; `chains` says where a chain ends. */
  chain(photos: Shot[], vouchers: Vouchers): void {
    for (const chain of chains(photos, vouchers, unplacedGapMs(this.before.trip))) {
      const logId = this.earliestLogOf(chain) ?? this.newLog(chain, { todo: ["no-place"] });
      for (const p of chain) this.put(p, logId);
    }
  }

  /** Whether the user has decided nothing in `log`: no words, cover, time, place or photos set by hand. */
  private static undealt(log: Log): boolean {
    // A log with a description, a title, a chosen cover or any mark of the user's own holds what
    // they decided (spec/concepts.md, "Invariants"); none gives up photos.
    return !log.description && !log.title && !log.cover && !log.timeSetByUser && !log.placeSetByUser && !log.photosSetByUser;
  }

  /** Whether `p` is a photo an earlier import left unplaced, in a log the user has not dealt with. */
  retried(p: Photo): boolean {
    const log = this.logById.get(p.logId);
    // A log without the "no-place" mark was dealt with by the user.
    return (
      p.coords.kind !== "present" &&
      p.timeSource === "metadata" &&
      p.estimated === undefined &&
      log !== undefined &&
      log.placeId === undefined &&
      Plan.undealt(log) &&
      (log.todo ?? []).includes("no-place")
    );
  }

  /**
   * Whether `p` is a photo an earlier import estimated, in a log the user has not dealt with,
   * wherever that log is. Only a correction of a camera's clock places these again; an import never
   * does (spec/features/photo-import.md, "Later imports fill in, never undo").
   */
  estimatedAgain(p: Photo): boolean {
    const log = this.logById.get(p.logId);
    return p.coords.kind !== "present" && p.timeSource === "metadata" && p.estimated !== undefined && log !== undefined && Plan.undealt(log);
  }

  /**
   * Everything that vouches for a place at a time: photos placed from their own coordinates, this
   * import's included, and the logs the user placed (see `userPlaced`). Since no import puts
   * photos into a log written by hand, it stays a voucher in every later import.
   */
  vouchers(): Vouchers {
    const fromPhotos = [...this.before.photos, ...this.added].filter(vouches).flatMap((p) => {
      const logId = this.logIdOf(p);
      const placeId = logId && this.logById.get(logId)?.placeId;
      return logId && placeId ? [{ instant: p.time.instant, key: p.contentHash, placeId, logId, written: false }] : [];
    });
    const byUser = this.userPlaced().map((l) => ({ instant: l.time.instant, key: l.id, placeId: l.placeId, logId: l.id, written: l.written }));
    return new Vouchers([...fromPhotos, ...byUser]);
  }

  /**
   * The earliest existing log with no place holding photos of `chain` that no earlier chain kept:
   * photos chained again stay in the earlier row's log rather than start another. A log with a
   * place is never a row: photos an estimate gave up (after a clock correction) leave it.
   */
  earliestLogOf(chain: Shot[]): LogId | undefined {
    const logs = chain.flatMap((p) => (p.logId ? (this.logById.get(p.logId) ?? []) : [])).filter((l) => l.placeId === undefined && !this.kept.has(l.id));
    const [earliest] = logs.sort(byTime);
    if (earliest) this.kept.add(earliest.id);
    return earliest?.id;
  }

  /** A new log for `photos`, whose first decides its time and identifier. */
  newLog(photos: Shot[], fields: { placeId?: PlaceId | undefined; todo?: TodoReason[] }): LogId {
    const [first] = photos;
    if (!first) throw new Error("a new log needs a photo");
    let id = `log-${first.contentHash}`;
    for (let n = 2; this.takenIds.has(id); n++) id = `log-${first.contentHash}-${String(n)}`;
    this.takenIds.add(id);
    const log: Log = { id: id as LogId, tripId: this.before.trip.id, time: first.time, createdAt: this.now, ...(fields.placeId && { placeId: fields.placeId }), ...(fields.todo && { todo: fields.todo }) };
    this.created.push(log);
    this.logById.set(log.id, log);
    return log.id;
  }

  put(p: Shot, logId: LogId, estimate?: Estimate): void {
    this.moves.set(p.id, { logId, ...(estimate && { estimate }) });
  }

  /** Whether this import estimated `p`'s place. */
  estimates(p: Shot): boolean {
    return this.moves.get(p.id)?.estimate !== undefined;
  }

  private logIdOf(p: Shot): LogId | undefined {
    return this.moves.get(p.id)?.logId ?? p.logId;
  }

  /** The trip with every decision applied. */
  result(): TripContents {
    const placed = (p: Shot): Photo => {
      const logId = this.logIdOf(p);
      if (!logId) throw new Error(`photo ${p.id} was given no log`);
      const estimate = this.moves.get(p.id)?.estimate;
      if (!this.moves.has(p.id) || (logId === p.logId && estimate === undefined && p.estimated === undefined)) return p as Photo;
      // Placed again, a photo keeps no estimate it no longer has.
      const moved: Photo = { ...p, logId };
      delete moved.estimated;
      return estimate ? { ...moved, estimated: estimate } : moved;
    };
    const photos = [...this.before.photos.map(placed), ...this.added.map(placed)];

    // Logs a photo moved into or out of; the others are left exactly as they were.
    const changed = new Set<LogId>();
    for (const p of [...this.before.photos, ...this.added]) {
      const to = this.logIdOf(p);
      if (to === undefined || to === p.logId) continue;
      changed.add(to);
      if (p.logId) changed.add(p.logId);
    }
    const earliest = new Map<LogId, Photo>();
    for (const p of photos) {
      const e = earliest.get(p.logId);
      if (!e || byShotTime(p, e) < 0) earliest.set(p.logId, p);
    }
    // A log's time is its earliest photo's unless the user set it (spec/concepts.md, "Photo").
    const retimed = (l: Log): Log => {
      const first = earliest.get(l.id);
      return changed.has(l.id) && !l.timeSetByUser && first && first.time !== l.time ? { ...l, time: first.time } : l;
    };
    // Only logs an earlier import made for photos it could not place give up photos, so a log
    // emptied here holds nothing the user wrote, and goes.
    // TODO: once sync exists, a removed log, here and when regrouping rows with no place, needs a
    // deletion record so other devices drop it too (spec/features/sync.md, "Conflicts").
    const kept = this.before.logs.filter((l) => !changed.has(l.id) || earliest.has(l.id));
    const logs = [...kept, ...this.created.sort(byTime)].map(retimed);
    const after: TripContents = { ...this.before, places: this.places, logs, photos };
    return withGroups(after, keepGroups(this.before, after));
  }
}

/** Photos and hand-placed logs that vouch for a place, in time order. */
export class Vouchers {
  private readonly all: Voucher[];

  constructor(all: Voucher[]) {
    this.all = [...all].sort(byVoucherOrder);
  }

  /**
   * Where a photo without coordinates goes by estimate, when the nearest voucher before it and the
   * nearest after it are at the same place and at most an hour apart: the earlier one's log, or the
   * later one's when the earlier is a log the user wrote. An import never puts photos into a log
   * the user wrote, which is what keeps it vouching in later imports, so when both are, the photo
   * needs a new log at that place, shared by the photos of the same `gap`. A burst of photos
   * without coordinates between the two is judged as a whole, since only vouchers count.
   */
  agreeAround(p: { instant: number; key: string }): { logId: LogId; placeId: PlaceId } | { placeId: PlaceId; gap: number } | undefined {
    const i = this.indexOf(p);
    const before = this.all[i - 1];
    const after = this.all[i];
    if (!before || !after || before.placeId !== after.placeId) return undefined;
    if (after.instant - before.instant > NEIGHBOURS_GAP_MS) return undefined;
    if (!before.written) return { logId: before.logId, placeId: before.placeId };
    if (!after.written) return { logId: after.logId, placeId: after.placeId };
    return { placeId: before.placeId, gap: i };
  }

  /** How many vouchers come before `p`: two photos with the same count have none between them. */
  indexOf(at: { instant: number; key: string }): number {
    let lo = 0;
    let hi = this.all.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const v = this.all[mid];
      if (v && byVoucherOrder(v, at) < 0) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

/** The places vouched for at moments of the trip, in time order, to tell whether the user went elsewhere. */
class Stops {
  private readonly all: { instant: number; placeId: PlaceId }[];

  constructor(all: { instant: number; placeId: PlaceId }[]) {
    this.all = [...all].sort((a, b) => a.instant - b.instant);
  }

  /** Whether anything strictly between `from` and `to` vouches for a place other than `placeId`. */
  elsewhereBetween(from: number, to: number, placeId: PlaceId): boolean {
    let lo = 0;
    let hi = this.all.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.all[mid]?.instant ?? Infinity) <= from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < this.all.length; i++) {
      const s = this.all[i];
      if (!s || s.instant >= to) return false;
      if (s.placeId !== placeId) return true;
    }
    return false;
  }
}

interface Voucher {
  instant: number;
  /** Orders vouchers at the same instant, so the result does not depend on input order. */
  key: string;
  placeId: PlaceId;
  /** The log a photo estimated from this voucher joins, unless the user wrote it. */
  logId: LogId;
  /** A log the user wrote, vouching by itself: it never takes photos from an import. */
  written: boolean;
}

const byVoucherOrder = (a: { instant: number; key: string }, b: { instant: number; key: string }) => a.instant - b.instant || compare(a.key, b.key);

/**
 * Splits time-ordered photos that cannot be placed into chains, each within the gap of the one
 * before with nothing vouching between them (spec/features/photo-import.md, "Photos that cannot be
 * placed"). The chain's gap is the trip's choice.
 */
function chains(photos: Shot[], vouchers: Vouchers, gapMs: number): Shot[][] {
  const result: Shot[][] = [];
  let current: Shot[] = [];
  for (const p of photos) {
    const last = current.at(-1);
    // A gap of nothing is "off": every photo is its own chain, even at the same instant.
    if (last && (gapMs === 0 || p.time.instant - last.time.instant > gapMs || vouchers.indexOf(keyOf(p)) !== vouchers.indexOf(keyOf(last)))) {
      result.push(current);
      current = [];
    }
    current.push(p);
  }
  if (current.length > 0) result.push(current);
  return result;
}

function newShot(r: PhotoReading, trip: Trip): Shot {
  const correction = correctionFor(r, trip);
  return {
    id: `photo-${r.contentHash}` as PhotoId,
    tripId: trip.id,
    contentHash: r.contentHash,
    time: timeOf(r, trip),
    timeSource: r.capturedAt ? "metadata" : "file",
    coords: r.coords,
    ...(r.camera !== undefined && { camera: r.camera }),
    ...(correction !== undefined && { clockApplied: correction }),
  };
}

/**
 * The photo a reading makes in a log the user chose, built as an import builds it so a photo added
 * by hand reads exactly as an imported one does; it is never estimated, as the user said where it is.
 */
export function photoOf(r: PhotoReading, trip: Trip, logId: LogId): Photo {
  return { ...newShot(r, trip), logId };
}

/** The correction recorded for the clock a reading's time was taken from, if it was a camera's. */
function correctionFor(r: PhotoReading, trip: Trip): number | undefined {
  if (!r.capturedAt || r.camera === undefined) return undefined;
  return trip.cameraClocks?.find((c) => c.camera === r.camera)?.offsetMinutes;
}

/**
 * The photo's time, shifted by its camera's recorded correction when it came from the photo: a
 * file's time is not the camera's clock (spec/features/photo-import.md, "Correcting a camera's
 * clock"). The zone stays as the photo recorded it.
 */
function timeOf(r: PhotoReading, trip: Trip): LocalTime {
  const { zone, zoneSource } = resolveZone({ metadata: r.offset, coordinates: r.coordsZone, trip: trip.homeZone });
  if (!r.capturedAt) return { instant: r.modifiedAt, zone, zoneSource };
  const correction = correctionFor(r, trip) ?? 0;
  return { instant: instantFromWallClock(r.capturedAt, zone) + correction * 60_000, zone, zoneSource };
}

/** Splits time-ordered photos with coordinates into visits, chaining from each photo to the next. */
export function visits(photos: Shot[]): Shot[][] {
  const result: Shot[][] = [];
  let current: Shot[] = [];
  for (const p of photos) {
    const last = current.at(-1);
    if (last && (p.time.instant - last.time.instant > VISIT_GAP_MS || stepMeters(last, p) > VISIT_STEP_METERS)) {
      result.push(current);
      current = [];
    }
    current.push(p);
  }
  if (current.length > 0) result.push(current);
  return result;
}

function stepMeters(a: Shot, b: Shot): number {
  if (a.coords.kind !== "present" || b.coords.kind !== "present") return Infinity;
  return distanceMeters(a.coords.lat, a.coords.lng, b.coords.lat, b.coords.lng);
}

/** Orders photos by instant, then by content, so equal selections always sort the same. */
export function byShotTime(a: Shot, b: Shot): number {
  return a.time.instant - b.time.instant || compare(a.contentHash, b.contentHash);
}

/** Orders logs by instant, then by creation, then by id, as the timeline does. */
function byTime(a: Log, b: Log): number {
  return a.time.instant - b.time.instant || a.createdAt - b.createdAt || compare(a.id, b.id);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
