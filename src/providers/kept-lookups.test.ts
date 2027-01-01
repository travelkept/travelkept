import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { type LookupKind, type LookupMemory, type PoiCandidate, type TripId } from "../domain";
import { fakeCityLookup, fakePointsOfInterest, fakePreloader, firstThenFallback, keptCity, keptPointsOfInterest, overpass, overpassPreloader, photonPointsOfInterest, PRELOAD_BUDGET_MS, PRELOAD_RUN_GAP_METERS, preloadRuns, type Preloader } from "./index";

// Keeping place lookups on the device, the wrappers (the plan's "PR B FINAL design (PM 09:08)",
// approved by the user; spec/features/map.md, "Map provider", "What is sent", "A busy service",
// "Asking for many places at once", "Points of interest need no key"; spec/features/photo-import.md,
// "Placing photos", "Look up again"; spec/features/timeline.md, "Help with the name";
// spec/features/sharing.md, "Cities"):
//
// - Photon stays first, Overpass the fallback (firstThenFallback, unchanged). Photon is asked a 100 m
//   circle, at most 20 results. Each nearby-places answer is kept for its exact point. An answer of
//   at most 15 results is a complete circle: its places are kept with its centre and radius, and any
//   later point whose 75 m circle lies inside it is answered on the device, its distances, 75 m cut
//   and left-out kinds exactly as a live answer at that point. More than 15: only the exact point is
//   kept. An Overpass answer is a complete circle of the radius it asked. Places whose coordinates
//   the service did not give are reused only at their exact point.
// - Places are kept 30 days, cities (per 4-decimal cell) 60.
// - "Look up again" and a second "Nearby places" forget the point and any circle holding it.
// - Busy, not answering, aborted or failed answers are never kept. Each entry records the trips
//   that asked. A memory that cannot be read or written falls through to the service, silently.
//
// Signatures (proposed):
//
//   // src/providers/points-of-interest.ts: the raw answer for a circle around each point, one per
//   // point, the whole ask failing together as nearEach does. `found` is every thing that counts
//   // within `radiusMeters` (kinds left out already dropped), with `at`, its point, where the
//   // service gave one; `complete` says the service gave all it holds there (Photon: at most 15
//   // results; Overpass: always).
//   interface PoiCircle { centre: { lat: number; lng: number }; radiusMeters: number; complete: boolean; found: (PoiCandidate & { at?: { lat: number; lng: number } })[] }
//   interface PointsOfInterest { ...; circles(points: { lat: number; lng: number }[], options: PoiOptions, signal: AbortSignal): Promise<PoiCircle[]> }
//   // The fake answers its circles from what it was told: radius 100 m, complete up to
//   // `completeUpTo` things (15 by default; Infinity stands in for Overpass). Its `calls` record
//   // circles asks too.
//   function fakePointsOfInterest(timeoutMs?: number, manyTimeoutMs?: number, circle?: { radiusMeters?: number; completeUpTo?: number }): FakePointsOfInterest
//
//   // src/providers/kept-lookups.ts, exported from src/providers/index.ts:
//   function keptPointsOfInterest(inner: PointsOfInterest, memory: LookupMemory, trip: TripId, env: { now: () => number }): PointsOfInterest & {
//     // Forgets the answers kept for these points and every kept circle holding one of them.
//     forget(points: readonly { lat: number; lng: number }[]): Promise<void>;
//   }
//   function keptCity(inner: CityLookup, memory: LookupMemory, trip: TripId, env: { now: () => number }): CityLookup
//
// `LookupMemory`, `pointKey`, `cellKey` and `covers` are src/domain's (src/domain/lookup-keys.test.ts).
// The memory here is a plain map standing in for the device's store (src/storage/lookup-store.ts),
// which this area may not import.

const DAY = 86_400_000;
const t0 = Date.UTC(2027, 0, 10, 2, 0);
const tripA = "trip-a" as TripId;
const tripB = "trip-b" as TripId;
const signal = () => new AbortController().signal;
const named = (name: string, message = `${name} (test)`) => Object.assign(new Error(message), { name });
const METERS_PER_DEGREE = 111_195;
const local = { names: "local" } as const;

type Point = { lat: number; lng: number };
type Placed = PoiCandidate & { at?: Point };

/** A clock the test moves. */
function env(start = t0) {
  let at = start;
  return { now: () => at, set: (ms: number) => { at = ms; } };
}

/** A memory held in a map, recording every call; `fail` makes every call reject, as a broken disk. */
function mapMemory(now: () => number) {
  const entries = new Map<string, { kind: LookupKind; key: string; value: unknown; writtenAt: number; trips: Set<TripId> }>();
  const calls: { op: string; kind?: LookupKind; trip?: TripId }[] = [];
  let failing = false;
  const id = (kind: LookupKind, key: string) => `${kind} ${key}`;
  const check = () => (failing ? Promise.reject(new DOMException("The disk is full (test)", "QuotaExceededError")) : Promise.resolve());
  const memory: LookupMemory = {
    async get(kind, key, trip) {
      calls.push({ op: "get", kind, trip });
      await check();
      const found = entries.get(id(kind, key));
      if (!found) return undefined;
      found.trips.add(trip);
      return { value: found.value, writtenAt: found.writtenAt };
    },
    async list(kind) {
      calls.push({ op: "list", kind });
      await check();
      return [...entries.values()].filter((e) => e.kind === kind).map((e) => ({ key: e.key, value: e.value, writtenAt: e.writtenAt }));
    },
    async put(kind, key, value, trip) {
      calls.push({ op: "put", kind, trip });
      await check();
      entries.set(id(kind, key), { kind, key, value, writtenAt: now(), trips: new Set([...(entries.get(id(kind, key))?.trips ?? []), trip]) });
    },
    async forget(kind, key) {
      calls.push({ op: "forget", kind });
      await check();
      entries.delete(id(kind, key));
    },
    async dropTrip(trip) {
      await check();
      for (const [k, e] of entries) {
        e.trips.delete(trip);
        if (e.trips.size === 0) entries.delete(k);
      }
    },
    async retag(from, to) {
      await check();
      for (const e of entries.values()) if (e.trips.delete(from)) e.trips.add(to);
    },
  };
  return {
    memory,
    calls,
    fail(on: boolean) {
      failing = on;
    },
    /** Replaces every kept value of `kind`, as a file edited or damaged outside the app. */
    replaceAll(kind: LookupKind, value: unknown) {
      for (const e of entries.values()) if (e.kind === kind) e.value = value;
    },
    count: (kind: LookupKind) => [...entries.values()].filter((e) => e.kind === kind).length,
  };
}

// ---- A fake dataset: things with points, answered as a live service would at any point

/** A point `north` and `east` metres from `from`. */
const offset = (from: Point, north: number, east: number): Point => ({
  lat: from.lat + north / METERS_PER_DEGREE,
  lng: from.lng + east / (METERS_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180)),
});
/** Metres between two points, as the providers measure them (flat, near the point). */
const metres = (a: Point, b: Point) => Math.hypot((b.lat - a.lat) * METERS_PER_DEGREE, (b.lng - a.lng) * METERS_PER_DEGREE * Math.cos((a.lat * Math.PI) / 180));

const gugong = { lat: 39.9163, lng: 116.3972 };
const thing = (providerId: string, name: string, tag: string, at: Point) => ({ providerId, name, tag, at });
type Thing = ReturnType<typeof thing>;

/** The fake's answer at `point` from `things`: each within `radius`, its distance from the point, with its point. */
const around = (things: readonly Thing[], radius = 100) => (point: Point): Placed[] =>
  things
    .map((t) => ({ name: t.name, tag: t.tag, providerId: t.providerId, distanceMeters: metres(point, t.at), at: t.at }))
    .filter((c) => c.distanceMeters <= radius)
    .sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name));
/** What a live answer at `point` gives the user: within 75 m, nearest first, without points. */
const liveAt = (things: readonly Thing[], point: Point): PoiCandidate[] =>
  around(things, 75)(point).map(({ at: _at, ...candidate }) => candidate);

/**
 * Checks an answer against the expected one: the same things in the same order, each distance
 * within a centimetre (the device may measure with another formula of the same flat distance).
 */
function expectAnswer(actual: PoiCandidate[], expected: PoiCandidate[]) {
  expect(actual.map(({ distanceMeters: _d, ...rest }) => rest)).toEqual(expected.map(({ distanceMeters: _d, ...rest }) => rest));
  actual.forEach((c, i) => { expect(c.distanceMeters).toBeCloseTo(expected[i]?.distanceMeters ?? -1, 2); });
  expect(actual.some((c) => "at" in c), "no point is given with a candidate").toBe(false);
}

const hall = thing("osm:W1001", "太和殿", "tourism=attraction", offset(gugong, 30, 0));
const cafe = thing("osm:N1002", "故宫咖啡", "amenity=cafe", offset(gugong, 0, 12));
const shop = thing("osm:N1003", "文创店", "shop=gift", offset(gugong, -60, 0));
const gate = thing("osm:N1004", "神武门", "historic=city_gate", offset(gugong, 0, -90));
const palace = [hall, cafe, shop, gate];

/** A fake service answering from `things`, a 100 m circle, complete up to 15 things unless said. */
function service(things: readonly Thing[], completeUpTo?: number) {
  const inner = fakePointsOfInterest(undefined, undefined, completeUpTo === undefined ? undefined : { completeUpTo });
  inner.answer(around(things));
  return inner;
}

