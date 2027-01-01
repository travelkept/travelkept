/**
 * Points of interest and cities answered from what is kept on the device before a service is asked
 * (spec/features/map.md, "Lookups kept on the device"). Wraps a provider for one trip, which each
 * answer is recorded against. The memory is only a cache: one that cannot be read or written is
 * passed by and the service asked.
 */
import { cellKey, covers, KEPT_FOR_MS, pointKey, type LookupKind, type LookupMemory, type PoiCandidate, type TripId } from "../domain";
import type { CityLookup } from "./city-lookup";
import { giveUpAfter } from "./give-up";
import { candidates, CIRCLE_METERS, finite, isObject, kindOf, metersTo, PRELOAD_RUN_GAP_METERS, preloadRuns, text, type Found, type CirclePointsOfInterest, type PoiCircle, type PoiOptions, type PointsOfInterest, type Preloader } from "./points-of-interest";

type Point = { lat: number; lng: number };
/** Where a point's answer came from: its own kept answer, another point's circle, or the service. */
export type AnsweredFrom = "exact" | "circle" | "fresh";

interface Env {
  now: () => number;
  /** Told for each point of an ask that was answered, so what keeping saves can be counted. */
  answered?: (from: AnsweredFrom) => void;
  /** Asks about many points at once before an import names them; absent, `preload` does nothing. */
  preloader?: Preloader;
  /** The most points one preload query carries; 25 when absent. */
  preloadChunk?: number;
}

/** How long an import waits for its whole preload before naming goes on without it. */
export const PRELOAD_BUDGET_MS = 8000;
const PRELOAD_CHUNK = 25;
/** The longest a preload query asks Overpass to work, a second inside the budget so an answer can still arrive. */
const PRELOAD_SERVER_SECONDS = 7;

interface Answer {
  found: PoiCandidate[];
  from: AnsweredFrom;
}

export interface KeptPointsOfInterest extends PointsOfInterest {
  /** Forgets the answers kept for these points and every kept circle holding one of them. */
  forget(points: readonly Point[]): Promise<void>;
  /**
   * Asks the preloader about the points of `points`, stops in the order visited, that lie in a run
   * and nothing kept answers, and keeps its circles, so the asks that follow are answered on the device. It only
   * saves asks: the first query that fails ends it, as does `goOn` saying no before one. Rejects only once `signal` aborts.
   */
  preload(points: readonly Point[], options: PoiOptions, signal: AbortSignal, goOn: () => boolean): Promise<void>;
}

/** A circle as it is kept: its places with where they are, and no distances, which depend on who asks. */
interface KeptCircle {
  centre: Point;
  radiusMeters: number;
  found: (Found & { at: Point })[];
}

/** `run`, or undefined when the memory cannot be read or written. */
async function ifItCan<T>(run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run();
  } catch {
    return undefined;
  }
}

const isPoint = (v: unknown): v is Point => isObject(v) && finite(v.lat) && finite(v.lng);
/** A kept thing's kind is judged again, so a kind left out since it was kept is left out here too. */
const isThing = (v: unknown): v is Record<string, unknown> => {
  if (!isObject(v) || !text(v, "name") || !text(v, "providerId")) return false;
  const tag = text(v, "tag");
  const [key, value] = tag?.split("=") ?? [];
  return key !== undefined && kindOf({ [key]: value }) === tag;
};
const isCandidate = (v: unknown): v is PoiCandidate => isThing(v) && finite(v.distanceMeters);
const isExtent = (v: unknown) => v === undefined || (Array.isArray(v) && v.length === 4 && v.every(finite));
const isCircle = (v: unknown): v is KeptCircle =>
  isObject(v) && isPoint(v.centre) && finite(v.radiusMeters) && Array.isArray(v.found) && v.found.every((f) => isThing(f) && isPoint(f.at) && isExtent(f.extent));

/** The circle to keep of an answer, undefined when it cannot answer another point exactly. */
function keepable({ centre, radiusMeters, complete, found }: PoiCircle): KeptCircle | undefined {
  if (!complete || !found.every((f): f is Found & { at: Point } => f.at !== undefined)) return undefined;
  return { centre, radiusMeters, found: found.map(({ name, tag, providerId, at, extent }) => ({ name, tag, providerId, at, distanceMeters: 0, ...(extent && { extent }) })) };
}

