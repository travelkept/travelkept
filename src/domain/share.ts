/**
 * Sharing a trip as an image (spec/features/sharing.md, "Sharing as an image"): what is picked, what
 * layouts it fits, and everything the image holds. The screen only paints what comes from here, so
 * what can never appear on an image (coordinates, descriptions, an email) is settled in one place.
 */
import { chosenCover } from "./cover";
import { distanceMeters } from "./distance";
import { groupsWithStops } from "./groups";
import { unwrapLongitudes } from "./longitudes";
import type { Group, Log, LogId, PhotoId, Place, PlaceCity, PlaceId } from "./model";
import { localDate, wallClockAt, type LocalDate, type LocalTime } from "./time";
import { byTime } from "./timeline";

// ---- cities ----

/** The city looked up for the place, while the point it was looked up for is still the place's own. */
export function validCity(place: Place): string | undefined {
  const { city } = place;
  return city && city.lat === place.lat && city.lng === place.lng ? city.name : undefined;
}

export type KnownCities = ReadonlyMap<PlaceId, string>;

export function knownCities(places: readonly Place[]): Map<PlaceId, string> {
  return new Map(places.flatMap((p) => {
    const city = validCity(p);
    return city === undefined ? [] : [[p.id, city] as const];
  }));
}

/** The place with its city kept, the trip otherwise as it was. */
export function setPlaceCity<T extends { places: Place[] }>(contents: T, id: PlaceId, city: PlaceCity): T {
  return { ...contents, places: contents.places.map((p) => (p.id === id ? { ...p, city } : p)) };
}

// ---- choosing what to share ----

export interface SharePhoto {
  id: PhotoId;
  logId: LogId;
  time: LocalTime;
  onDevice: boolean;
}

export interface ShareTrip {
  name: string;
  places: readonly Place[];
  logs: readonly Log[];
  photos: readonly SharePhoto[];
  groups?: readonly Group[] | undefined;
}

export interface ShareSelection {
  logs: ReadonlySet<LogId>;
  photos: ReadonlySet<PhotoId>;
}

export const noSelection: ShareSelection = { logs: new Set(), photos: new Set() };

/**
 * The trip as step 1 offers it. `isHidden` keeps items out of the choice altogether, so nothing
 * downstream can share one. Nothing is hidden unless asked.
 */
export function sharePickList(trip: ShareTrip, isHidden: (item: Log | SharePhoto) => boolean = () => false): { trip: ShareTrip; hidden: number } {
  const logs = trip.logs.filter((l) => !isHidden(l));
  const shown = new Set(logs.map((l) => l.id));
  const offered = trip.photos.filter((p) => shown.has(p.logId));
  const photos = offered.filter((p) => !isHidden(p));
  return { trip: { ...trip, logs, photos }, hidden: trip.logs.length - logs.length + offered.length - photos.length };
}

export function canTickPhoto(trip: ShareTrip, id: PhotoId): boolean {
  return trip.photos.some((p) => p.id === id && p.onDevice);
}

export function toggleShareLog(trip: ShareTrip, selection: ShareSelection, id: LogId): ShareSelection {
  const logs = new Set(selection.logs);
  const photos = new Set(selection.photos);
  const ticked = logs.delete(id);
  if (!ticked) logs.add(id);
  for (const p of trip.photos) {
    if (p.logId !== id) continue;
    if (ticked) photos.delete(p.id);
    else if (p.onDevice) photos.add(p.id);
  }
  return { logs, photos };
}

export function toggleSharePhoto(trip: ShareTrip, selection: ShareSelection, id: PhotoId): ShareSelection {
  const photo = trip.photos.find((p) => p.id === id);
  if (!photo?.onDevice) return selection;
  const logs = new Set(selection.logs);
  const photos = new Set(selection.photos);
  if (photos.delete(id)) {
    if (!trip.photos.some((p) => p.logId === photo.logId && photos.has(p.id))) logs.delete(photo.logId);
  } else {
    photos.add(id);
    logs.add(photo.logId);
  }
  return { logs, photos };
}

export function selectAllToShare(trip: ShareTrip): ShareSelection {
  return { logs: new Set(trip.logs.map((l) => l.id)), photos: new Set(trip.photos.filter((p) => p.onDevice).map((p) => p.id)) };
}