describe("keptPointsOfInterest: the exact point", () => {
  it("asks once for the same point asked twice, the second answer the same, without points", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    const first = await poi.near(gugong, local, signal());
    expect(first).toEqual(liveAt(palace, gugong));
    expect(first.some((c) => "at" in c)).toBe(false);
    expect(await poi.near({ ...gugong }, local, signal())).toEqual(first);
    expect(inner.calls).toHaveLength(1);
  });

  it("answers the same point for another trip without asking, recording that trip", async () => {
    const e = env();
    const inner = service(palace);
    const m = mapMemory(e.now);
    await keptPointsOfInterest(inner, m.memory, tripA, e).near(gugong, local, signal());
    await keptPointsOfInterest(inner, m.memory, tripB, e).near(gugong, local, signal());
    expect(inner.calls).toHaveLength(1);
    expect(m.calls.filter((c) => c.op === "put").every((c) => c.trip === tripA)).toBe(true);
    expect(m.calls.filter((c) => c.op === "get").map((c) => c.trip)).toContain(tripB);
  });

  // "Photon finding nothing is an answer."
  it("keeps an answer of nothing found", async () => {
    const e = env();
    const inner = service([]);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    expect(await poi.near(gugong, local, signal())).toEqual([]);
    inner.answer(around(palace));
    expect(await poi.near(gugong, local, signal())).toEqual([]);
    expect(inner.calls).toHaveLength(1);
  });

  // The existing specs' fake answers carry no points: only exact-point memory applies to them, so
  // what they expect is unchanged.
  it("reuses candidates without points only at their exact point", async () => {
    const e = env();
    const inner = fakePointsOfInterest();
    const bare: PoiCandidate[] = [{ name: "Tianzifang", tag: "tourism=attraction", distanceMeters: 12, providerId: "osm:W3001" }];
    inner.answer(bare);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    expect(await poi.near(gugong, local, signal())).toEqual(bare);
    expect(await poi.near(gugong, local, signal())).toEqual(bare);
    expect(inner.calls).toHaveLength(1);
    await poi.near(offset(gugong, 5, 0), local, signal());
    expect(inner.calls).toHaveLength(2);
  });

  it("whether someone waits on the answer changes nothing of what is kept", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.nearEach([gugong], { names: "local", waiting: true }, signal());
    expectAnswer(await poi.near(gugong, local, signal()), liveAt(palace, gugong));
    expect(await poi.nearEach([gugong], local, signal())).toEqual([liveAt(palace, gugong)]);
    expect(inner.calls).toHaveLength(1);
  });
});

describe("keptPointsOfInterest: complete circles", () => {
  // The PM's case: 20 m from a complete circle's centre is answered on the device.
  it("answers a point 20 m from a complete circle's centre without asking, as a live answer there would", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    const twenty = offset(gugong, 20, 0);

    expectAnswer(await poi.near(twenty, local, signal()), liveAt(palace, twenty));
    expect(inner.calls).toHaveLength(1);
  });

  // 30 + 75 > 100: the circle does not hold everything within 75 m of the point.
  it("asks about a point 30 m from the centre", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    await poi.near(offset(gugong, 30, 0), local, signal());
    expect(inner.calls).toHaveLength(2);
  });

  it("answers a batch's points held by a kept circle on the device, and asks about the rest only", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    const held = [offset(gugong, 10, 5), offset(gugong, -15, 0)];
    const far = offset(gugong, 0, 400);

    const asked = [held[0] ?? gugong, far, held[1] ?? gugong];
    const answers = await poi.nearEach(asked, local, signal());
    asked.forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
    expect(inner.calls).toHaveLength(2);
    expect(inner.calls[1]?.points).toEqual([far]);
  });

  // The design's property: at random points within the reuse radius, the local answer equals a
  // live answer at that exact point, over a fake dataset. "Live" is the real Photon provider asked
  // at that point, over a fake Photon serving the dataset (the comparison below describes it), so
  // the kinds left out, the 75 m cut and the distances are the provider's own.
  it("gives, at any point within 25 m of a complete circle's centre, exactly what a live answer at that point gives", async () => {
    const spread = fc.record({ north: fc.double({ min: -140, max: 140, noNaN: true }), east: fc.double({ min: -140, max: 140, noNaN: true }) });
    const things = fc.array(fc.tuple(spread, fc.constantFrom(...KINDS), fc.boolean()), { maxLength: 30 }).map((list) =>
      list.map(([at, [key, value], named], i) => ({ ...offset(gugong, at.north, at.east), id: 5000 + i, key, value, name: named ? `Place ${String(i)}` : "" })));
    const within = fc.record({ metres: fc.double({ min: 0, max: 24.5, noNaN: true }), angle: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }) });

    await fc.assert(fc.asyncProperty(things, fc.array(within, { minLength: 1, maxLength: 4 }), async (features, points) => {
      const inCircle = features.filter((f) => metres(gugong, f) <= 100).length;
      fc.pre(inCircle <= 15);
      const photon = fakePhoton(features);
      const live = photonPointsOfInterest(fakePhoton(features).fetch, undefined, noPace);
      const e = env();
      const poi = keptPointsOfInterest(photonPointsOfInterest(photon.fetch, undefined, noPace), mapMemory(e.now).memory, tripA, e);
      await poi.near(gugong, local, signal());
      for (const { metres: m, angle } of points) {
        const point = offset(gugong, m * Math.cos(angle), m * Math.sin(angle));
        expect(await poi.near(point, local, signal())).toEqual(await live.near(point, local, signal()));
      }
      expect(photon.asked).toHaveLength(1);
    }), { numRuns: 80 });
  });

  // "When the answer hits >15 (incl. the limit), keep only the exact point's answer."
  it("keeps only the exact point of an answer of 16 things", async () => {
    const e = env();
    const sixteen = Array.from({ length: 16 }, (_, i) => thing(`osm:N${String(6000 + i)}`, `Stall ${String(i)}`, "shop=gift", offset(gugong, 5 * i - 40, 10)));
    const inner = service(sixteen);
    const m = mapMemory(e.now);
    const poi = keptPointsOfInterest(inner, m.memory, tripA, e);
    await poi.near(gugong, local, signal());
    await poi.near(gugong, local, signal());
    expect(inner.calls).toHaveLength(1);

    await poi.near(offset(gugong, 10, 0), local, signal());
    expect(inner.calls).toHaveLength(2);
    expect(m.count("circle")).toBe(0);
  });

  it("keeps a circle of exactly 15 things", async () => {
    const e = env();
    const fifteen = Array.from({ length: 15 }, (_, i) => thing(`osm:N${String(6100 + i)}`, `Stall ${String(i)}`, "shop=gift", offset(gugong, 5 * i - 40, 10)));
    const inner = service(fifteen);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    expectAnswer(await poi.near(offset(gugong, 10, 0), local, signal()), liveAt(fifteen, offset(gugong, 10, 0)));
    expect(inner.calls).toHaveLength(1);
  });

  // "Overpass fallback answers kept as complete circles of the radius asked", whatever their count.
  it("keeps Overpass's answer, after Photon failed, as a complete circle, and answers a point 20 m off from it", async () => {
    const e = env();
    const photon = fakePointsOfInterest();
    photon.fail(named("BusyError", "Photon is busy"));
    const many = [...palace, ...Array.from({ length: 14 }, (_, i) => thing(`osm:N${String(6200 + i)}`, `Stall ${String(i)}`, "shop=gift", offset(gugong, -50, 4 * i - 28)))];
    const overpassFake = service(many, Number.POSITIVE_INFINITY);
    const poi = keptPointsOfInterest(firstThenFallback(photon, overpassFake), mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    const twenty = offset(gugong, 0, 20);

    expectAnswer(await poi.near(twenty, local, signal()), liveAt(many, twenty));
    expect(overpassFake.calls).toHaveLength(1);
  });

  it("does not answer from a circle whose things came without points", async () => {
    const e = env();
    const inner = fakePointsOfInterest();
    inner.answer([{ name: "故宫咖啡", tag: "amenity=cafe", distanceMeters: 12, providerId: "osm:N1002" }]);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    await poi.near(offset(gugong, 10, 0), local, signal());
    expect(inner.calls).toHaveLength(2);
  });
});

