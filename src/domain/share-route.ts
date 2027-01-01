/**
 * The trip route on a shared image (spec/features/sharing.md, "Step 2: Layout"): one numbered point
 * per ticked log, merged down to what stays readable, and where each dot, tile and line goes. On the
 * map each dot stands at its place's true position, moved only as far as overlapping needs; on the
 * drawn background, used where there is no map, nothing is to scale.
 */
import { distanceMeters } from "./distance";
import { unwrapLongitudes } from "./longitudes";
import type { GroupId, Log, LogId, PhotoId, Place, PlaceId } from "./model";
import { placeLabel, postcardChoices, shareGroupCover, tickedLogs, type KnownCities, type PlaceMode, type ShareGroup, type ShareSelection, type ShareTrip } from "./share";

export interface ShareBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface XY {
  x: number;
  y: number;
}

interface LatLng {
  lat: number;
  lng: number;
}

/** The view of a Web Mercator map drawn over a part's whole box at `MAP_PIXEL_RATIO`. */
export interface PartMapView {
  center: LatLng;
  zoom: number;
}

/** The map is drawn at this many image pixels to each of its own, so its labels read on a phone. */
export const MAP_PIXEL_RATIO = 2.5;
/** How wide the world is, in image pixels, on a part's map at zoom 0. */
const WORLD = 512 * MAP_PIXEL_RATIO;
/** No closer than a few streets, however near each other the places are. */
const MAX_ZOOM = 16;

export interface RoutePoint {
  number: number;
  logIds: LogId[];
  /** Set for a whole-ticked group made one point. */
  groupId?: GroupId;
  /** Absent for a log with no point, which has a tile and no dot. */
  point?: LatLng;
  label?: string;
  photo?: PhotoId;
}

/** More tiles than this are too small to read on a phone. */
export const routeCap = (aspect: "1:1" | "4:5" | "9:16"): number => (aspect === "1:1" ? 12 : 16);

const placesById = (trip: ShareTrip): Map<PlaceId, Place> => new Map(trip.places.map((p) => [p.id, p]));

/** The two commonest known cities among the ticked logs, ties to the earlier one, and how many more. */
export function routeCities(trip: ShareTrip, selection: ShareSelection, mode: PlaceMode, known: KnownCities): string | undefined {
  if (mode === "hidden") return undefined;
  const counts = new Map<string, number>();
  for (const log of tickedLogs(trip, selection)) {
    const city = log.placeId === undefined ? undefined : known.get(log.placeId);
    if (city !== undefined) counts.set(city, (counts.get(city) ?? 0) + 1);
  }
  // The map keeps the order cities were first met in, and the sort is stable.
  const cities = [...counts].sort((a, b) => b[1] - a[1]).map(([city]) => city);
  if (cities.length === 0) return undefined;
  const more = cities.length > 2 ? ` +${String(cities.length - 2)}` : "";
  return `${cities.slice(0, 2).join(" · ")}${more}`;
}

/** A point while it is being merged: `own` logs are its own, the rest were merged in ("+N"). */
type Draft = Omit<RoutePoint, "number"> & { own: number };

/** What the given fields are when there are any, so an absent one is left out. */
const present = <T extends object>(fields: T): { [K in keyof T]?: NonNullable<T[K]> } =>
  Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: NonNullable<T[K]> };

function logDraft(trip: ShareTrip, selection: ShareSelection, log: Log, place: Place | undefined, mode: PlaceMode, known: KnownCities): Draft {
  const ticked = trip.photos.filter((p) => p.logId === log.id && p.onDevice && selection.photos.has(p.id)).sort((a, b) => a.time.instant - b.time.instant || (a.id < b.id ? -1 : 1));
  const cover = trip.covers?.get(log.id);
  return {
    logIds: [log.id],
    own: 1,
    ...present({
      point: place && { lat: place.lat, lng: place.lng },
      label: placeLabel(log, place, mode, known),
      photo: (ticked.find((p) => p.id === cover) ?? ticked[0])?.id,
    }),
  };
}

