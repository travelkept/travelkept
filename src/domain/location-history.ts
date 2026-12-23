/**
 * Placing photos that are still without a place from the user's location history
 * (spec/features/location-history.md). Reading the file is the provider's job; this decides what
 * the positions mean for the photos. Nothing of the history is kept: only the places it gave photos.
 */
import { distanceMeters } from "./distance";
import { byShotTime, estimateFromNeighbours, Plan, VISIT_STEP_METERS, visits, type Shot, type TripContents } from "./import";
import type { PhotoId, PlaceId } from "./model";
import type { LocalTime } from "./time";

/** A stay at a point from `start` to `end`, both included; instants in epoch milliseconds. */
export interface HistoryStay {
  start: number;
  end: number;
  lat: number;
  lng: number;
}

/** A recorded position at an instant, in epoch milliseconds. */
export interface HistoryPoint {
  instant: number;
  lat: number;
  lng: number;
}

export interface LocationHistory {
  stays: HistoryStay[];
  points: HistoryPoint[];
}

export interface HistoryPlacement {
  /** The whole trip after the placing; the trip as it was when nothing could be placed. */
  contents: TripContents;
  /** Counts of photos, never of logs (spec/features/photo-import.md, "After import"). */
  summary: {
    /** Photos placed where the history says the user was. */
    fromHistory: number;
    /** Photos placed first from the photos around them, as an import does. */
    estimated: number;
    /** Photos that could be placed and were not: they stay on the to-do list. */
    stillUnplaced: number;
    /** No photo of the trip was waiting for a place. */
    nothingToPlace: boolean;
    /** The history holds no position within the trip's span and its margin. */
    outsideSpan: boolean;
  };
  /** The trip's earliest and latest moment, from its logs and photos, without the margin. */
  span?: { first: LocalTime; last: LocalTime };
  /** The new places made from a stay, in the order made: the ones to name from points of interest. */
  fromStay: PlaceId[];
}

// TODO: first guesses, to tune on a real trip (spec/open-questions.md, "Close enough").
/** Only the history this long before the trip's first moment and after its last is read. */
const MARGIN_MS = 6 * 60 * 60_000;
/** Recorded positions further apart than this say nothing of where the user was between them. */
const MAX_GAP_MS = 2 * 60 * 60_000;

type Spot = { lat: number; lng: number; from: "stay" | "point" };

/**
 * Places the photos an import may place again that are still without a place
 * (spec/features/location-history.md, "What the app does"): first from the photos around them, as
 * an import does, then from where the history says the user was at each photo's time. Photos placed
 * close together form a visit, which goes to a place of the trip nearby or to a new inferred one,
 * and joins the log already there by the import's rule. For these photos a stay of the history
 * elsewhere also counts as the user going somewhere else: it ends a visit, as a voucher at another
 * place does here, and keeps a visit out of a log across it. Photos with no position on both sides of
 * their time, or too far apart, stay on the to-do list. Photo times already carry each camera's
 * clock correction, and the history's are instants, so they are compared as they are.
 *
 * The result does not depend on the order the history lists its positions in. `now` becomes each
 * new log's creation time.
 */