describe("keptPointsOfInterest: forgetting, expiry and failures", () => {
  // photo-import.md, "Look up again"; timeline.md, "Tapping 'Nearby places' again asks again": the
  // point and any circle holding it are forgotten.
  it("asks again once a point is forgotten, and no kept circle answers it or the points near it", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    const nearby = offset(gugong, 10, 0);
    inner.answer(around([shop]));

    await poi.forget([nearby]);
    expectAnswer(await poi.near(nearby, local, signal()), liveAt([shop], nearby));
    expect(inner.calls).toHaveLength(2);
    // The centre's circle held the forgotten point, so it is gone too; the centre is asked again, or
    // answered from the new circle, never from the forgotten one.
    expectAnswer(await poi.near(gugong, local, signal()), liveAt([shop], gugong));
  });

  it("forgets the point itself, asked for exactly", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    inner.answer(around([cafe]));
    await poi.forget([gugong]);
    expectAnswer(await poi.near(gugong, local, signal()), liveAt([cafe], gugong));
    expect(inner.calls).toHaveLength(2);
  });

  it("keeps what it did not forget: a point and a circle elsewhere", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    const elsewhere = offset(gugong, 0, 500);
    await poi.nearEach([gugong, elsewhere], local, signal());
    await poi.forget([gugong]);
    await poi.near(offset(elsewhere, 10, 0), local, signal());
    expect(inner.calls).toHaveLength(1);
  });

  // "Look up again asks again, even when the first try is busy, then the retry."
  it("after a forget whose ask was busy, the retry asks the service, not the forgotten answer", async () => {
    const e = env();
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    await poi.forget([gugong]);
    inner.fail(named("BusyError", "Overpass is busy"));
    await expect(poi.near(gugong, local, signal())).rejects.toMatchObject({ name: "BusyError" });
    inner.fail(undefined);
    inner.answer(around([shop]));
    expectAnswer(await poi.near(gugong, local, signal()), liveAt([shop], gugong));
    expect(inner.calls).toHaveLength(3);
  });

  // Places are kept 30 days.
  it("uses a point and a circle kept 29 days, and asks again after 30", async () => {
    const e = env();
    const inner = service(palace);
    const m = mapMemory(e.now);
    await keptPointsOfInterest(inner, m.memory, tripA, e).near(gugong, local, signal());
    e.set(t0 + 29 * DAY);
    await keptPointsOfInterest(inner, m.memory, tripA, e).near(gugong, local, signal());
    await keptPointsOfInterest(inner, m.memory, tripA, e).near(offset(gugong, 10, 0), local, signal());
    expect(inner.calls).toHaveLength(1);

    e.set(t0 + 31 * DAY);
    await keptPointsOfInterest(inner, m.memory, tripA, e).near(offset(gugong, 10, 0), local, signal());
    expect(inner.calls).toHaveLength(2);
  });

  // map.md, "A busy service": busy, not answering and any failure are never kept.
  it.each<[string, () => Error]>([
    ["busy", () => named("BusyError", "Overpass is busy")],
    ["failing otherwise", () => named("Error", "Overpass answered 500")],
    ["offline", () => new TypeError("Failed to fetch")],
  ])("keeps nothing from a service %s, and asks it again next time", async (_, error) => {
    const e = env();
    const inner = service(palace);
    inner.fail(error());
    const m = mapMemory(e.now);
    const poi = keptPointsOfInterest(inner, m.memory, tripA, e);
    await expect(poi.near(gugong, local, signal())).rejects.toMatchObject({ name: error().name });
    expect(m.calls.filter((c) => c.op === "put")).toHaveLength(0);

    inner.fail(undefined);
    expectAnswer(await poi.near(gugong, local, signal()), liveAt(palace, gugong));
    expect(inner.calls).toHaveLength(2);
  });

  it("keeps nothing from a service that does not answer", async () => {
    const e = env();
    const inner = fakePointsOfInterest(40, 40);
    inner.answer(around(palace), 200);
    const m = mapMemory(e.now);
    await expect(keptPointsOfInterest(inner, m.memory, tripA, e).near(gugong, local, signal())).rejects.toMatchObject({ name: "TimeoutError" });
    expect(m.calls.filter((c) => c.op === "put")).toHaveLength(0);
  });

  it("keeps nothing from an ask aborted by its caller, and rejects with the abort", async () => {
    const e = env();
    const inner = service(palace);
    inner.answer(around(palace), 50);
    const m = mapMemory(e.now);
    const controller = new AbortController();
    const asked = keptPointsOfInterest(inner, m.memory, tripA, e).near(gugong, local, controller.signal);
    await Promise.resolve();
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(m.calls.filter((c) => c.op === "put")).toHaveLength(0);
  });

  // The spec's exception to "An error is shown as itself": storage failures fall through.
  it("asks the service and answers when the memory cannot be read or written", async () => {
    const e = env();
    const inner = service(palace);
    const m = mapMemory(e.now);
    m.fail(true);
    const poi = keptPointsOfInterest(inner, m.memory, tripA, e);
    expectAnswer(await poi.near(gugong, local, signal()), liveAt(palace, gugong));
    expect(await poi.nearEach([gugong, offset(gugong, 10, 0)], local, signal())).toEqual([liveAt(palace, gugong), liveAt(palace, offset(gugong, 10, 0))]);
  });

  it.each<[LookupKind, string, unknown]>([
    ["poi", "not a list", { name: "太和殿" }],
    ["poi", "a candidate missing its distance", [{ name: "太和殿", tag: "tourism=attraction", providerId: "osm:W1001" }]],
    ["circle", "a circle without a centre", { radiusMeters: 100, found: [] }],
    ["circle", "a circle whose places have no point", { centre: gugong, radiusMeters: 100, found: [{ name: "太和殿", tag: "tourism=attraction", providerId: "osm:W1001" }] }],
  ])("asks the service when what is kept (%s) is %s", async (kind, _, bad) => {
    const e = env();
    const inner = service(palace);
    const m = mapMemory(e.now);
    const poi = keptPointsOfInterest(inner, m.memory, tripA, e);
    await poi.near(gugong, local, signal());
    m.replaceAll(kind, bad);
    const at = kind === "poi" ? gugong : offset(gugong, 10, 0);
    expectAnswer(await poi.near(at, local, signal()), liveAt(palace, at));
    expect(inner.calls).toHaveLength(2);
  });
});

// ---- Preload at import (the plan's "PR B addition: preload at import", revisions 1 to 5, the
// user's decisions via the PM, January 2027: preload at import, then preload runs of stops, boxes;
// spec/features/map.md, "Lookups kept on the device", "What is sent", "Asking for many places at
// once", "A busy service", "A service that does not answer", "Points of interest need no key";
// spec/features/photo-import.md, "Placing photos", "Places a short walk apart"):
//
// - Before an import names its stops, runs are formed over all its stops in the order given (the
//   visit order): consecutive stops under 150 m apart are joined. The stops memory does not already
//   answer, from runs of 2 or more, are sent to Overpass, in chunks of at most 25 of them
//   (`preloadChunk`), one after another; a lone stop is not sent, and goes to the service (Photon)
//   as before. A run cut by a chunk's end goes on in the next chunk. Each circle the preload answers
//   is kept as a complete 100 m circle, so the stops are then named on the device.
// - A thing with a box (a way or relation the preload found, or one the Overpass fallback gave with
//   its outline) is kept with it and measured to it: 0 m inside, else to the box's edge. So a kept
//   answer is never farther than the live one measured to the outline, and misses nothing within
//   75 m. A circle holding an area the fallback found as one the point lies in is not reused.
// - The whole preload has one budget, PRELOAD_BUDGET_MS (8 s). Each chunk asks Overpass to finish
//   within the budget left, in whole seconds rounded down, less 1 s, and at most 7. With under 2 s
//   left nothing more is sent. The client gives up on a chunk when the budget runs out.
// - The first chunk that fails, is busy, does not answer or runs out of the budget stops the
//   preload: its stops, and every later chunk's, are asked as before, and later chunks are never
//   sent. Nothing that failed is kept. `goOn` (the setting "Look up names automatically") is read
//   before each chunk.
// - `preload` never rejects, except with an AbortError once its signal aborts.
//
// Signatures (the plan, revisions 2 to 5):
//
//   // src/providers/points-of-interest.ts, exported from src/providers/index.ts
//   function preloadRuns(points: Point[], gapMeters: number): Point[][]
//   const PRELOAD_RUN_GAP_METERS = 150
//   interface Preloader { circles(points: Point[], options: PoiOptions, serverSeconds: number, signal: AbortSignal): Promise<PoiCircle[]> }
//     // `points` are a chunk's stops in order; the provider forms the runs itself
//   function overpassPreloader(send?: typeof fetch): Preloader
//   function fakePreloader(): Preloader & { calls: readonly { points; options; serverSeconds }[]; answer(found | (point) => Found[], after?): void; fail(error | undefined): void }
//     // answers like fakePointsOfInterest with completeUpTo Infinity; fails by default with an Error "preload off"
//   // src/providers/kept-lookups.ts
//   const PRELOAD_BUDGET_MS = 8000
//   keptPointsOfInterest(inner, memory, trip, env: { now; answered?; preloader?: Preloader; preloadChunk?: number /* 25 */ })
//   KeptPointsOfInterest.preload(points, options, signal, goOn: () => boolean): Promise<void>
//
// The budget is measured with `env.now` and given up on with the global timers, which the timeout
// tests fake.

const waiting = { names: "local", waiting: true } as const;
/** `n` stops, each 500 m east of the last from the museum: no stop's circle holds another, and each is a lone stop. */
const spreadOut = (n: number, from: Point = gugong) => Array.from({ length: n }, (_, i) => offset(from, 0, 500 * i));
/** `n` stops, each 120 m east of the last: one run, and no stop's circle holds another. */
const inRun = (n: number, from: Point = gugong) => Array.from({ length: n }, (_, i) => offset(from, 0, 120 * i));
const samePoint = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lng - b.lng) < 1e-9;
const among = (points: readonly Point[]) => (p: Point) => points.some((q) => samePoint(p, q));
/** A preloader answering from `things`, a complete 100 m circle around each point, as Overpass does. */
function preloading(things: readonly Thing[]) {
  const pre = fakePreloader();
  pre.answer(around(things));
  return pre;
}
/** Counts where each stop's answer came from. */
function counted() {
  const from = { exact: 0, circle: 0, fresh: 0 };
  return { from, answered: (source: keyof typeof from) => { from[source] += 1; } };
}
const puts = (m: ReturnType<typeof mapMemory>) => m.calls.filter((c) => c.op === "put").length;
/** A service that fails if asked: what a test expects to be answered on the device. */
function notToBeAsked() {
  const inner = fakePointsOfInterest();
  inner.fail(new Error("the service was asked (test): this point should have been answered on the device"));
  return inner;
}
/** A preloader that answers nothing until its signal aborts, recording each signal and server timeout it was given. */
function silentPreloader(answerFirst?: { afterMs: number; things: readonly Thing[] }) {
  const asked: { signal: AbortSignal; serverSeconds: number; points: Point[] }[] = [];
  const preloader: Preloader = {
    circles(points, _options, serverSeconds, signal) {
      asked.push({ signal, serverSeconds, points: [...points] });
      return new Promise((resolve, reject) => {
        const aborted = () => { reject(signal.reason instanceof Error ? signal.reason : new DOMException("aborted (test)", "AbortError")); };
        if (signal.aborted) aborted();
        else signal.addEventListener("abort", aborted, { once: true });
        if (answerFirst && asked.length === 1) {
          setTimeout(() => {
            const found = points.map((centre) => {
              const there = around(answerFirst.things)(centre);
              return { centre, radiusMeters: 100, complete: true, found: there, answer: there.map(({ at: _at, ...c }) => c).filter((c) => c.distanceMeters <= 75) };
            });
            resolve(found);
          }, answerFirst.afterMs);
        }
      });
    },
  };
  return { preloader, asked };
}