/** The middle of the box around the points, as a group stands on the map (spec/features/map.md). */
function middle(points: readonly LatLng[]): LatLng | undefined {
  if (points.length === 0) return undefined;
  const lngs = unwrapLongitudes(points);
  const lats = points.map((p) => p.lat);
  return { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
}

/** The group's stops among `drafts` as one point, named by the group. */
function collapse(trip: ShareTrip, selection: ShareSelection, drafts: Draft[], group: ShareGroup, mode: PlaceMode, known: KnownCities): Draft[] {
  const stops = new Set(group.logIds);
  const inside = (d: Draft) => d.logIds.some((id) => stops.has(id));
  const members = drafts.filter(inside);
  const logIds = members.flatMap((d) => d.logIds);
  const first = trip.logs.find((l) => l.id === logIds[0]);
  const city = first?.placeId === undefined ? undefined : known.get(first.placeId);
  const cover = shareGroupCover(trip, group.id);
  const photo = cover !== undefined && selection.photos.has(cover) ? cover : postcardChoices(trip, selection).find((id) => trip.photos.some((p) => p.id === id && stops.has(p.logId)));
  const one: Draft = {
    logIds,
    own: logIds.length,
    groupId: group.id,
    ...present({
      point: middle(members.flatMap((d) => d.point ?? [])),
      label: mode === "exact" ? group.name : mode === "city" ? city : undefined,
      photo,
    }),
  };
  const at = drafts.findIndex(inside);
  return [...drafts.slice(0, at), one, ...drafts.slice(at).filter((d) => !inside(d))];
}

/**
 * One merge: the nearest pair of neighbours in time that both have a point, the earlier pair on a
 * tie. Only when no such pair is left does a log with no point join its neighbour.
 */
function mergeOnce(drafts: Draft[]): Draft[] {
  let best: { at: number; meters: number } | undefined;
  drafts.forEach((a, at) => {
    const b = drafts[at + 1];
    if (!a.point || !b?.point) return;
    const meters = distanceMeters(a.point.lat, a.point.lng, b.point.lat, b.point.lng);
    if (!best || meters < best.meters) best = { at, meters };
  });
  const pointless = drafts.findIndex((d) => !d.point);
  const at = best ? best.at : Math.max(0, pointless - 1);
  const [a, b] = [drafts[at], drafts[at + 1]];
  if (!a || !b) return drafts;
  // The tile that stays is the first's, unless the first is the one with no point being taken in.
  const kept = !best && pointless === 0 ? b : a;
  return [...drafts.slice(0, at), { ...kept, logIds: [...a.logIds, ...b.logIds] }, ...drafts.slice(at + 2)];
}

export function routePoints(trip: ShareTrip, selection: ShareSelection, mode: PlaceMode, known: KnownCities, max: number): RoutePoint[] {
  const places = placesById(trip);
  let drafts = tickedLogs(trip, selection).map((log) => logDraft(trip, selection, log, log.placeId === undefined ? undefined : places.get(log.placeId), mode, known));
  const whole = (trip.groups ?? []).filter((g) => g.logIds.every((id) => selection.logs.has(id))).sort((a, b) => b.logIds.length - a.logIds.length);
  for (const group of whole) {
    if (drafts.length <= max) break;
    drafts = collapse(trip, selection, drafts, group, mode, known);
  }
  while (drafts.length > Math.max(1, max)) drafts = mergeOnce(drafts);
  return drafts.map(({ own, label, ...d }, i) => {
    const more = d.logIds.length - own;
    const text = more === 0 ? label : label === undefined ? `+${String(more)}` : `${label} +${String(more)}`;
    return { number: i + 1, ...d, ...(text !== undefined && { label: text }) };
  });
}

// ---- where everything goes ----

export interface RouteDrawing {
  /** The painter draws a pale pattern behind, which says nothing about geography. */
  decoration: boolean;
  /** `map` is the view of the part's map, set when the route lies on the map. */
  parts: { box: ShareBox; map?: PartMapView }[];
  dots: { number: number; x: number; y: number; radius: number; part: number }[];
  tiles: { number: number; box: ShareBox; photo?: PhotoId; label?: string; part: number }[];
  leaders: { number: number; from: XY; to: XY }[];
  /** One for each unbroken run of the route within a part, so a part revisited has several. */
  lines: { part: number; points: XY[] }[];
  /** From dot to dot, round through the clear space, so none crosses a tile. */
  connectors: { points: XY[] }[];
}

/** Places further apart than this would squash each other into a spot on one drawing. */
const CLUSTER_METERS = 150_000;
const DOT = 22;
/** The least height a tile's row and widths a part can do with, so tiles stay readable. */
const ROW_MIN = 100;
const PART_MIN = 230;
/** Clear space between parts, so each reads as a drawing of its own. */
const PART_GAP = 24;
/** How much of a dot's position is its rank among the others rather than its distance from them. */
const SPREAD = 0.65;
const TWO_COLUMNS_MIN = 360;
const TILE_MAX = { width: 320, height: 240 };
const DRAWING_MIN = 120;

/** Single linkage: a chain of near places is one part. Parts come in the order of their first point. */
function clusters(points: readonly RoutePoint[]): number[] {
  const root = points.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : find(root[i] ?? i));
  points.forEach((a, i) => {
    points.forEach((b, j) => {
      if (j <= i || !a.point || !b.point) return;
      if (distanceMeters(a.point.lat, a.point.lng, b.point.lat, b.point.lng) > CLUSTER_METERS) return;
      root[find(j)] = find(i);
    });
  });
  const order: number[] = [];
  const parts = points.map((p, i) => {
    if (!p.point) return undefined;
    const r = find(i);
    if (!order.includes(r)) order.push(r);
    return order.indexOf(r);
  });
  // A log with no point goes with the one before it.
  let last = 0;
  return parts.map((part) => (last = part ?? last));
}

