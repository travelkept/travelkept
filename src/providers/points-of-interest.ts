/**
 * Points of interest (spec/features/map.md, "Map provider", "Points of interest need no key";
 * spec/features/photo-import.md, "Placing photos"): the named sights, shops, parks and stations near
 * a point, which name the places an import makes. One role behind one interface. The app asks Photon
 * first (photon-poi.ts) and Overpass, in this file, only when Photon fails or is busy; the fake
 * stands in for both in the end-to-end tests, and the same contract tests run on all of them. A
 * third source, such as Google's Places once its terms allow it, is another implementation.
 */
import type { NameLanguage, PoiCandidate } from "../domain";
import { giveUpAfter, SERVICE_TIMEOUT_MS } from "./give-up";

/**
 * How long looking up names for places waits (spec/features/map.md, "A service that does not
 * answer"): a little longer than the time its query asks Overpass to finish within, so an answer
 * Overpass may still send is never given up on.
 */
export const MANY_TIMEOUT_MS = 30_000;

export interface PoiOptions {
  /** Which names to give. */
  names: NameLanguage;
  /**
   * Someone is waiting on the answer, as an import's summary does: `nearEach` gives up after the
   * time for one ask, not the longer wait for many places (spec/features/map.md, "A service that
   * does not answer").
   */
  waiting?: true;
}

/** A thing found near a point, with where it is when the service says, so it can be measured from another. */
export type Found = PoiCandidate & {
  at?: Point;
  /** An area's box, `[minLon, maxLat, maxLon, minLat]`. */
  extent?: [number, number, number, number];
};

/** A service's answer for the circle around one point. */
export interface PoiCircle {
  centre: Point;
  radiusMeters: number;
  /** The service gave all it holds there. */
  complete: boolean;
  /** Everything that counts in the circle, kinds left out already dropped. */
  found: Found[];
  /** What the ask answers for the centre: what was found, cut to 75 m. */
  answer: PoiCandidate[];
}

