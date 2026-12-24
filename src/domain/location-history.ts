/**
 * Placing photos that are still without a place from the user's location history
 * (spec/features/location-history.md). Reading the file is the provider's job; this decides what
 * the positions mean for the photos, and which part of the history a trip keeps on the device so
 * that later photo imports can be placed from it.
 */
import { distanceMeters } from "./distance";
import { byShotTime, estimateFromNeighbours, Plan, VISIT_STEP_METERS, visits, type Shot, type TripContents } from "./import";
import type { PhotoId, PlaceId } from "./model";
import { instantFromWallClock, type LocalDate, type LocalTime, type Zone } from "./time";
import { timeline } from "./timeline";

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

/** The part of imported histories kept on the device for a trip. */
export interface KeptHistory {
  /** The days it was kept for, without the day either side, in order, never overlapping or touching. */
  days: { first: LocalDate; last: LocalDate }[];
  history: LocationHistory;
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
}

// TODO: first guesses, to tune on a real trip (spec/open-questions.md, "Close enough").
/** Only the history this long before the trip's first moment and after its last is read. */
const MARGIN_MS = 6 * 60 * 60_000;
/** Recorded positions further apart than this say nothing of where the user was between them. */
const MAX_GAP_MS = 2 * 60 * 60_000;
/**
 * The history kept beyond the trip's days on each side: a camera clock set to another zone moves a
 * photo by up to about a day, a night train before the first photo is still the trip, and photos
 * imported later can make the trip a day longer.
 */
const KEPT_MARGIN_MS = 24 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

type Spot = { lat: number; lng: number };
/** Where a photo was taken, and whether between recorded positions rather than inside a stay. */
type Whereabouts = Spot & { moving: boolean };

/**
 * Places the photos an import may place again that are still without a place
 * (spec/features/location-history.md, "What the app does"): first from the photos around them, as
 * an import does, then from where the history says the user was at each photo's time. Photos placed
 * close together form a visit, which goes to a place of the trip nearby or to a new inferred one
 * (always a new one when every photo of it was taken while moving, so a walk stays a line of
 * points), and joins the log already there by the import's rule. For these photos a stay of the history
 * elsewhere also counts as the user going somewhere else: it ends a visit, as a voucher at another
 * place does here, and keeps a visit out of a log across it, unless that stay lasted over both
 * moments. Photos with no position on both sides of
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

  const usable = span ? read(history, span) : { stays: [], points: [] };
  const outsideSpan = span !== undefined && isEmpty(usable);
  const where = new Where(usable);

  // Photos with a position become stand-ins with coordinates, so the import's visit rules apply to them as they are.
  const located: Shot[] = [];
  const unlocated: Shot[] = [];
  const moving = new Set<PhotoId>();
  for (const p of left) {
    const spot = where.at(p.time.instant);
    if (!spot) {
      unlocated.push(p);
      continue;
    }
    located.push({ ...p, coords: { kind: "present", lat: spot.lat, lng: spot.lng } });
    if (spot.moving) moving.add(p.id);
  }

  // A visit wholly taken while moving keeps its own point; one with a photo from a stay is a stay's.
  const placeOfVisit = (visit: Shot[]) => ({ visit, placeId: (visit.every((p) => moving.has(p.id)) ? plan.placeAt(visit) : plan.placeNear(visit)).id });

  /**
   * Whether a stay the user was at between two photos is somewhere other than `placeId`: a photo at
   * its point would not go there, and it is more than a visit's step from both photos, so that a
   * stay that placed one of them, or one along a large site they walk through, does not count. Nor
   * does a stay lasting over both photos: the user was inside it all along, as in a large site whose
   * visits the history nests within its own.
   */
  const stayElsewhere = (from: Shot, to: Shot, placeId: PlaceId) =>
    where
      .staysBetween(from.time.instant, to.time.instant)
      .filter((s) => s.start > from.time.instant || s.end < to.time.instant)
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
  };
}

/**
 * The days a trip keeps history for, its first and last as the timeline shows them, and the
 * instants kept: from the start of the first day in the first log's zone to the end of the last day
 * in the last log's, with a day either side. A trip with no logs has no days.
 */