const columnsIn = (tiles: number, width: number) => (tiles >= 2 && width >= TWO_COLUMNS_MIN ? 2 : 1);
const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0);
const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/**
 * A cell for each part, `across` to a row. A part is as wide as its share of its row's tiles, and a
 * row as high as its fullest column asks. `needs` is the height at which every tile is readable.
 */
function grid(area: ShareBox, counts: readonly number[], across: number): { cells: ShareBox[]; needs: number } {
  const rows = chunks(counts, across).map((row) => {
    const spare = area.width - (row.length - 1) * PART_GAP - row.length * PART_MIN;
    const widths = row.map((n) => PART_MIN + (spare * n) / sum(row));
    return { widths, units: Math.max(...row.map((n, i) => Math.ceil(n / columnsIn(n, widths[i] ?? PART_MIN)))) };
  });
  const gaps = (rows.length - 1) * PART_GAP;
  const units = sum(rows.map((r) => r.units));
  const each = (area.height - gaps) / units;
  let y = area.y;
  const cells = rows.flatMap((row) => {
    let x = area.x;
    const height = row.units * each;
    const inRow = row.widths.map((width) => {
      const cell = { x, y, width, height };
      x += width + PART_GAP;
      return cell;
    });
    y += height + PART_GAP;
    return inRow;
  });
  return { cells, needs: units * ROW_MIN + gaps };
}

/**
 * The parts' cells: stacked top to bottom, or side by side, wrapping into a grid only when there
 * are too many for that. Should no grid give every tile its height, the one that comes nearest.
 */
function arrange(area: ShareBox, counts: readonly number[], side: "stacked" | "side by side"): ShareBox[] {
  const most = Math.min(counts.length, Math.floor((area.width + PART_GAP) / (PART_MIN + PART_GAP)));
  const tries = Array.from({ length: most }, (_, i) => grid(area, counts, side === "stacked" ? i + 1 : most - i));
  return (tries.find((t) => t.needs <= area.height) ?? tries.reduce((a, b) => (b.needs < a.needs ? b : a))).cells;
}

/** Web Mercator, as the app's map draws, in turns of the world from its west and north edges. */
const mercator = (lat: number, lng: number): XY => {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
};

/** Where `at` falls, in image pixels, on the map of `view` drawn over `box`. */
export function mapPoint(view: PartMapView, box: ShareBox, at: LatLng): XY {
  const centre = mercator(view.center.lat, view.center.lng);
  const spot = mercator(at.lat, at.lng);
  const scale = WORLD * 2 ** view.zoom;
  // The short way round, across the 180th meridian too.
  const east = spot.x - centre.x - Math.round(spot.x - centre.x);
  return { x: box.x + box.width / 2 + east * scale, y: box.y + box.height / 2 + (spot.y - centre.y) * scale };
}