// ---- A fake Overpass interpreter over shapes: nodes, and ways and relations with an outline. It
// understands the fallback's query (after each marker `make sep i=<k>; out;`, the things whose
// geometry is within the `around` radius of that point, ways with their outline as `out tags geom`
// gives it, and the areas the point lies in, from `is_in`) and the preload's (`out tags bb`: every
// thing whose geometry is within the radius of any `around` line, once, nodes by their point and
// ways and relations by their bounds). Records every query.

interface Shape {
  id: number;
  type: "node" | "way" | "relation";
  tags: Record<string, string>;
  /** A node's one point; a way's or relation's outline, closed when it ends where it starts. */
  outline: Point[];
  /** Overpass knows it as an area too, which `is_in` finds when a point lies inside its outline. */
  area?: true;
}

/** Flat metres around `ref`. */
const flatAround = (ref: Point) => (p: Point) => ({ x: (p.lng - ref.lng) * METERS_PER_DEGREE * Math.cos((ref.lat * Math.PI) / 180), y: (p.lat - ref.lat) * METERS_PER_DEGREE });
type XY = { x: number; y: number };
function toSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
const side = (a: XY, b: XY, c: XY) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const crosses = (a: XY, b: XY, c: XY, d: XY) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
/** Metres between two lines (a line of one point is that point), as Overpass's `around` measures a way. */
function lineToLine(one: readonly Point[], two: readonly Point[]): number {
  const flat = flatAround(one[0] ?? gugong);
  const segments = (points: readonly Point[]) => {
    const xy = points.map(flat);
    const only = xy[0];
    return only && xy.length === 1 ? [[only, only] as [XY, XY]] : xy.slice(1).map((b, i) => [xy[i] ?? b, b] as [XY, XY]);
  };
  let best = Infinity;
  for (const [a, b] of segments(one)) {
    for (const [c, d] of segments(two)) {
      if (crosses(a, b, c, d)) return 0;
      best = Math.min(best, toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
    }
  }
  return best;
}
/** Whether `p` lies inside the closed outline. */
function inside(p: Point, outline: readonly Point[]): boolean {
  let within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i], b = outline[j];
    if (!a || !b) continue;
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) within = !within;
  }
  return within;
}
const boundsOf = (outline: readonly Point[]) => ({
  minlat: Math.min(...outline.map((p) => p.lat)), minlon: Math.min(...outline.map((p) => p.lng)),
  maxlat: Math.max(...outline.map((p) => p.lat)), maxlon: Math.max(...outline.map((p) => p.lng)),
});
const NUMBER = String.raw`-?\d+(?:\.\d+)?(?:e-?\d+)?`;

function fakeOverpass(shapes: readonly Shape[], status = 200) {
  const asked: string[] = [];
  const fetch: typeof globalThis.fetch = (_input, init) => {
    const body = init?.body;
    const data = new URLSearchParams(typeof body === "string" ? body : body instanceof URLSearchParams ? body.toString() : "").get("data") ?? "";
    asked.push(data);
    if (status !== 200) return Promise.resolve(new Response("This Overpass API server is currently at capacity (test)", { status }));
    const elements: unknown[] = [];
    const first = (s: Shape) => s.outline[0] ?? gugong;
    if (/out\s+tags\s+bb\s*;/.test(data)) {
      const lines = [...data.matchAll(new RegExp(String.raw`around:(${NUMBER})((?:,${NUMBER})+)\)`, "g"))].map((m) => {
        const numbers = (m[2] ?? "").split(",").slice(1).map(Number);
        const points: Point[] = [];
        for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ lat: numbers[i] ?? NaN, lng: numbers[i + 1] ?? NaN });
        return { radius: Number(m[1]), points };
      });
      for (const s of shapes) {
        if (!lines.some((l) => lineToLine(s.outline, l.points) <= l.radius)) continue;
        elements.push(s.type === "node" ? { type: "node", id: s.id, lat: first(s).lat, lon: first(s).lng, tags: s.tags } : { type: s.type, id: s.id, bounds: boundsOf(s.outline), tags: s.tags });
      }
    } else {
      for (const m of data.matchAll(new RegExp(String.raw`make\s+sep\s+i\s*=\s*(\d+)\s*;\s*out\s*;[\s\S]*?around:\s*(${NUMBER})\s*,\s*(${NUMBER})\s*,\s*(${NUMBER})`, "g"))) {
        const [, k = "0", radius = "0", lat = "0", lng = "0"] = m;
        const point = { lat: Number(lat), lng: Number(lng) };
        elements.push({ type: "sep", id: Number(k) + 1, tags: { i: k } });
        for (const s of shapes) {
          if (lineToLine([point], s.outline) > Number(radius)) continue;
          elements.push(s.type === "node"
            ? { type: "node", id: s.id, lat: first(s).lat, lon: first(s).lng, tags: s.tags }
            : { type: s.type, id: s.id, tags: s.tags, ...(s.type === "way" ? { geometry: s.outline.map((p) => ({ lat: p.lat, lon: p.lng })) } : { members: [{ type: "way", geometry: s.outline.map((p) => ({ lat: p.lat, lon: p.lng })) }] }) });
        }
        if (/is_in/.test(data)) {
          for (const s of shapes) if (s.area && inside(point, s.outline)) elements.push({ type: "area", id: (s.type === "relation" ? 3_600_000_000 : 2_400_000_000) + s.id, tags: s.tags });
        }
      }
    }
    return Promise.resolve(new Response(JSON.stringify({ version: 0.6, elements }), { status: 200, headers: { "content-type": "application/json" } }));
  };
  return { fetch, asked };
}

/** The places of the fake dataset above as Overpass gives them, each at its one point (the hall a way of one point). */
const nodesOf = (things: readonly Thing[]): Shape[] => things.map((t) => {
  const [key = "", value = ""] = t.tag.split("=");
  return { id: Number(t.providerId.replace(/\D/g, "")), type: t.providerId.startsWith("osm:W") ? "way" : "node", tags: { name: t.name, [key]: value }, outline: [t.at] };
});
/** A rectangle's outline from `from`'s offsets in metres: south, west, north, east, closed. */
const rectangle = (from: Point, south: number, west: number, north: number, east: number): Point[] =>
  [offset(from, south, west), offset(from, north, west), offset(from, north, east), offset(from, south, east), offset(from, south, west)];
/** Each `around` of a query: its coordinates as points, in order. */
const aroundsIn = (query: string | undefined): Point[][] =>
  [...(query ?? "").matchAll(new RegExp(String.raw`around:${NUMBER}((?:,${NUMBER})+)\)`, "g"))].map((m) => {
    const numbers = (m[1] ?? "").split(",").slice(1).map(Number);
    const points: Point[] = [];
    for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ lat: numbers[i] ?? NaN, lng: numbers[i + 1] ?? NaN });
    return points;
  });
const near6 = (a: Point | undefined, b: Point) => a !== undefined && Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
const sameLine = (line: Point[] | undefined, points: Point[]) => line?.length === points.length && points.every((p, i) => near6(line[i], p));

