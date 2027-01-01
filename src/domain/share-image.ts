/**
 * Everything a shared image holds, and where (spec/features/sharing.md, "Sharing as an image"). The
 * screen only paints what comes from here, so what can never appear on an image (coordinates,
 * descriptions, an email) is settled in one place.
 */
import type { Log, LogId, PhotoId, Place, PlaceId } from "./model";
import { collagePhotos, placeLabel, postcardPhoto, tickedLogs, type KnownCities, type PlaceMode, type ShareLayoutKind, type ShareSelection, type ShareTrip } from "./share";
import { drawRoute, routeCap, routeCities, routePoints, type RouteDrawing, type ShareBox } from "./share-route";
import { localDate, wallClockAt, type LocalDate, type LocalTime } from "./time";

export interface ShareOptions {
  aspect: "1:1" | "4:5" | "9:16";
  place: PlaceMode;
  time: boolean;
  title: boolean;
  mark: boolean;
  caption: string;
  /** The photo tapped for the postcard, if any. */
  postcardPhoto?: PhotoId;
}

export const defaultShareOptions: ShareOptions = { aspect: "4:5", place: "city", time: true, title: true, mark: true, caption: "" };

export interface ShareText {
  role: "title" | "summary" | "place" | "date" | "time" | "tile-label" | "caption" | "mark" | "credit";
  text: string;
  box: ShareBox;
  /** Where in the box the text sits; left when absent. */
  align?: "center" | "right";
}

/** What a trip route lies on: the real map, with the credit its service asks, or the made-up pattern. */
export type ShareBackground = { kind: "map"; credit: string } | { kind: "drawn" };

export interface ShareImageModel {
  width: number;
  height: number;
  /** Every text drawn on the image. The numbers of the route's dots and tiles are the only other writing. */
  texts: ShareText[];
  photos: { id: PhotoId; box: ShareBox }[];
  route?: RouteDrawing;
}

const WIDTH = 1080;
/** A text's height as a share of the image's width, so it reads on a phone, where the whole width is a few hundred points. */
const size = (share: number) => Math.round(WIDTH * share);
const SMALL = size(0.047);
const HEADING = size(0.075);
const PLACE = size(0.09);
const MARK_HEIGHT = size(0.037);
const MARK_WIDTH = 260;
/** Small, as map credits are: it is there to be found, not read at a glance. */
const CREDIT_HEIGHT = size(0.024);
const HEIGHTS: Record<ShareOptions["aspect"], number> = { "1:1": 1080, "4:5": 1350, "9:16": 1920 };
const MARK = "TravelKept";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (date: LocalDate) => String(Number(date.slice(8, 10)));
const month = (date: LocalDate) => MONTHS[Number(date.slice(5, 7)) - 1] ?? "";
/** "22 Oct". No year, as the timeline's days have none. */
const dayMonth = (date: LocalDate) => `${day(date)} ${month(date)}`;

/**
 * The image's own words and dates, which follow the interface language (spec/features/sharing.md,
 * "Sharing as an image"). The screen supplies them, since the domain holds no catalogue.
 */
export interface ShareWording {
  /** "22 Oct": a postcard's date. */
  date: (date: LocalDate) => string;
  /** The dates of a trip route's logs: "5 – 9 Dec", "28 Oct – 2 Nov", or the one date. */
  span: (first: LocalDate, last: LocalDate) => string;
  stops: (count: number) => string;
}

export const englishShareWording: ShareWording = {
  date: dayMonth,
  span: (first, last) => (first === last ? dayMonth(first) : `${first.slice(0, 7) === last.slice(0, 7) ? day(first) : dayMonth(first)} – ${dayMonth(last)}`),
  stops: (count) => `${String(count)} stops`,
};

function dateSpan(dates: readonly LocalDate[], wording: ShareWording): string | undefined {
  const sorted = [...dates].sort();
  const first = sorted[0], last = sorted.at(-1);
  return first === undefined || last === undefined ? undefined : wording.span(first, last);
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
  background: ShareBackground;
  logs: Log[];
  places: Map<PlaceId, Place>;
  wording: ShareWording;
}

type Drawn = Pick<ShareImageModel, "texts" | "photos" | "route">;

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
    add(role: ShareText["role"], text: string | undefined, height: number) {
      if (text === undefined || text === "") return;
      texts.push({ role, text, box: box(x, y, width, height) });
      y += Math.round(height * 1.25);
    },
    bottom: () => y,
  };
}

const markText = (height: number, edge: number): ShareText => ({ role: "mark", text: MARK, box: box(WIDTH - edge - MARK_WIDTH, height - edge - MARK_HEIGHT, MARK_WIDTH, MARK_HEIGHT), align: "right" });

