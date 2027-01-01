import { readFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseName, type PoiCandidate } from "../domain";
import { fakePointsOfInterest, firstThenFallback, overpass, photonPointsOfInterest, type PointsOfInterest } from "./index";

// Points of interest from Photon first, Overpass only when Photon fails (spec/features/map.md, "Map
// provider": "What is sent", "A service that does not answer", "A busy service", "Asking for many
// places at once", "Points of interest need no key"; spec/features/photo-import.md, "Placing photos").
// The contract every PointsOfInterest keeps is in points-of-interest.test.ts, which runs on these
// too; this file holds what only Photon, or only the fallback, does.
//
// The answers in tests/fixtures/points-of-interest/photon-*.json were WRITTEN BY HAND in the shape
// of Photon's documented GeoJSON answer (github.com/komoot/photon, "/reverse"): a FeatureCollection
// whose features carry a Point [lon, lat] and properties osm_type ("N", "W", "R"), osm_id, osm_key,
// osm_value, name, type, and for an area its `extent` [minLon, maxLat, maxLon, minLat]. They were
// not recorded: the sandbox these tests were written in could not reach photon.komoot.io. Check
// them against the live service on the first real import (spec/open-questions.md, "A third
// points-of-interest service").
//
// Signatures, exported from src/providers/index.ts (the file is src/providers/photon-poi.ts):
//
//   // Photon's /reverse. One GET per point; `timeoutMs` per request (about 8 s by default); at most
//   // `pace.most` requests out at once, and past those no more than one each `pace.gapMs`, shared
//   // by every ask of one instance.
//   function photonPointsOfInterest(fetch?: typeof globalThis.fetch, timeoutMs?: number, pace?: { most: number; gapMs: number }): PointsOfInterest
//   // Asks `first`; when it fails in any way but the caller's own abort, asks `fallback` the same.
//   // With `waiting` (and always for `near`) the whole ask is given up on after `waitingMs` in all.
//   function firstThenFallback(first: PointsOfInterest, fallback: PointsOfInterest, waitingMs?: number): PointsOfInterest

const fixture = (name: string) => readFileSync(new URL(`../../tests/fixtures/points-of-interest/${name}`, import.meta.url), "utf8");

/**
 * Around a point near Arashiyama station, asked for the places' own names (lang=default): the station 18 m north, a café 22 m
 * east (listed twice, the further copy first), a shop 60 m west, a park whose own point is 90 m
 * off and its box's north edge 40 m; and, none of them candidates, a vending machine with no name,
 * a building (place=house), a halt (railway=halt), a sight 127 m off and the ward the point lies in.
 */
const arashiyamaAnswer = fixture("photon-arashiyama.json");
const arashiyamaPoint = { lat: 35.017, lng: 135.678 };
/**
 * Inside 天龍寺's grounds, a way whose box is wider than it is tall
 * ([135.6716, 35.0172, 135.6772, 35.0148]), with a garden sight 30 m north.
 */
const templeAnswer = fixture("photon-temple-grounds.json");
const templePoint = { lat: 35.0156, lng: 135.6738 };
const templeBox = { minLon: 135.6716, maxLat: 35.0172, maxLon: 135.6772, minLat: 35.0148 };
/** At Kurama, in the places' own names: the station 22 m off, a gate 45 m, the mountain (a relation) around the point. */
const kuramaAnswer = fixture("photon-kurama.json");
/**
 * Constructed in the shape of Photon's answer asked with lang=default (Photon could not be reached,
 * December 2026), its `extra` tags holding the English names the data also has: at the Palace
 * Museum in Beijing, 故宫博物院 18 m off (name:en "Palace Museum") and a bus stop, no candidate;
 * at Kyoto Station, 京都駅 about 20 m off and 京都タワー about 70 m.
 */
const gugongAnswer = fixture("constructed-photon-gugong.json");
const gugongPoint = { lat: 39.9163, lng: 116.3972 };
const kyotoStationAnswer = fixture("constructed-photon-kyoto-station.json");
const kyotoStationPoint = { lat: 34.9855, lng: 135.7585 };
const kuramaPoint = { lat: 35.1176, lng: 135.7709 };
const emptyAnswer = fixture("photon-empty.json");
const quietPoint = { lat: 35.03, lng: 135.65 };

type Point = { lat: number; lng: number };
const signal = () => new AbortController().signal;
const abortError = () => new DOMException("The operation was aborted.", "AbortError");
const json = (body: string) => new Response(body, { status: 200, headers: { "content-type": "application/json" } });
const named = (name: string, message = `${name} (test)`) => Object.assign(new Error(message), { name });
const nameOf = (e: unknown) => (typeof e === "object" && e !== null && "name" in e ? String(e.name) : "rejected");

interface Sent {
  url: URL;
  method: string;
  body: unknown;
  signal: AbortSignal | undefined;
  /** Milliseconds since the fetch was made, on the test's clock. */
  at: number;
}

/** What the fetch answers a request with: a response, or "unreadable" for the browser's "Failed to fetch". */
type Answer = Response | "unreadable";

/**
 * Stands in for the browser's fetch: records every request and when it was sent, answers each
 * `respond(url)` after `delayMs(url)`, honours the signal as fetch does, and counts how many are
 * out at once.
 */
function serving(respond: (url: URL) => Answer, delayMs: (url: URL) => number = () => 5) {
  const sent: Sent[] = [];
  const started = Date.now();
  let out = 0;
  const counts = { mostOut: 0 };
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const s = init?.signal ?? undefined;
    sent.push({ url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body, signal: s, at: Date.now() - started });
    if (s?.aborted) return Promise.reject(abortError());
    out += 1;
    counts.mostOut = Math.max(counts.mostOut, out);
    return new Promise<Response>((resolve, reject) => {
      const done = () => { out -= 1; };
      const timer = setTimeout(() => {
        done();
        const answer = respond(url);
        if (answer === "unreadable") reject(new TypeError("Failed to fetch"));
        else resolve(answer);
      }, delayMs(url));
      s?.addEventListener("abort", () => {
        clearTimeout(timer);
        done();
        reject(abortError());
      }, { once: true });
    });
  };
  return { fetch, sent, counts };
}

/** The point a request asked about. */
const pointOf = (url: URL): Point => ({ lat: Number(url.searchParams.get("lat")), lng: Number(url.searchParams.get("lon")) });
const near = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;
/** Photon's answer at each of the fixture's points, nothing anywhere else. */
const byPoint = (url: URL): Response => {
  const p = pointOf(url);
  if (near(p, arashiyamaPoint)) return json(arashiyamaAnswer);
  if (near(p, templePoint)) return json(templeAnswer);
  if (near(p, kuramaPoint)) return json(kuramaAnswer);
  return json(emptyAnswer);
};

const ask = async (body: string, point: Point) => {
  const { fetch } = serving(() => json(body));
  return photonPointsOfInterest(fetch).near(point, { names: "local" }, signal());
};
const byId = (found: PoiCandidate[]) => new Map(found.map((c) => [c.providerId, c]));
const metersAway = (found: PoiCandidate[], id: string) => byId(found).get(id)?.distanceMeters ?? -99;