describe("keptPointsOfInterest: preload at import", () => {
  it("names every stop of a run the preload answered without asking the service, each as a live answer there would", async () => {
    const e = env();
    const inner = service(palace);
    const pre = preloading(palace);
    const count = counted();
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, answered: count.answered, preloader: pre });
    const stops = [gugong, offset(gugong, 60, 0), offset(gugong, 120, 30)];

    await poi.preload(stops, waiting, signal(), () => true);
    expect(pre.calls).toHaveLength(1);
    expect(pre.calls[0]?.points).toEqual(stops);
    expect(pre.calls[0]?.options).toMatchObject({ names: "local" });

    const answers = await poi.nearEach(stops, waiting, signal());
    stops.forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
    expect(inner.calls).toHaveLength(0);
    expect(count.from.fresh).toBe(0);
    expect(count.from.exact + count.from.circle).toBe(stops.length);
  });

  // Revision 3: "Lone stops are not sent": a stop with no neighbour under 150 m goes straight to Photon.
  it("sends no lone stop, and the lone stops are then asked of the service, the run's stops not", async () => {
    const e = env();
    const inner = service(palace);
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    const west = offset(gugong, 0, -1000);
    const run = [gugong, offset(gugong, 100, 0)];
    const east = offset(gugong, 100, 1000);
    const stops = [west, ...run, east];

    await poi.preload(stops, waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.points)).toEqual([run]);

    const answers = await poi.nearEach(stops, waiting, signal());
    expect(inner.calls.flatMap((c) => c.points)).toEqual([west, east]);
    stops.forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
  });

  it("sends nothing at all when every stop is lone", async () => {
    const e = env();
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    await poi.preload(spreadOut(4), waiting, signal(), () => true);
    expect(pre.calls).toHaveLength(0);
  });

  // Runs follow the order given: two stops close together, with a far one between them, are lone.
  it("forms runs in the order given, not by who is near whom", async () => {
    const e = env();
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    await poi.preload([gugong, offset(gugong, 0, 3000), offset(gugong, 50, 0)], waiting, signal(), () => true);
    expect(pre.calls).toHaveLength(0);
  });

  // "Kept as a complete 100 m circle": a later point within 25 m is measured on the device.
  it("answers a point 20 m from a preloaded stop from its circle, with distances worked out on the device", async () => {
    const e = env();
    const inner = service(palace);
    const count = counted();
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, answered: count.answered, preloader: preloading(palace) });
    await poi.preload([gugong, offset(gugong, 100, 0)], waiting, signal(), () => true);
    const twenty = offset(gugong, -20, 0);

    const [answer] = await poi.nearEach([twenty], waiting, signal());
    expectAnswer(answer ?? [], liveAt(palace, twenty));
    expect(count.from).toEqual({ exact: 0, circle: 1, fresh: 0 });
    expect(inner.calls).toHaveLength(0);
  });

  // Overpass gives everything in its circle, so a preloaded circle is complete whatever it holds,
  // unlike Photon's, complete only up to 15.
  it("keeps a preloaded circle of 16 things as complete, and answers a point 10 m off from it", async () => {
    const e = env();
    const sixteen = Array.from({ length: 16 }, (_, i) => thing(`osm:N${String(6300 + i)}`, `Stall ${String(i)}`, "shop=gift", offset(gugong, 5 * i - 40, 10)));
    const inner = service(sixteen);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, preloader: preloading(sixteen) });
    await poi.preload([gugong, offset(gugong, 0, 100)], waiting, signal(), () => true);
    const ten = offset(gugong, 10, 0);

    expectAnswer(await poi.near(ten, local, signal()), liveAt(sixteen, ten));
    expect(inner.calls).toHaveLength(0);
  });

  it("sends no stop memory already answers, exactly or from a kept circle, only the rest of the run", async () => {
    const e = env();
    const inner = service(palace);
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    await poi.near(gugong, local, signal());
    // One run: the museum, 11 m from it (its kept circle answers it), then two stops 120 m apart.
    const rest = [offset(gugong, 0, 120), offset(gugong, 0, 240)];
    const stops = [gugong, offset(gugong, 10, 5), ...rest];

    await poi.preload(stops, waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.points)).toEqual([rest]);

    await poi.preload(stops, waiting, signal(), () => true);
    expect(pre.calls, "everything kept: nothing sent").toHaveLength(1);
  });

  // Revision 4, item 5, and revision 5, item 1: runs are formed before the kept stops are dropped.
  // A, B and C are one run, B kept, A to C over 150 m: A and C are each sent as a point of their own.
  it("forms runs before dropping kept stops: with B of A, B, C kept and A to C over 150 m, one query carries A and C each as its own point, and the service is asked about neither", async () => {
    const e = env();
    const a = gugong, b = offset(gugong, 0, 100), c = offset(gugong, 0, 200);
    const inner = service(palace);
    const overpassService = fakeOverpass(nodesOf(palace));
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, preloader: overpassPreloader(overpassService.fetch) });
    await poi.near(b, local, signal());
    expect(inner.calls).toHaveLength(1);

    await poi.preload([a, b, c], waiting, signal(), () => true);
    expect(overpassService.asked).toHaveLength(1);
    const arounds = aroundsIn(overpassService.asked[0]);
    expect(arounds, "A and C, each a point, no line between them").toHaveLength(2);
    expect(sameLine(arounds[0], [a])).toBe(true);
    expect(sameLine(arounds[1], [c])).toBe(true);

    const answers = await poi.nearEach([a, b, c], waiting, signal());
    expect(inner.calls, "neither A nor C asked of the service").toHaveLength(1);
    [a, b, c].forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
  });

  // Revision 3: the query holds one line along each run, filtered once, with no is_in.
  it("sends a run as one line along its stops, through the real preloader", async () => {
    const e = env();
    const overpassService = fakeOverpass(nodesOf(palace));
    const run = inRun(3);
    const poi = keptPointsOfInterest(notToBeAsked(), mapMemory(e.now).memory, tripA, { ...e, preloader: overpassPreloader(overpassService.fetch) });
    await poi.preload(run, waiting, signal(), () => true);
    expect(overpassService.asked).toHaveLength(1);
    const arounds = aroundsIn(overpassService.asked[0]);
    expect(arounds).toHaveLength(1);
    expect(sameLine(arounds[0], run)).toBe(true);
    expect(overpassService.asked[0]).not.toMatch(/is_in/);
    const answers = await poi.nearEach(run, waiting, signal());
    run.forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
  });

  // Revision 4, item 8: "A run cut by the chunk boundary: the next query starts mid-run, and a part
  // of 1 stop becomes a point."
  it("goes on with a run cut by a chunk's end in the next chunk, sending a part of one stop as a point", async () => {
    const e = env();
    const overpassService = fakeOverpass(nodesOf(palace));
    const first = inRun(3);
    const second = inRun(3, offset(gugong, 5000, 0));
    const [a1, a2, a3] = first as [Point, Point, Point];
    const [b1, b2, b3] = second as [Point, Point, Point];
    const pre = overpassPreloader(overpassService.fetch);
    const chunks: Point[][] = [];
    const recording: Preloader = { circles: (points, options, seconds, s) => { chunks.push([...points]); return pre.circles(points, options, seconds, s); } };
    const poi = keptPointsOfInterest(notToBeAsked(), mapMemory(e.now).memory, tripA, { ...e, preloader: recording, preloadChunk: 2 });

    await poi.preload([...first, ...second], waiting, signal(), () => true);
    expect(chunks).toEqual([[a1, a2], [a3, b1], [b2, b3]]);
    const queries = overpassService.asked.map(aroundsIn);
    expect(queries.map((q) => q.map((line) => line.length))).toEqual([[2], [1, 1], [2]]);
    expect(sameLine(queries[1]?.[0], [a3]) && sameLine(queries[1]?.[1], [b1]), "the second query starts mid-run, each part a point").toBe(true);
    const answers = await poi.nearEach([...first, ...second], waiting, signal());
    [...first, ...second].forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
  });

  // map.md, "A busy service": busy and any failure are never kept; the import goes on as before.
  it.each<[string, () => Error]>([
    ["busy", () => named("BusyError", "Overpass is busy")],
    ["failing otherwise", () => named("Error", "Overpass answered 500")],
    ["offline", () => new TypeError("Failed to fetch")],
  ])("keeps nothing from a preload %s, does not reject, and the stops are then asked of the service", async (_, error) => {
    const e = env();
    const inner = service(palace);
    const pre = preloading(palace);
    pre.fail(error());
    const m = mapMemory(e.now);
    const poi = keptPointsOfInterest(inner, m.memory, tripA, { ...e, preloader: pre });
    const stops = inRun(3);

    await expect(poi.preload(stops, waiting, signal(), () => true)).resolves.toBeUndefined();
    expect(puts(m)).toBe(0);
    expect(pre.calls).toHaveLength(1);

    const answers = await poi.nearEach(stops, waiting, signal());
    expect(inner.calls.flatMap((c) => c.points)).toEqual(stops);
    stops.forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
  });

  it("does nothing, and does not reject, when it has no preloader", async () => {
    const e = env();
    const inner = service(palace);
    const m = mapMemory(e.now);
    const poi = keptPointsOfInterest(inner, m.memory, tripA, e);
    await expect(poi.preload(inRun(3), waiting, signal(), () => true)).resolves.toBeUndefined();
    expect(puts(m)).toBe(0);
    await poi.nearEach(inRun(3), waiting, signal());
    expect(inner.calls.flatMap((c) => c.points)).toEqual(inRun(3));
  });

  // "at most 25 to a query", one after another.
  it("sends a run of 60 stops as chunks of 25, 25 and 10, each once the one before has answered", async () => {
    const e = env();
    const inner = service(palace);
    const pre = fakePreloader();
    // How many chunks had been sent each time one was answered.
    const sentWhenAnswered = new Set<number>();
    pre.answer((p) => {
      sentWhenAnswered.add(pre.calls.length);
      return around(palace)(p);
    });
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    const stops = inRun(60);

    await poi.preload(stops, waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.points.length)).toEqual([25, 25, 10]);
    expect(pre.calls.flatMap((c) => c.points)).toEqual(stops);
    expect([...sentWhenAnswered], "each chunk answered before the next was sent").toEqual([1, 2, 3]);

    await nameAll(poi, stops);
    expect(inner.calls).toHaveLength(0);
  });

  // Revision 3: "chunks of 25 count only run stops".
  it("counts only the stops of runs toward a chunk's 25: a run of 20, 10 lone stops and a run of 10 make chunks of 25 and 5", async () => {
    const e = env();
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    const first = inRun(20);
    const lone = spreadOut(10, offset(gugong, 5000, 0));
    const second = inRun(10, offset(gugong, 10_000, 0));

    await poi.preload([...first, ...lone, ...second], waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.points.length)).toEqual([25, 5]);
    expect(pre.calls.flatMap((c) => c.points)).toEqual([...first, ...second]);
  });

  it("sends chunks of the size it is given", async () => {
    const e = env();
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre, preloadChunk: 2 });
    await poi.preload(inRun(5), waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.points.length)).toEqual([2, 2, 1]);
  });

  // Revision 2, item 1: the first failed chunk stops the preload.
  it("stops at the first chunk that fails: of a run of 60 stops with the 2nd chunk busy, the 3rd is never sent, and the 35 stops of chunks 2 and 3 are asked of the service", async () => {
    const e = env();
    const inner = service(palace);
    const stops = inRun(60);
    const inSecond = among(stops.slice(25, 50));
    const pre = fakePreloader();
    pre.answer((p) => {
      if (inSecond(p)) throw named("BusyError", "Overpass is busy");
      return around(palace)(p);
    });
    const m = mapMemory(e.now);
    const poi = keptPointsOfInterest(inner, m.memory, tripA, { ...e, preloader: pre });

    await poi.preload(stops, waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.points.length)).toEqual([25, 25]);

    const answers = await nameAll(poi, stops);
    expect(inner.calls.flatMap((c) => c.points)).toEqual(stops.slice(25));
    stops.forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
  });

  // Revision 2, item 2: each chunk's server timeout is the budget left, rounded down, less 1 s, at most 7.
  it("asks the first chunk to finish within 7 s", async () => {
    const e = env();
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    await poi.preload(inRun(3), waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.serverSeconds)).toEqual([7]);
  });

  it.each([
    [3000, [7, 4]],
    [4500, [7, 2]],
    [6000, [7, 1]],
  ])("asks a chunk sent %i ms into the budget to finish within the seconds left less one: %j", async (elapsed, seconds) => {
    const e = env();
    const pre = fakePreloader();
    pre.answer((p) => {
      if (pre.calls.length === 1) e.set(t0 + elapsed);
      return around(palace)(p);
    });
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre, preloadChunk: 2 });
    await poi.preload(inRun(4), waiting, signal(), () => true);
    expect(pre.calls.map((c) => c.serverSeconds)).toEqual(seconds);
  });

  it("sends nothing more with under 2 s of the budget left, and those stops are asked of the service", async () => {
    const e = env();
    const inner = service(palace);
    const pre = fakePreloader();
    pre.answer((p) => {
      e.set(t0 + 6500);
      return around(palace)(p);
    });
    const stops = inRun(6);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, preloader: pre, preloadChunk: 2 });

    await poi.preload(stops, waiting, signal(), () => true);
    expect(pre.calls).toHaveLength(1);
    await nameAll(poi, stops);
    expect(inner.calls.flatMap((c) => c.points)).toEqual(stops.slice(2));
  });

  // Revision 1, item 1: "a preload that never answers is given up on within 8 s in total".
  it("gives up on a preload that never answers once the budget runs out, keeps nothing, and the stops are asked of the service", async () => {
    const stops = inRun(3);
    const silent = silentPreloader();
    const inner = service(palace);
    const m = mapMemory(() => Date.now());
    vi.useFakeTimers({ now: t0 });
    try {
      const poi = keptPointsOfInterest(inner, m.memory, tripA, { now: () => Date.now(), preloader: silent.preloader });
      let done = false;
      const preloaded = poi.preload(stops, waiting, signal(), () => true).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(PRELOAD_BUDGET_MS - 1000);
      expect(done, "still waiting inside the budget").toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(done, "given up on once the budget ran out").toBe(true);
      await preloaded;
      expect(silent.asked[0]?.signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    expect(puts(m)).toBe(0);
    await keptPointsOfInterest(inner, m.memory, tripA, env()).nearEach(stops, waiting, signal());
    expect(inner.calls.flatMap((c) => c.points)).toEqual(stops);
  });

  it("gives the whole preload one budget: a first chunk answering after 5 s leaves the second the rest, not a budget of its own", async () => {
    const stops = inRun(4);
    const silent = silentPreloader({ afterMs: 5000, things: palace });
    const inner = service(palace);
    const m = mapMemory(() => Date.now());
    vi.useFakeTimers({ now: t0 });
    try {
      const poi = keptPointsOfInterest(inner, m.memory, tripA, { now: () => Date.now(), preloader: silent.preloader, preloadChunk: 2 });
      let done = false;
      const preloaded = poi.preload(stops, waiting, signal(), () => true).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(PRELOAD_BUDGET_MS);
      expect(done).toBe(true);
      await preloaded;
      expect(silent.asked.map((a) => a.serverSeconds)).toEqual([7, 2]);
      expect(silent.asked[1]?.signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    await keptPointsOfInterest(inner, m.memory, tripA, env()).nearEach(stops, waiting, signal());
    expect(inner.calls.flatMap((c) => c.points), "the first chunk's stops kept, the second's asked").toEqual(stops.slice(2));
  });

  // Revision 1, item 4: "Look up names automatically" turned Off stops the preload before its next chunk.
  it("sends no further chunk once told not to go on", async () => {
    const e = env();
    const pre = fakePreloader();
    let on = true;
    pre.answer((p) => {
      on = false;
      return around(palace)(p);
    });
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    await poi.preload(inRun(60), waiting, signal(), () => on);
    expect(pre.calls).toHaveLength(1);
  });

  it("sends nothing when told not to go on from the start", async () => {
    const e = env();
    const pre = preloading(palace);
    const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre });
    await poi.preload(inRun(3), waiting, signal(), () => false);
    expect(pre.calls).toHaveLength(0);
  });

  it("rejects with the abort once its signal aborts, keeping nothing", async () => {
    const e = env();
    const pre = fakePreloader();
    pre.answer(around(palace), 50);
    const m = mapMemory(e.now);
    const poi = keptPointsOfInterest(service(palace), m.memory, tripA, { ...e, preloader: pre });
    const controller = new AbortController();
    const preloaded = poi.preload(inRun(3), waiting, controller.signal, () => true);
    await Promise.resolve();
    controller.abort();
    await expect(preloaded).rejects.toMatchObject({ name: "AbortError" });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(puts(m)).toBe(0);
  });

  // Revision 4, item 7: an element with neither a point nor a box.
  it("keeps each stop's own answer when an element came with neither a point nor a box, but does not reuse its circle for a point near by", async () => {
    const e = env();
    const stops = [gugong, offset(gugong, 100, 0)];
    const answer = JSON.stringify({ version: 0.6, elements: [
      { type: "node", id: 1002, lat: cafe.at.lat, lon: cafe.at.lng, tags: { name: cafe.name, amenity: "cafe" } },
      { type: "way", id: 1099, tags: { name: "Somewhere", tourism: "attraction" } },
    ] });
    const send: typeof globalThis.fetch = () => Promise.resolve(new Response(answer, { status: 200, headers: { "content-type": "application/json" } }));
    const inner = service(palace);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, { ...e, preloader: overpassPreloader(send) });

    await poi.preload(stops, waiting, signal(), () => true);
    const [atMuseum] = await poi.nearEach(stops, waiting, signal());
    expect(inner.calls, "each stop answered from its own kept answer").toHaveLength(0);
    expect(atMuseum?.map((c) => c.providerId)).toEqual(["osm:N1002"]);

    await poi.near(offset(gugong, 10, 0), local, signal());
    expect(inner.calls, "a point 10 m off is asked, the circle not being whole").toHaveLength(1);
  });

  // A preload only saves asks: whether it answers, fails at any stop or is not there, every stop is
  // answered as a live answer at it would be.
  it("never changes what a stop is answered with, whichever chunk fails and whatever the chunk size", async () => {
    const spot = fc.record({ north: fc.double({ min: -300, max: 300, noNaN: true }), east: fc.double({ min: -300, max: 300, noNaN: true }) });
    await fc.assert(fc.asyncProperty(fc.array(spot, { minLength: 1, maxLength: 12 }), fc.integer({ min: 1, max: 5 }), fc.option(fc.nat()), async (spots, chunk, poison) => {
      const stops = spots.map((s) => offset(gugong, s.north, s.east));
      const failing = poison === null ? undefined : stops[poison % stops.length];
      const pre = fakePreloader();
      pre.answer((p) => {
        if (failing && samePoint(p, failing)) throw named("BusyError", "Overpass is busy");
        return around(palace)(p);
      });
      const e = env();
      const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre, preloadChunk: chunk });
      await poi.preload(stops, waiting, signal(), () => true);
      const answers = await nameAll(poi, stops);
      stops.forEach((p, i) => { expectAnswer(answers[i] ?? [], liveAt(palace, p)); });
    }), { numRuns: 60 });
  });

  // Revision 3: "only runs of 2 or more stops are sent", over any stops in any order.
  it("sends exactly the stops of runs of 2 or more, each once and in order, and never a lone stop, for any stops", async () => {
    // Steps of at least a metre, so no two stops are the same point.
    const step = fc.record({ north: fc.double({ min: -250, max: 250, noNaN: true }), east: fc.double({ min: -250, max: 250, noNaN: true }) }).filter((s) => Math.hypot(s.north, s.east) >= 1);
    await fc.assert(fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 14 }), fc.integer({ min: 1, max: 6 }), async (steps, chunk) => {
      const stops: Point[] = [];
      for (const s of steps) stops.push(offset(stops.at(-1) ?? gugong, s.north, s.east));
      const pre = preloading(palace);
      const e = env();
      const poi = keptPointsOfInterest(service(palace), mapMemory(e.now).memory, tripA, { ...e, preloader: pre, preloadChunk: chunk });
      await poi.preload(stops, waiting, signal(), () => true);
      const expected = preloadRuns(stops, PRELOAD_RUN_GAP_METERS).filter((run) => run.length >= 2).flat();
      // Stops a stop sent before already answers, from its kept circle, are not sent again.
      const sent = pre.calls.flatMap((c) => c.points);
      for (const p of sent) expect(expected.some((q) => samePoint(p, q)), "only stops of runs are sent").toBe(true);
      expect(sent.filter((p, i) => sent.findIndex((q) => samePoint(p, q)) !== i), "each stop once").toEqual([]);
      for (const c of pre.calls) expect(c.points.length).toBeLessThanOrEqual(chunk);
      const order = sent.map((p) => expected.findIndex((q) => samePoint(p, q)));
      expect(order).toEqual([...order].sort((x, y) => x - y));
    }), { numRuns: 80 });
  });
});