export function placeFromHistory(contents: TripContents, history: LocationHistory, now: number): HistoryPlacement {
  const span = spanOf(contents);
  const plan = new Plan(contents, [], now);
  const candidates = contents.photos.filter((p) => plan.retried(p)).sort(byShotTime);
  const vouchers = plan.vouchers();

  // The photos around them first, since the user may have placed rows since the import.
  const left = estimateFromNeighbours(plan, candidates, vouchers);
  const estimated = candidates.length - left.length;

  const usable = span ? within(history, span.first.instant - MARGIN_MS, span.last.instant + MARGIN_MS) : { stays: [], points: [] };
  const outsideSpan = span !== undefined && usable.stays.length === 0 && usable.points.length === 0;
  const where = new Where(usable);

  // Photos with a position become stand-ins with coordinates, so the import's visit rules apply to them as they are.
  const located: Shot[] = [];
  const origin = new Map<PhotoId, Spot["from"]>();
  const unlocated: Shot[] = [];
  for (const p of left) {
    const spot = where.at(p.time.instant);
    if (!spot) {
      unlocated.push(p);
      continue;
    }
    located.push({ ...p, coords: { kind: "present", lat: spot.lat, lng: spot.lng } });
    origin.set(p.id, spot.from);
  }

  const known = new Set(contents.places.map((p) => p.id));
  const fromStay: PlaceId[] = [];
  const decided = new Set<PlaceId>();
  const placeOfVisit = (visit: Shot[]) => {
    const placeId = plan.placeNear(visit).id;
    // A place is made by the first visit that needs it, at that visit's first point.
    if (!known.has(placeId) && !decided.has(placeId)) {
      decided.add(placeId);
      if (visit[0] && origin.get(visit[0].id) === "stay") fromStay.push(placeId);
    }
    return { visit, placeId };
  };

  /**
   * Whether a stay the user was at between two photos is somewhere other than `placeId`: a photo at
   * its point would not go there, and it is more than a visit's step from both photos, so that a
   * stay that placed one of them, or one along a large site they walk through, does not count.
   */
  const stayElsewhere = (from: Shot, to: Shot, placeId: PlaceId) =>
    where
      .staysBetween(from.time.instant, to.time.instant)
      .some((s) => plan.nearby([s])?.id !== placeId && [from, to].every((p) => p.coords.kind === "present" && distanceMeters(p.coords.lat, p.coords.lng, s.lat, s.lng) > VISIT_STEP_METERS));

  // Every visit's place first: whether a stay is elsewhere depends on all the places there are.
  const whole = visits(located).map(placeOfVisit);
  const wholeStops = plan.stops(whole);
  // All ends are found before any later part gets a place, so a place made for one ends no other visit.
  const ended = whole.map(({ visit, placeId }) => ({
    parts: splitWhere(visit, (from, to) => wholeStops.elsewhereBetween(from.time.instant, to.time.instant, placeId) || stayElsewhere(from, to, placeId)),
    placeId,
  }));
  // An ended visit's parts are visits like any other: each goes to a place near its own photos.
  const placed = ended.flatMap(({ parts, placeId }) => (parts.length === 1 ? [{ visit: parts[0] ?? [], placeId }] : parts.map(placeOfVisit)));
  const stops = plan.stops(placed);
  for (const { visit, placeId } of placed) {
    // The visits put before this one join as photos with coordinates would: the stand-ins carry their points.
    const logId = plan.joinableLog(visit, placeId, stops, located, stayElsewhere) ?? plan.newLog(visit, { placeId });
    for (const p of visit) plan.put(p, logId, "history");
  }

  plan.chain(unlocated, vouchers);

  return {
    contents: plan.result(),
    summary: { fromHistory: located.length, estimated, stillUnplaced: unlocated.length, nothingToPlace: candidates.length === 0, outsideSpan },
    ...(span && { span }),
    fromStay,
  };
}

/** Cuts `photos` between each two neighbours that `ends` says do not belong together. */
function splitWhere(photos: Shot[], ends: (from: Shot, to: Shot) => boolean): Shot[][] {
  const parts: Shot[][] = [];
  let last: Shot | undefined;
  for (const p of photos) {
    if (!last || ends(last, p)) parts.push([p]);
    else parts.at(-1)?.push(p);
    last = p;
  }
  return parts;
}

/** The trip's earliest and latest moment: its logs' times and its photos'. */
function spanOf(contents: TripContents): { first: LocalTime; last: LocalTime } | undefined {
  const times = [...contents.logs.map((l) => l.time), ...contents.photos.map((p) => p.time)];
  let first = times[0];
  let last = times[0];
  for (const t of times) {
    if (first && t.instant < first.instant) first = t;
    if (last && t.instant > last.instant) last = t;
  }
  return first && last ? { first, last } : undefined;
}

const compare = (a: number, b: number) => a - b;