/** The latitude and longitude of a spot in turns of the world, as `mercator` gives it. */
const fromMercator = ({ x, y }: XY): LatLng => ({
  lat: (Math.asin(Math.tanh((0.5 - y) * 2 * Math.PI)) * 180) / Math.PI,
  lng: (x - Math.floor(x)) * 360 - 180,
});

/**
 * The points to scale, filling `area` as far as the closest zoom allows, and the view of the map
 * over `box` that puts each place under its point.
 */
function fitToMap(points: readonly LatLng[], area: ShareBox, box: ShareBox): { spots: XY[]; view: PartMapView } {
  const lngs = unwrapLongitudes(points);
  const flat = points.map((p, i) => mercator(p.lat, lngs[i] ?? p.lng));
  const xs = flat.map((f) => f.x), ys = flat.map((f) => f.y);
  const mid = (v: readonly number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const extent = (v: readonly number[]) => Math.max(...v) - Math.min(...v);
  const middle = { x: mid(xs), y: mid(ys) };
  // Places at one spot have no extent to divide by, and take the closest zoom.
  const scale = Math.min(WORLD * 2 ** MAX_ZOOM, area.width / extent(xs), area.height / extent(ys));
  const centre = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  // The map's centre is the middle of the box, which the area need not share: one column of tiles
  // leaves the dots to one side.
  const view = {
    center: fromMercator({ x: middle.x + (box.x + box.width / 2 - centre.x) / scale, y: middle.y + (box.y + box.height / 2 - centre.y) / scale }),
    zoom: Math.log2(scale / WORLD),
  };
  return { spots: flat.map((f) => ({ x: centre.x + (f.x - middle.x) * scale, y: centre.y + (f.y - middle.y) * scale })), view };
}

const shrunk = ({ x, y, width, height }: ShareBox, by: number): ShareBox => ({ x: x + by, y: y + by, width: Math.max(0, width - 2 * by), height: Math.max(0, height - 2 * by) });

/** Each value's place among the distinct ones, from 0 to 1. */
function ranks(values: readonly number[]): number[] {
  const distinct = [...new Set(values)].sort((a, b) => a - b);
  return values.map((v) => distinct.indexOf(v) / Math.max(1, distinct.length - 1));
}

/**
 * The points laid over the whole area, north still up and east still right. To scale, one far stop
 * would squeeze all the near ones into a spot, so each position is mostly its rank among the others.
 */
function project(points: readonly LatLng[], area: ShareBox): XY[] {
  const lngs = unwrapLongitudes(points);
  const flat = points.map((p, i) => mercator(p.lat, lngs[i] ?? p.lng));
  const xs = flat.map((f) => f.x), ys = flat.map((f) => f.y);
  const extent = (v: readonly number[]) => Math.max(...v) - Math.min(...v);
  const [wide, tall] = [extent(xs), extent(ys)];
  const scale = Math.min(area.width / Math.max(wide, 1e-7), area.height / Math.max(tall, 1e-7));
  const along = (values: readonly number[], start: number, length: number, other: number) => {
    const middle = (Math.min(...values) + Math.max(...values)) / 2;
    // Points in a line stay a line: ranks would blow the slightest wobble up to the full width.
    const spread = extent(values) > other * 0.05 ? SPREAD : 0;
    const rank = ranks(values);
    return values.map((v, i) => start + length / 2 + (1 - spread) * (v - middle) * scale + spread * ((rank[i] ?? 0) - 0.5) * length);
  };
  const x = along(xs, area.x, area.width, tall);
  const y = along(ys, area.y, area.height, wide);
  return points.map((_, i) => ({ x: x[i] ?? 0, y: y[i] ?? 0 }));
}

/**
 * Each dot where it falls, or at the nearest spot in the area that is clear of those placed before
 * it. The outermost are placed first, so the drawing keeps its whole spread and the inner ones move.
 */
function apart(targets: readonly XY[], area: ShareBox): XY[] {
  const GAP = 2 * DOT + 4, STEP = 4;
  const centre = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const out = (p: XY) => Math.max(Math.abs(p.x - centre.x) / Math.max(1, area.width), Math.abs(p.y - centre.y) / Math.max(1, area.height));
  const placed: XY[] = [];
  const free = (p: XY) =>
    p.x >= area.x && p.x <= area.x + area.width && p.y >= area.y && p.y <= area.y + area.height && placed.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= GAP);
  const nearest = (to: XY): XY => {
    if (free(to)) return to;
    for (let reach = STEP; reach <= area.width + area.height; reach += STEP) {
      const turns = Math.ceil((2 * Math.PI * reach) / STEP);
      for (let i = 0; i < turns; i++) {
        const angle = (2 * Math.PI * i) / turns;
        const p = { x: to.x + reach * Math.cos(angle), y: to.y + reach * Math.sin(angle) };
        if (free(p)) return p;
      }
    }
    return to;
  };
  // A target on the edge can fall outside it by a rounding error, which must not move it.
  const inside = ({ x, y }: XY) => ({ x: Math.min(area.x + area.width, Math.max(area.x, x)), y: Math.min(area.y + area.height, Math.max(area.y, y)) });
  const spots = new Map<number, XY>();
  for (const { target, i } of targets.map((t, i) => ({ target: inside(t), i })).sort((a, b) => out(b.target) - out(a.target) || a.i - b.i)) {
    const spot = nearest(target);
    placed.push(spot);
    spots.set(i, spot);
  }
  return targets.map((t, i) => spots.get(i) ?? t);
}