export function keptRange(contents: TripContents): { first: LocalDate; last: LocalDate; from: number; to: number } | undefined {
  const days = timeline(contents.logs);
  const [firstDay, lastDay] = [days[0], days.at(-1)];
  const [firstLog, lastLog] = [firstDay?.entries[0]?.log, lastDay?.entries.at(-1)?.log];
  if (!firstDay || !lastDay || !firstLog || !lastLog) return undefined;
  return {
    first: firstDay.date,
    last: lastDay.date,
    from: startOfDay(firstDay.date, firstLog.time.zone) - KEPT_MARGIN_MS,
    to: startOfDay(nextDay(lastDay.date), lastLog.time.zone) + KEPT_MARGIN_MS,
  };
}

/**
 * What the trip keeps once `history` has been imported into it: the file's part within the kept
 * days, added to what was kept `earlier` with exact repeats dropped, so that a second file covering
 * other parts of the trip never drops what the first covered. A file holding nothing within the
 * span a history import reads keeps nothing new, and `earlier` itself is returned.
 */
export function keepHistory(contents: TripContents, history: LocationHistory, earlier: KeptHistory | undefined): KeptHistory | undefined {
  const range = keptRange(contents);
  const span = spanOf(contents);
  if (!range || !span || isEmpty(read(history, span))) return earlier;
  const part = within(history, range.from, range.to);
  const all = within(
    { stays: [...(earlier?.history.stays ?? []), ...part.stays], points: [...(earlier?.history.points ?? []), ...part.points] },
    -Infinity,
    Infinity,
  );
  return {
    days: joinDays([...(earlier?.days ?? []), { first: range.first, last: range.last }]),
    history: {
      stays: distinct(all.stays.map(({ start, end, lat, lng }) => ({ start, end, lat, lng }))),
      points: distinct(all.points.map(({ instant, lat, lng }) => ({ instant, lat, lng }))),
    },
  };
}

/** Each entry once. Entries must list their fields in one order. */
function distinct<T>(entries: readonly T[]): T[] {
  return [...new Map(entries.map((e) => [JSON.stringify(e), e])).values()];
}

/** The ranges in order, those that overlap or touch joined, so no day never kept is claimed. */
function joinDays(ranges: KeptHistory["days"]): KeptHistory["days"] {
  const joined: KeptHistory["days"] = [];
  for (const range of [...ranges].sort((a, b) => Date.parse(a.first) - Date.parse(b.first))) {
    const last = joined.at(-1);
    if (last && range.first <= nextDay(last.last)) {
      if (range.last > last.last) last.last = range.last;
    } else joined.push({ ...range });
  }
  return joined;
}

const nextDay = (date: LocalDate): LocalDate => new Date(Date.parse(date) + DAY_MS).toISOString().slice(0, 10);

function startOfDay(date: LocalDate, zone: Zone): number {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return instantFromWallClock({ year, month, day, hour: 0, minute: 0, second: 0 }, zone);
}

const isEmpty = (history: LocationHistory) => history.stays.length === 0 && history.points.length === 0;

/** The part of the history a history import reads for a trip with this span. */
const read = (history: LocationHistory, span: { first: LocalTime; last: LocalTime }) => within(history, span.first.instant - MARGIN_MS, span.last.instant + MARGIN_MS);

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

  at(instant: number): Whereabouts | undefined {
    // A stay wins over a recorded position at the same moment.
    const stay = this.stayAt(instant);
    if (stay) return { lat: stay.lat, lng: stay.lng, moving: false };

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
    if (atOrBefore.instant === after.instant) return { lat: atOrBefore.lat, lng: atOrBefore.lng, moving: true };
    const share = (instant - atOrBefore.instant) / (after.instant - atOrBefore.instant);
    // Across the antimeridian the short way round, not through zero.
    let dLng = after.lng - atOrBefore.lng;
    if (dLng > 180) dLng -= 360;
    if (dLng < -180) dLng += 360;
    const lng = atOrBefore.lng + dLng * share;
    return { lat: atOrBefore.lat + (after.lat - atOrBefore.lat) * share, lng: lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng, moving: true };
  }
}

/** The last of the positions at `instant`, from index `first`, the first of them. */
function lastAt(points: readonly HistoryPoint[], first: number, instant: number): HistoryPoint | undefined {
  let i = first;
  while (points[i + 1]?.instant === instant) i += 1;
  return points[i];
}