/** Never answers and ignores any signal, as a hung connection does. */
const silentFetch: typeof globalThis.fetch = () => new Promise<Response>(() => undefined);

/** The kinds looked for, as Photon's `osm_tag` filters (map.md, "Points of interest need no key"). */
const KINDS = ["amenity", "tourism", "shop", "leisure", "historic", "railway:station", "public_transport:station", "building:train_station"];

// ---- What is sent (spec/features/map.md, "What is sent"): "each new place's point ..., how far to
// look, the kinds of place looked for and the language asked for, ... to Photon (komoot's), one
// point to a request".

describe("photonPointsOfInterest: what is sent", () => {
  it("asks Photon's /reverse once for one place, by GET, with no key and no body", async () => {
    const { fetch, sent } = serving(() => json(arashiyamaAnswer));
    await photonPointsOfInterest(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    expect(sent).toHaveLength(1);
    expect(sent[0]?.method).toBe("GET");
    expect(sent[0]?.url.origin).toBe("https://photon.komoot.io");
    expect(sent[0]?.url.pathname).toBe("/reverse");
    expect(sent[0]?.body ?? undefined).toBeUndefined();
  });

  // The plan's "PR B FINAL design (PM 09:08)": Photon is asked a 100 m circle, so an answer of at
  // most 15 results can be kept and answer later points within 25 m of it; dedupe=0 where Photon
  // honours it.
  it("sends only the point, 100 m as 0.1 km, at most 20 results, the place's own names and the kinds looked for", async () => {
    const { fetch, sent } = serving(() => json(arashiyamaAnswer));
    await photonPointsOfInterest(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    const params = sent[0]?.url.searchParams ?? new URLSearchParams();
    expect([...new Set(params.keys())].filter((k) => k !== "dedupe").sort()).toEqual(["lang", "lat", "limit", "lon", "osm_tag", "radius"]);
    expect(params.getAll("dedupe").every((d) => d === "0")).toBe(true);
    expect(Number(params.get("lat"))).toBeCloseTo(arashiyamaPoint.lat, 5);
    expect(Number(params.get("lon"))).toBeCloseTo(arashiyamaPoint.lng, 5);
    expect(params.getAll("lat")).toHaveLength(1);
    expect(params.getAll("lon")).toHaveLength(1);
    expect(Number(params.get("radius"))).toBe(0.1);
    expect(Number(params.get("limit"))).toBe(20);
    expect(params.getAll("lang")).toEqual(["default"]);
    expect(params.getAll("osm_tag").sort()).toEqual([...KINDS].sort());
  });

  // map.md, "Points of interest need no key": "Both give each thing's own name, as place search
  // does ("By name"): Photon is asked for the place's own names". Always explicit, since Photon
  // otherwise follows the browser's language preference: lang=default, once, for one place or many.
  it("asks for the place's own names as lang=default, for one place and for each of many", async () => {
    const { fetch, sent } = serving(() => json(emptyAnswer));
    const poi = photonPointsOfInterest(fetch);
    await poi.near(arashiyamaPoint, { names: "local" }, signal());
    await poi.nearEach([templePoint, quietPoint], { names: "local" }, signal());
    expect(sent.map((s) => s.url.searchParams.getAll("lang"))).toEqual([["default"], ["default"], ["default"]]);
  });

  it("asks about many places one request per place, each carrying its own point and the same everything else", async () => {
    const { fetch, sent } = serving(byPoint);
    const points = [arashiyamaPoint, quietPoint, templePoint];
    await photonPointsOfInterest(fetch).nearEach(points, { names: "local" }, signal());
    expect(sent).toHaveLength(3);
    const asked = sent.map((s) => pointOf(s.url));
    for (const p of points) expect(asked.filter((a) => near(a, p))).toHaveLength(1);
    const rest = (url: URL) => {
      const params = new URLSearchParams(url.searchParams);
      params.delete("lat");
      params.delete("lon");
      params.sort();
      return params.toString();
    };
    for (const s of sent) expect(rest(s.url)).toBe(rest(sent[0]?.url ?? new URL("https://x")));
    expect(sent.every((s) => s.method === "GET" && s.url.origin === "https://photon.komoot.io")).toBe(true);
  });
});


// ---- A real answer, recorded on a phone at the top of the Eizan ropeway (December 2026), asked
// with a 100 m radius and no kinds, so it holds more than the app's own request would bring back.
// Photon gives each thing one tag: the two stations come only as station buildings, and the
// information boards, maps and guideposts as `information`.

/** Where the user stood: the ropeway's station is about 40 m off, the cable car's about 78 m. */
const eizanAnswer = fixture("photon-eizan-recorded.json");
const eizanPoint = { lat: 35.065, lng: 135.823 };
/** At the cable car's station, about 49 m from the ropeway's. */
const cableStationPoint = { lat: 35.0642184, lng: 135.8224858 };

describe("photonPointsOfInterest: the recorded answer at the Eizan ropeway", () => {
  it("offers the ropeway's station, a station building, and nothing else within 75 m", async () => {
    const found = await ask(eizanAnswer, eizanPoint);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "Ropeway Hiei", tag: "building=train_station", providerId: "osm:W303316302" });
    expect(found[0]?.distanceMeters).toBeGreaterThan(38);
    expect(found[0]?.distanceMeters).toBeLessThan(42);
  });

  it("offers both stations from the cable car's station, and no boards, maps, guideposts or recreation ground", async () => {
    const found = await ask(eizanAnswer, cableStationPoint);
    expect(found.map((c) => c.name).sort()).toEqual(["Ropeway Hiei", "ケーブル比叡駅"].sort());
    expect(found.every((c) => c.tag === "building=train_station")).toBe(true);
    expect(byId(found).get("osm:W303316267")?.distanceMeters).toBe(0);
  });
});

// ---- Reading Photon's answer (map.md, "Points of interest need no key"; photo-import.md, "Placing
// photos").