const turn = (a: XY, b: XY, c: XY) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const cross = (a: XY, b: XY, c: XY, d: XY) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;

/**
 * Which tile of a column, counted from the top, each of its dots gets: in the order of the dots'
 * heights, then swapped wherever two lines still cross. Every swap shortens the lines' total
 * length, so it ends.
 */
function untangle<T extends { dot?: XY | undefined }>(side: readonly T[], end: (slot: number) => XY): T[] {
  const order = [...side].sort((a, b) => (a.dot?.y ?? Infinity) - (b.dot?.y ?? Infinity));
  for (let swapped = true; swapped; ) {
    swapped = false;
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const a = order[i], b = order[j];
        if (!a?.dot || !b?.dot || !cross(a.dot, end(i), b.dot, end(j))) continue;
        [order[i], order[j]] = [b, a];
        swapped = true;
      }
    }
  }
  return order;
}

/**
 * One part: tiles down its left and right edges, the dots between them. A straight line from a dot
 * to the inner edge of its tile stays between the columns, so it can cross no tile.
 */
function drawPart(box: ShareBox, points: readonly RoutePoint[], part: number, background: "map" | "drawn") {
  const columns = columnsIn(points.length, box.width);
  const width = Math.min(TILE_MAX.width, (box.width - Math.max(DRAWING_MIN, box.width * 0.36)) / columns);
  const between = box.width - columns * width;
  // Room for the lines to leave the tiles, less where there is little between them.
  const inset = Math.min(DOT + 16, Math.max(DOT, between * 0.15));
  const drawing = {
    x: box.x + width + inset,
    y: box.y + DOT,
    width: Math.max(0, between - 2 * inset),
    height: Math.max(0, box.height - 2 * DOT),
  };
  const pointed = points.flatMap((p) => (p.point ? [{ number: p.number, point: p.point }] : []));
  const places = pointed.map((p) => p.point);
  // On the map a dot's centre keeps a dot's width clear of the tile columns, moved apart or not.
  const area = background === "map" ? shrunk(drawing, DOT) : drawing;
  const map = background === "map" && places.length > 0 ? fitToMap(places, area, box) : undefined;
  const spots = apart(map?.spots ?? project(places, area), area);
  const dots = pointed.map((p, i) => ({ number: p.number, ...(spots[i] ?? { x: drawing.x, y: drawing.y }), radius: DOT, part }));
  const dotOf = new Map(dots.map((d) => [d.number, d]));

  // Each tile on its dot's side of the middle, as far as the columns have room: past that, the dots
  // nearest the middle cross over. A log with no point takes whatever room is left.
  const rows = Math.ceil(points.length / columns);
  const middle = drawing.x + drawing.width / 2;
  const byX = points.map((p) => ({ ...p, dot: dotOf.get(p.number) })).sort((a, b) => (a.dot?.x ?? Infinity) - (b.dot?.x ?? Infinity) || a.number - b.number);
  const west = byX.filter((p) => p.dot && p.dot.x < middle).length;
  const left = Math.min(rows, Math.max(points.length - rows, west));
  const sides = columns === 1 ? [byX] : [byX.slice(0, left), byX.slice(left)];
  const tiles: RouteDrawing["tiles"] = [];
  const leaders: RouteDrawing["leaders"] = [];
  sides.forEach((side, s) => {
    const slot = box.height / side.length;
    const tall = Math.min(TILE_MAX.height, width, slot - 8);
    const x = s === 0 ? box.x : box.x + box.width - width;
    const top = (i: number) => box.y + i * slot + (slot - tall) / 2;
    const end = (i: number) => ({ x: s === 0 ? x + width : x, y: top(i) + tall / 2 });
    untangle(side, end).forEach(({ number, photo, label, dot }, i) => {
      tiles.push({ number, box: { x, y: top(i), width, height: tall }, part, ...present({ photo, label }) });
      if (dot) leaders.push({ number, from: { x: dot.x, y: dot.y }, to: end(i) });
    });
  });
  return { box, dots, tiles, leaders, ...present({ map: map?.view }) };
}