export interface PointsOfInterest {
  /**
   * Named points of interest within 75 m of `point`; an empty list when there are none. An area the
   * point lies in is found, at 0 m, only by Overpass; Photon finds an area only by its own point or
   * its box lying within 75 m, so a park or a mountain whose edge is farther off is missed there. Rejects with an error named "AbortError" once `signal` aborts,
   * and with an error when the service fails or does not answer.
   */
  near(point: { lat: number; lng: number }, options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[]>;
  /**
   * `near` for up to 5 points in one ask (spec/features/map.md, "Asking for many places at once"):
   * one list per point, in the order of `points`, each holding only what is near that point. The
   * whole ask fails together, with the errors `near` fails with.
   */
  nearEach(points: { lat: number; lng: number }[], options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[][]>;
}

/** A service that can also give its whole answers, which is what can be kept on the device. */
export interface CirclePointsOfInterest extends PointsOfInterest {
  /** `nearEach`'s ask, answering with each circle the service was asked for. */
  circles(points: { lat: number; lng: number }[], options: PoiOptions, signal: AbortSignal): Promise<PoiCircle[]>;
}

type Point = { lat: number; lng: number };

const OVERPASS = "https://overpass-api.de/api/interpreter";
/** The answers of a service too busy just now, worth asking again a little later. */
export const BUSY = new Set([429, 502, 503, 504]);
/** How far from the point a thing can be and still be a candidate, in metres. */
const RADIUS_METERS = 75;
/** How far a service is asked to look: further than a candidate, so its answer can serve points near by. */
export const CIRCLE_METERS = 100;
/** Tag keys that make a named thing a point of interest, in the order its kind is read from them. */
export const KIND_KEYS = ["amenity", "tourism", "shop", "leisure", "historic"] as const;
/**
 * Tags that make a thing one by their value: stations, which have no key of their own. A station's
 * building counts too, since Photon gives some stations only as that (the Eizan ropeway's, recorded
 * December 2026).
 */
export const KIND_TAGS = [["railway", "station"], ["public_transport", "station"], ["building", "train_station"]] as const;
/**
 * Kinds under a kind key that name no place anyone visits: information boards, maps and
 * guideposts, and the street furniture and small amenities found on any street. One close by would
 * otherwise name a place instead of what was visited (spec/features/map.md, "Points of interest
 * need no key"). Rented bicycles, taxis and bus stations are not here: people go to them.
 */
const NOT_KINDS = new Set([
  "tourism=information",
  ...[
    "telephone", "toilets", "vending_machine", "parking", "parking_entrance", "parking_space", "motorcycle_parking", "bicycle_parking",
    "atm", "bench", "waste_basket", "waste_disposal", "recycling", "drinking_water", "water_point", "shelter", "post_box", "letter_box",
    "charging_station", "fire_hydrant", "clock", "grit_bin", "smoking_area", "ticket_validator", "compressed_air", "vacuum_cleaner",
  ].map((value) => `amenity=${value}`),
  "leisure=picnic_table",
]);

/**
 * The statements for what is near a point and what it lies in, the sets named after `key`. One
 * search around the point, whose kinds are picked out of what it found, and one look at the areas
 * it lies in: a query grows with its points, not with the kinds it looks for.
 */
function statements({ lat, lng }: Point, key: string): string[] {
  const filters = [...KIND_KEYS.map((k) => `["${k}"]`), ...KIND_TAGS.map(([k, v]) => `["${k}"="${v}"]`)];
  const near = `near${key}`, within = `inside${key}`;
  return [
    `nwr(around:${String(CIRCLE_METERS)},${String(lat)},${String(lng)})["name"]->.${near};`,
    "(", ...filters.map((f) => `  nwr.${near}${f};`), ");",
    // `out tags geom` gives the shape of each way and relation, which the distance is measured to.
    "out tags geom;",
    `is_in(${String(lat)},${String(lng)})->.${within};`,
    "(", ...filters.map((f) => `  area.${within}["name"]${f};`), ");",
    "out tags;",
  ];
}

/**
 * One query for what is near and what the point lies in. Only the point and the distance are sent:
 * names are chosen on the device, so the query is the same whichever names are asked for.
 */
function query(point: Point): string {
  return ["[out:json][timeout:8];", ...statements(point, "")].join("\n");
}

/** How long the fallback asks Overpass to finish a query for several points within. */
const MANY_SERVER_SECONDS = 25;

/**
 * One query for several points. Overpass echoes `make sep i=<k>; out;` back as an element, so the
 * answer is split at those markers into what belongs to each point.
 */
function queryEach(points: readonly Point[], serverSeconds: number): string {
  return [`[out:json][timeout:${String(serverSeconds)}];`, ...points.flatMap((p, k) => [`make sep i=${String(k)}; out;`, ...statements(p, String(k))])].join("\n");
}

type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
export const text = (o: Json, key: string): string | undefined => (typeof o[key] === "string" && o[key] !== "" ? o[key] : undefined);
export const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The tag that says what kind of point of interest a thing is, or undefined when it is none. */
export function kindOf(tags: Json): string | undefined {
  for (const key of KIND_KEYS) {
    const value = text(tags, key);
    if (value !== undefined && !NOT_KINDS.has(`${key}=${value}`)) return `${key}=${value}`;
  }
  const station = KIND_TAGS.find(([k, v]) => tags[k] === v);
  return station && `${station[0]}=${station[1]}`;
}

/**
 * The tag a thing's name is read from (spec/features/map.md, "Points of interest need no key"): its
 * own `name`, never a translation. The query asks only for things that have one.
 */
const NAME_TAG: Record<NameLanguage, string> = { local: "name" };

export interface Spot {
  lat: number;
  lon: number;
}

/** Every vertex of a way's `geometry`, or of the ways of a relation's members, as lines of points. */
function linesOf(element: Json): Spot[][] {
  const line = (geometry: unknown): Spot[] =>
    Array.isArray(geometry) ? (geometry as unknown[]).flatMap((g) => (isObject(g) && finite(g.lat) && finite(g.lon) ? [{ lat: g.lat, lon: g.lon }] : [])) : [];
  if (Array.isArray(element.members)) {
    return (element.members as unknown[]).flatMap((m) => {
      if (!isObject(m)) return [];
      const own = m.type === "node" && finite(m.lat) && finite(m.lon) ? [[{ lat: m.lat, lon: m.lon }]] : [];
      return [...own, line(m.geometry)];
    });
  }
  if (element.geometry !== undefined) return [line(element.geometry)];
  return finite(element.lat) && finite(element.lon) ? [[{ lat: element.lat, lon: element.lon }]] : [];
}

export const METERS_PER_DEGREE = 111_195;

/** Metres from `from` to the nearest point of any line, reading a line of one point as that point. */
export function distanceTo(from: { lat: number; lng: number }, lines: Spot[][]): number | undefined {
  // Flat, around the point: right to well under a metre over a few dozen metres.
  const east = Math.cos((from.lat * Math.PI) / 180) * METERS_PER_DEGREE;
  const flat = (s: Spot) => ({ x: (s.lon - from.lng) * east, y: (s.lat - from.lat) * METERS_PER_DEGREE });
  let best: number | undefined;
  for (const line of lines) {
    const points = line.map(flat);
    for (const [i, a] of points.entries()) {
      const b = points[i + 1] ?? a;
      const dx = b.x - a.x, dy = b.y - a.y;
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / length));
      const meters = Math.hypot(a.x + t * dx, a.y + t * dy);
      if (best === undefined || meters < best) best = meters;
    }
  }
  return best;
}