export function shareCounts(trip: ShareTrip, selection: ShareSelection): { logs: number; photos: number } {
  // A photo ticked while it was still being read, that turned out not to be here, is not counted.
  return { logs: selection.logs.size, photos: trip.photos.filter((p) => p.onDevice && selection.photos.has(p.id)).length };
}

const tickedLogs = (trip: ShareTrip, selection: ShareSelection): Log[] => trip.logs.filter((l) => selection.logs.has(l.id)).sort(byTime);

const tickedPhotos = (trip: ShareTrip, selection: ShareSelection): SharePhoto[] =>
  trip.photos
    .filter((p) => p.onDevice && selection.photos.has(p.id))
    .sort((a, b) => a.time.instant - b.time.instant || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** The places of the ticked logs, each once, in time order. */
function tickedPlaces(trip: ShareTrip, selection: ShareSelection): Place[] {
  const byId = new Map(trip.places.map((p) => [p.id, p]));
  const places = tickedLogs(trip, selection).flatMap((l) => (l.placeId === undefined ? [] : (byId.get(l.placeId) ?? [])));
  return [...new Set(places)];
}

export function placesToLookUpCity(trip: ShareTrip, selection: ShareSelection, known: KnownCities): Place[] {
  return tickedPlaces(trip, selection).filter((p) => !known.has(p.id));
}

export function unknownCityCount(trip: ShareTrip, selection: ShareSelection, known: KnownCities): number {
  return placesToLookUpCity(trip, selection, known).length;
}

// ---- layouts ----

export type ShareLayoutKind = "postcard" | "route" | "collage";
export type LayoutFit = { fits: true } | { fits: false; why: "photos"; need: number; have: number } | { fits: false; why: "cities" };
type CollageCount = 4 | 6 | 9;
const COLLAGE_COUNTS: readonly CollageCount[] = [4, 6, 9];
/** How far apart two places stand in for two cities while a city is not known. */
const FAR_METERS = 10_000;
const ROUTE_PHOTOS = 4;

function routeFits(trip: ShareTrip, selection: ShareSelection, known: KnownCities): boolean {
  const places = tickedPlaces(trip, selection);
  if (new Set(places.flatMap((p) => known.get(p.id) ?? [])).size >= 2) return true;
  if (places.every((p) => known.has(p.id))) return false;
  return places.some((a, i) => places.slice(i + 1).some((b) => distanceMeters(a.lat, a.lng, b.lat, b.lng) >= FAR_METERS));
}

export function layoutFits(trip: ShareTrip, selection: ShareSelection, known: KnownCities): Record<ShareLayoutKind, LayoutFit> {
  const have = tickedPhotos(trip, selection).length;
  const needs = (need: number): LayoutFit => (have >= need ? { fits: true } : { fits: false, why: "photos", need, have });
  return {
    postcard: needs(1),
    route: routeFits(trip, selection, known) ? { fits: true } : { fits: false, why: "cities" },
    collage: needs(4),
  };
}

/** The layout step 2 opens with; undefined when none fits what is ticked. */
export function defaultLayout(trip: ShareTrip, selection: ShareSelection, known: KnownCities): ShareLayoutKind | undefined {
  const fits = layoutFits(trip, selection, known);
  if (selection.logs.size > 1 && fits.route.fits) return "route";
  return (["postcard", "route", "collage"] as const).find((kind) => fits[kind].fits);
}

export function collageCounts(trip: ShareTrip, selection: ShareSelection): CollageCount[] {
  const have = tickedPhotos(trip, selection).length;
  return COLLAGE_COUNTS.filter((n) => n <= have);
}

// ---- the trip route's stops ----

export type PlaceMode = "city" | "exact" | "hidden";

export interface RouteStop {
  number: number;
  logIds: LogId[];
  placeId?: PlaceId;
  point?: { lat: number; lng: number };
  label?: string;
  date: LocalDate;
}

/** A log's place as the image writes it. Never the coordinates an unnamed place is shown by on screen. */
function placeLabel(log: Log, place: Place | undefined, mode: PlaceMode, known: KnownCities): string | undefined {
  switch (mode) {
    case "city":
      return place && known.get(place.id);
    case "exact":
      return log.title ?? (place ? place.name : log.toFind?.name);
    case "hidden":
      return undefined;
  }
}

/** Consecutive ticked logs at one place are one stop, whatever the labels say. */
export function routeStops(trip: ShareTrip, selection: ShareSelection, mode: PlaceMode, known: KnownCities): RouteStop[] {
  const byId = new Map(trip.places.map((p) => [p.id, p]));
  const stops: RouteStop[] = [];
  for (const log of tickedLogs(trip, selection)) {
    const last = stops.at(-1);
    if (last && log.placeId !== undefined && last.placeId === log.placeId) {
      last.logIds.push(log.id);
      continue;
    }
    const place = log.placeId === undefined ? undefined : byId.get(log.placeId);
    const label = placeLabel(log, place, mode, known);
    stops.push({
      number: stops.length + 1,
      logIds: [log.id],
      ...(place && { placeId: place.id, point: { lat: place.lat, lng: place.lng } }),
      ...(label !== undefined && { label }),
      date: localDate(log.time),
    });
  }
  return stops;
}

export interface StopRun {
  from: number;
  to: number;
  label?: string;
}

/** What the stop list and the map label: in city mode, stops in a row in one city share a label. */
export function stopRuns(stops: readonly RouteStop[], mode: PlaceMode): StopRun[] {
  const runs: StopRun[] = [];
  for (const { number, label } of stops) {
    const last = runs.at(-1);
    if (mode === "city" && last && label !== undefined && last.label === label) last.to = number;
    else runs.push({ from: number, to: number, ...(label !== undefined && { label }) });
  }
  return runs;
}

// ---- which photos ----

export function layoutPhotos(trip: ShareTrip, selection: ShareSelection, layout: ShareLayoutKind, collageCount: CollageCount): PhotoId[] {
  const photos = tickedPhotos(trip, selection);
  /** A cover the user chose, while it is ticked. */
  const ticked = (id: PhotoId | undefined) => photos.find((p) => p.id === id);
  const logCoverOf = (id: LogId | undefined) => (id === undefined ? undefined : ticked(chosenCover(trip, { log: id })));
  if (layout === "postcard") {
    const group = groupsWithStops(trip.groups ?? [], trip.logs).find((g) => photos.every((p) => g.stops.some((s) => s.id === p.logId)));
    const chosen = (group && ticked(chosenCover(trip, { group: group.group.id }))) ?? logCoverOf(tickedLogs(trip, selection)[0]?.id) ?? photos[0];
    return chosen ? [chosen.id] : [];
  }
  if (layout === "collage") return photos.slice(0, collageCount).map((p) => p.id);
  const picked = new Set<SharePhoto>();
  for (const stop of routeStops(trip, selection, "hidden", new Map()).slice(0, ROUTE_PHOTOS)) {
    const first = logCoverOf(stop.logIds[0]) ?? photos.find((p) => stop.logIds.includes(p.logId));
    if (first) picked.add(first);
  }
  for (const p of photos) {
    if (picked.size >= ROUTE_PHOTOS) break;
    picked.add(p);
  }
  return photos.filter((p) => picked.has(p)).map((p) => p.id);
}

// ---- the image ----

export interface ShareOptions {
  aspect: "1:1" | "4:5" | "9:16";
  place: PlaceMode;
  time: boolean;
  title: boolean;
  map: boolean;
  mark: boolean;
  theme: "light" | "dark";
  collageCount: CollageCount;
  caption: string;
}

export const defaultShareOptions: ShareOptions = { aspect: "4:5", place: "city", time: true, title: true, map: true, mark: true, theme: "light", collageCount: 4, caption: "" };

export interface ShareBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShareText {
  role: "title" | "dates" | "place" | "date" | "time" | "stop" | "map-label" | "caption" | "mark";
  text: string;
  box: ShareBox;
  /** Where in the box the text sits; left when absent. */
  align?: "center" | "right";
}

export interface ShareImageModel {
  width: number;
  height: number;
  theme: ShareOptions["theme"];
  /** Every text drawn on the image, the map's labels included. The dots' numbers are the only other writing. */
  texts: ShareText[];
  photos: { id: PhotoId; box: ShareBox }[];
  map?: { box: ShareBox; dots: { number: number; x: number; y: number }[] };
  /** The block the stop list stands in. */
  list?: ShareBox;
}

const WIDTH = 1080;
/** A text's height as a share of the image's width, so it reads on a phone, where the whole width is a few hundred points. */
const size = (share: number) => Math.round(WIDTH * share);
const SMALL = size(0.047);
const HEADING = size(0.075);
const PLACE = size(0.09);
const MARK_HEIGHT = size(0.037);
const HEIGHTS: Record<ShareOptions["aspect"], number> = { "1:1": 1080, "4:5": 1350, "9:16": 1920 };
const MARK = "TravelKept";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "22 Oct". No year, as the timeline's days have none. */
const dayMonth = (date: LocalDate) => `${String(Number(date.slice(8, 10)))} ${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""}`;

function dateSpan(dates: readonly LocalDate[]): string | undefined {
  const sorted = [...dates].sort();
  const first = sorted[0], last = sorted.at(-1);
  if (first === undefined || last === undefined) return undefined;
  return first === last ? dayMonth(first) : `${dayMonth(first)} – ${dayMonth(last)}`;
}

function clockText({ instant, zone }: LocalTime): string {
  const w = wallClockAt(instant, zone);
  return `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}`;
}

const box = (x: number, y: number, width: number, height: number): ShareBox => ({ x, y, width, height });

/** Everything one layout draws from, worked out once. */
interface Parts {
  trip: ShareTrip;
  selection: ShareSelection;
  options: ShareOptions;
  known: KnownCities;
  height: number;
  logs: Log[];
  places: Map<PlaceId, Place>;
  photos: PhotoId[];
}

type Drawn = Pick<ShareImageModel, "texts" | "photos" | "map" | "list">;

const title = (p: Parts) => (p.options.title && p.trip.name ? p.trip.name : undefined);
/** A time is of one moment, so only an image of one log has one. */
const time = (p: Parts) => (p.options.time && p.logs.length === 1 && p.logs[0] ? clockText(p.logs[0].time) : undefined);
const labelOf = (p: Parts, log: Log) => placeLabel(log, log.placeId === undefined ? undefined : p.places.get(log.placeId), p.options.place, p.known);

/** Texts set from a top edge downwards, each leaving room for the next. */
function stacker(x: number, top: number, width: number) {
  const texts: ShareText[] = [];
  let y = top;
  return {
    texts,
    add(role: ShareText["role"], text: string | undefined, height: number, align?: ShareText["align"]) {
      if (text === undefined || text === "") return;
      texts.push({ role, text, box: box(x, y, width, height), ...(align && { align }) });
      y += Math.round(height * 1.25);
    },
    bottom: () => y,
  };
}

const markText = (height: number, edge: number): ShareText => ({ role: "mark", text: MARK, box: box(WIDTH - edge - 260, height - edge - MARK_HEIGHT, 260, MARK_HEIGHT), align: "right" });

function postcard(p: Parts): Drawn {
  const EDGE = 24, PAD = 64;
  const photos = p.photos.map((id) => ({ id, box: box(EDGE, EDGE, WIDTH - 2 * EDGE, p.height - 2 * EDGE) }));
  const photo = p.trip.photos.find((x) => x.id === p.photos[0]);
  const log = p.logs.find((l) => l.id === photo?.logId);
  const place = log && labelOf(p, log);
  const date = log && dayMonth(localDate(log.time));
  const at = time(p);
  // Stacked up from the bottom, so what is left out leaves no gap.
  const lines = [title(p) && SMALL, place && PLACE, (date || at) && SMALL].filter((h): h is number => typeof h === "number");
  const tall = lines.reduce((sum, h) => sum + Math.round(h * 1.25), 0);
  const stack = stacker(PAD, p.height - PAD - tall - (p.options.mark ? MARK_HEIGHT : 0), WIDTH - 2 * PAD);
  stack.add("title", title(p), SMALL);
  stack.add("place", place, PLACE);
  const texts = stack.texts;
  const y = stack.bottom();
  if (date) texts.push({ role: "date", text: date, box: box(PAD, y, 200, SMALL) });
  if (at) texts.push({ role: "time", text: at, box: box(PAD + 220, y, 160, SMALL) });
  if (p.options.mark) texts.push(markText(p.height, 48));
  return { texts, photos };
}

/** Photos and the user's caption only: no title, dates or places. */
function collage(p: Parts): Drawn {
  const PAD = 40, GAP = 12;
  const captionHeight = p.options.caption ? SMALL + 2 * GAP : 0;
  const foot = PAD + (p.options.mark ? MARK_HEIGHT + 8 : 0) + captionHeight;
  const gridWidth = WIDTH - 2 * PAD, gridHeight = p.height - PAD - foot;
  const n = p.photos.length;
  const columns = n <= 1 ? 1 : n <= 4 ? 2 : n === 6 && p.height > WIDTH ? 2 : 3;
  const rows = Math.ceil(n / columns);
  const width = (gridWidth - (columns - 1) * GAP) / columns, height = (gridHeight - (rows - 1) * GAP) / rows;
  const photos = p.photos.map((id, i) => ({ id, box: box(PAD + (i % columns) * (width + GAP), PAD + Math.floor(i / columns) * (height + GAP), width, height) }));
  const texts: ShareText[] = [];
  if (p.options.caption) texts.push({ role: "caption", text: p.options.caption, box: box(PAD, PAD + gridHeight + GAP, gridWidth, SMALL), align: "center" });
  if (p.options.mark) texts.push(markText(p.height, PAD));
  return { texts, photos };
}

/** Web Mercator, as the app's map draws, in turns of the world from its west and north edges. */
const mercator = (lat: number, lng: number) => {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
};

/** A stop's dot on the map, which the painter draws and labels keep off. */
export const DOT_RADIUS = 28;

/** A label's width, near enough to keep it off the others: wide scripts take a square each. */
const textWidth = (text: string, height: number) => Array.from(text).reduce((w, c) => w + (c.charCodeAt(0) > 0x2e7f ? 1 : 0.58), 0) * height * 0.8;

const overlap = (a: ShareBox, b: ShareBox) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

function routeMap(area: ShareBox, stops: readonly RouteStop[], runs: readonly StopRun[]): { map: NonNullable<ShareImageModel["map"]>; labels: ShareText[] } {
  const MARGIN = 80, RADIUS = DOT_RADIUS, LABEL = SMALL;
  const placed = stops.flatMap((s) => (s.point ? [{ number: s.number, ...s.point }] : []));
  const lngs = unwrapLongitudes(placed);
  const flat = placed.map((s, i) => mercator(s.lat, lngs[i] ?? s.lng));
  const xs = flat.map((f) => f.x), ys = flat.map((f) => f.y);
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Stops all at one spot are not magnified without limit.
  const scale = Math.min((area.width - 2 * MARGIN) / Math.max(east - west, 1e-5), (area.height - 2 * MARGIN) / Math.max(south - north, 1e-5));
  const dots = placed.map((s, i) => ({
    number: s.number,
    x: area.x + area.width / 2 + ((flat[i]?.x ?? 0) - (west + east) / 2) * scale,
    y: area.y + area.height / 2 + ((flat[i]?.y ?? 0) - (north + south) / 2) * scale,
  }));
  const taken = dots.map((d) => box(d.x - RADIUS, d.y - RADIUS, 2 * RADIUS, 2 * RADIUS));
  const labels = runs.flatMap((run): ShareText[] => {
    const dot = dots.find((d) => d.number >= run.from && d.number <= run.to);
    if (!dot || run.label === undefined) return [];
    const width = Math.min(textWidth(run.label, LABEL), area.width / 2);
    const beside = dot.x + RADIUS + 8, before = dot.x - RADIUS - 8 - width;
    // Beside the dot, else above or below it: wherever it covers least of what is there already.
    const tries = [
      box(beside, dot.y - LABEL / 2, width, LABEL),
      box(before, dot.y - LABEL / 2, width, LABEL),
      box(dot.x - width / 2, dot.y + RADIUS + 4, width, LABEL),
      box(dot.x - width / 2, dot.y - RADIUS - 4 - LABEL, width, LABEL),
    ].map((b) => ({ ...b, x: Math.max(area.x + 4, Math.min(b.x, area.x + area.width - width - 4)) }));
    const covered = (b: ShareBox) => taken.reduce((sum, t) => sum + overlap(b, t), 0);
    const best = tries.reduce((a, b) => (covered(b) < covered(a) ? b : a));
    taken.push(best);
    return [{ role: "map-label", text: run.label, box: best }];
  });
  return { map: { box: area, dots }, labels };
}

/** One entry of the stop list: "1–2 Kyoto", "4" for a stop with no label, or "Stop 1 · 22 Oct" when places are hidden. */
function stopText(run: StopRun, stops: readonly RouteStop[], mode: PlaceMode): string {
  const numbers = run.from === run.to ? String(run.from) : `${String(run.from)}–${String(run.to)}`;
  if (mode !== "hidden") return run.label === undefined ? numbers : `${numbers} ${run.label}`;
  const stop = stops[run.from - 1];
  return stop ? `Stop ${numbers} · ${dayMonth(stop.date)}` : numbers;
}

/**
 * The stop list in its block: one column while short, then two or three. Its lines never get
 * smaller, so beside a map it takes at most half the room and counts the stops it has no room for.
 */
function stopList(entries: readonly string[], width: number, room: number) {
  const PAD = 24, ROW = Math.round(SMALL * 1.3);
  const rows = Math.max(1, Math.floor((room - 2 * PAD) / ROW));
  const columns = entries.length <= Math.min(3, rows) ? 1 : entries.length <= rows * 2 ? 2 : 3;
  const holds = columns * rows;
  const shown = entries.length <= holds ? entries : [...entries.slice(0, holds - 1), `+${String(entries.length - holds + 1)} more`];
  const used = Math.ceil(shown.length / columns);
  const height = used * ROW + 2 * PAD;
  const columnWidth = (width - 2 * PAD) / columns;
  const place = (left: number, top: number): ShareText[] =>
    shown.map((text, i) => ({ role: "stop", text, box: box(left + PAD + Math.floor(i / used) * columnWidth, top + PAD + (i % used) * ROW, columnWidth - 12, SMALL) }));
  return { height, place };
}

function route(p: Parts): Drawn {
  const PAD = 56, GAP = 16;
  const head = stacker(PAD, PAD, WIDTH - 2 * PAD);
  head.add("title", title(p), HEADING);
  head.add("dates", dateSpan(p.logs.map((l) => localDate(l.time))), SMALL);
  head.add("time", time(p), SMALL);
  const stops = routeStops(p.trip, p.selection, p.options.place, p.known);
  const runs = stopRuns(stops, p.options.place);
  const width = WIDTH - 2 * PAD;
  const photoCount = p.photos.length;
  const side = photoCount > 0 ? (width - (ROUTE_PHOTOS - 1) * GAP) / ROUTE_PHOTOS : 0;
  const photosTop = p.height - PAD - (p.options.mark ? MARK_HEIGHT : 0) - side;
  const photos = p.photos.map((id, i) => ({ id, box: box(PAD + i * (side + GAP), photosTop, side, side) }));

  const top = head.bottom() + GAP, room = photosTop - GAP - top;
  const withMap = p.options.map && stops.some((s) => s.point);
  const list = stopList(runs.map((run) => stopText(run, stops, p.options.place)), width, withMap ? room / 2 : room);
  const listTop = withMap ? photosTop - GAP - list.height : top;
  const drawn = withMap ? routeMap(box(PAD, top, width, listTop - GAP - top), stops, runs) : undefined;
  const texts = [...head.texts, ...list.place(PAD, listTop), ...(drawn?.labels ?? [])];
  if (p.options.mark) texts.push(markText(p.height, PAD - 16));
  return { texts, photos, list: box(PAD, listTop, width, list.height), ...(drawn && { map: drawn.map }) };
}

const LAYOUTS: Record<ShareLayoutKind, (p: Parts) => Drawn> = { postcard, route, collage };

export function shareImageModel(trip: ShareTrip, selection: ShareSelection, layout: ShareLayoutKind, options: ShareOptions, known: KnownCities): ShareImageModel {
  // A collage holds one of its counts: the largest there are photos for, up to the one chosen.
  const count = collageCounts(trip, selection).filter((n) => n <= options.collageCount).at(-1) ?? options.collageCount;
  const height = HEIGHTS[options.aspect];
  const parts: Parts = {
    trip, selection, options, known, height,
    logs: tickedLogs(trip, selection),
    places: new Map(trip.places.map((p) => [p.id, p])),
    photos: layoutPhotos(trip, selection, layout, count),
  };
  return { width: WIDTH, height, theme: options.theme, ...LAYOUTS[layout](parts) };
}
