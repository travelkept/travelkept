/**
 * Points of interest from Photon, komoot's search over OpenStreetMap, which is asked first because
 * Overpass is too often busy (spec/features/map.md, "Map provider", "Points of interest need no
 * key"), and the way a failing Photon is handed on to Overpass.
 */
import { giveUpAfter, SERVICE_TIMEOUT_MS } from "./give-up";
import { PHOTON_LANG } from "./place-search";
import {
  BUSY, BusyError, candidates, CIRCLE_METERS, distanceTo, finite, isObject, KIND_KEYS, KIND_TAGS, kindOf, METERS_PER_DEGREE, text, type Found, type PoiCircle, type PoiOptions, type CirclePointsOfInterest,
} from "./points-of-interest";

type Point = { lat: number; lng: number };

const PHOTON_REVERSE = "https://photon.komoot.io/reverse";
/** The kinds looked for, as Photon's filters: the same as Overpass is asked for. */
const KIND_FILTERS = [...KIND_KEYS, ...KIND_TAGS.map(([key, value]) => `${key}:${value}`)];
/** Photon's most results for one point; the ones that matter are near. */
const LIMIT = 20;
/**
 * An answer of at most this many is taken to be everything in its circle. Under the limit by a
 * margin, since Photon may drop repeats of a thing after counting its 20.
 */
const COMPLETE_UP_TO = 15;

export interface Pace {
  /** Most requests out at once, and how many may start together after a quiet spell. */
  most: number;
  /** How long it takes for one more request to be allowed to start. */
  gapMs: number;
}

/** Waits for a turn to send one request; resolves with the function to call when it has ended. */
export type Acquire = (signal: AbortSignal) => Promise<() => void>;

/** The app's pace for Photon's one-point requests (map.md, "Asking for many places at once"). */
export const photonPacer = (): Acquire => pacer({ most: 3, gapMs: 1000 });

const abortError = () => new DOMException("The request was aborted.", "AbortError");

/**
 * Keeps requests to a pace the app chose, since Photon asks for fair use but gives no rate (map.md,
 * "Asking for many places at once"): `most` may start together after a quiet spell, then one more each `gapMs`, and never
 * more than `most` are out at once. One pacer is shared by every ask, so the app's lookups together
 * stay within it.
 */
function pacer({ most, gapMs }: Pace): Acquire {
  let tokens = most, out = 0, refilledAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const queue: { go: () => void; cancelled: boolean }[] = [];

  function pump(): void {
    clearTimeout(timer);
    timer = undefined;
    const now = Date.now();
    // A full bucket has nothing to refill, so the next token comes a gap after it is first used.
    if (tokens >= most) refilledAt = now;
    else {
      const gained = Math.floor((now - refilledAt) / gapMs);
      tokens = Math.min(most, tokens + gained);
      refilledAt = tokens >= most ? now : refilledAt + gained * gapMs;
    }
    for (;;) {
      while (queue[0]?.cancelled) queue.shift();
      const next = queue[0];
      if (!next || tokens < 1 || out >= most) break;
      queue.shift();
      tokens -= 1;
      out += 1;
      next.go();
    }
    // With a request waiting for a token the next one is due a gap on; one waiting for a free place
    // is woken when a request ends.
    if (queue.length > 0 && tokens < 1 && out < most) timer = setTimeout(pump, Math.max(0, refilledAt + gapMs - Date.now()));
  }

  /** Resolves with the function to call when the request has ended, or rejects once `signal` aborts. */
  return function acquire(signal: AbortSignal): Promise<() => void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }
      const entry = {
        cancelled: false,
        go: () => {
          signal.removeEventListener("abort", aborted);
          let ended = false;
          resolve(() => {
            if (ended) return;
            ended = true;
            out -= 1;
            pump();
          });
        },
      };
      // A request that was never sent holds nothing, so leaving the queue frees nothing.
      const aborted = () => { entry.cancelled = true; reject(abortError()); };
      signal.addEventListener("abort", aborted, { once: true });
      queue.push(entry);
      pump();
    });
  };
}