/** Overpass numbers the area of a way from 2 400 000 000 and of a relation from 3 600 000 000. */
function areaOwner(id: number): string | undefined {
  if (id >= 3_600_000_000) return `R${String(id - 3_600_000_000)}`;
  if (id >= 2_400_000_000) return `W${String(id - 2_400_000_000)}`;
  return undefined;
}

const OBJECT_LETTERS: Record<string, string> = { node: "N", way: "W", relation: "R" };

/** "N123", "W45", "R6": an element's type and number, as the identifier writes them. */
function objectId(type: unknown, id: number): string | undefined {
  const letter = typeof type === "string" ? OBJECT_LETTERS[type] : undefined;
  return letter && `${letter}${String(id)}`;
}

/** The elements of Overpass's answer. It comes from outside the app, so its shape is checked, not trusted. */
function elementsIn(body: unknown): unknown[] {
  if (!isObject(body) || !Array.isArray(body.elements)) throw new Error("Overpass's answer has no list of elements");
  // An answer that says its query failed on Overpass's side is a failure, not what had been found by
  // then. The remark is Overpass's own long English text, so it is not kept (map.md, "A busy service").
  if (typeof body.remark === "string") throw new Error("Overpass couldn't finish the search");
  return body.elements as unknown[];
}

/**
 * The candidates among what was found: within 75 m, each thing once, at its nearer distance. Nearest
 * first, a tie by name (spec/features/photo-import.md, "Placing photos") and then by identifier, not
 * as the service happened to list them, so an answer worked out from a kept circle is the live one.
 */
export function candidates(found: readonly Found[]): PoiCandidate[] {
  const once = new Map<string, PoiCandidate>();
  for (const { name, tag, distanceMeters, providerId } of found) {
    if (distanceMeters > RADIUS_METERS) continue;
    const seen = once.get(providerId);
    if (!seen || distanceMeters < seen.distanceMeters) once.set(providerId, { name, tag, distanceMeters, providerId });
  }
  return [...once.values()].sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name) || a.providerId.localeCompare(b.providerId));
}

/** What counts among `elements`, measured from `point`. */
function foundIn(elements: unknown[], point: Point, names: NameLanguage): Found[] {
  const found: Found[] = [];
  for (const element of elements) {
    if (!isObject(element) || !isObject(element.tags) || !finite(element.id)) continue;
    const kind = kindOf(element.tags);
    const name = text(element.tags, NAME_TAG[names]);
    if (kind === undefined || name === undefined) continue;
    // An area is one the point lies in: its owner's identifier, at 0 m.
    const owner = element.type === "area" ? areaOwner(element.id) : objectId(element.type, element.id);
    const meters = element.type === "area" ? 0 : distanceTo(point, linesOf(element));
    if (owner === undefined || meters === undefined) continue;
    // Only a node is one point. The device cannot measure a way, a relation or an area from another
    // point as Overpass does, so a circle holding one is not reused.
    const at = element.type === "node" && finite(element.lat) && finite(element.lon) ? { lat: element.lat, lng: element.lon } : undefined;
    // A way the point lies in comes twice, as itself and as its area: `candidates` keeps the nearer, 0.
    found.push({ name, tag: kind, distanceMeters: meters, providerId: `osm:${owner}`, ...(at && { at }) });
  }
  return found;
}