describe("photonPointsOfInterest: reading the answer", () => {
  it("reads the named points of interest of the kinds looked for, with their kind as OpenStreetMap's tag", async () => {
    const found = await ask(arashiyamaAnswer, arashiyamaPoint);
    expect(found.map((c) => c.providerId).sort()).toEqual(["osm:N1001", "osm:N1002", "osm:N1003", "osm:W2001"]);
    const got = byId(found);
    expect(got.get("osm:N1001")).toMatchObject({ name: "嵐山駅", tag: "railway=station" });
    expect(got.get("osm:N1002")).toMatchObject({ name: "% Arabica 京都嵐山", tag: "amenity=cafe" });
    expect(got.get("osm:N1003")).toMatchObject({ name: "ローソン 嵐山駅前店", tag: "shop=convenience" });
    expect(got.get("osm:W2001")).toMatchObject({ name: "嵐山公園", tag: "leisure=park" });
  });

  // Photon gives names in the language `lang` asks for, here the place's own; the name it gives is the one kept.
  it("takes each name as Photon gives it", async () => {
    const found = await ask(kuramaAnswer, kuramaPoint);
    expect(found.map((c) => c.name).sort()).toEqual(["鞍馬", "鞍馬寺 仁王門", "鞍馬山"].sort());
  });

  // map.md, "By name": names "as on the signs there ... 故宫博物院 in Beijing, 京都駅 and 清水寺 in Kyoto".
  it("names the Palace Museum in Beijing 故宫博物院, as Photon gives it asked for the place's own names", async () => {
    const found = await ask(gugongAnswer, gugongPoint);
    expect(found.map((c) => c.name)).toContain("故宫博物院");
    expect(found.map((c) => c.name).join()).not.toMatch(/Palace Museum|Forbidden City/);
  });

  it("names Kyoto Station 京都駅 and the tower beside it 京都タワー", async () => {
    const found = await ask(kyotoStationAnswer, kyotoStationPoint);
    expect(found.map((c) => c.name).sort()).toEqual(["京都タワー", "京都駅"].sort());
  });

  it("writes identifiers as OpenStreetMap's, osm: then N, W or R and the number", async () => {
    const found = await ask(kuramaAnswer, kuramaPoint);
    expect(found.map((c) => c.providerId).sort()).toEqual(["osm:N7101", "osm:N7102", "osm:R7001"]);
    expect(byId(await ask(arashiyamaAnswer, arashiyamaPoint)).get("osm:W2001")).toBeDefined();
  });

  it("leaves out a thing with no name", async () => {
    expect(byId(await ask(arashiyamaAnswer, arashiyamaPoint)).has("osm:N1004")).toBe(false);
  });

  it.each([
    ["a building (place=house)", "osm:N1005"],
    ["a halt, which is no station (railway=halt)", "osm:N1006"],
    ["the ward the point lies in (boundary=administrative)", "osm:R3001"],
  ])("leaves out a kind not looked for: %s", async (_, id) => {
    expect(byId(await ask(arashiyamaAnswer, arashiyamaPoint)).has(id)).toBe(false);
  });

  // "A candidate's distance is from the place's point to the nearest edge of the point of interest
  // ..., as nearly as the service can tell": Photon knows a thing by one point and an area's box.
  it("measures a thing known by one point to that point", async () => {
    const found = await ask(arashiyamaAnswer, arashiyamaPoint);
    expect(Math.abs(metersAway(found, "osm:N1001") - 18)).toBeLessThan(1);
    expect(Math.abs(metersAway(found, "osm:N1002") - 22)).toBeLessThan(1);
    expect(Math.abs(metersAway(found, "osm:N1003") - 60)).toBeLessThan(1);
    const kurama = await ask(kuramaAnswer, kuramaPoint);
    expect(Math.abs(metersAway(kurama, "osm:N7101") - 22.2)).toBeLessThan(1);
    expect(Math.abs(metersAway(kurama, "osm:N7102") - 45.5)).toBeLessThan(1);
  });

  it("measures an area to the nearer of its point and its box: the park's box edge at 40 m, not its point at 90 m", async () => {
    expect(Math.abs(metersAway(await ask(arashiyamaAnswer, arashiyamaPoint), "osm:W2001") - 40)).toBeLessThan(1);
  });

  it("puts an area at 0 m when the point lies inside its box, a way or a relation", async () => {
    const temple = await ask(templeAnswer, templePoint);
    expect(byId(temple).get("osm:W4001")).toEqual({ name: "天龍寺", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W4001" });
    expect(Math.abs(metersAway(temple, "osm:N5101") - 30)).toBeLessThan(1);
    expect(metersAway(await ask(kuramaAnswer, kuramaPoint), "osm:R7001")).toBe(0);
  });

  // The extent is [minLon, maxLat, maxLon, minLat]; the box is wider than tall, so reading its
  // corners in another order puts at least one of these points at the wrong distance.
  const metersPerDegree = 111_195;
  const lngDegrees = (meters: number, lat: number) => meters / (metersPerDegree * Math.cos((lat * Math.PI) / 180));
  const midLat = (templeBox.minLat + templeBox.maxLat) / 2;
  const midLng = (templeBox.minLon + templeBox.maxLon) / 2;
  it.each([
    ["north", { lat: templeBox.maxLat + 10 / metersPerDegree, lng: midLng }],
    ["south", { lat: templeBox.minLat - 10 / metersPerDegree, lng: midLng }],
    ["east", { lat: midLat, lng: templeBox.maxLon + lngDegrees(10, midLat) }],
    ["west", { lat: midLat, lng: templeBox.minLon - lngDegrees(10, midLat) }],
  ])("measures a point 10 m %s of the temple's box to that edge", async (_, point) => {
    expect(Math.abs(metersAway(await ask(templeAnswer, point), "osm:W4001") - 10)).toBeLessThan(1);
  });

  it.each([
    ["near its north-west corner", { lat: templeBox.maxLat - 2 / metersPerDegree, lng: templeBox.minLon + lngDegrees(2, templeBox.maxLat) }],
    ["near its south-east corner", { lat: templeBox.minLat + 2 / metersPerDegree, lng: templeBox.maxLon - lngDegrees(2, templeBox.minLat) }],
  ])("puts the temple at 0 m from a point inside its box %s", async (_, point) => {
    expect(metersAway(await ask(templeAnswer, point), "osm:W4001")).toBe(0);
  });

  // "Candidates are looked for within 75 m."
  it("leaves out what is further than 75 m", async () => {
    expect(byId(await ask(arashiyamaAnswer, arashiyamaPoint)).has("osm:N1007")).toBe(false);
  });

  it("gives a thing Photon lists twice once, at the nearer distance, though the further comes first", async () => {
    const found = await ask(arashiyamaAnswer, arashiyamaPoint);
    const cafes = found.filter((c) => c.providerId === "osm:N1002");
    expect(cafes).toHaveLength(1);
    expect(Math.abs((cafes[0]?.distanceMeters ?? -99) - 22)).toBeLessThan(1);
  });

  // "With no candidates, the place stays unnamed": nothing near is an answer, not a failure.
  it("answers no candidates, not an error, when Photon finds nothing", async () => {
    await expect(ask(emptyAnswer, quietPoint)).resolves.toEqual([]);
  });

  // The answer comes from outside the app: its shape is checked, never trusted.
  it("skips a feature not in Photon's shape and reads the rest", async () => {
    const answer = JSON.parse(templeAnswer) as { type: string; features: unknown[] };
    answer.features.unshift(
      { type: "Feature", properties: { osm_type: "N", osm_id: 9001, osm_key: "amenity", osm_value: "cafe", name: "No geometry" } },
      { type: "Feature", geometry: { type: "Point", coordinates: ["135.6738", "35.0157"] }, properties: { osm_type: "N", osm_id: 9002, osm_key: "amenity", osm_value: "cafe", name: "Text coordinates" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [135.6738, 35.0157] }, properties: { osm_type: "N", osm_key: "amenity", osm_value: "cafe", name: "No id" } },
      "not a feature",
    );
    const found = await ask(JSON.stringify(answer), templePoint);
    expect(found.map((c) => c.providerId).sort()).toEqual(["osm:N5101", "osm:W4001"]);
  });
});

// An answer worked out on the device from a kept circle must be the live one (map.md, "Lookups kept
// on the device"), so the order cannot depend on how the service listed things at one spot.
describe("photonPointsOfInterest: things at one spot", () => {
  it("answers in the same order whichever way Photon lists them", async () => {
    const feature = (id: number) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [arashiyamaPoint.lng, arashiyamaPoint.lat] },
      properties: { osm_type: "N", osm_id: id, osm_key: "amenity", osm_value: "cafe", name: `Place ${String(id)}` },
    });
    const listed = (ids: number[]) => ask(JSON.stringify({ type: "FeatureCollection", features: ids.map(feature) }), arashiyamaPoint);
    expect(await listed([2, 1])).toEqual(await listed([1, 2]));
  });
});

