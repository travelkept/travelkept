/**
 * Groups as the map draws them (spec/features/map.md, "Groups on the map"): one marker zoomed out,
 * the stops inside a shaded outline zoomed in. What is where is here; the screen only projects and
 * draws.
 */
import type { CoverCandidate } from "./cover-rule";
import type { GroupStops } from "./groups";
import { groupSummary } from "./groups";
import { unwrapLongitudes } from "./longitudes";
import type { Group, GroupId, LogId, Photo, PlaceId, TripContents } from "./model";
import type { RouteSegment } from "./route";
import { timeline } from "./timeline";

/** The zoom of street level: a group never shows as one marker at or past it. */
export const STREET_ZOOM = 17;
/** How many markers' width a group's places may spread over and still show as one. */
const MARKERS_APART = 3;

type CoverPhoto = CoverCandidate & Pick<Photo, "logId" | "time" | "timeSource" | "contentHash">;

/** A group as the map draws it. Only groups with at least one stop at a place have one. */
export interface GroupMark<P extends CoverPhoto = Photo> {
  group: Group;
  /** The places whose logs are all its stops: the ones its marker stands for. May be empty. */
  placeIds: PlaceId[];
  /** Every place one of its stops is at, for its outline and its frame. Never empty. */
  stopPlaceIds: PlaceId[];
  /** Its first stop's day number, for its ring's and outline's color. */
  day: number;
  /** How many stops it has, as its card counts them, stops without a place included. */
  stops: number;
  /** Its card's first photo; absent when it has no photos. */
  cover?: P;
  /** Where its marker stands; absent when `placeIds` is empty, since such a group has no marker. */
  middle?: { lat: number; lng: number };
}

export function groupMarks<P extends CoverPhoto = Photo>(
  contents: Pick<TripContents, "places" | "logs"> & { photos: readonly P[] },
  groups: readonly GroupStops[],
): GroupMark<P>[] {
  const days = new Map(timeline(contents.logs).flatMap((d) => d.entries.map((e): [LogId, number] => [e.log.id, d.number])));
  const places = new Map(contents.places.map((p) => [p.id, p]));
  return groups.flatMap(({ group, stops }) => {
    const [first] = stops;
    const stopPlaceIds = [...new Set(stops.flatMap((s) => (s.placeId && places.has(s.placeId) ? [s.placeId] : [])))];
    if (!first || stopPlaceIds.length === 0) return [];
    const own = new Set(stops.map((s) => s.id));
    const placeIds = stopPlaceIds.filter((id) => contents.logs.every((l) => l.placeId !== id || own.has(l.id)));
    const cover = groupSummary(contents, stops, group.cover).mosaic[0];
    const middle = middleOfBox(placeIds.flatMap((id) => places.get(id) ?? []));
    return [{ group, placeIds, stopPlaceIds, day: days.get(first.id) ?? 1, stops: stops.length, ...(cover && { cover }), ...(middle && { middle }) }];
  });
}

/** The middle of the box around the points, across the date line when that is the shorter way. */
function middleOfBox(points: readonly { lat: number; lng: number }[]): { lat: number; lng: number } | undefined {
  if (points.length === 0) return undefined;
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const lng = middle(unwrapLongitudes(points));
  return { lat: middle(points.map((p) => p.lat)), lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
}

/** One end of a line on the map: a place's marker or a group's marker. */
export type RouteEnd = { kind: "place"; id: PlaceId } | { kind: "group"; id: GroupId };

/** A line of the route as drawn with groups shown as one. */
export interface GroupRouteSegment {
  from: RouteEnd;
  to: RouteEnd;
  /** Every log the line leads to: it is highlighted while any of them is current. */
  logIds: LogId[];
  /** The day number of the (first) log it leads to, for its color. */
  day: number;
}

/**
 * The route with each place in `collapsed` replaced by its group's point, in route order. Lines
 * between one group's places are dropped, their logs carried by the line that came into the group;
 * a line repeated to or from a group's point is drawn once.
 */
export function routeThroughGroups(segments: readonly RouteSegment[], collapsed: ReadonlyMap<PlaceId, GroupId>): GroupRouteSegment[] {
  const lines: GroupRouteSegment[] = [];
  const atGroups = new Map<string, GroupRouteSegment>();
  const cameInto = new Map<GroupId, GroupRouteSegment>();
  const endOf = (id: PlaceId): RouteEnd => {
    const group = collapsed.get(id);
    return group === undefined ? { kind: "place", id } : { kind: "group", id: group };
  };
  for (const s of segments) {
    const from = endOf(s.from), to = endOf(s.to);
    if (from.kind === "group" && to.kind === "group" && from.id === to.id) {
      cameInto.get(to.id)?.logIds.push(s.logId);
      continue;
    }
    const meetsGroup = from.kind === "group" || to.kind === "group";
    const key = JSON.stringify([from, to]);
    let line = meetsGroup ? atGroups.get(key) : undefined;
    if (line) line.logIds.push(s.logId);
    else {
      line = { from, to, logIds: [s.logId], day: s.day };
      lines.push(line);
      if (meetsGroup) atGroups.set(key, line);
    }
    if (to.kind === "group") cameInto.set(to.id, line);
  }
  return lines;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/** Twice the signed area of the turn from `o` to `a` to `b`: 0 when the three are in a line. */
const turn = (o: ScreenPoint, a: ScreenPoint, b: ScreenPoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** The convex hull of the points: its corners in order, none twice, none in a straight side. */
export function hull(points: readonly ScreenPoint[]): ScreenPoint[] {
  const sorted = [...points]
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .filter((p, i, all) => i === 0 || p.x !== all[i - 1]?.x || p.y !== all[i - 1]?.y);
  if (sorted.length < 3) return sorted;
  // Andrew's monotone chain: one side from left to right, then the other back.
  const side = (order: readonly ScreenPoint[]) => {
    const kept: ScreenPoint[] = [];
    for (const p of order) {
      for (;;) {
        const a = kept.at(-2), b = kept.at(-1);
        if (!a || !b || turn(a, b, p) > 0) break;
        kept.pop();
      }
      kept.push(p);
    }
    // Its last point starts the other side.
    return kept.slice(0, -1);
  };
  return [...side(sorted), ...side([...sorted].reverse())];
}

/**
 * Whether a group shows as one marker: its stops' places, as on screen, fit within three markers'
 * width across and down, and the map is zoomed out further than street level.
 */
export function showsAsOne(points: readonly ScreenPoint[], markerWidth: number, zoom: number): boolean {
  if (points.length === 0 || zoom >= STREET_ZOOM) return false;
  const fits = (values: number[]) => Math.max(...values) - Math.min(...values) <= MARKERS_APART * markerWidth;
  return fits(points.map((p) => p.x)) && fits(points.map((p) => p.y));
}