/** The elements after each marker `make sep i=<k>`, up to the next: one list per point. */
function splitByMarker(elements: unknown[], count: number): unknown[][] {
  const parts: (unknown[] | undefined)[] = Array.from({ length: count }, () => undefined);
  let current: unknown[] | undefined;
  for (const element of elements) {
    if (isObject(element) && element.type === "sep" && isObject(element.tags)) {
      const k = Number(element.tags.i);
      current = Number.isInteger(k) && k >= 0 && k < count ? (parts[k] = []) : undefined;
    } else current?.push(element);
  }
  // A place with no marker cannot be told from one with nothing near, and a silent "nothing found"
  // would end its lookup, so the answer is a failure.
  return parts.map((part) => {
    if (part === undefined) throw new Error("Overpass's answer is missing a place's marker");
    return part;
  });
}

/** How hard to try a busy service before giving up (spec/features/map.md, "A busy service"). */
interface Retry {
  /** How long to wait before each ask again: its length is how often a busy service is asked again. */
  backoffMs: readonly number[];
  /** The longest wait a Retry-After is honoured for; asking for more gives up at once. */
  mostWaitMs: number;
}

const RETRY: Retry = { backoffMs: [1000, 3000], mostWaitMs: 10_000 };

/** A service stayed too busy to answer; the interface's callers tell it by its name. */
export class BusyError extends Error {
  override name = "BusyError";
}