// ---- Reuse of things with a box (revisions 3 and 4): kept with their box and measured to it, 0 m
// inside it, else to its edge, so a kept answer may be nearer than the live one measured to the
// outline, never farther, and misses nothing within 75 m of the outline. A circle holding an area
// found as one the point lies in (the fallback's `is_in`) is still its stop's answer only.

describe("keptPointsOfInterest: places with a box", () => {
  // A park 50 m north of the museum, 200 m wide and 100 m deep: its box is its outline.
  const park: Shape = { id: 4101, type: "way", tags: { name: "景山公园", leisure: "park" }, outline: rectangle(gugong, 50, -100, 150, 100) };
  /** The fallback: Photon failing, so each ask goes to the fake Overpass, which gives ways with their outline. */
  const fallbackOver = (shapes: Shape[]) => {
    const overpassService = fakeOverpass(shapes);
    return { inner: overpass(overpassService.fetch), asked: overpassService.asked };
  };

  it("answers a point 20 m from a preloaded stop from a kept way's box, measured to the box, without asking", async () => {
    const e = env();
    const overpassService = fakeOverpass([park, ...nodesOf(palace)]);
    const poi = keptPointsOfInterest(notToBeAsked(), mapMemory(e.now).memory, tripA, { ...e, preloader: overpassPreloader(overpassService.fetch) });
    await poi.preload([gugong, offset(gugong, 0, 100)], waiting, signal(), () => true);

    const answer = await poi.near(offset(gugong, 20, 0), local, signal());
    const found = answer.find((c) => c.providerId === "osm:W4101");
    expect(found?.distanceMeters).toBeCloseTo(30, 1);
  });

  // Revision 3: "The Overpass fallback's ways and relations (out geom) get a box from their outline and become keepable."
  it("keeps the fallback's circle holding a way, and answers a point 20 m off from it without asking", async () => {
    const e = env();
    const { inner, asked } = fallbackOver([park, ...nodesOf(palace)]);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    await poi.near(gugong, local, signal());
    expect(asked).toHaveLength(1);

    const answer = await poi.near(offset(gugong, 20, 0), local, signal());
    expect(asked, "answered from the kept circle").toHaveLength(1);
    expect(answer.find((c) => c.providerId === "osm:W4101")?.distanceMeters).toBeCloseTo(30, 1);
  });

  // Revision 4, item 2: asking the same point again, its own exact entry answers, not the box.
  it("answers its own centre again with what the fallback said, 40 m to the way's outline, not 0 m to its box", async () => {
    const e = env();
    // An L: 40 m north of the museum from 200 m west to 200 m east, then 240 m south. Its box holds the museum.
    const wall: Shape = { id: 4102, type: "way", tags: { name: "紫禁城城墙", historic: "city_wall" }, outline: [offset(gugong, 40, -200), offset(gugong, 40, 200), offset(gugong, -200, 200)] };
    const { inner, asked } = fallbackOver([wall]);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    const first = await poi.near(gugong, local, signal());
    expect(first.map((c) => [c.providerId, Math.round(c.distanceMeters)])).toEqual([["osm:W4102", 40]]);

    const again = await poi.near(gugong, local, signal());
    expect(asked).toHaveLength(1);
    expect(again.map((c) => [c.providerId, Math.round(c.distanceMeters)])).toEqual([["osm:W4102", 40]]);

    // A point 20 m south lies in the box: the kept circle answers it at 0 m, nearer than the outline's 60 m.
    const inBox = await poi.near(offset(gugong, -20, 0), local, signal());
    expect(asked, "the way's circle is kept").toHaveLength(1);
    expect(inBox.find((c) => c.providerId === "osm:W4102")?.distanceMeters).toBe(0);
  });

  it("does not reuse the fallback's circle holding an area the point lies in, and asks about a point 20 m off", async () => {
    const e = env();
    const grounds: Shape = { id: 4103, type: "way", tags: { name: "故宫", tourism: "attraction" }, outline: rectangle(gugong, -300, -300, 300, 300), area: true };
    const { inner, asked } = fallbackOver([grounds, ...nodesOf(palace)]);
    const poi = keptPointsOfInterest(inner, mapMemory(e.now).memory, tripA, e);
    const first = await poi.near(gugong, local, signal());
    expect(first[0]).toMatchObject({ providerId: "osm:W4103", distanceMeters: 0 });

    await poi.near(offset(gugong, 20, 0), local, signal());
    expect(asked).toHaveLength(2);
  });

  // Revision 4, item 3: the guarantee, stated against outlines.
  it("answers any point within 25 m of a preloaded stop with every thing whose outline is within 75 m, each no farther than its outline, without asking", async () => {
    const KINDS_HERE = ["amenity=cafe", "tourism=attraction", "leisure=park", "historic=monument", "shop=gift"] as const;
    const vertex = fc.record({ north: fc.double({ min: -160, max: 160, noNaN: true }), east: fc.double({ min: -160, max: 160, noNaN: true }) });
    const shape = fc.record({
      node: fc.boolean(),
      vertices: fc.array(vertex, { minLength: 1, maxLength: 5 }),
      closed: fc.boolean(),
      kind: fc.constantFrom(...KINDS_HERE),
    });
    const near = fc.record({ north: fc.double({ min: -16, max: 16, noNaN: true }), east: fc.double({ min: -16, max: 16, noNaN: true }) });
    await fc.assert(fc.asyncProperty(fc.array(shape, { maxLength: 8 }), near, async (made, at) => {
      const shapes: Shape[] = made.map((s, i) => {
        const [key = "", value = ""] = s.kind.split("=");
        const points = s.vertices.map((v) => offset(gugong, v.north, v.east));
        const outline = s.node || points.length === 1 ? [points[0] ?? gugong] : s.closed ? [...points, points[0] ?? gugong] : points;
        return { id: 8000 + i, type: s.node || points.length === 1 ? "node" : "way", tags: { name: `Thing ${String(i)}`, [key]: value }, outline };
      });
      const overpassService = fakeOverpass(shapes);
      const e = env();
      const poi = keptPointsOfInterest(notToBeAsked(), mapMemory(e.now).memory, tripA, { ...e, preloader: overpassPreloader(overpassService.fetch) });
      await poi.preload([gugong, offset(gugong, 60, 0)], waiting, signal(), () => true);

      const point = offset(gugong, at.north, at.east);
      const answer = await poi.near(point, local, signal());
      for (const s of shapes) {
        const live = lineToLine([point], s.outline);
        if (live > 75) continue;
        const id = `osm:${s.type === "node" ? "N" : "W"}${String(s.id)}`;
        const kept = answer.find((c) => c.providerId === id);
        expect(kept, `${id}, ${live.toFixed(1)} m from the point by its outline, is in the kept answer`).toBeDefined();
        expect(kept?.distanceMeters ?? Infinity).toBeLessThanOrEqual(live + 0.01);
      }
    }), { numRuns: 60 });
  });
});