/** The part of the history from `from` to `to`, both included, in a fixed order whatever order it came in. */
function within(history: LocationHistory, from: number, to: number): LocationHistory {
  const stays = history.stays.filter((s) => s.end >= from && s.start <= to).sort((a, b) => compare(a.start, b.start) || compare(a.end, b.end) || compare(a.lat, b.lat) || compare(a.lng, b.lng));
  const points = history.points.filter((p) => p.instant >= from && p.instant <= to).sort((a, b) => compare(a.instant, b.instant) || compare(a.lat, b.lat) || compare(a.lng, b.lng));
  return { stays, points };
}

/** Where the user was at an instant, from the history within the trip's span. */
class Where {
  private readonly stays: HistoryStay[];
  /** Recorded positions in time order, a stay's start and end among them. */
  private readonly points: HistoryPoint[];
  /** The stay the user was at over each stretch of time that had one, in time order. */
  private readonly read: { from: number; to: number; stay: HistoryStay }[];

  constructor(history: LocationHistory) {
    this.stays = history.stays;
    this.points = [
      ...history.points,
      ...history.stays.flatMap((s) => [
        { instant: s.start, lat: s.lat, lng: s.lng },
        { instant: s.end, lat: s.lat, lng: s.lng },
      ]),
    ].sort((a, b) => compare(a.instant, b.instant) || compare(a.lat, b.lat) || compare(a.lng, b.lng));
    // Which stay holds changes only at a start or an end, so reading each of those moments and one
    // moment between each two, by the rule that places photos, covers every moment.
    const edges = [...new Set(this.stays.flatMap((s) => [s.start, s.end]))].sort(compare);
    this.read = edges.flatMap((edge, i) => {
      const next = edges[i + 1];
      const stretches = next === undefined ? [[edge, edge] as const] : [[edge, edge] as const, [edge, next] as const];
      return stretches.flatMap(([from, to]) => {
        const stay = this.stayAt((from + to) / 2);
        return stay ? [{ from, to, stay }] : [];
      });
    });
  }

  /** The stays the user was at, at some moment strictly between two instants. */
  staysBetween(after: number, before: number): HistoryStay[] {
    if (after >= before) return [];
    return this.read.filter((r) => r.from < before && r.to > after).map((r) => r.stay);
  }

  /**
   * The stay the user was at, if any. Of stays that overlap, the latest to start (stays are in
   * start order, so the first of equal starts is kept).
   */
  private stayAt(instant: number): HistoryStay | undefined {
    let stay: HistoryStay | undefined;
    for (const s of this.stays) if (s.start <= instant && instant <= s.end && (!stay || s.start > stay.start)) stay = s;
    return stay;
  }

  at(instant: number): Spot | undefined {
    // A stay wins over a recorded position at the same moment.
    const stay = this.stayAt(instant);
    if (stay) return { lat: stay.lat, lng: stay.lng, from: "stay" };

    // The recorded positions just before and just after: the last at or before, the first at or after.
    let lo = 0;
    let hi = this.points.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.points[mid]?.instant ?? Infinity) < instant) lo = mid + 1;
      else hi = mid;
    }
    const after = this.points[lo];
    const atOrBefore = after?.instant === instant ? lastAt(this.points, lo, instant) : this.points[lo - 1];
    if (!after || !atOrBefore || after.instant - atOrBefore.instant > MAX_GAP_MS) return undefined;
    if (atOrBefore.instant === after.instant) return { lat: atOrBefore.lat, lng: atOrBefore.lng, from: "point" };
    const share = (instant - atOrBefore.instant) / (after.instant - atOrBefore.instant);
    // Across the antimeridian the short way round, not through zero.
    let dLng = after.lng - atOrBefore.lng;
    if (dLng > 180) dLng -= 360;
    if (dLng < -180) dLng += 360;
    const lng = atOrBefore.lng + dLng * share;
    return { lat: atOrBefore.lat + (after.lat - atOrBefore.lat) * share, lng: lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng, from: "point" };
  }
}

/** The last of the positions at `instant`, from index `first`, the first of them. */
function lastAt(points: readonly HistoryPoint[], first: number, instant: number): HistoryPoint | undefined {
  let i = first;
  while (points[i + 1]?.instant === instant) i += 1;
  return points[i];
}