// ---- Properties of the reading, over any answer Photon could give.

const KIND_KEYS = ["amenity", "tourism", "shop", "leisure", "historic"];
const isLookedFor = (key: string, value: string) => KIND_KEYS.includes(key) || ((key === "railway" || key === "public_transport") && value === "station");
const metersPerDegreeLat = 111_195;

/** A feature at `north`/`east` metres from the point, maybe named, maybe with a box around the point. */
const someFeature = fc.record({
  type: fc.constantFrom("N", "W", "R"),
  id: fc.integer({ min: 1, max: 40 }),
  key: fc.constantFrom("amenity", "tourism", "shop", "leisure", "historic", "railway", "public_transport", "place", "highway", "boundary", "building"),
  value: fc.constantFrom("station", "halt", "cafe", "park", "house", "bus_stop", "attraction", "platform", "administrative"),
  name: fc.option(fc.constantFrom("嵐山", "Kurama", "外滩", "Café"), { nil: undefined }),
  north: fc.integer({ min: -200, max: 200 }),
  east: fc.integer({ min: -200, max: 200 }),
  boxAround: fc.boolean(),
});
type SomeFeature = typeof someFeature extends fc.Arbitrary<infer T> ? T : never;

const origin = { lat: 31.2397, lng: 121.4908 }; // the Bund
const lngPerMeter = 1 / (metersPerDegreeLat * Math.cos((origin.lat * Math.PI) / 180));
const asPhoton = (features: SomeFeature[]) =>
  JSON.stringify({
    type: "FeatureCollection",
    features: features.map((f) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [origin.lng + f.east * lngPerMeter, origin.lat + f.north / metersPerDegreeLat] },
      properties: {
        osm_type: f.type,
        osm_id: f.id,
        osm_key: f.key,
        osm_value: f.value,
        type: "house",
        ...(f.name === undefined ? {} : { name: f.name }),
        ...(f.boxAround ? { extent: [origin.lng - 0.001, origin.lat + 0.001, origin.lng + 0.002, origin.lat - 0.0005] } : {}),
      },
    })),
  });

describe("photonPointsOfInterest: properties of reading any answer", () => {
  it("keeps only named things of the kinds looked for, within 75 m, once each, an area around the point at 0 m", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(someFeature, { maxLength: 12 }), async (features) => {
        const found = await ask(asPhoton(features), origin);
        const ids = found.map((c) => c.providerId);
        expect(new Set(ids).size).toBe(ids.length);
        for (const c of found) {
          expect(c.distanceMeters).toBeGreaterThanOrEqual(0);
          expect(c.distanceMeters).toBeLessThanOrEqual(75);
          const from = features.filter((f) => `osm:${f.type}${String(f.id)}` === c.providerId && f.name === c.name && `${f.key}=${f.value}` === c.tag);
          expect(from.length, `${c.providerId} comes from the answer`).toBeGreaterThan(0);
          expect(isLookedFor(...(c.tag.split("=") as [string, string]))).toBe(true);
        }
        // Everything named, looked for and plainly near is found; anything inside its box at 0 m.
        for (const f of features) {
          if (f.name === undefined || !isLookedFor(f.key, f.value)) continue;
          const id = `osm:${f.type}${String(f.id)}`;
          if (f.boxAround) expect(byId(found).get(id)?.distanceMeters, id).toBe(0);
          else if (Math.hypot(f.north, f.east) <= 70) expect(ids, id).toContain(id);
        }
        // Nothing with no name, not looked for, or plainly too far.
        for (const c of found) {
          const sources = features.filter((f) => `osm:${f.type}${String(f.id)}` === c.providerId);
          expect(sources.some((f) => f.name !== undefined && isLookedFor(f.key, f.value) && (f.boxAround || Math.hypot(f.north, f.east) < 80))).toBe(true);
        }
      }),
      { numRuns: 60 },
    );
  });
});

// ---- When Photon fails (map.md, "A busy service"): "Photon is not asked again within one ask: when
// it fails, is busy (429, 502, 503, 504, or an answer the browser cannot read) or does not answer,
// the ask goes to Overpass". "What the service wrote back is never shown, nor kept in the error."