// ---- The comparison for the pull request (the plan: "before/after table from running the real
// naming code against a fake Photon with realistic POI density"). The real Photon provider, over a
// fake Photon that answers from a dataset as Photon does (nearest first, at most `limit`, within
// `radius`), wrapped as src/main.tsx wraps it, asked as an import asks (5 places to an ask).

/** A seeded random number, so the trips and datasets are the same every run. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

const KINDS = [["amenity", "cafe"], ["amenity", "restaurant"], ["shop", "gift"], ["tourism", "attraction"], ["historic", "building"], ["amenity", "toilets"], ["tourism", "information"]] as const;

/** A dataset of `count` things spread over a box, as Photon's GeoJSON features. */
function dataset(count: number, south: number, west: number, north: number, east: number, seed: number) {
  const random = seeded(seed);
  return Array.from({ length: count }, (_, i) => {
    const [key, value] = KINDS[Math.floor(random() * KINDS.length)] ?? KINDS[0];
    return { lat: south + random() * (north - south), lng: west + random() * (east - west), id: 100_000 + i, key, value, name: `${value} ${String(i)}` };
  });
}
type Feature = ReturnType<typeof dataset>[number];
/** The dataset as Overpass's nodes. */
const shapesOf = (features: readonly Feature[]): Shape[] => features.map((f) => ({ id: f.id, type: "node", tags: { name: f.name, [f.key]: f.value }, outline: [{ lat: f.lat, lng: f.lng }] }));

/** A fake Photon /reverse over `features`: records the point of every request. */
function fakePhoton(features: readonly Feature[]) {
  const asked: Point[] = [];
  const fetch: typeof globalThis.fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const point = { lat: Number(url.searchParams.get("lat")), lng: Number(url.searchParams.get("lon")) };
    asked.push(point);
    const radius = Number(url.searchParams.get("radius") ?? "1") * 1000;
    const limit = Number(url.searchParams.get("limit") ?? "20");
    const found = features
      .map((f) => ({ f, d: metres(point, f) }))
      .filter(({ d }) => d <= radius)
      .sort((a, b) => a.d - b.d)
      .slice(0, limit)
      .map(({ f }) => ({ type: "Feature", geometry: { type: "Point", coordinates: [f.lng, f.lat] }, properties: { osm_type: "N", osm_id: f.id, osm_key: f.key, osm_value: f.value, type: "house", name: f.name } }));
    return Promise.resolve(new Response(JSON.stringify({ type: "FeatureCollection", features: found }), { status: 200, headers: { "content-type": "application/json" } }));
  };
  return { fetch, asked };
}

/** No waiting for a turn: the pace is not what is counted here. */
const noPace = () => Promise.resolve(() => undefined);

/** Asks about `stops` as an import does, 5 to an ask. */
async function nameAll(poi: { nearEach: (points: Point[], options: { names: "local"; waiting?: true }, signal: AbortSignal) => Promise<PoiCandidate[][]> }, stops: Point[]) {
  const answers: PoiCandidate[][] = [];
  for (let i = 0; i < stops.length; i += 5) answers.push(...(await poi.nearEach(stops.slice(i, i + 5), { names: "local", waiting: true }, signal())));
  return answers;
}

/** The stops of runs of 2 or more, which the preload sends; the rest are lone. */
const runStopsOf = (stops: Point[]) => preloadRuns(stops, PRELOAD_RUN_GAP_METERS).filter((run) => run.length >= 2).flat();

/** What an import with the preload asks, over a first trip and then a second over the same stops. */
async function withPreload(label: string, features: readonly Feature[], stops: Point[], overpassUp: boolean, plain: PoiCandidate[][]) {
  const photon = fakePhoton(features);
  const overpassService = fakeOverpass(shapesOf(features), overpassUp ? 200 : 503);
  const e = env();
  const m = mapMemory(e.now);
  const trip = async (id: TripId) => {
    const before = { photon: photon.asked.length, overpass: overpassService.asked.length };
    const from = { circle: 0, exact: 0, fresh: 0 };
    const poi = keptPointsOfInterest(photonPointsOfInterest(photon.fetch, undefined, noPace), m.memory, id, {
      ...e,
      answered: (source: keyof typeof from) => { from[source] += 1; },
      preloader: overpassPreloader(overpassService.fetch),
    });
    // As an import does: the preload, then the asks of 5.
    await poi.preload(stops, { names: "local", waiting: true }, signal(), () => true);
    const answers = await nameAll(poi, stops);
    return { answers, from, photon: photon.asked.length - before.photon, overpass: overpassService.asked.length - before.overpass };
  };
  const first = await trip(tripA);
  const second = await trip(tripB);
  if (overpassUp) {
    // A stop of a run is named from Overpass's circle: what Overpass asked live at it gives, which
    // may hold more than Photon's 20 nearest did. A lone stop is named as with memory alone, or,
    // when a preloaded circle holds it, from that circle.
    const live = await nameAll(overpass(fakeOverpass(shapesOf(features)).fetch), stops);
    const inRuns = among(runStopsOf(stops));
    for (const answers of [first.answers, second.answers]) {
      stops.forEach((p, i) => {
        const expected = inRuns(p) || JSON.stringify(answers[i]) !== JSON.stringify(plain[i]) ? live[i] : plain[i];
        expectAnswer(answers[i] ?? [], expected ?? []);
      });
    }
  } else {
    expect(first.answers, `${label}: with Overpass down, the same names as with memory alone`).toEqual(plain);
    expect(second.answers).toEqual(plain);
  }
  return { first, second };
}