/**
 * The way from a dot in one part to a dot in another that crosses no tile. Straight up or down from
 * a dot is clear, as is all the gap between two rows of parts, and the margin beside them all.
 */
function detour(from: XY, to: XY, a: ShareBox, b: ShareBox, area: ShareBox): XY[] {
  const down = b.y > a.y;
  const beside = (cell: ShareBox, below: boolean) => (below ? cell.y + cell.height + PART_GAP / 2 : cell.y - PART_GAP / 2);
  // Parts in one row are joined over the top of it.
  const out = beside(a, down);
  const into = a.y === b.y ? out : beside(b, !down);
  const along = (y: number) => [{ x: from.x, y }, { x: to.x, y }];
  if (Math.abs(out - into) < 1) return [from, ...along(out), to];
  // Rows with others between them: along the nearer margin past those.
  const margin = (from.x + to.x) / 2 < area.x + area.width / 2 ? area.x / 2 : area.x + area.width + area.x / 2;
  return [from, { x: from.x, y: out }, { x: margin, y: out }, { x: margin, y: into }, { x: to.x, y: into }, to];
}

export function drawRoute(points: readonly RoutePoint[], area: ShareBox, side: "stacked" | "side by side", background: "map" | "drawn"): RouteDrawing {
  const partOf = clusters(points);
  const groups = Array.from({ length: Math.max(0, ...partOf) + 1 }, (_, part) => points.filter((_p, i) => partOf[i] === part));
  const counts = groups.map((g) => g.length);
  const cells = arrange(area, counts, side);
  const parts = groups.map((group, i) => drawPart(cells[i] ?? area, group, i, background));
  const inOrder = <T extends { number: number }>(items: T[]) => items.sort((a, b) => a.number - b.number);
  // The route follows time, so it leaves a part by a connector whenever the next point is elsewhere.
  const lines: RouteDrawing["lines"] = [];
  const connectors: RouteDrawing["connectors"] = [];
  const dots = inOrder(parts.flatMap((p) => p.dots));
  dots.forEach(({ x, y, part }, i) => {
    const before = dots[i - 1], run = lines.at(-1);
    if (run?.part === part) run.points.push({ x, y });
    else lines.push({ part, points: [{ x, y }] });
    const a = before && cells[before.part], b = cells[part];
    if (before && before.part !== part && a && b) connectors.push({ points: detour({ x: before.x, y: before.y }, { x, y }, a, b, area) });
  });
  return {
    decoration: background === "drawn",
    parts: parts.map(({ box, map }) => ({ box, ...present({ map }) })),
    dots,
    tiles: inOrder(parts.flatMap((p) => p.tiles)),
    leaders: inOrder(parts.flatMap((p) => p.leaders)),
    lines,
    connectors,
  };
}