/** What a live ask at `point` would have found in a kept circle: measured from there, nearest first. */
function from(circle: KeptCircle, point: Point): PoiCandidate[] {
  return candidates(circle.found.map((f) => ({ ...f, distanceMeters: metersTo(point, f.at, f.extent) })));
}

export function keptPointsOfInterest(inner: CirclePointsOfInterest, memory: LookupMemory, trip: TripId, env: Env): KeptPointsOfInterest {
  const fresh = (kind: LookupKind, writtenAt: number) => env.now() - writtenAt <= KEPT_FOR_MS[kind];

  /** Every circle still in date, under the names asked for. */
  async function keptCircles(names: string) {
    const entries = (await ifItCan(() => memory.list("circle"))) ?? [];
    return entries.flatMap(({ key, value, writtenAt }) => (key.startsWith(`${names} `) && fresh("circle", writtenAt) && isCircle(value) ? [{ key, circle: value }] : []));
  }

  /**
   * The answer for `point` from what is kept. A circle holding it is measured from the point itself,
   * so it goes before the point's own entry, which may be of a point some centimetres off. At the
   * very centre of its own circle the entry goes first: it is what the service said there, which may
   * be measured to an outline where the circle only has the box around it.
   */
  async function kept(point: Point, names: string, circles: () => Promise<{ key: string; circle: KeptCircle }[]>): Promise<Answer | undefined> {
    const own = `${names} ${pointKey(point)}`;
    const entry = await ifItCan(() => memory.get("poi", own, trip));
    const exact = entry && fresh("poi", entry.writtenAt) ? entry : undefined;
    // A damaged entry is asked about again rather than answered from somewhere else.
    if (exact && !(Array.isArray(exact.value) && exact.value.every(isCandidate))) return undefined;
    const covering = (await circles()).filter(({ circle }) => covers(circle, point));
    const holding = covering.find(({ key }) => key === own) ?? covering[0];
    const atItsCentre = holding?.key === own && holding.circle.centre.lat === point.lat && holding.circle.centre.lng === point.lng;
    if (!holding || (atItsCentre && exact)) return exact && { found: (exact.value as PoiCandidate[]).map((c) => ({ ...c })), from: "exact" };
    // Read to record that this trip asked too.
    await ifItCan(() => memory.get("circle", holding.key, trip));
    // The point's own circle is its own answer, kept whole.
    return { found: from(holding.circle, point), from: holding.key === own ? "exact" : "circle" };
  }

  /** Keeps what a service answered about `point`. */
  function keep(point: Point, names: string, circle: PoiCircle): void {
    // Not waited for: the answer is here, and a slow disk must not hold back what is done with it.
    // The memory takes its calls in turn, so a later read still finds what is being written.
    void ifItCan(() => memory.put("poi", `${names} ${pointKey(point)}`, circle.answer, trip));
    const whole = keepable(circle);
    if (whole) void ifItCan(() => memory.put("circle", `${names} ${pointKey(whole.centre)}`, whole, trip));
  }

  async function preload(points: readonly Point[], options: PoiOptions, signal: AbortSignal, goOn: () => boolean): Promise<void> {
    const { preloader, preloadChunk = PRELOAD_CHUNK } = env;
    if (!preloader) return;
    let listed: ReturnType<typeof keptCircles> | undefined;
    const circles = () => (listed ??= keptCircles(options.names));
    // Runs are of the stops as visited, so they are formed before the kept ones are dropped. A lone
    // stop is left to the service: a search around it alone saves one ask at most.
    const inRuns = preloadRuns([...points], PRELOAD_RUN_GAP_METERS).filter((run) => run.length >= 2).flat();
    const answers = await Promise.all(inRuns.map((point) => kept(point, options.names, circles)));
    const missing = inRuns.filter((_, i) => !answers[i]);
    // The budget is the service's: it runs from the first query, which so gets all of it however
    // long the memory took, and the clock is read once per query.
    let now = env.now();
    const deadline = now + PRELOAD_BUDGET_MS;
    for (let i = 0; i < missing.length; i += preloadChunk) {
      signal.throwIfAborted();
      const left = deadline - now;
      const serverSeconds = Math.min(PRELOAD_SERVER_SECONDS, Math.floor(left / 1000) - 1);
      if (serverSeconds < 1 || !goOn()) return;
      const chunk = missing.slice(i, i + preloadChunk);
      let got: PoiCircle[];
      try {
        got = await giveUpAfter("Overpass", left, signal, (giveUp) => preloader.circles(chunk, options, serverSeconds, giveUp));
      } catch (error) {
        if (signal.aborted) throw error;
        // Nothing to report: these points and the rest are asked about as if there were no preload.
        return;
      }
      signal.throwIfAborted();
      for (const [k, point] of chunk.entries()) {
        const circle = got[k];
        if (circle) keep(point, options.names, circle);
      }
      now = env.now();
    }
  }

  /** Asks the service about `points`, and keeps each answer. */
  async function askAfresh(points: Point[], options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[][]> {
    // Only what is sent takes a turn of the service's pace.
    const live = await inner.circles(points, options, signal);
    signal.throwIfAborted();
    const answers: PoiCandidate[][] = [];
    for (const [i, point] of points.entries()) {
      const circle = live[i];
      if (!circle) throw new Error("the lookup answered for fewer places than it was asked about");
      keep(point, options.names, circle);
      answers.push(circle.answer);
    }
    return answers;
  }

  async function ask(points: Point[], options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[][]> {
    let listed: ReturnType<typeof keptCircles> | undefined;
    const circles = () => (listed ??= keptCircles(options.names));
    const answers = await Promise.all(points.map((point) => kept(point, options.names, circles)));
    signal.throwIfAborted();

    const misses = points.flatMap((point, i) => (answers[i] ? [] : [{ point, i }]));
    // A miss that another's circle may well hold waits for that answer before it is sent itself.
    const first: typeof misses = [];
    const later: typeof misses = [];
    for (const miss of misses) {
      const near = first.some(({ point }) => covers({ centre: point, radiusMeters: CIRCLE_METERS }, miss.point));
      (near ? later : first).push(miss);
    }
    const send = async (batch: typeof misses) => {
      if (batch.length === 0) return;
      const got = await askAfresh(batch.map((m) => m.point), options, signal);
      for (const [k, { i }] of batch.entries()) answers[i] = { found: got[k] ?? [], from: "fresh" };
    };
    await send(first);
    // What was just asked is in the memory now, if it could be written.
    listed = undefined;
    for (const { point, i } of later) answers[i] = await kept(point, options.names, circles);
    await send(later.filter(({ i }) => !answers[i]));
    return answers.map((a) => {
      if (a) env.answered?.(a.from);
      return a?.found ?? [];
    });
  }

  return {
    // One point is always waited on (spec/features/map.md, "A service that does not answer").
    near: async (point, options, signal) => (await ask([point], { ...options, waiting: true }, signal))[0] ?? [],
    nearEach: ask,
    preload,
    async forget(points) {
      // A forgotten circle takes its centre's own entry with it, which is the same answer.
      const circles = (await ifItCan(() => memory.list("circle"))) ?? [];
      const holding = circles.filter(({ value }) => isCircle(value) && points.some((p) => covers(value, p, 0))).map(({ key }) => key);
      for (const key of holding) await ifItCan(() => memory.forget("circle", key));
      const answered = (await ifItCan(() => memory.list("poi"))) ?? [];
      for (const { key } of answered) {
        if (holding.includes(key) || points.some((p) => key.endsWith(` ${pointKey(p)}`))) await ifItCan(() => memory.forget("poi", key));
      }
    },
  };
}

export function keptCity(inner: CityLookup, memory: LookupMemory, trip: TripId, env: Env): CityLookup {
  return {
    async cityAt(point, options, signal) {
      const key = `${options.names} ${cellKey(point)}`;
      const entry = await ifItCan(() => memory.get("city", key, trip));
      signal.throwIfAborted();
      // "No city there" is an answer too, kept as one.
      if (entry && env.now() - entry.writtenAt <= KEPT_FOR_MS.city && (entry.value === undefined || typeof entry.value === "string")) return entry.value;
      const city = await inner.cityAt(point, options, signal);
      signal.throwIfAborted();
      void ifItCan(() => memory.put("city", key, city, trip));
      return city;
    },
  };
}