/** Waits `ms`, rejecting as aborted once `signal` aborts. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const aborted = () => { clearTimeout(timer); reject(new DOMException("The request was aborted.", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", aborted); resolve(); }, ms);
    if (signal.aborted) aborted();
    else signal.addEventListener("abort", aborted, { once: true });
  });
}

/** Retry-After in milliseconds, given in seconds or as a date; undefined when absent or unreadable. */
function retryAfterMs(response: Response): number | undefined {
  const header = response.headers.get("Retry-After");
  if (header === null || header.trim() === "") return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/** What one request to Overpass came back with. */
type Reply = { ok: true; body: unknown } | { ok: false; status: number; retryAfter: number | undefined };

/** Sends one query. The answer is read here too, so whoever gives up on the ask gives up on a body that never ends. */
async function post(send: typeof globalThis.fetch, data: string, signal: AbortSignal): Promise<Reply> {
  let response: Response;
  try {
    response = await send(OVERPASS, { method: "POST", body: new URLSearchParams({ data }), signal });
  } catch (error) {
    // An answer the browser cannot read at all ("Failed to fetch"), as Overpass's busy and
    // time-out pages without their headers are, counts as busy (map.md, "A busy service").
    if (error instanceof TypeError && !signal.aborted) return { ok: false, status: 503, retryAfter: undefined };
    throw error;
  }
  // What the service wrote on failure is never read: it is long, in English, and says nothing to act on.
  return response.ok
    ? { ok: true, body: (await response.json()) as unknown }
    : { ok: false, status: response.status, retryAfter: retryAfterMs(response) };
}

const failed = (status: number) => new Error(`Overpass answered ${String(status)}`);
const stillBusy = () => new BusyError("Overpass is busy");

/** Each point's circle out of the answer to `queryEach`: Overpass gives everything in it. */
function circlesIn(elements: unknown[], points: readonly Point[], names: NameLanguage): PoiCircle[] {
  const parts = splitByMarker(elements, points.length);
  return points.map((centre, k) => {
    const found = foundIn(parts[k] ?? [], centre, names);
    return { centre, radiusMeters: CIRCLE_METERS, complete: true, found, answer: candidates(found) };
  });
}

/**
 * Asks about many places in one query before an import names them (spec/features/map.md, "Lookups
 * kept on the device").
 */
export interface Preloader {
  /**
   * The circle around each point. Overpass is asked to finish within `serverSeconds`, and asked
   * only once: how long to wait is the caller's, by aborting `signal`.
   */
  circles(points: Point[], options: PoiOptions, serverSeconds: number, signal: AbortSignal): Promise<PoiCircle[]>;
}

/** The fallback's query, endpoint and filters, with no retry: a preload that is not answered at once is done without. */
export function overpassPreloader(send: typeof globalThis.fetch = fetch): Preloader {
  return {
    async circles(points, options, serverSeconds, signal) {
      const reply = await post(send, queryEach(points, serverSeconds), signal);
      signal.throwIfAborted();
      if (!reply.ok) throw BUSY.has(reply.status) ? stillBusy() : failed(reply.status);
      return circlesIn(elementsIn(reply.body), points, options.names);
    },
  };
}

/**
 * Overpass (overpass-api.de), which needs no key. Its public service asks for fair use, so when it
 * is busy (429, 502, 503, 504) it is asked again after a pause that grows, or the pause its
 * Retry-After asks for, a few times, before the ask fails with a BusyError. Each ask is given up
 * on as any ask is; any other failure fails at once. `send` is the browser's fetch, given so tests
 * can answer for it.
 */
export function overpass(send: typeof globalThis.fetch = fetch, timeoutMs = SERVICE_TIMEOUT_MS, retry: Retry = RETRY, manyTimeoutMs = MANY_TIMEOUT_MS): CirclePointsOfInterest {
  /** Asks `data` until it is answered or given up on after `waitMs` each time, and returns the answer's elements. */
  async function ask(data: string, waitMs: number, signal: AbortSignal): Promise<unknown[]> {
    for (let attempt = 0; ; attempt++) {
      const answer = await giveUpAfter("Overpass", waitMs, signal, (giveUp) => post(send, data, giveUp));
      if (answer.ok) return elementsIn(answer.body);
      if (!BUSY.has(answer.status)) throw failed(answer.status);
      const pause = answer.retryAfter ?? retry.backoffMs[attempt];
      if (attempt >= retry.backoffMs.length || pause === undefined || pause > retry.mostWaitMs) throw stillBusy();
      await wait(pause, signal);
    }
  }
  async function circles(points: Point[], options: PoiOptions, signal: AbortSignal): Promise<PoiCircle[]> {
    const data = queryEach(points, MANY_SERVER_SECONDS);
    return circlesIn(await ask(data, options.waiting ? timeoutMs : manyTimeoutMs, signal), points, options.names);
  }
  return {
    async near(point, options, signal) {
      return candidates(foundIn(await ask(query(point), timeoutMs, signal), point, options.names));
    },
    async nearEach(points, options, signal) {
      return (await circles(points, options, signal)).map((c) => c.answer);
    },
    circles,
  };
}

interface FakePointsOfInterest extends CirclePointsOfInterest {
  /** Every ask made, in order, with all the points it carried. */
  readonly calls: readonly { points: Point[]; options: PoiOptions }[];
  /**
   * What every later ask finds for each of its points: the same candidates for all, or a function
   * of the point; one that throws rejects the whole ask, as one Overpass query fails together.
   * Answered `after` that many milliseconds later, or once `after`, a promise, settles, so a test
   * decides when an answer arrives rather than racing a timer. Each ask keeps what was set when it
   * was made, so a test can make an older one answer after a newer one.
   */
  answer(found: Found[] | ((point: Point) => Found[]), after?: number | PromiseLike<unknown>): void;
  /** Every later ask rejects with it; undefined undoes that. */
  fail(error: Error | undefined): void;
}

/**
 * Points of interest with no network, answering what they were told; they find nothing until told
 * otherwise. They answer on a later turn, never at once, so an ask aborted just after it is made
 * still rejects, as a real one would. Their circles are complete up to `completeUpTo` things, as
 * Photon's are; Infinity stands in for Overpass's.
 */
export function fakePointsOfInterest(
  timeoutMs = SERVICE_TIMEOUT_MS,
  manyTimeoutMs = MANY_TIMEOUT_MS,
  { radiusMeters = CIRCLE_METERS, completeUpTo = 15 }: { radiusMeters?: number; completeUpTo?: number } = {},
): FakePointsOfInterest {
  let answer: { found: Found[] | ((point: Point) => Found[]); after: number | PromiseLike<unknown> } = { found: [], after: 0 };
  let failure: Error | undefined;
  const calls: { points: Point[]; options: PoiOptions }[] = [];
  function askEach(points: Point[], options: PoiOptions, outer: AbortSignal, waitMs: number): Promise<PoiCircle[]> {
    calls.push({ points: points.map((p) => ({ lat: p.lat, lng: p.lng })), options });
    const given = answer, failing = failure;
    // Given up on as the real one is, so a test can make the service seem not to answer.
    return giveUpAfter("The lookup", waitMs, outer, (signal) => new Promise<PoiCircle[]>((resolve, reject) => {
      const aborted = () => { reject(new DOMException("The lookup was aborted.", "AbortError")); };
      if (signal.aborted) {
        aborted();
        return;
      }
      signal.addEventListener("abort", aborted, { once: true });
      // Always on a later turn, even when a held answer is released at once.
      const later = (then: () => void) => {
        if (typeof given.after === "number") setTimeout(then, given.after);
        else void Promise.resolve(given.after).then(() => { setTimeout(then, 0); });
      };
      later(() => {
        signal.removeEventListener("abort", aborted);
        if (signal.aborted) return;
        try {
          if (failing) throw failing;
          const { found } = given;
          resolve(points.map((centre) => {
            const there = (typeof found === "function" ? found(centre) : found).map((c) => ({ ...c }));
            // A thing told without a point is answered as told, its distance being the test's word.
            const answer = there.flatMap(({ at, extent: _extent, ...candidate }) => (at ? candidates([candidate]) : [candidate]));
            return { centre, radiusMeters, complete: there.length <= completeUpTo, found: there, answer };
          }));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    }));
  }
  return {
    calls,
    answer(found, after = 0) {
      answer = { found: typeof found === "function" ? found : [...found], after };
    },
    fail(error) {
      failure = error;
    },
    async near(point, options, signal) {
      return (await askEach([point], options, signal, timeoutMs))[0]?.answer ?? [];
    },
    async nearEach(points, options, signal) {
      return (await askEach(points, options, signal, options.waiting ? timeoutMs : manyTimeoutMs)).map((c) => c.answer);
    },
    circles: (points, options, signal) => askEach(points, options, signal, options.waiting ? timeoutMs : manyTimeoutMs),
  };
}

interface FakePreloader extends Preloader {
  /** Every ask made, in order, with its points and the server timeout it carried. */
  readonly calls: readonly { points: Point[]; options: PoiOptions; serverSeconds: number }[];
  /** As `fakePointsOfInterest`'s; also undoes the failure it starts with. */
  answer: FakePointsOfInterest["answer"];
  /** Every later ask rejects with it; undefined undoes that. */
  fail(error: Error | undefined): void;
}

/**
 * The preload with no network. It fails until told otherwise, so a test that does not set it up
 * sees an import as it is without a preload. Its circles are complete, as Overpass's are.
 */
export function fakePreloader(): FakePreloader {
  const service = fakePointsOfInterest(MANY_TIMEOUT_MS, MANY_TIMEOUT_MS, { completeUpTo: Infinity });
  service.fail(new Error("preload off"));
  const calls: { points: Point[]; options: PoiOptions; serverSeconds: number }[] = [];
  return {
    calls,
    answer(found, after) {
      service.fail(undefined);
      service.answer(found, after);
    },
    fail(error) {
      service.fail(error);
    },
    circles(points, options, serverSeconds, signal) {
      calls.push({ points: points.map((p) => ({ lat: p.lat, lng: p.lng })), options, serverSeconds });
      return service.circles(points, options, signal);
    },
  };
}