/** Metres from `from` to a box `[minLon, maxLat, maxLon, minLat]`, 0 inside it. */
function distanceToBox(from: Point, extent: [number, number, number, number]): number {
  const [minLon, maxLat, maxLon, minLat] = extent;
  const east = Math.cos((from.lat * Math.PI) / 180) * METERS_PER_DEGREE;
  const dx = Math.max(minLon - from.lng, 0, from.lng - maxLon) * east;
  const dy = Math.max(minLat - from.lat, 0, from.lat - maxLat) * METERS_PER_DEGREE;
  return Math.hypot(dx, dy);
}

const OBJECT_LETTERS = new Set(["N", "W", "R"]);

/** How far `point` is from a thing at `at`, or from its box when that is nearer. */
export function metersTo(point: Point, at: Point, extent?: [number, number, number, number]): number {
  const meters = distanceTo(point, [[{ lat: at.lat, lon: at.lng }]]) ?? Infinity;
  // An area is known by its box too, which the point may lie inside.
  return extent ? Math.min(meters, distanceToBox(point, extent)) : meters;
}

/** The circle in Photon's answer. It comes from outside the app, so its shape is checked, not trusted. */
function circleIn(body: unknown, centre: Point): PoiCircle {
  if (!isObject(body) || !Array.isArray(body.features)) throw new Error("Photon's answer has no list of features");
  const found: Found[] = [];
  for (const feature of body.features as unknown[]) {
    if (!isObject(feature) || !isObject(feature.properties) || !isObject(feature.geometry)) continue;
    const props = feature.properties, coordinates = feature.geometry.coordinates;
    const name = text(props, "name"), key = text(props, "osm_key"), value = text(props, "osm_value");
    if (name === undefined || key === undefined || value === undefined) continue;
    if (!Array.isArray(coordinates) || !finite(coordinates[0]) || !finite(coordinates[1])) continue;
    const letter = props.osm_type;
    if (typeof letter !== "string" || !OBJECT_LETTERS.has(letter) || !finite(props.osm_id)) continue;
    // A thing's kind is read from its one key and value as OpenStreetMap's tags are.
    const tag = kindOf({ [key]: value });
    if (tag === undefined) continue;
    const at = { lat: coordinates[1], lng: coordinates[0] };
    const box = props.extent;
    const extent = Array.isArray(box) && box.length === 4 && box.every(finite) ? (box as [number, number, number, number]) : undefined;
    found.push({ name, tag, distanceMeters: metersTo(centre, at, extent), providerId: `osm:${letter}${String(props.osm_id)}`, at, ...(extent && { extent }) });
  }
  return { centre, radiusMeters: CIRCLE_METERS, complete: body.features.length <= COMPLETE_UP_TO, found, answer: candidates(found) };
}

/**
 * Photon (photon.komoot.io), which needs no key and takes one point to a request. Each request is
 * given up on after `timeoutMs` and is not asked again: when Photon fails or is busy the caller
 * goes to Overpass. Nothing Photon wrote on failure is kept. `send` is the browser's fetch, given
 * so tests can answer for it.
 */
