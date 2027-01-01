import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type LookupKind, type LookupMemory, type PoiCandidate, type TripId } from "../domain";
import { fakeCityLookup, fakePointsOfInterest, firstThenFallback, keptCity, keptPointsOfInterest, photonPointsOfInterest } from "./index";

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
  // Printed for the pull request's table.
  const print = (name: string, requests: number, counts: { fromCircle: number; exact: number; fresh: number }) => {
    console.log(`| ${name} | ${String(row.stops)} stops | without memory ${String(row.without)} | with memory ${String(requests)} | from a kept circle ${String(counts.fromCircle)} | exact point ${String(counts.exact)} | fresh ${String(counts.fresh)} |`);
  };
  print(label, row.with, row);
  print(`${label}, imported again into a second trip`, row.secondTrip.with, row.secondTrip);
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