/** Requests without memory and with it, and how each stop was answered, for a first trip and then a second over the same stops. */
async function compare(label: string, features: readonly Feature[], stops: Point[]) {
  const without = fakePhoton(features);
  const plain = await nameAll(photonPointsOfInterest(without.fetch, undefined, noPace), stops);

  const withMemory = fakePhoton(features);
  const e = env();
  const m = mapMemory(e.now);
  /** The wrapper's own count of where each stop's answer came from, over one trip's asks. */
  const counting = () => {
    const from = { circle: 0, exact: 0, fresh: 0 };
    return { from, env: { ...e, answered: (source: keyof typeof from) => { from[source] += 1; } } };
  };
  const first = counting();
  const kept = await nameAll(keptPointsOfInterest(photonPointsOfInterest(withMemory.fetch, undefined, noPace), m.memory, tripA, first.env), stops);
  expect(kept, `${label}: the same names with memory as without`).toEqual(plain);
  const firstRequests = withMemory.asked.length;

  // The same photos imported again into a second trip.
  const second = counting();
  const again = await nameAll(keptPointsOfInterest(photonPointsOfInterest(withMemory.fetch, undefined, noPace), m.memory, tripB, second.env), stops);
  expect(again).toEqual(plain);
  const secondRequests = withMemory.asked.length - firstRequests;

  const row = {
    label,
    stops: stops.length,
    without: without.asked.length,
    with: firstRequests,
    fromCircle: first.from.circle,
    exact: first.from.exact,
    fresh: first.from.fresh,
    secondTrip: { with: secondRequests, fromCircle: second.from.circle, exact: second.from.exact, fresh: second.from.fresh },
  };
  // Every stop is counted once, and a request is a stop answered fresh.
  for (const [counts, requests] of [[row, row.with], [row.secondTrip, row.secondTrip.with]] as const) {
    expect(counts.fromCircle + counts.exact + counts.fresh).toBe(stops.length);
    expect(counts.fresh).toBe(requests);
  }

  // With the preload (the plan's "PR B addition: preload at import", revisions 3 to 5): Photon
  // requests, and the preload's Overpass requests counted apart.
  const up = await withPreload(label, features, stops, true, plain);
  const down = await withPreload(label, features, stops, false, plain);
  for (const trip of [up.first, up.second, down.first, down.second]) {
    expect(trip.from.circle + trip.from.exact + trip.from.fresh).toBe(stops.length);
    expect(trip.from.fresh, "a Photon request is a stop answered fresh").toBe(trip.photon);
  }
  const runStops = runStopsOf(stops).length;
  // Overpass up: only the stops of runs are sent, at most 25 to a query, and Photon is asked at
  // most about the lone stops.
  expect(up.first.overpass).toBe(Math.ceil(runStops / 25));
  expect(up.first.photon).toBeLessThanOrEqual(stops.length - runStops);
  // Overpass down: its one busy answer ends the preload, and Photon is asked as with memory alone.
  expect(down.first.overpass).toBe(runStops > 0 ? 1 : 0);
  expect(down.first.photon).toBe(row.with);
  // A second trip: every stop is kept, so nothing is sent to either.
  for (const trip of [up.second, down.second]) expect([trip.photon, trip.overpass]).toEqual([0, 0]);

  // Printed for the pull request's table.
  const preloadColumns = (upTrip: typeof up.first, downTrip: typeof down.first) =>
    `with preload (Overpass up) ${String(upTrip.photon)} (Overpass ${String(upTrip.overpass)}) | with preload (Overpass down) ${String(downTrip.photon)} (Overpass ${String(downTrip.overpass)})`;
  const print = (name: string, requests: number, counts: { fromCircle: number; exact: number; fresh: number }, preload: string) => {
    console.log(`| ${name} | ${String(row.stops)} stops (${String(runStops)} in runs) | without memory ${String(row.without)} | with memory ${String(requests)} | from a kept circle ${String(counts.fromCircle)} | exact point ${String(counts.exact)} | fresh ${String(counts.fresh)} | ${preload} |`);
  };
  print(label, row.with, row, preloadColumns(up.first, down.first));
  print(`${label}, imported again into a second trip`, row.secondTrip.with, row.secondTrip, preloadColumns(up.second, down.second));
  return row;
}

describe("requests with and without memory, for the pull request's table", () => {
  it("40 stops around the Palace Museum, dense: never more requests, and none for the same photos in a second trip", async () => {
    // About 750 things over the museum's 960 m by 750 m: most 100 m circles hold more than 15.
    const features = dataset(750, 39.9120, 116.3910, 39.9207, 116.4015, 7);
    const random = seeded(11);
    const stops = Array.from({ length: 40 }, (_, i) => offset({ lat: 39.9125, lng: 116.3968 }, i * 22 + random() * 8, (random() - 0.5) * 120));
    const row = await compare("故宫, dense", features, stops);
    expect(row.with).toBeLessThanOrEqual(row.without);
    expect(row.secondTrip.with).toBe(0);
  });

  it("a city day of 15 stops over 3 km: never more requests, and none for the same photos in a second trip", async () => {
    // About 150 things a square kilometre, so a 100 m circle holds about 5; a few stops within 20 m
    // of the one before (across the street, the next shop).
    const start = { lat: 31.2200, lng: 121.4550 };
    const features = dataset(600, 31.2150, 121.4500, 31.2450, 121.4850, 13);
    const stops: Point[] = [];
    for (let i = 0; i < 15; i += 1) {
      const previous = stops.at(-1);
      stops.push(previous && i % 4 === 3 ? offset(previous, 12, 9) : offset(start, i * 200, i * 50));
    }
    const row = await compare("city day, 15 stops over 3 km", features, stops);
    expect(row.with).toBeLessThan(row.without);
    expect(row.fromCircle).toBeGreaterThan(0);
    expect(row.secondTrip.with).toBe(0);
  });
});

// ---- Cities (sharing.md, "Cities"): per 4-decimal cell, 60 days

describe("keptCity", () => {
  const p = { lat: 25.034, lng: 121.5645 };

  // The design's test: two city lookups 5 m apart make one request.
  it("asks once for two points 5 m apart in one cell, for another trip too", async () => {
    const e = env();
    const m = mapMemory(e.now);
    const inner = fakeCityLookup("臺北市");
    expect(await keptCity(inner, m.memory, tripA, e).cityAt(p, local, signal())).toBe("臺北市");
    expect(await keptCity(inner, m.memory, tripB, e).cityAt(offset(p, 3, 4), local, signal())).toBe("臺北市");
    expect(inner.calls).toHaveLength(1);
  });

  it("asks about a point 0.0002° away", async () => {
    const e = env();
    const inner = fakeCityLookup("臺北市");
    const city = keptCity(inner, mapMemory(e.now).memory, tripA, e);
    await city.cityAt(p, local, signal());
    await city.cityAt({ lat: 25.0342, lng: 121.5645 }, local, signal());
    expect(inner.calls).toHaveLength(2);
  });

  // "Found no city" is an answer.
  it("keeps an answer of no city", async () => {
    const e = env();
    const inner = fakeCityLookup(undefined);
    const city = keptCity(inner, mapMemory(e.now).memory, tripA, e);
    expect(await city.cityAt(p, local, signal())).toBeUndefined();
    inner.answer("臺北市");
    expect(await city.cityAt(p, local, signal())).toBeUndefined();
    expect(inner.calls).toHaveLength(1);
  });

  it("uses a city kept 59 days, and asks again after 60", async () => {
    const e = env();
    const m = mapMemory(e.now);
    const inner = fakeCityLookup("臺北市");
    await keptCity(inner, m.memory, tripA, e).cityAt(p, local, signal());
    e.set(t0 + 59 * DAY);
    await keptCity(inner, m.memory, tripA, e).cityAt(p, local, signal());
    expect(inner.calls).toHaveLength(1);
    e.set(t0 + 61 * DAY);
    await keptCity(inner, m.memory, tripA, e).cityAt(p, local, signal());
    expect(inner.calls).toHaveLength(2);
  });

  it("keeps nothing from a failure, offline included", async () => {
    const e = env();
    const inner = fakeCityLookup("臺北市");
    inner.fail(new TypeError("Failed to fetch"));
    const city = keptCity(inner, mapMemory(e.now).memory, tripA, e);
    await expect(city.cityAt(p, local, signal())).rejects.toThrow("Failed to fetch");
    inner.fail(undefined);
    expect(await city.cityAt(p, local, signal())).toBe("臺北市");
    expect(inner.calls).toHaveLength(2);
  });

  it("asks the service when the memory fails", async () => {
    const e = env();
    const m = mapMemory(e.now);
    m.fail(true);
    expect(await keptCity(fakeCityLookup("臺北市"), m.memory, tripA, e).cityAt(p, local, signal())).toBe("臺北市");
  });

  it.each<[string, unknown]>([["a number", 42], ["a list", ["臺北市"]], ["an object", { name: "臺北市" }]])("asks the service when what is kept is %s", async (_, bad) => {
    const e = env();
    const m = mapMemory(e.now);
    const inner = fakeCityLookup("臺北市");
    const city = keptCity(inner, m.memory, tripA, e);
    await city.cityAt(p, local, signal());
    m.replaceAll("city", bad);
    expect(await city.cityAt(p, local, signal())).toBe("臺北市");
    expect(inner.calls).toHaveLength(2);
  });
});