describe("photonPointsOfInterest: when Photon fails", () => {
  const busyPage = () => "Too many requests from your address (test)";

  it.each([429, 502, 503, 504])("fails as busy on a %i, asking once and keeping none of what Photon wrote back", async (status) => {
    const { fetch, sent } = serving(() => new Response(busyPage(), { status }));
    const asking = photonPointsOfInterest(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    await expect(asking).rejects.toMatchObject({ name: "BusyError" });
    await expect(asking).rejects.not.toThrow(/Too many|\(test\)/);
    expect(sent).toHaveLength(1);
  });

  it("fails as busy when the browser cannot read the answer at all, asking once", async () => {
    const { fetch, sent } = serving(() => "unreadable");
    await expect(photonPointsOfInterest(fetch).near(arashiyamaPoint, { names: "local" }, signal())).rejects.toMatchObject({ name: "BusyError" });
    expect(sent).toHaveLength(1);
  });

  it.each([500, 400, 404])("fails on a %i with at most the status code, not as busy, asking once", async (status) => {
    const { fetch, sent } = serving(() => new Response("<html>java.lang.IllegalArgumentException: bad radius (test)</html>", { status }));
    const asking = photonPointsOfInterest(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    await expect(asking).rejects.toThrow(new RegExp(String(status)));
    await expect(asking).rejects.not.toThrow(/IllegalArgument|bad radius|\(test\)|<html>/);
    await expect(asking).rejects.not.toMatchObject({ name: "BusyError" });
    expect(sent).toHaveLength(1);
  });

  it.each([
    ["an answer with no features", JSON.stringify({ message: "unexpected" })],
    ["features that are not a list", JSON.stringify({ type: "FeatureCollection", features: "none" })],
    ["an answer that is not JSON", "<html>maintenance (test)</html>"],
  ])("fails, not with nothing found, on %s", async (_, body) => {
    const { fetch } = serving(() => json(body));
    const asking = photonPointsOfInterest(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    await expect(asking).rejects.toBeInstanceOf(Error);
    await expect(asking).rejects.not.toMatchObject({ name: "BusyError" });
  });

  // "A service that does not answer is given up on after about 8 seconds, and that counts as a failure."
  it("gives up on a request that does not answer, with an error that is not an abort", async () => {
    const asking = photonPointsOfInterest(silentFetch, 30).near(arashiyamaPoint, { names: "local" }, signal());
    await expect(asking).rejects.toMatchObject({ name: "TimeoutError" });
    await expect(asking).rejects.toThrow(/did not answer/);
  });

  it("rejects as aborted when the caller aborts, not as given up on", async () => {
    const controller = new AbortController();
    const asking = photonPointsOfInterest(silentFetch, 60_000).nearEach([arashiyamaPoint, templePoint], { names: "local" }, controller.signal);
    controller.abort();
    await expect(asking).rejects.toMatchObject({ name: "AbortError" });
  });
});

// ---- Asking about many places (map.md, "Asking for many places at once"): "Photon takes one point to
// a request, so the ask sends one request per place, no more than 3 out at once, and, past the first
// 3, no more than about one a second across all the app's lookups of points of interest ... One
// that fails fails the ask, the rest are not sent".

describe("photonPointsOfInterest: asking about many places", () => {
  const threePoints = [arashiyamaPoint, quietPoint, templePoint];

  it("answers one list per place, in the order asked, though later places answer first", async () => {
    const { fetch } = serving(byPoint, (url) => (near(pointOf(url), arashiyamaPoint) ? 60 : 5));
    const [first, middle, last] = await photonPointsOfInterest(fetch).nearEach(threePoints, { names: "local" }, signal());
    expect(first?.map((c) => c.providerId).sort()).toEqual(["osm:N1001", "osm:N1002", "osm:N1003", "osm:W2001"]);
    expect(middle).toEqual([]);
    expect(last?.map((c) => c.providerId).sort()).toEqual(["osm:N5101", "osm:W4001"]);
  });

  it("answers for each place what asking about it alone answers, for any places in any order", async () => {
    const places = [arashiyamaPoint, quietPoint, templePoint, kuramaPoint];
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom(...places), { minLength: 1, maxLength: 5 }), async (points) => {
        const { fetch } = serving(byPoint, () => 1);
        const poi = photonPointsOfInterest(fetch, undefined, { most: 3, gapMs: 1 });
        const each = await poi.nearEach(points, { names: "local" }, signal());
        const alone = await Promise.all(points.map((p) => poi.near(p, { names: "local" }, signal())));
        expect(each).toEqual(alone);
      }),
      { numRuns: 25 },
    );
  });

  it("finds nothing for no places, sending nothing", async () => {
    const { fetch, sent } = serving(byPoint);
    await expect(photonPointsOfInterest(fetch).nearEach([], { names: "local" }, signal())).resolves.toEqual([]);
    expect(sent).toHaveLength(0);
  });

  describe("pacing, on the test's clock", () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    const fivePoints = [0, 1, 2, 3, 4].map((k) => ({ lat: arashiyamaPoint.lat + k * 0.01, lng: arashiyamaPoint.lng }));

    const track = <T>(p: Promise<T>) => {
      const s: { state: string; value?: T; error?: unknown } = { state: "waiting" };
      p.then((value) => { s.state = "answered"; s.value = value; }, (error: unknown) => { s.state = nameOf(error); s.error = error; });
      return s;
    };

    it("sends the first 3 at once and the 4th and 5th about a second apart, answering all well within 8 s", async () => {
      const { fetch, sent } = serving(() => json(emptyAnswer), () => 50);
      const got = track(photonPointsOfInterest(fetch).nearEach(fivePoints, { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(8_000);
      expect(got.state).toBe("answered");
      expect(got.value).toHaveLength(5);
      const at = sent.map((s) => s.at);
      expect(at).toHaveLength(5);
      for (const t of at.slice(0, 3)) expect(t).toBeLessThan(10);
      expect(at[3]).toBeGreaterThanOrEqual(1_000);
      expect(at[3]).toBeLessThan(1_100);
      expect((at[4] ?? 0) - (at[3] ?? 0)).toBeGreaterThanOrEqual(1_000);
      expect(at[4]).toBeLessThan(2_200);
    });

    it("never has more than 3 requests out at once, even once the second has passed", async () => {
      const { fetch, sent, counts } = serving(() => json(emptyAnswer), () => 3_000);
      const got = track(photonPointsOfInterest(fetch, 60_000).nearEach(fivePoints, { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(2_500);
      expect(sent).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(got.state).toBe("answered");
      expect(counts.mostOut).toBe(3);
      expect(sent[3]?.at).toBeGreaterThanOrEqual(3_000);
    });

    // "across all the app's lookups of points of interest"
    it("paces every ask of the same lookup together: a second ask straight after the first waits its turn", async () => {
      const { fetch, sent } = serving(() => json(emptyAnswer), () => 50);
      const poi = photonPointsOfInterest(fetch);
      const first = track(poi.nearEach(fivePoints.slice(0, 3), { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(100);
      expect(first.state).toBe("answered");
      const second = track(poi.nearEach(fivePoints.slice(3), { names: "local" }, signal()));
      const third = track(poi.near(templePoint, { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(second.state).toBe("answered");
      expect(third.state).toBe("answered");
      const later = sent.slice(3).map((s) => s.at).sort((a, b) => a - b);
      expect(later).toHaveLength(3);
      expect(later[0]).toBeGreaterThanOrEqual(1_000);
      expect((later[1] ?? 0) - (later[0] ?? 0)).toBeGreaterThanOrEqual(1_000);
      expect((later[2] ?? 0) - (later[1] ?? 0)).toBeGreaterThanOrEqual(1_000);
    });

    it("sends 3 at once again after a quiet spell", async () => {
      const { fetch, sent } = serving(() => json(emptyAnswer), () => 50);
      const poi = photonPointsOfInterest(fetch);
      track(poi.nearEach(fivePoints.slice(0, 3), { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(10_000);
      const second = track(poi.nearEach(fivePoints.slice(2), { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(100);
      expect(second.state).toBe("answered");
      const at = sent.slice(3).map((s) => s.at);
      expect(at).toHaveLength(3);
      for (const t of at) expect(t).toBeLessThan(10_010);
    });

    it("fails the whole ask with the first failure, aborts those still out and sends none of the rest", async () => {
      const failing = fivePoints[0] ?? arashiyamaPoint;
      const { fetch, sent } = serving(
        (url) => (near(pointOf(url), failing) ? new Response("Internal error (test)", { status: 500 }) : json(emptyAnswer)),
        (url) => (near(pointOf(url), failing) ? 50 : 3_000),
      );
      const got = track(photonPointsOfInterest(fetch, 60_000).nearEach(fivePoints, { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(100);
      expect(got.state).not.toBe("waiting");
      expect(got.state).not.toBe("AbortError");
      expect(String(got.error)).toMatch(/500/);
      expect(sent).toHaveLength(3);
      expect(sent.slice(1).every((s) => s.signal?.aborted === true)).toBe(true);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(sent).toHaveLength(3);
    });

    it("fails as busy with the first failure when that is busyness, not with the others' aborts", async () => {
      const failing = fivePoints[1] ?? arashiyamaPoint;
      const { fetch } = serving(
        (url) => (near(pointOf(url), failing) ? new Response(null, { status: 503 }) : json(emptyAnswer)),
        (url) => (near(pointOf(url), failing) ? 50 : 3_000),
      );
      const got = track(photonPointsOfInterest(fetch, 60_000).nearEach(fivePoints, { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(100);
      expect(got.state).toBe("BusyError");
    });

    it("sends none of an aborted ask's waiting requests, and they do not hold back the next ask", async () => {
      const { fetch, sent } = serving(() => json(emptyAnswer), () => 3_000);
      const poi = photonPointsOfInterest(fetch, 60_000);
      const controller = new AbortController();
      const aborted = track(poi.nearEach(fivePoints, { names: "local" }, controller.signal));
      await vi.advanceTimersByTimeAsync(100);
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(aborted.state).toBe("AbortError");
      expect(sent.every((s) => s.signal?.aborted === true)).toBe(true);
      const next = track(poi.near(templePoint, { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(next.state).toBe("answered");
      expect(sent).toHaveLength(4);
      expect(near(pointOf(sent[3]?.url ?? new URL("https://x")), templePoint)).toBe(true);
      // Sent as soon as the pace allows, at the second after the first three.
      expect(sent[3]?.at).toBeGreaterThanOrEqual(1_000);
      expect(sent[3]?.at).toBeLessThan(1_100);
    });

    // map.md, "A service that does not answer": "each of its requests to Photon waits about 8 seconds",
    // also when looking up names on the to-do list, where no one is waiting.
    it("gives up on its requests after about 8 seconds, even when no one is waiting", async () => {
      const got = track(photonPointsOfInterest(silentFetch).nearEach([arashiyamaPoint, templePoint], { names: "local" }, signal()));
      await vi.advanceTimersByTimeAsync(7_900);
      expect(got.state).toBe("waiting");
      await vi.advanceTimersByTimeAsync(200);
      expect(got.state).toBe("TimeoutError");
    });
  });
});

// ---- Photon first, Overpass when it fails (map.md, "Points of interest need no key", "A busy
// service", "A service that does not answer").

const station: PoiCandidate = { name: "嵐山駅", tag: "railway=station", distanceMeters: 18, providerId: "osm:N1001" };
const cafe: PoiCandidate = { name: "% Arabica 京都嵐山", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N1002" };
const tenryuji: PoiCandidate = { name: "天龍寺", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W4001" };

const answering = (found: PoiCandidate[], afterMs = 0, timeoutMs?: number, manyTimeoutMs?: number) => {
  const fake = fakePointsOfInterest(timeoutMs, manyTimeoutMs);
  fake.answer(found, afterMs);
  return fake;
};
const failingWith = (error: Error, afterMs = 0) => {
  const fake = fakePointsOfInterest();
  fake.answer([], afterMs);
  fake.fail(error);
  return fake;
};

type Which = "near" | "nearEach";
const askOf = (poi: PointsOfInterest, which: Which, s: AbortSignal = signal(), options: { names: "local"; waiting?: true } = { names: "local" }) =>
  which === "near" ? poi.near(arashiyamaPoint, options, s) : poi.nearEach([arashiyamaPoint, templePoint], options, s);
const asked = (which: Which) => (which === "near" ? [arashiyamaPoint] : [arashiyamaPoint, templePoint]);
const answerOf = (which: Which, found: PoiCandidate[]) => (which === "near" ? found : [found, found]);

describe.each(["near", "nearEach"] as const)("firstThenFallback.%s", (which) => {
  it("answers what the first finds, never asking the fallback", async () => {
    const first = answering([station]);
    const fallback = answering([cafe]);
    await expect(askOf(firstThenFallback(first, fallback), which)).resolves.toEqual(answerOf(which, [station]));
    expect(fallback.calls).toHaveLength(0);
  });

  // "Photon finding nothing is an answer, so Overpass is not asked then."
  it("answers nothing when the first finds nothing, never asking the fallback", async () => {
    const fallback = answering([cafe]);
    await expect(askOf(firstThenFallback(answering([]), fallback), which)).resolves.toEqual(answerOf(which, []));
    expect(fallback.calls).toHaveLength(0);
  });

  it.each([
    ["is busy", () => failingWith(named("BusyError"))],
    ["fails", () => failingWith(new Error("Photon answered 500"))],
    ["does not answer", () => answering([station], 60_000, 20, 20)],
    ["answers something that is not Photon's", () => photonPointsOfInterest(serving(() => json(JSON.stringify({ message: "unexpected" }))).fetch)],
  ])("asks the fallback, with the same places and options, when the first %s, and answers what it finds", async (_, makeFirst) => {
    const fallback = answering([cafe]);
    const options = { names: "local" } as const;
    await expect(askOf(firstThenFallback(makeFirst(), fallback), which, signal(), options)).resolves.toEqual(answerOf(which, [cafe]));
    expect(fallback.calls).toEqual([{ points: asked(which), options }]);
  });

  // "the ask is busy, didn't answer or failed as Overpass's last answer was"
  it.each([
    ["fails as busy when the fallback is busy, though the first failed otherwise", new Error("Photon answered 500"), named("BusyError")],
    ["fails plainly when the fallback fails plainly, though the first was busy", named("BusyError"), new Error("Overpass answered 400")],
    ["fails as not answering when the fallback does not answer", named("BusyError"), named("TimeoutError", "Overpass did not answer within 30 s")],
  ])("%s", async (_, firstError, fallbackError) => {
    await expect(askOf(firstThenFallback(failingWith(firstError), failingWith(fallbackError)), which)).rejects.toBe(fallbackError);
  });

  it("rejects as aborted and asks no fallback when the caller aborts while the first is out", async () => {
    const first = answering([station], 1_000);
    const fallback = answering([cafe]);
    const controller = new AbortController();
    const asking = askOf(firstThenFallback(first, fallback), which, controller.signal);
    controller.abort();
    await expect(asking).rejects.toMatchObject({ name: "AbortError" });
    await new Promise((r) => setTimeout(r, 20));
    expect(fallback.calls).toHaveLength(0);
  });

  it("rejects as aborted when asked with a signal already aborted, asking neither", async () => {
    const first = answering([station]);
    const fallback = answering([cafe]);
    const controller = new AbortController();
    controller.abort();
    await expect(askOf(firstThenFallback(first, fallback), which, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fallback.calls).toHaveLength(0);
  });

  it("rejects as aborted when the caller aborts while the fallback is out", async () => {
    const fallback = answering([cafe], 1_000);
    const controller = new AbortController();
    const asking = askOf(firstThenFallback(failingWith(named("BusyError")), fallback), which, controller.signal);
    await expect.poll(() => fallback.calls.length).toBe(1);
    controller.abort();
    await expect(asking).rejects.toMatchObject({ name: "AbortError" });
  });

  // Only the caller's own abort stops the fallback: an abort the caller did not make is a failure.
  it("falls back when the first rejects with an abort the caller did not make", async () => {
    const fallback = answering([cafe]);
    await expect(askOf(firstThenFallback(failingWith(abortError()), fallback), which)).resolves.toEqual(answerOf(which, [cafe]));
    expect(fallback.calls).toHaveLength(1);
  });

  // "A lookup the user or the to-do list makes again starts at Photon again."
  it("starts every new ask at the first again, after a fallback", async () => {
    const first = failingWith(named("BusyError"));
    const fallback = answering([cafe]);
    const poi = firstThenFallback(first, fallback);
    await expect(askOf(poi, which)).resolves.toEqual(answerOf(which, [cafe]));
    first.fail(undefined);
    first.answer([station]);
    await expect(askOf(poi, which)).resolves.toEqual(answerOf(which, [station]));
    expect(first.calls).toHaveLength(2);
    expect(fallback.calls).toHaveLength(1);
  });
});

describe("firstThenFallback over Photon", () => {
  // map.md, "Asking for many places at once": "One that fails fails the ask, the rest are not sent,
  // and the ask then goes to Overpass whole."
  it("asks the fallback about every place when one of Photon's requests fails and the others are aborted", async () => {
    const { fetch } = serving((url) => (near(pointOf(url), templePoint) ? new Response(null, { status: 502 }) : byPoint(url)), (url) => (near(pointOf(url), templePoint) ? 5 : 200));
    const fallback = fakePointsOfInterest();
    fallback.answer((p) => (near(p, templePoint) ? [tenryuji] : [station]));
    const points = [arashiyamaPoint, quietPoint, templePoint];
    const found = await firstThenFallback(photonPointsOfInterest(fetch), fallback).nearEach(points, { names: "local" }, signal());
    expect(found).toEqual([[station], [station], [tenryuji]]);
    expect(fallback.calls).toEqual([{ points, options: { names: "local" } }]);
  });

  it("answers Photon's findings when it answers, asking no fallback", async () => {
    const { fetch } = serving(byPoint);
    const fallback = answering([cafe]);
    const [first] = await firstThenFallback(photonPointsOfInterest(fetch), fallback).nearEach([arashiyamaPoint], { names: "local" }, signal());
    expect(first?.map((c) => c.providerId).sort()).toEqual(["osm:N1001", "osm:N1002", "osm:N1003", "osm:W2001"]);
    expect(fallback.calls).toHaveLength(0);
  });
});

describe("firstThenFallback: what the ask ends with, for any outcome of each", () => {
  const outcome = fc.oneof(
    fc.constant({ kind: "answers" as const }),
    fc.constantFrom("BusyError", "TimeoutError", "Error", "AbortError").map((name) => ({ kind: "fails" as const, name })),
  );
  it("answers the first's answer if it answered, and otherwise exactly what the fallback ends with", async () => {
    await fc.assert(
      fc.asyncProperty(outcome, outcome, fc.constantFrom<Which>("near", "nearEach"), async (a, b, which) => {
        const firstError = a.kind === "fails" ? named(a.name) : undefined;
        const fallbackError = b.kind === "fails" ? named(b.name) : undefined;
        const first = firstError ? failingWith(firstError) : answering([station]);
        const fallback = fallbackError ? failingWith(fallbackError) : answering([cafe]);
        const got = await askOf(firstThenFallback(first, fallback), which).then((value) => ({ value }), (error: unknown) => ({ error }));
        if (!firstError) expect(got).toEqual({ value: answerOf(which, [station]) });
        else if (!fallbackError) expect(got).toEqual({ value: answerOf(which, [cafe]) });
        else expect(got).toEqual({ error: fallbackError });
        expect(fallback.calls).toHaveLength(firstError ? 1 : 0);
      }),
      { numRuns: 40 },
    );
  });
});

// ---- How long the fallback waits (map.md, "A service that does not answer"): "An import's own
// lookup, which its summary waits for, keeps the 8 seconds in all, Photon and any fallback to
// Overpass together ...: there, a Photon that does not answer uses the whole 8 seconds and Overpass
// is not asked, and only a Photon that fails or is busy sooner leaves Overpass the rest". Looking up
// names on the to-do list "waits about 30 seconds for Overpass ...; each of its requests to Photon
// waits about 8 seconds".

describe("firstThenFallback: how long it waits, on the test's clock", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const track = <T>(p: Promise<T>) => {
    const s: { state: string; value?: T; error?: unknown } = { state: "waiting" };
    p.then((value) => { s.state = "answered"; s.value = value; }, (error: unknown) => { s.state = nameOf(error); s.error = error; });
    return s;
  };
  const waiting = { names: "local", waiting: true } as const;
  /** Photon answering `status` after `ms`. */
  const photonFailingAfter = (ms: number, status = 503) => photonPointsOfInterest(serving(() => new Response(null, { status }), () => ms).fetch);

  it("with someone waiting, gives up after 8 s in all when Photon does not answer, never asking the fallback", async () => {
    const fallback = answering([cafe]);
    const got = track(firstThenFallback(photonPointsOfInterest(silentFetch), fallback).nearEach([arashiyamaPoint, templePoint], waiting, signal()));
    await vi.advanceTimersByTimeAsync(7_900);
    expect(got.state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(200);
    expect(got.state).toBe("TimeoutError");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fallback.calls).toHaveLength(0);
  });

  it("with someone waiting, gives up after 8 s in all though the first's own wait is longer", async () => {
    const fallback = answering([cafe]);
    const got = track(firstThenFallback(answering([station], 60_000, 60_000, 60_000), fallback).nearEach([arashiyamaPoint], waiting, signal()));
    await vi.advanceTimersByTimeAsync(7_900);
    expect(got.state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(200);
    expect(got.state).toBe("TimeoutError");
    expect(fallback.calls).toHaveLength(0);
  });

  it("with someone waiting, leaves the fallback the rest of the 8 s after Photon is busy early, and answers what it finds", async () => {
    const fallback = answering([cafe], 3_000);
    const got = track(firstThenFallback(photonFailingAfter(2_000), fallback).nearEach([arashiyamaPoint, templePoint], waiting, signal()));
    await vi.advanceTimersByTimeAsync(5_200);
    expect(got.state).toBe("answered");
    expect(got.value).toEqual([[cafe], [cafe]]);
  });

  it("with someone waiting, gives up on Overpass when the 8 s in all run out, aborting its request", async () => {
    const overpassSide = serving(() => json("{}"), () => 60_000);
    const got = track(firstThenFallback(photonFailingAfter(2_000), overpass(overpassSide.fetch)).nearEach([arashiyamaPoint, templePoint], waiting, signal()));
    await vi.advanceTimersByTimeAsync(7_900);
    expect(got.state).toBe("waiting");
    expect(overpassSide.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(got.state).toBe("TimeoutError");
    expect(overpassSide.sent[0]?.signal?.aborted).toBe(true);
  });

  it("with someone waiting, never sends the retry Overpass was waiting to make once the 8 s run out", async () => {
    const overpassSide = serving(() => new Response(null, { status: 503 }), () => 10);
    const fallback = overpass(overpassSide.fetch, undefined, { backoffMs: [60_000], mostWaitMs: 120_000 });
    const got = track(firstThenFallback(photonFailingAfter(2_000), fallback).nearEach([arashiyamaPoint], waiting, signal()));
    await vi.advanceTimersByTimeAsync(8_100);
    expect(got.state).toBe("TimeoutError");
    expect(overpassSide.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(overpassSide.sent).toHaveLength(1);
  });

  it("gives up on one place after 8 s in all, Photon and the fallback together", async () => {
    const fallback = answering([cafe], 5_000);
    const got = track(firstThenFallback(photonFailingAfter(5_000), fallback).near(arashiyamaPoint, { names: "local" }, signal()));
    await vi.advanceTimersByTimeAsync(7_900);
    expect(got.state).toBe("waiting");
    expect(fallback.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(got.state).toBe("TimeoutError");
  });

  it("with no one waiting, gives Photon its 8 s and Overpass its own 30 s after", async () => {
    const got = track(firstThenFallback(photonPointsOfInterest(silentFetch), overpass(silentFetch)).nearEach([arashiyamaPoint, quietPoint, templePoint], { names: "local" }, signal()));
    await vi.advanceTimersByTimeAsync(8_100);
    expect(got.state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(37_900 - 8_100);
    expect(got.state).toBe("waiting");
    await vi.advanceTimersByTimeAsync(200);
    expect(got.state).toBe("TimeoutError");
  });

  // photo-import.md, "Placing photos": an import's new places, up to 5 to an ask, while its summary waits.
  it("looks up an import's 5 places with 3 sent at once and the 4th and 5th a second apart, all within the 8 s", async () => {
    const { fetch, sent } = serving(() => json(arashiyamaAnswer), () => 100);
    const fallback = answering([cafe]);
    const points = [0, 1, 2, 3, 4].map((k) => ({ lat: arashiyamaPoint.lat, lng: arashiyamaPoint.lng + k * 1e-6 }));
    const got = track(firstThenFallback(photonPointsOfInterest(fetch), fallback).nearEach(points, waiting, signal()));
    await vi.advanceTimersByTimeAsync(8_000);
    expect(got.state).toBe("answered");
    expect(got.value).toHaveLength(5);
    const at = sent.map((s) => s.at);
    expect(at.slice(0, 3).every((t) => t < 10)).toBe(true);
    expect(at[3]).toBeGreaterThanOrEqual(1_000);
    expect((at[4] ?? 0) - (at[3] ?? 0)).toBeGreaterThanOrEqual(1_000);
    expect(fallback.calls).toHaveLength(0);
  });

  it("sends none of Photon's waiting requests once the 8 s in all run out", async () => {
    const { fetch, sent } = serving(() => json(emptyAnswer), () => 60_000);
    const points = [0, 1, 2, 3, 4].map((k) => ({ lat: arashiyamaPoint.lat + k * 0.01, lng: arashiyamaPoint.lng }));
    const photonSlowPace = photonPointsOfInterest(fetch, 60_000, { most: 3, gapMs: 5_000 });
    const got = track(firstThenFallback(photonSlowPace, answering([cafe], 0, 60_000, 60_000)).nearEach(points, waiting, signal()));
    await vi.advanceTimersByTimeAsync(8_100);
    expect(got.state).toBe("TimeoutError");
    expect(sent).toHaveLength(3);
    expect(sent.every((s) => s.signal?.aborted === true)).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(3);
  });
});

// ---- Street furniture and small amenities (spec/features/map.md, "Points of interest need no
// key": they "are left out of both services' answers, so they are never a candidate a lookup offers
// and never name a place ... Photon gives each thing one kind, so it is left out there";
// photo-import.md, "Otherwise a new place"). The case: a public telephone under 30 m from a temple
// in Kurama named the place "電話" on a real trip, December 2026. Overpass's side, and the kinds
// left out, are in points-of-interest.test.ts.

describe("photonPointsOfInterest: street furniture is never a candidate", () => {
  const kuramaGate = { lat: 35.1183, lng: 135.7712 };
  const feature = (point: Point, properties: Record<string, unknown>) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [point.lng, point.lat] },
    properties: { country: "日本", countrycode: "JP", state: "京都府", city: "京都市", type: "house", ...properties },
  });
  /** Written by hand in Photon's shape: a telephone 10 m north, and the temple whose box holds the point. */
  const kuramaGateAnswer = (more: object[] = []) => JSON.stringify({
    type: "FeatureCollection",
    features: [
      feature({ lat: kuramaGate.lat + 10 / 111_195, lng: kuramaGate.lng }, { osm_type: "N", osm_id: 8101, osm_key: "amenity", osm_value: "telephone", name: "電話" }),
      feature({ lat: 35.1176, lng: 135.7705 }, { osm_type: "W", osm_id: 8001, osm_key: "amenity", osm_value: "place_of_worship", name: "鞍馬寺", extent: [135.769, 35.1195, 135.773, 35.1165] }),
      ...more,
    ],
  });

  it("offers the temple the point lies in and not the telephone 10 m off", async () => {
    const found = await ask(kuramaGateAnswer(), kuramaGate);
    expect(found).toEqual([{ name: "鞍馬寺", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W8001" }]);
  });

  it.each([
    ["toilets", "amenity", "toilets"],
    ["a vending machine", "amenity", "vending_machine"],
    ["a car park", "amenity", "parking"],
    ["a bench", "amenity", "bench"],
    ["a post box", "amenity", "post_box"],
    ["a picnic table", "leisure", "picnic_table"],
  ])("leaves out %s as it does the telephone", async (_, key, value) => {
    const near = feature({ lat: kuramaGate.lat - 8 / 111_195, lng: kuramaGate.lng }, { osm_type: "N", osm_id: 8102, osm_key: key, osm_value: value, name: "近く" });
    const found = await ask(kuramaGateAnswer([near]), kuramaGate);
    expect(found.map((c) => c.providerId)).toEqual(["osm:W8001"]);
  });

  // photo-import.md, "Otherwise a new place": names are only offered, so the temple is what is
  // offered; were one close candidate to name the place again, it would be the temple, not "電話".
  it("leaves the temple the only candidate offered, and the one a close candidate would name", async () => {
    const found = await ask(kuramaGateAnswer(), kuramaGate);
    expect(chooseName(found)).toMatchObject({ kind: "choose", candidates: [{ name: "鞍馬寺", providerId: "osm:W8001" }] });
    expect(chooseName(found, "name-one-close")).toMatchObject({ kind: "named", candidate: { name: "鞍馬寺", providerId: "osm:W8001" } });
  });
});