function postcard(p: Parts): Drawn {
  const EDGE = 24, PAD = 64;
  const chosen = postcardPhoto(p.trip, p.selection, p.options.postcardPhoto);
  const photos = chosen === undefined ? [] : [{ id: chosen, box: box(EDGE, EDGE, WIDTH - 2 * EDGE, p.height - 2 * EDGE) }];
  const logId: LogId | undefined = p.trip.photos.find((x) => x.id === chosen)?.logId;
  const log = p.logs.find((l) => l.id === logId);
  const place = log && labelOf(p, log);
  const date = log && p.wording.date(localDate(log.time));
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

/**
 * The boxes of `n` photos covering the whole image: rows of equal height, each shared out among its
 * photos, in as many rows as keep the boxes nearest to square. A row with fewer comes first.
 */
function tiling(n: number, height: number): ShareBox[] {
  const rowsOf = (rows: number) => Array.from({ length: rows }, (_, r) => Math.floor(n / rows) + (r >= rows - (n % rows) ? 1 : 0));
  const stretch = (rows: number) => rowsOf(rows).reduce((sum, c) => sum + c * Math.abs(Math.log(WIDTH / c / (height / rows))), 0);
  let best = 1;
  for (let rows = 2; rows <= n; rows++) if (stretch(rows) < stretch(best)) best = rows;
  // Edges are rounded rather than sizes, so neighbours meet exactly.
  const edge = (i: number, of: number, length: number) => Math.round((i * length) / of);
  return rowsOf(best).flatMap((count, r) =>
    Array.from({ length: count }, (_, i) => {
      const x = edge(i, count, WIDTH), y = edge(r, best, height);
      return box(x, y, edge(i + 1, count, WIDTH) - x, edge(r + 1, best, height) - y);
    }),
  );
}

/** Photos and the user's caption only: no title, dates or places. */
function collage(p: Parts): Drawn {
  const PAD = 40;
  const ids = collagePhotos(p.trip, p.selection);
  const boxes = tiling(ids.length, p.height);
  const photos = ids.flatMap((id, i) => {
    const at = boxes[i];
    return at ? [{ id, box: at }] : [];
  });
  const texts: ShareText[] = [];
  const foot = p.height - PAD - (p.options.mark ? MARK_HEIGHT + 8 : 0);
  if (p.options.caption) texts.push({ role: "caption", text: p.options.caption, box: box(PAD, foot - SMALL, WIDTH - 2 * PAD, SMALL), align: "center" });
  if (p.options.mark) texts.push(markText(p.height, PAD));
  return { texts, photos };
}

function route(p: Parts): Drawn {
  const PAD = 32, GAP = 16;
  const points = routePoints(p.trip, p.selection, p.options.place, p.known, routeCap(p.options.aspect));
  const head = stacker(PAD, PAD, WIDTH - 2 * PAD);
  head.add("title", title(p), HEADING);
  const summary = [
    dateSpan(p.logs.map((l) => localDate(l.time)), p.wording),
    routeCities(p.trip, p.selection, p.options.place, p.known),
    p.wording.stops(p.logs.length),
  ];
  head.add("summary", summary.filter((s) => s !== undefined).join(" · "), SMALL);
  const top = head.bottom() + GAP;
  // A map would show where the places are, so hidden places have none.
  const map = p.options.place === "hidden" || p.background.kind === "drawn" ? undefined : p.background;
  const bottom = p.height - PAD - (p.options.mark || map ? MARK_HEIGHT + 8 : 0);
  const drawing = drawRoute(points, box(PAD, top, WIDTH - 2 * PAD, bottom - top), p.options.aspect === "1:1" ? "side by side" : "stacked", map ? "map" : "drawn");
  const labels = drawing.tiles.flatMap(({ label, box: tile }): ShareText[] =>
    label === undefined ? [] : [{ role: "tile-label", text: label, box: box(tile.x + 4, tile.y + tile.height - SMALL - 4, tile.width - 8, SMALL), align: "center" }],
  );
  const texts = [...head.texts, ...labels];
  // The credit shares the footer with the mark, clear of it.
  if (map) texts.push({ role: "credit", text: map.credit, box: box(PAD, p.height - PAD - CREDIT_HEIGHT, WIDTH - 2 * PAD - MARK_WIDTH - GAP, CREDIT_HEIGHT) });
  if (p.options.mark) texts.push(markText(p.height, PAD));
  const photos = drawing.tiles.flatMap(({ photo, box: tile }) => (photo === undefined ? [] : [{ id: photo, box: tile }]));
  return { texts, photos, route: drawing };
}

const LAYOUTS: Record<ShareLayoutKind, (p: Parts) => Drawn> = { postcard, route, collage };

export function shareImageModel(trip: ShareTrip, selection: ShareSelection, layout: ShareLayoutKind, options: ShareOptions, known: KnownCities, background: ShareBackground, wording: ShareWording = englishShareWording): ShareImageModel {
  const height = HEIGHTS[options.aspect];
  const parts: Parts = {
    trip, selection, options, known, height, background, wording,
    logs: tickedLogs(trip, selection),
    places: new Map(trip.places.map((p) => [p.id, p])),
  };
  return { width: WIDTH, height, ...LAYOUTS[layout](parts) };
}