export function photonPointsOfInterest(send: typeof globalThis.fetch = fetch, timeoutMs = SERVICE_TIMEOUT_MS, pace: Pace | Acquire = photonPacer()): CirclePointsOfInterest {
  const acquire = typeof pace === "function" ? pace : pacer(pace);

  async function one(point: Point, options: PoiOptions, signal: AbortSignal): Promise<PoiCircle> {
    const release = await acquire(signal);
    try {
      // The time starts when the request does, not when it joins the queue.
      return await giveUpAfter("Photon", timeoutMs, signal, async (giveUp) => {
        const url = new URL(PHOTON_REVERSE);
        url.searchParams.set("lat", String(point.lat));
        url.searchParams.set("lon", String(point.lng));
        url.searchParams.set("radius", String(CIRCLE_METERS / 1000));
        url.searchParams.set("limit", String(LIMIT));
        url.searchParams.set("lang", PHOTON_LANG[options.names]);
        for (const filter of KIND_FILTERS) url.searchParams.append("osm_tag", filter);
        let response: Response;
        try {
          response = await send(url, { signal: giveUp });
        } catch (error) {
          // An answer the browser cannot read at all counts as busy (map.md, "A busy service").
          if (error instanceof TypeError && !giveUp.aborted) throw new BusyError("Photon is busy");
          throw error;
        }
        // What the service wrote on failure is never read: it says nothing to act on.
        if (!response.ok) throw BUSY.has(response.status) ? new BusyError("Photon is busy") : new Error(`Photon answered ${String(response.status)}`);
        return circleIn((await response.json()) as unknown, point);
      });
    } finally {
      release();
    }
  }

  async function circles(points: Point[], options: PoiOptions, signal: AbortSignal): Promise<PoiCircle[]> {
    // One request failing stops the others at once, and the ask ends with that first failure, not
    // with the aborts it causes in the rest.
    const inner = new AbortController();
    const stop = () => { inner.abort(); };
    if (signal.aborted) throw abortError();
    signal.addEventListener("abort", stop, { once: true });
    try {
      return await new Promise<PoiCircle[]>((resolve, reject) => {
        const answers: PoiCircle[] = [];
        let left = points.length;
        if (left === 0) resolve(answers);
        points.forEach((point, k) => {
          one(point, options, inner.signal).then(
            (circle) => { answers[k] = circle; if (--left === 0) resolve(answers); },
            (error: unknown) => { reject(error instanceof Error ? error : new Error(String(error))); inner.abort(); },
          );
        });
      });
    } finally {
      signal.removeEventListener("abort", stop);
      inner.abort();
    }
  }

  return {
    near: async (point, options, signal) => (await one(point, options, signal)).answer,
    nearEach: async (points, options, signal) => (await circles(points, options, signal)).map((c) => c.answer),
    circles,
  };
}

/**
 * Asks `first`, and `fallback` the same way when `first` fails in any way but the caller's own
 * abort. When someone is waiting (`near` always, `nearEach` with `waiting`) the two together are
 * given up on after `waitingMs`; otherwise each keeps its own wait. Every ask starts at `first`.
 */
export function firstThenFallback(first: CirclePointsOfInterest, fallback: CirclePointsOfInterest, waitingMs = SERVICE_TIMEOUT_MS): CirclePointsOfInterest {
  async function viaBoth<T>(run: (poi: CirclePointsOfInterest, signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
    try {
      return await run(first, signal);
    } catch (error) {
      // The signal is the caller's, or the cap's, which has already ended the ask: either way, no more asking.
      if (signal.aborted) throw error;
      return run(fallback, signal);
    }
  }
  async function ask<T>(run: (poi: CirclePointsOfInterest, signal: AbortSignal) => Promise<T>, capped: boolean, signal: AbortSignal): Promise<T> {
    if (signal.aborted) throw abortError();
    // The cap starts before `first` is asked, so when it ends at the moment Photon's own wait does,
    // the cap is what ended the ask and Overpass is not asked.
    return capped ? giveUpAfter("The lookup", waitingMs, signal, (s) => viaBoth(run, s)) : viaBoth(run, signal);
  }
  return {
    near: (point, options, signal) => ask((poi, s) => poi.near(point, options, s), true, signal),
    nearEach: (points, options, signal) => ask((poi, s) => poi.nearEach(points, options, s), options.waiting === true, signal),
    circles: (points, options, signal) => ask((poi, s) => poi.circles(points, options, s), options.waiting === true, signal),
  };
}
