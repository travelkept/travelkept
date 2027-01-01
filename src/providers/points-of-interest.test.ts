import { readFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseName, type PoiCandidate } from "../domain";
import { fakePointsOfInterest, fakePreloader, firstThenFallback, MANY_TIMEOUT_MS, overpass, overpassPreloader, photonPointsOfInterest, type PointsOfInterest } from "./index";
import { BusyError, kindOf } from "./points-of-interest";

// spec/features/map.md, "Map provider" ("Points of interest need no key", "What is sent") and
// spec/features/photo-import.md, "Placing photos": once an import is saved, the app asks, one new
// place at a time, for named points of interest near the place's point (sights, restaurants,
// cafés, shops, parks, historic sites and stations) within 75 m, and the areas the point lies in.
// A candidate's distance is from the point to the nearest edge of the point of interest, and zero
// when the point lies inside its area. Its kind is kept as OpenStreetMap's tag ("amenity=cafe").
// Names are each thing's own, as on the signs there (map.md, "By name"): Overpass's are
// OpenStreetMap's `name`, never a translation such as `name:en`, whatever the device's language.
//
// Points of interest are one role behind one interface. The real one asks Photon first and
// Overpass when Photon fails (firstThenFallback, in photon-poi.ts, whose own tests are in
// photon-poi.test.ts); the fake, with no network, stands in for it in the end-to-end tests. The
// same contract runs on Overpass, Photon, the two together and the fake, so the fake cannot drift
// (spec/implementation-guidelines.md, "Fakes are first-class"). Photon's answers
// (tests/fixtures/points-of-interest/photon-*.json) are hand-made too; see photon-poi.test.ts.
//
// The answers in tests/fixtures/points-of-interest/ were WRITTEN BY HAND from Overpass's
// documented JSON output (wiki.openstreetmap.org/wiki/Overpass_API/Output_Formats), not recorded:
// the network these tests were written on could not reach overpass-api.de. Nodes carry lat/lon,
// ways the `geometry` of `out geom`, and areas from `is_in` carry the ids Overpass derives from
// their way (2400000000 + id) or relation (3600000000 + id). Check them against the live service
// on the first real import (spec/open-questions.md, "When one nearby candidate is clearly the
// likely one").
//
// Signatures, exported from src/providers/index.ts (the file is src/providers/points-of-interest.ts):
//
//   interface PoiOptions { names: NameLanguage } // which names to give: "local", each thing's own (src/domain)
//   interface PointsOfInterest {
//     // Named points of interest within 75 m of `point`, and the areas it lies in (at 0 m), as
//     // PoiCandidate (src/domain): name, tag, distanceMeters, providerId ("osm:N123", "osm:W1",
//     // "osm:R1"). [] when there are none. Rejects with an error named "AbortError" once `signal`
//     // aborts, and with an error when the service fails or does not answer.
//     near(point: { lat: number; lng: number }, options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[]>
//   }
//     // Asking about many places at once (spec/features/map.md, "Asking for many places at once"):
//     // one ask of up to 5 points, answering one list per point, in the order of `points`, each
//     // holding only what is near that point. Rejects as `near` does; the whole ask fails together.
//     nearEach(points: { lat: number; lng: number }[], options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[][]>
//   }
//   // Overpass: POST to https://overpass-api.de/api/interpreter, one query. `near` is given up on
//   // after `timeoutMs` (about 8 s by default), `nearEach` after `manyTimeoutMs` (MANY_TIMEOUT_MS,
//   // 30 s, by default; map.md, "A service that does not answer"). A busy Overpass fails with an
//   // error named "BusyError"; no error keeps what the service wrote back, only its status code at
//   // most ("A busy service").
//   const MANY_TIMEOUT_MS = 30_000
//   function overpass(fetch?: typeof globalThis.fetch, timeoutMs?: number, retry?: { backoffMs: number[]; mostWaitMs: number }, manyTimeoutMs?: number): PointsOfInterest
//
//   interface FakePointsOfInterest extends PointsOfInterest {
//     // One entry per ask, `near` and `nearEach` alike: every point it carried, in order.
//     readonly calls: readonly { points: { lat: number; lng: number }[]; options: PoiOptions }[];
//     // What every later ask finds for each of its points: the same candidates for every point, or
//     // a function of the point. A function that throws for any point of an ask makes the whole
//     // ask reject with what it threw, as one Overpass query fails together.
//     answer(found: PoiCandidate[] | ((point: { lat: number; lng: number }) => PoiCandidate[]), afterMs?: number): void;
//     fail(error: Error | undefined): void;                        // every later ask rejects with it
//   }
//   // Finds nothing until told; `near` gives up after `timeoutMs`, `nearEach` after `manyTimeoutMs`.
//   function fakePointsOfInterest(timeoutMs?: number, manyTimeoutMs?: number): FakePointsOfInterest
//
// In the development server's e2e mode, src/main.tsx uses fakePointsOfInterest(3000, 3000) and puts it
// on `window.pointsOfInterest`.

const fixture = (name: string) => readFileSync(new URL(`../../tests/fixtures/points-of-interest/${name}`, import.meta.url), "utf8");
/**
 * Around a point near Arashiyama station: the station 18 m north, a café 22 m east, a convenience
 * shop 60 m west with no name but its own, a park whose nearest edge is 40 m south (its nearest
 * corner 64 m), and the ward the point lies in, which is no point of interest.
 */
const arashiyamaAnswer = fixture("overpass-arashiyama.json");
const arashiyamaPoint = { lat: 35.017, lng: 135.678 };
/** Inside a temple's grounds (a way) and a historic district (a relation), with a garden sight 30 m north. */
const templeAnswer = fixture("overpass-temple-grounds.json");
const templePoint = { lat: 35.0156, lng: 135.6738 };
/** Inside a garden whose edge is 10 m away: Overpass gives both the way, by distance, and its area. */
const gardenAnswer = fixture("overpass-garden-edge.json");
const gardenPoint = { lat: 35.0125, lng: 135.6773 };
const emptyAnswer = fixture("overpass-empty.json");

const station: PoiCandidate = { name: "嵐山駅", tag: "railway=station", distanceMeters: 18, providerId: "osm:N1001" };
const cafe: PoiCandidate = { name: "% Arabica 京都嵐山", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N1002" };

const abortError = () => new DOMException("The operation was aborted.", "AbortError");
const json = (body: string) => () => new Response(body, { status: 200, headers: { "content-type": "application/json" } });

interface Asked {
  url: URL;
  method: string;
  /** The Overpass query: the form's `data`, or the whole body when it is not a form. */
  query: string;
  /** The form's field names, empty when the body is not a form. */
  fields: string[];
}

function bodyText(body: unknown): string {
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof FormData) return new URLSearchParams([...body.entries()].map(([k, v]) => [k, typeof v === "string" ? v : v.name])).toString();
  return "";
}

/** Stands in for the browser's fetch: records every request and honours the signal as fetch does. */
function recordingFetch(respond: (url: URL) => Response) {
  const asked: Asked[] = [];
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const text = bodyText(init?.body);
    const form = new URLSearchParams(text);
    const data = form.get("data");
    asked.push({ url, method: (init?.method ?? "GET").toUpperCase(), query: data ?? text, fields: data === null ? [] : [...new Set(form.keys())] });
    const signal = init?.signal ?? undefined;
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise<Response>((resolve, reject) => {
      signal?.addEventListener("abort", () => { reject(abortError()); });
      setTimeout(() => { resolve(respond(url)); }, 5);
    });
  };
  return { fetch, asked };
}

/** Every number written in a query. */
const numbersIn = (query: string) => [...query.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

interface Harness {
  name: string;
  /** Points of interest that find the station and the café, among others, in their own names. */
  answering(): PointsOfInterest;
  findingNothing(): PointsOfInterest;
  failing(): PointsOfInterest;
  /** The numbers the last ask sent, among which the point must be. */
  sentNumbers(): number[];
}

function overpassHarness(): Harness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: () => Response) => {
    recording = recordingFetch(respond);
    return overpass(recording.fetch, undefined, quick);
  };
  return {
    name: "overpass",
    answering: () => make(json(arashiyamaAnswer)),
    findingNothing: () => make(json(emptyAnswer)),
    failing: () => make(() => new Response("Gateway Timeout", { status: 504 })),
    sentNumbers: () => numbersIn(recording.asked.at(-1)?.query ?? ""),
  };
}

function fakeHarness(): Harness {
  let fake: ReturnType<typeof fakePointsOfInterest> | undefined;
  return {
    name: "fakePointsOfInterest",
    answering: () => {
      fake = fakePointsOfInterest();
      fake.answer([station, cafe]);
      return fake;
    },
    findingNothing: () => {
      fake = fakePointsOfInterest();
      return fake;
    },
    failing: () => {
      fake = fakePointsOfInterest();
      fake.answer([station]);
      fake.fail(new Error("the service is down (test)"));
      return fake;
    },
    sentNumbers: () => (fake?.calls.at(-1)?.points ?? []).flatMap((p) => [p.lat, p.lng]),
  };
}

const signal = () => new AbortController().signal;

/** Pauses short enough for a test between asks of a busy service. */
const quick = { backoffMs: [1, 1], mostWaitMs: 50 };

/** Answers each ask with the next response, the last again once they run out. */
const inTurn = (...responses: (() => Response)[]) => {
  let i = 0;
  return () => (responses[Math.min(i++, responses.length - 1)] ?? json(emptyAnswer))();
};
const busy = (status: number, headers: Record<string, string> = {}) => () => new Response("This Overpass API server is currently at capacity (test)", { status, headers });

// ---- Photon first (spec/features/map.md, "Points of interest need no key"): Photon's answers at
// the same points, in its GeoJSON shape, hand-made like Overpass's (see photon-poi.test.ts).
const photonArashiyamaAnswer = fixture("photon-arashiyama.json");
const photonTempleAnswer = fixture("photon-temple-grounds.json");
const photonEmptyAnswer = fixture("photon-empty.json");
/** The point a Photon request asked about, as the numbers it sent for it. */
const photonSent = (asked: Asked | undefined) => (asked ? [Number(asked.url.searchParams.get("lat")), Number(asked.url.searchParams.get("lon"))] : []);
const isAt = (asked: URL, p: { lat: number; lng: number }) =>
  Math.abs(Number(asked.searchParams.get("lat")) - p.lat) < 1e-5 && Math.abs(Number(asked.searchParams.get("lon")) - p.lng) < 1e-5;
const photonBusy = () => new Response("Too many requests (test)", { status: 503 });

function photonHarness(): Harness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: (url: URL) => Response) => {
    recording = recordingFetch(respond);
    return photonPointsOfInterest(recording.fetch);
  };
  return {
    name: "photonPointsOfInterest",
    answering: () => make(json(photonArashiyamaAnswer)),
    findingNothing: () => make(json(photonEmptyAnswer)),
    failing: () => make(() => new Response("Internal error (test)", { status: 500 })),
    sentNumbers: () => photonSent(recording.asked.at(-1)),
  };
}

/** Photon first, answering; Overpass behind it, failing, so only Photon's answer can pass. */
function photonFirstHarness(): Harness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: (url: URL) => Response) => {
    recording = recordingFetch(respond);
    return firstThenFallback(photonPointsOfInterest(recording.fetch), overpass(recordingFetch(() => new Response(null, { status: 500 })).fetch, undefined, quick));
  };
  return {
    name: "firstThenFallback with Photon answering",
    answering: () => make(json(photonArashiyamaAnswer)),
    findingNothing: () => make(json(photonEmptyAnswer)),
    failing: () => make(() => new Response("Internal error (test)", { status: 500 })),
    sentNumbers: () => photonSent(recording.asked.at(-1)),
  };
}

/** Photon busy; Overpass behind it answering what the harness says. */
function overpassFallbackHarness(): Harness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: (url: URL) => Response) => {
    recording = recordingFetch(respond);
    return firstThenFallback(photonPointsOfInterest(recordingFetch(photonBusy).fetch), overpass(recording.fetch, undefined, quick));
  };
  return {
    name: "firstThenFallback with Photon busy and Overpass answering",
    answering: () => make(json(arashiyamaAnswer)),
    findingNothing: () => make(json(emptyAnswer)),
    failing: () => make(() => new Response("Gateway Timeout", { status: 504 })),
    sentNumbers: () => numbersIn(recording.asked.at(-1)?.query ?? ""),
  };
}

describe.each([overpassHarness(), fakeHarness(), photonHarness(), photonFirstHarness(), overpassFallbackHarness()])("PointsOfInterest contract: $name", (h) => {
  it("answers candidates, each with a name, a kind as a tag, a distance and an identifier naming the provider", async () => {
    const found = await h.answering().near(arashiyamaPoint, { names: "local" }, signal());
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) {
      expect(c.name).not.toBe("");
      expect(c.tag).toMatch(/^[a-z_:]+=[^=\s]+$/);
      expect(c.distanceMeters).toBeGreaterThanOrEqual(0);
      expect(c.distanceMeters).toBeLessThanOrEqual(75);
      expect(c.providerId).toMatch(/^[a-z]+:\S+$/);
    }
  });

  it("finds the station 18 m off and the café 22 m off, by their own names", async () => {
    const found = await h.answering().near(arashiyamaPoint, { names: "local" }, signal());
    const st = found.find((c) => c.providerId === "osm:N1001");
    expect(st?.name).toBe("嵐山駅");
    expect(st?.tag).toMatch(/^(railway|public_transport)=station$/);
    expect(Math.abs((st?.distanceMeters ?? -99) - 18)).toBeLessThan(1);
    const cf = found.find((c) => c.providerId === "osm:N1002");
    expect(cf).toMatchObject({ name: "% Arabica 京都嵐山", tag: "amenity=cafe" });
    expect(Math.abs((cf?.distanceMeters ?? -99) - 22)).toBeLessThan(1);
  });

  // "What is sent": "each new place's point ... and how far to look".
  it("sends the place's point", async () => {
    await h.answering().near(arashiyamaPoint, { names: "local" }, signal());
    const sent = h.sentNumbers();
    expect(sent.some((n) => Math.abs(n - arashiyamaPoint.lat) < 1e-5)).toBe(true);
    expect(sent.some((n) => Math.abs(n - arashiyamaPoint.lng) < 1e-5)).toBe(true);
  });

  // "With no candidates, the place stays unnamed": nothing near is an answer, not a failure.
  it("answers no candidates, not an error, when nothing is near", async () => {
    await expect(h.findingNothing().near({ lat: 35.03, lng: 135.65 }, { names: "local" }, signal())).resolves.toEqual([]);
  });

  it("rejects as aborted when the ask is aborted after it was made", async () => {
    const controller = new AbortController();
    const asked = h.answering().near(arashiyamaPoint, { names: "local" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects as aborted when asked with a signal already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(h.answering().near(arashiyamaPoint, { names: "local" }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  // "A service that fails ... leaves the place it was asked about ... unnamed, and the summary shows the error".
  it("rejects when the service fails, not with nothing found", async () => {
    await expect(h.failing().near(arashiyamaPoint, { names: "local" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

/**
 * A fetch whose first `failures` asks reject as the browser's fetch does when it cannot read the
 * answer at all (a network or CORS failure), and whose later asks answer `body`. Records every ask.
 */
function unreadableThen(body: string, failures: number) {
  const recording = recordingFetch(json(body));
  const fetch: typeof globalThis.fetch = (input, init) => {
    const answer = recording.fetch(input, init);
    if (recording.asked.length > failures) return answer;
    answer.catch(() => undefined);
    return Promise.reject(new TypeError("Failed to fetch"));
  };
  return { fetch, asked: recording.asked };
}

describe("overpass", () => {
  // map.md, "Points of interest need no key": the same kinds as Photon's. A station building is a
  // station, since Photon gives the Eizan ropeway's stations only as that; an information board,
  // map or guidepost (tourism=information) names no place anyone visits.
  it("offers a station building as a station, and no information board, map or guidepost", async () => {
    const answer = JSON.stringify({ elements: [
      { type: "way", id: 303316302, tags: { building: "train_station", name: "Ropeway Hiei" }, geometry: [{ lat: 35.0648, lon: 135.8224 }, { lat: 35.0647, lon: 135.8226 }] },
      { type: "node", id: 10105413420, lat: 35.0647, lon: 135.8224, tags: { tourism: "information", information: "board", name: "叡山ロープウェイのあゆみ" } },
      { type: "node", id: 9858641606, lat: 35.0643, lon: 135.8227, tags: { tourism: "information", information: "guidepost", name: "Kyoto Trail Kitayama 1" } },
      { type: "way", id: 402083699, tags: { landuse: "recreation_ground", name: "Kawarakenage square" }, geometry: [{ lat: 35.0646, lon: 135.8223 }, { lat: 35.0645, lon: 135.8224 }] },
    ] });
    const { fetch, asked } = recordingFetch(json(answer));
    const found = await overpass(fetch).near({ lat: 35.065, lng: 135.823 }, { names: "local" }, signal());
    expect(found.map((c) => [c.providerId, c.tag])).toEqual([["osm:W303316302", "building=train_station"]]);
    expect(asked[0]?.query).toContain('["building"="train_station"]');
  });

  const ask = (body: string, point: { lat: number; lng: number }) => {
    const { fetch } = recordingFetch(json(body));
    return overpass(fetch).near(point, { names: "local" }, signal());
  };
  const byId = (found: PoiCandidate[]) => new Map(found.map((c) => [c.providerId, c]));

  it("reads every named point of interest around the point, and not the ward it lies in", async () => {
    const found = await ask(arashiyamaAnswer, arashiyamaPoint);
    expect(found.map((c) => c.providerId).sort()).toEqual(["osm:N1001", "osm:N1002", "osm:N1003", "osm:W2001"]);
    const got = byId(found);
    expect(got.get("osm:N1003")).toMatchObject({ name: "ローソン 嵐山駅前店", tag: "shop=convenience" });
    expect(got.get("osm:W2001")).toMatchObject({ name: "嵐山公園", tag: "leisure=park" });
    expect(Math.abs((got.get("osm:N1003")?.distanceMeters ?? -99) - 60)).toBeLessThan(1);
  });

  // "A candidate's distance is from the place's point to the nearest edge of the point of interest."
  it("measures a park to its nearest edge, not its nearest corner", async () => {
    const park = byId(await ask(arashiyamaAnswer, arashiyamaPoint)).get("osm:W2001");
    expect(Math.abs((park?.distanceMeters ?? -99) - 40)).toBeLessThan(1);
  });

  // "... and zero when the point lies inside its area, such as a temple's grounds."
  it("puts the areas the point lies in at 0 m, named by their way or relation", async () => {
    const got = byId(await ask(templeAnswer, templePoint));
    expect([...got.keys()].sort()).toEqual(["osm:N5101", "osm:R5001", "osm:W4001"]);
    expect(got.get("osm:W4001")).toEqual({ name: "天龍寺", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W4001" });
    expect(got.get("osm:R5001")).toMatchObject({ name: "嵐山", tag: "historic=district", distanceMeters: 0 });
    expect(Math.abs((got.get("osm:N5101")?.distanceMeters ?? -99) - 30)).toBeLessThan(1);
  });

  it("gives a garden the point lies in once, at 0 m, though Overpass gives both its way and its area", async () => {
    const found = await ask(gardenAnswer, gardenPoint);
    expect(found).toEqual([{ name: "大河内山荘庭園", tag: "leisure=garden", distanceMeters: 0, providerId: "osm:W6001" }]);
  });

  // map.md, "Points of interest need no key": "Overpass's are OpenStreetMap's `name`", the thing's
  // own, as on the signs there ("By name"), though the data also has English and Chinese names.
  it("names each thing by its own name, never the English or Chinese one the data also has", async () => {
    const got = byId(await ask(arashiyamaAnswer, arashiyamaPoint));
    expect(got.get("osm:N1001")?.name).toBe("嵐山駅");
    expect(got.get("osm:N1002")?.name).toBe("% Arabica 京都嵐山");
    expect(got.get("osm:W2001")?.name).toBe("嵐山公園");
    expect(got.get("osm:N1003")?.name).toBe("ローソン 嵐山駅前店");
  });

  it("names Kurama-dera 鞍馬寺, though the data also names it Kurama-dera in English", async () => {
    const answer = JSON.stringify({ elements: [
      { type: "way", id: 8002, tags: { amenity: "place_of_worship", name: "鞍馬寺", "name:en": "Kurama-dera", "name:zh": "鞍马寺" }, geometry: [{ lat: 35.1179, lon: 135.7712 }, { lat: 35.1180, lon: 135.7714 }] },
    ] });
    const { fetch } = recordingFetch(json(answer));
    const found = await overpass(fetch).near({ lat: 35.1178, lng: 135.7713 }, { names: "local" }, signal());
    expect(found.map((c) => c.name)).toEqual(["鞍馬寺"]);
  });

  it("finds nothing where Overpass answers nothing", async () => {
    await expect(ask(emptyAnswer, { lat: 35.03, lng: 135.65 })).resolves.toEqual([]);
  });

  // "Points of interest need no key. By default they are Overpass (overpass-api.de)."
  it("posts one query to Overpass's public interpreter, with no key", async () => {
    const { fetch, asked } = recordingFetch(json(arashiyamaAnswer));
    await overpass(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    expect(asked).toHaveLength(1);
    expect(asked[0]?.method).toBe("POST");
    expect(asked[0]?.url.origin).toBe("https://overpass-api.de");
    expect(asked[0]?.url.pathname).toBe("/api/interpreter");
    expect([...(asked[0]?.url.searchParams.keys() ?? [])]).toEqual([]);
  });

  // "What is sent": the point and how far to look, nothing else about the trip; asked twice, the
  // query is the same.
  it("asks within 100 m of the point and for the areas it lies in, the same query each time", async () => {
    const { fetch, asked } = recordingFetch(json(arashiyamaAnswer));
    const poi = overpass(fetch);
    await poi.near(arashiyamaPoint, { names: "local" }, signal());
    await poi.near(arashiyamaPoint, { names: "local" }, signal());
    const [first, second] = asked;
    expect(first?.query).toMatch(/around:\s*100\s*,/);
    expect(first?.query).toMatch(/is_in/);
    expect(second?.query).toBe(first?.query);
    // A form body carries the query alone.
    if ((first?.fields.length ?? 0) > 0) expect(first?.fields).toEqual(["data"]);
  });

  // "A failed lookup is said in one plain sentence ... with the service's status code at most;
  // what the service wrote back is never shown, nor kept in the error".
  it("rejects with an error giving at most the status code, never what Overpass wrote back", async () => {
    const { fetch } = recordingFetch(() => new Response("<html><body>Internal error: out of memory (test)</body></html>", { status: 500 }));
    const asking = overpass(fetch, undefined, quick).near(arashiyamaPoint, { names: "local" }, signal());
    await expect(asking).rejects.toThrow(/500/);
    await expect(asking).rejects.not.toThrow(/out of memory|\(test\)|<html>/);
  });

  // spec/features/map.md, "A busy service".
  describe("when Overpass is busy", () => {
    it.each([429, 502, 503, 504])("asks again after a %i, and answers what a later ask finds", async (status) => {
      const { fetch, asked } = recordingFetch(inTurn(busy(status), busy(status), json(arashiyamaAnswer)));
      const got = await overpass(fetch, undefined, quick).near(arashiyamaPoint, { names: "local" }, signal());
      expect(got.map((c) => c.providerId)).toContain("osm:N1001");
      expect(asked).toHaveLength(3);
    });

    // "what the service wrote back is never shown, nor kept in the error, since it is long, in
    // English, and says nothing the user can act on".
    it("gives up after a few asks, with a busy error keeping none of what Overpass wrote back", async () => {
      const { fetch, asked } = recordingFetch(busy(502));
      const asking = overpass(fetch, undefined, quick).near(arashiyamaPoint, { names: "local" }, signal());
      await expect(asking).rejects.toMatchObject({ name: "BusyError" });
      await expect(asking).rejects.not.toThrow(/at capacity|\(test\)/);
      expect(asked).toHaveLength(3);
    });

    it("waits as long as Retry-After asks, in place of its own pause", async () => {
      const { fetch, asked } = recordingFetch(inTurn(busy(503, { "Retry-After": "0.05" }), json(emptyAnswer)));
      const started = Date.now();
      // Its own pause would be far longer than the test's time.
      await overpass(fetch, undefined, { backoffMs: [60_000], mostWaitMs: 1000 }).near(arashiyamaPoint, { names: "local" }, signal());
      expect(Date.now() - started).toBeGreaterThanOrEqual(45);
      expect(asked).toHaveLength(2);
    });

    it("gives up at once when Retry-After asks for longer than it waits", async () => {
      const { fetch, asked } = recordingFetch(busy(429, { "Retry-After": "120" }));
      await expect(overpass(fetch, undefined, quick).near(arashiyamaPoint, { names: "local" }, signal())).rejects.toMatchObject({ name: "BusyError" });
      expect(asked).toHaveLength(1);
    });

    it("does not ask again after an error that is not busyness", async () => {
      const { fetch, asked } = recordingFetch(() => new Response("bad query (test)", { status: 400 }));
      const asking = overpass(fetch, undefined, quick).near(arashiyamaPoint, { names: "local" }, signal());
      await expect(asking).rejects.toThrow(/400/);
      await expect(asking).rejects.not.toThrow(/bad query/);
      await expect(asking).rejects.not.toMatchObject({ name: "BusyError" });
      expect(asked).toHaveLength(1);
    });

    it("rejects as aborted when aborted while it waits to ask again", async () => {
      const { fetch, asked } = recordingFetch(busy(503));
      const controller = new AbortController();
      const asking = overpass(fetch, undefined, { backoffMs: [60_000], mostWaitMs: 120_000 }).near(arashiyamaPoint, { names: "local" }, controller.signal);
      await expect.poll(() => asked.length).toBe(1);
      await new Promise((r) => setTimeout(r, 20));
      controller.abort();
      await expect(asking).rejects.toMatchObject({ name: "AbortError" });
      expect(asked).toHaveLength(1);
    });

    it("asks nothing more of the same place than its point and how far to look", async () => {
      const { fetch, asked } = recordingFetch(inTurn(busy(504), json(emptyAnswer)));
      await overpass(fetch, undefined, quick).near(arashiyamaPoint, { names: "local" }, signal());
      expect(asked.map((a) => a.url.origin)).toEqual(["https://overpass-api.de", "https://overpass-api.de"]);
      expect(asked[1]?.query).toBe(asked[0]?.query);
    });
  });

  // spec/features/map.md, "A busy service": "An answer the browser cannot read at all while the
  // device is online ("Failed to fetch") counts as busy too: Overpass's busy and time-out pages can
  // come without the headers that let the app read them, so the app cannot tell them apart."
  describe("when the browser cannot read Overpass's answer at all", () => {
    it.each(["near", "nearEach"] as const)("%s asks again after a fetch that failed, and answers what a later ask finds", async (which) => {
      const { fetch, asked } = unreadableThen(which === "near" ? arashiyamaAnswer : threePointsAnswer, 2);
      const poi = overpass(fetch, undefined, quick);
      if (which === "near") expect((await poi.near(arashiyamaPoint, { names: "local" }, signal())).map((c) => c.providerId)).toContain("osm:N1001");
      else expect(await poi.nearEach(threePoints, { names: "local" }, signal())).toHaveLength(3);
      expect(asked).toHaveLength(3);
      expect(asked[2]?.query).toBe(asked[0]?.query);
    });

    it.each(["near", "nearEach"] as const)("%s fails as busy after as many asks as a busy service gets", async (which) => {
      const { fetch, asked } = unreadableThen(emptyAnswer, Infinity);
      const poi = overpass(fetch, undefined, quick);
      const asking = which === "near" ? poi.near(arashiyamaPoint, { names: "local" }, signal()) : poi.nearEach(threePoints, { names: "local" }, signal());
      await expect(asking).rejects.toMatchObject({ name: "BusyError" });
      // The same number of asks as "gives up after a few asks" above: three.
      expect(asked).toHaveLength(3);
    });

    it("waits its own pause before asking again, as for a busy answer without Retry-After", async () => {
      const { fetch, asked } = unreadableThen(emptyAnswer, 1);
      const started = Date.now();
      await overpass(fetch, undefined, { backoffMs: [60, 60], mostWaitMs: 1000 }).near(arashiyamaPoint, { names: "local" }, signal());
      expect(Date.now() - started).toBeGreaterThanOrEqual(50);
      expect(asked).toHaveLength(2);
    });

    it("rejects as aborted when aborted while it waits to ask again", async () => {
      const { fetch, asked } = unreadableThen(emptyAnswer, Infinity);
      const controller = new AbortController();
      const asking = overpass(fetch, undefined, { backoffMs: [60_000], mostWaitMs: 120_000 }).nearEach(threePoints, { names: "local" }, controller.signal);
      await expect.poll(() => asked.length).toBe(1);
      await new Promise((r) => setTimeout(r, 20));
      controller.abort();
      await expect(asking).rejects.toMatchObject({ name: "AbortError" });
      expect(asked).toHaveLength(1);
    });

    // An answer that was read but is not JSON is a failure of another kind: not asked again.
    it.each(["near", "nearEach"] as const)("%s does not ask again when the answer was read but is not JSON", async (which) => {
      const { fetch, asked } = recordingFetch(() => new Response("<html>not json (test)</html>", { status: 200, headers: { "content-type": "text/html" } }));
      const poi = overpass(fetch, undefined, quick);
      const asking = which === "near" ? poi.near(arashiyamaPoint, { names: "local" }, signal()) : poi.nearEach(threePoints, { names: "local" }, signal());
      await expect(asking).rejects.toBeInstanceOf(Error);
      await expect(asking).rejects.not.toMatchObject({ name: "BusyError" });
      expect(asked).toHaveLength(1);
    });
  });

  // Overpass answers 200 with a "remark" when the query ran out of time or memory on its side,
  // with whatever it had found by then: that is a failure, not the answer. The remark is what the
  // service wrote back, so it is not kept in the error (map.md, "A busy service").
  it("rejects when Overpass's answer says the query failed on its side, without its remark", async () => {
    const answer = { ...(JSON.parse(arashiyamaAnswer) as object), remark: "runtime error: Query timed out in \"query\" at line 1 after 26 seconds." };
    const { fetch } = recordingFetch(json(JSON.stringify(answer)));
    const asking = overpass(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    await expect(asking).rejects.toBeInstanceOf(Error);
    await expect(asking).rejects.not.toThrow(/runtime error|Query timed out/);
  });

  it("rejects when the answer is not Overpass's", async () => {
    const { fetch } = recordingFetch(json(JSON.stringify({ message: "unexpected" })));
    await expect(overpass(fetch).near(arashiyamaPoint, { names: "local" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

describe("fakePointsOfInterest", () => {
  it("finds nothing until told what to answer", async () => {
    await expect(fakePointsOfInterest().near(arashiyamaPoint, { names: "local" }, signal())).resolves.toEqual([]);
  });

  it("records every ask: its points and the names asked for", async () => {
    const fake = fakePointsOfInterest();
    await fake.near(arashiyamaPoint, { names: "local" }, signal());
    await fake.nearEach([templePoint, gardenPoint], { names: "local" }, signal());
    expect(fake.calls).toEqual([
      { points: [arashiyamaPoint], options: { names: "local" } },
      { points: [templePoint, gardenPoint], options: { names: "local" } },
    ]);
  });

  it("answers each point of an ask by a function of the point, when told one", async () => {
    const fake = fakePointsOfInterest();
    fake.answer((p) => (p.lat === templePoint.lat ? [cafe] : [station]));
    await expect(fake.nearEach([arashiyamaPoint, templePoint], { names: "local" }, signal())).resolves.toEqual([[station], [cafe]]);
    await expect(fake.near(templePoint, { names: "local" }, signal())).resolves.toEqual([cafe]);
  });

  // One Overpass query fails together, so the fake's ask does too.
  it("rejects the whole ask when the function throws for any of its points", async () => {
    const fake = fakePointsOfInterest();
    const busy = Object.assign(new Error("busy (test)"), { name: "BusyError" });
    fake.answer((p) => {
      if (p.lat === templePoint.lat) throw busy;
      return [station];
    });
    await expect(fake.nearEach([arashiyamaPoint, templePoint], { names: "local" }, signal())).rejects.toBe(busy);
    expect(fake.calls).toHaveLength(1);
  });

  it("answers the same candidates for every point when told a list", async () => {
    const fake = fakePointsOfInterest();
    fake.answer([station]);
    await expect(fake.nearEach([arashiyamaPoint, templePoint, gardenPoint], { names: "local" }, signal())).resolves.toEqual([[station], [station], [station]]);
  });

  it("keeps what was set when each ask was made, so an older slow answer can arrive after a newer one", async () => {
    const fake = fakePointsOfInterest();
    fake.answer([station], 50);
    const older = fake.near(arashiyamaPoint, { names: "local" }, signal());
    fake.answer([cafe], 0);
    const newer = fake.near(arashiyamaPoint, { names: "local" }, signal());
    const order: string[] = [];
    await Promise.all([older.then((r) => order.push(r[0]?.name ?? "")), newer.then((r) => order.push(r[0]?.name ?? ""))]);
    expect(order).toEqual([cafe.name, station.name]);
  });

  it("holds an answer until the promise it was told to wait for settles", async () => {
    const fake = fakePointsOfInterest();
    let release = () => {};
    fake.answer([station], new Promise<void>((resolve) => { release = resolve; }));
    let answered = false;
    const ask = fake.near(arashiyamaPoint, { names: "local" }, signal()).then((found) => {
      answered = true;
      return found;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(answered).toBe(false);
    release();
    await expect(ask).resolves.toEqual([station]);
  });

  it("stops failing once told to", async () => {
    const fake = fakePointsOfInterest();
    fake.answer([station]);
    fake.fail(new Error("down (test)"));
    await expect(fake.near(arashiyamaPoint, { names: "local" }, signal())).rejects.toThrow("down (test)");
    fake.fail(undefined);
    await expect(fake.near(arashiyamaPoint, { names: "local" }, signal())).resolves.toEqual([station]);
  });
});

// spec/features/map.md, "Map provider": "A service that does not answer is given up on after about
// 8 seconds, and that counts as a failure". It is not the caller's own abort.
/** Stands in for a fetch to a service that never answers, ignoring any signal, as a hung connection does. */
const silentFetch: typeof globalThis.fetch = () => new Promise<Response>(() => undefined);

describe.each([
  { name: "overpass", make: () => overpass(silentFetch, 30) },
  {
    name: "fakePointsOfInterest",
    make: () => {
      const fake = fakePointsOfInterest(30);
      fake.answer([station], 60_000);
      return fake;
    },
  },
])("$name gives up on a service that does not answer", ({ make }) => {
  it("rejects once the time is up, with an error that is not an abort", async () => {
    const asked = make().near(arashiyamaPoint, { names: "local" }, signal());
    await expect(asked).rejects.toThrow(/did not answer/);
    await expect(asked).rejects.not.toMatchObject({ name: "AbortError" });
  });

  it("still rejects as aborted when the caller aborts first", async () => {
    const controller = new AbortController();
    const asked = make().near(arashiyamaPoint, { names: "local" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });
});

// ---- Asking about many places at once (spec/features/map.md, "Asking for many places at once"):
// "Looking up names for several places ... asks Overpass about up to 5 places in one ask, one
// query holding each place's search around its point, and reads the answer back place by place,
// so each place gets only what is near it."
//
// The query separates the places' searches with markers Overpass echoes back: before the
// statements of the place at index k, `make sep i=<k>; out;`, which Overpass answers with an
// element `{ "type": "sep", "id": …, "tags": { "i": "<k>" } }` (wiki.openstreetmap.org/wiki/
// Overpass_API/Overpass_QL#Make). Everything after the marker of place k and before the next
// marker is place k's. tests/fixtures/points-of-interest/overpass-three-points.json was MADE FROM
// the hand-written answers above (Arashiyama, then nothing, then the temple grounds), each after
// its marker; check it against the live service like them.

const threePointsAnswer = fixture("overpass-three-points.json");
/** Where nothing is near: the middle place of the three. */
const quietPoint = { lat: 35.03, lng: 135.65 };
const threePoints = [arashiyamaPoint, quietPoint, templePoint];
const tenryuji: PoiCandidate = { name: "天龍寺", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W4001" };
const samePoint = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lng - b.lng) < 1e-9;

interface EachHarness {
  name: string;
  /** Finds the station and the café near Arashiyama, nothing at the quiet point, and the temple's grounds. */
  threePlaces(): PointsOfInterest;
  failing(): PointsOfInterest;
  /** How many asks were made of the service. */
  asks(): number;
  /** The numbers the last ask sent. */
  sentNumbers(): number[];
}

function overpassEachHarness(): EachHarness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: () => Response) => {
    recording = recordingFetch(respond);
    return overpass(recording.fetch, undefined, quick);
  };
  return {
    name: "overpass",
    threePlaces: () => make(json(threePointsAnswer)),
    failing: () => make(() => new Response("Gateway Timeout", { status: 504 })),
    asks: () => recording.asked.length,
    sentNumbers: () => numbersIn(recording.asked.at(-1)?.query ?? ""),
  };
}

function fakeEachHarness(): EachHarness {
  let fake = fakePointsOfInterest();
  return {
    name: "fakePointsOfInterest",
    threePlaces: () => {
      fake = fakePointsOfInterest();
      fake.answer((p) => (samePoint(p, arashiyamaPoint) ? [station, cafe] : samePoint(p, templePoint) ? [tenryuji] : []));
      return fake;
    },
    failing: () => {
      fake = fakePointsOfInterest();
      fake.answer([station]);
      fake.fail(new Error("the service is down (test)"));
      return fake;
    },
    asks: () => fake.calls.length,
    sentNumbers: () => (fake.calls.at(-1)?.points ?? []).flatMap((p) => [p.lat, p.lng]),
  };
}

/** Photon's answer at each of the three places, by the point a request carries. */
const photonThreePlaces = (url: URL) => json(isAt(url, arashiyamaPoint) ? photonArashiyamaAnswer : isAt(url, templePoint) ? photonTempleAnswer : photonEmptyAnswer)();

function photonEachHarness(): EachHarness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: (url: URL) => Response) => {
    recording = recordingFetch(respond);
    return photonPointsOfInterest(recording.fetch);
  };
  return {
    name: "photonPointsOfInterest",
    threePlaces: () => make(photonThreePlaces),
    failing: () => make(() => new Response("Internal error (test)", { status: 500 })),
    asks: () => recording.asked.length,
    // One request per place: every request of the ask.
    sentNumbers: () => recording.asked.flatMap(photonSent),
  };
}

function photonFirstEachHarness(): EachHarness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: (url: URL) => Response) => {
    recording = recordingFetch(respond);
    return firstThenFallback(photonPointsOfInterest(recording.fetch), overpass(recordingFetch(() => new Response(null, { status: 500 })).fetch, undefined, quick));
  };
  return {
    name: "firstThenFallback with Photon answering",
    threePlaces: () => make(photonThreePlaces),
    failing: () => make(() => new Response("Internal error (test)", { status: 500 })),
    asks: () => recording.asked.length,
    sentNumbers: () => recording.asked.flatMap(photonSent),
  };
}

function overpassFallbackEachHarness(): EachHarness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: (url: URL) => Response) => {
    recording = recordingFetch(respond);
    return firstThenFallback(photonPointsOfInterest(recordingFetch(photonBusy).fetch), overpass(recording.fetch, undefined, quick));
  };
  return {
    name: "firstThenFallback with Photon busy and Overpass answering",
    threePlaces: () => make(json(threePointsAnswer)),
    failing: () => make(() => new Response("Gateway Timeout", { status: 504 })),
    asks: () => recording.asked.length,
    sentNumbers: () => numbersIn(recording.asked.at(-1)?.query ?? ""),
  };
}

describe.each([overpassEachHarness(), fakeEachHarness(), photonEachHarness(), photonFirstEachHarness(), overpassFallbackEachHarness()])("PointsOfInterest.nearEach contract: $name", (h) => {
  it("answers one list per place, in the order asked, each with only what is near that place", async () => {
    const found = await h.threePlaces().nearEach(threePoints, { names: "local" }, signal());
    expect(found).toHaveLength(3);
    const [first, middle, last] = found;
    const st = first?.find((c) => c.providerId === "osm:N1001");
    expect(st?.name).toBe("嵐山駅");
    expect(Math.abs((st?.distanceMeters ?? -99) - 18)).toBeLessThan(1);
    expect(first?.map((c) => c.providerId)).not.toContain("osm:W4001");
    // "With no candidates, the place stays unnamed": nothing near is an answer, not a failure.
    expect(middle).toEqual([]);
    expect(last?.find((c) => c.providerId === "osm:W4001")).toMatchObject({ name: "天龍寺", distanceMeters: 0 });
    expect(last?.map((c) => c.providerId)).not.toContain("osm:N1001");
  });

  // "What is sent": "each new place's point ... and how far to look, several places to an ask".
  it("sends every place's point", async () => {
    await h.threePlaces().nearEach(threePoints, { names: "local" }, signal());
    const sent = h.sentNumbers();
    for (const p of threePoints) {
      expect(sent.some((n) => Math.abs(n - p.lat) < 1e-5)).toBe(true);
      expect(sent.some((n) => Math.abs(n - p.lng) < 1e-5)).toBe(true);
    }
  });

  it("rejects as aborted when the ask is aborted after it was made", async () => {
    const controller = new AbortController();
    const asked = h.threePlaces().nearEach(threePoints, { names: "local" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects when the service fails, for every place together, not with nothing found", async () => {
    await expect(h.failing().nearEach(threePoints, { names: "local" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

// "A busy Overpass is asked once for many places, not once per place." Photon takes one point to a
// request instead (photon-poi.test.ts, "one request per place").
describe.each([overpassEachHarness(), fakeEachHarness()])("PointsOfInterest.nearEach asking once: $name", (h) => {
  it("asks once for all the places", async () => {
    await h.threePlaces().nearEach(threePoints, { names: "local" }, signal());
    expect(h.asks()).toBe(1);
  });
});

describe.each([photonEachHarness(), photonFirstEachHarness()])("PointsOfInterest.nearEach over Photon: $name", (h) => {
  // "Photon takes one point to a request, so the ask sends one request per place".
  it("sends one request per place", async () => {
    await h.threePlaces().nearEach(threePoints, { names: "local" }, signal());
    expect(h.asks()).toBe(3);
  });
});

describe("overpass asking about many places at once", () => {
  /** Every `around` search in a query, with where it is and the point it is around. */
  const aroundsIn = (query: string) => [...query.matchAll(/around:\s*(\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/g)].map((m) => ({ at: m.index, meters: Number(m[1]), lat: Number(m[2]), lng: Number(m[3]) }));
  /** Where the marker of place `k` is in the query, or -1. */
  const markerAt = (query: string, k: number) => query.search(new RegExp(`make\\s+sep\\s+i\\s*=\\s*"?${String(k)}"?\\s*;\\s*out\\s*;`));

  it("posts one query holding, after each place's marker, the search within 100 m of that place and what it lies in", async () => {
    const { fetch, asked } = recordingFetch(json(threePointsAnswer));
    await overpass(fetch).nearEach(threePoints, { names: "local" }, signal());
    expect(asked).toHaveLength(1);
    expect(asked[0]?.method).toBe("POST");
    expect(asked[0]?.url.origin).toBe("https://overpass-api.de");
    const query = asked[0]?.query ?? "";
    const markers = threePoints.map((_, k) => markerAt(query, k));
    for (const m of markers) expect(m).toBeGreaterThanOrEqual(0);
    expect([...markers].sort((a, b) => a - b)).toEqual(markers);
    const arounds = aroundsIn(query);
    threePoints.forEach((p, k) => {
      const start = markers[k] ?? -1;
      const end = markers[k + 1] ?? query.length;
      const own = arounds.filter((a) => a.at > start && a.at < end);
      // One search around the place: every clause of it at the place's point, 100 m out.
      expect(own.length).toBeGreaterThan(0);
      for (const a of own) expect(a).toMatchObject({ meters: 100, lat: p.lat, lng: p.lng });
      expect(query.slice(start, end)).toMatch(new RegExp(`is_in\\(\\s*${String(p.lat)}\\s*,\\s*${String(p.lng)}\\s*\\)`));
    });
    // No search around anything but the places asked about.
    for (const a of arounds) expect(threePoints.some((p) => p.lat === a.lat && p.lng === a.lng)).toBe(true);
  });

  it("reads each place's distances from its own point", async () => {
    const { fetch } = recordingFetch(json(threePointsAnswer));
    const [first, , last] = await overpass(fetch).nearEach(threePoints, { names: "local" }, signal());
    const byId = (found: PoiCandidate[] | undefined) => new Map((found ?? []).map((c) => [c.providerId, c]));
    // The park's nearest edge is 40 m from the Arashiyama point; the garden sight 30 m from the temple's.
    expect(Math.abs((byId(first).get("osm:W2001")?.distanceMeters ?? -99) - 40)).toBeLessThan(1);
    expect(Math.abs((byId(last).get("osm:N5101")?.distanceMeters ?? -99) - 30)).toBeLessThan(1);
    expect(byId(last).get("osm:R5001")).toMatchObject({ name: "嵐山", distanceMeters: 0 });
    // The ward the Arashiyama point lies in is no point of interest, there as alone.
    expect([...byId(first).keys()].sort()).toEqual(["osm:N1001", "osm:N1002", "osm:N1003", "osm:W2001"]);
  });

  it("names each place's things by their own names, not by the English or Chinese ones the data also has", async () => {
    const { fetch } = recordingFetch(json(threePointsAnswer));
    const [first, , last] = await overpass(fetch).nearEach(threePoints, { names: "local" }, signal());
    const names = (found: PoiCandidate[] | undefined) => new Map((found ?? []).map((c) => [c.providerId, c.name]));
    expect(names(first).get("osm:N1001")).toBe("嵐山駅");
    expect(names(first).get("osm:N1002")).toBe("% Arabica 京都嵐山");
    expect(names(last).get("osm:W4001")).toBe("天龍寺");
  });

  // An answer missing a place's marker cannot be read back place by place: taking it as "nothing
  // found" would end that place's lookup silently (spec/principles.md), so it is a failure.
  it("rejects an answer that does not hold every place's marker", async () => {
    const { fetch } = recordingFetch(json(arashiyamaAnswer));
    await expect(overpass(fetch).nearEach(threePoints, { names: "local" }, signal())).rejects.toBeInstanceOf(Error);
  });

  // map.md, "A busy service": "Each ask then asks again ... after three asks ... the ask fails as busy."
  it("asks again, the same query, when Overpass is busy, and answers what the later ask finds", async () => {
    const { fetch, asked } = recordingFetch(inTurn(busy(429), json(threePointsAnswer)));
    const found = await overpass(fetch, undefined, quick).nearEach(threePoints, { names: "local" }, signal());
    expect(found).toHaveLength(3);
    expect(asked).toHaveLength(2);
    expect(asked[1]?.query).toBe(asked[0]?.query);
  });

  it("fails as busy, keeping none of what Overpass wrote back, once it stays busy", async () => {
    const { fetch, asked } = recordingFetch(busy(503));
    const asking = overpass(fetch, undefined, quick).nearEach(threePoints, { names: "local" }, signal());
    await expect(asking).rejects.toMatchObject({ name: "BusyError" });
    await expect(asking).rejects.not.toThrow(/at capacity|\(test\)/);
    expect(asked).toHaveLength(3);
  });

  it("fails at once on another error, giving at most its status code", async () => {
    const { fetch, asked } = recordingFetch(() => new Response("Internal error: out of memory (test)", { status: 500 }));
    const asking = overpass(fetch, undefined, quick).nearEach(threePoints, { names: "local" }, signal());
    await expect(asking).rejects.toThrow(/500/);
    await expect(asking).rejects.not.toThrow(/out of memory|\(test\)/);
    await expect(asking).rejects.not.toMatchObject({ name: "BusyError" });
    expect(asked).toHaveLength(1);
  });

  it("is given up on as any ask is, with an error that is not an abort", async () => {
    const asked = overpass(silentFetch, 30, quick, 30).nearEach(threePoints, { names: "local" }, signal());
    await expect(asked).rejects.toMatchObject({ name: "TimeoutError" });
  });
});

// ---- What one ask costs Overpass (spec/features/map.md, "Asking for many places at once"):
// "Each place costs one search around its point, whose kinds are then picked out of what it
// found, and one look at the areas it lies in, so an ask grows with the places it carries and not
// with the kinds it looks for, and stays well within Overpass's time."

/** A query's statements, with the brackets that group them and the settings before them left out. */
const statementsOf = (query: string) =>
  query
    .split(";")
    .map((s) => s.trim().replace(/^[()\s]+/, "").trim())
    .filter((s) => s !== "" && !s.startsWith("["));
/** The keys a statement filters on: `["amenity"]`, `[amenity=cafe]`, `["name"]`. */
const filterKeys = (statement: string) => [...statement.matchAll(/\[\s*(?:"([^"]+)"|([A-Za-z_][\w:]*))\s*(?:[=!~][^\]]*)?\]/g)].map((m) => m[1] ?? m[2] ?? "");
/** A key that picks a kind of place, not one that asks for a name. */
const isKind = (key: string) => key !== "name" && !key.startsWith("name:");
const countOf = (query: string, pattern: RegExp) => [...query.matchAll(pattern)].length;

/** The sets a query keeps, `->.x`, by what made them: a search around a point, or the areas a point lies in. */
function setsOf(query: string) {
  const around = new Set<string>();
  const areas = new Set<string>();
  for (const s of statementsOf(query)) {
    const kept = /->\s*\.(\w+)\s*$/.exec(s)?.[1];
    if (kept === undefined) continue;
    if (/\baround\s*:/.test(s)) around.add(kept);
    if (/\bis_in\s*\(/.test(s)) areas.add(kept);
  }
  return { around, areas };
}

/** Points like the trip's, a few hundred metres to some kilometres apart. */
const somePoints = (n: number) => fc.array(fc.record({ lat: fc.double({ min: 24, max: 45, noNaN: true }), lng: fc.double({ min: 120, max: 145, noNaN: true }) }), { minLength: n, maxLength: n });

async function queryFor(points: { lat: number; lng: number }[]): Promise<string> {
  const { fetch, asked } = recordingFetch(json(emptyAnswer));
  // The empty answer holds no place's marker, so the ask fails; only what it sent matters here.
  await overpass(fetch, undefined, quick).nearEach(points, { names: "local" }, signal()).catch(() => undefined);
  return asked[0]?.query ?? "";
}

describe("overpass asks one search around each place, whatever kinds it looks for", () => {
  it("sends one search around each place and one look at the areas it lies in, for any 1 to 5 places", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5 }).chain(somePoints), async (points) => {
        const query = await queryFor(points);
        expect(countOf(query, /\baround\s*:/g)).toBe(points.length);
        expect(countOf(query, /\bis_in\s*\(/g)).toBe(points.length);
      }),
      { numRuns: 20 },
    );
  });

  it("sends one search around the point and one look at its areas when asked about a single place", async () => {
    const { fetch, asked } = recordingFetch(json(arashiyamaAnswer));
    await overpass(fetch).near(arashiyamaPoint, { names: "local" }, signal());
    const query = asked[0]?.query ?? "";
    expect(countOf(query, /\baround\s*:/g)).toBe(1);
    expect(countOf(query, /\bis_in\s*\(/g)).toBe(1);
  });

  it.each([
    ["near", (poi: PointsOfInterest) => poi.near(arashiyamaPoint, { names: "local" }, signal())],
    ["nearEach", (poi: PointsOfInterest) => poi.nearEach(threePoints, { names: "local" }, signal())],
  ] as const)("%s picks every kind out of what was found around a place, never searching around a point for a kind", async (_, ask) => {
    const { fetch, asked } = recordingFetch(json(emptyAnswer));
    await ask(overpass(fetch, undefined, quick)).catch(() => undefined);
    const query = asked[0]?.query ?? "";
    const { around, areas } = setsOf(query);
    expect(around.size).toBeGreaterThan(0);
    const statements = statementsOf(query);
    // The search around a point asks for named places only, of any kind.
    for (const s of statements.filter((t) => /\baround\s*:/.test(t))) {
      expect(filterKeys(s).filter(isKind), s).toEqual([]);
      expect(s, "what the search found is kept to pick kinds from").toMatch(/->\s*\.\w+\s*$/);
    }
    const picking = statements.filter((t) => filterKeys(t).some(isKind));
    // Every kind is picked out of a set kept by a search around a point or a look at the areas:
    // points of interest from what was found around it, areas only from the areas it lies in.
    for (const s of picking) {
      const from = /^(\w+)\s*\.(\w+)/.exec(s);
      expect(from, `${s} picks from a kept set`).not.toBeNull();
      const [, type = "", set = ""] = from ?? [];
      if (areas.has(set)) expect(type, `${s} picks areas`).toBe("area");
      else {
        expect(around.has(set), `${s} picks from what a search around a point found`).toBe(true);
        expect(type).not.toBe("area");
      }
    }
    // Each place's search and each place's areas have their kinds picked out.
    for (const set of [...around, ...areas]) expect(picking.some((s) => new RegExp(`^\\w+\\s*\\.${set}\\b`).test(s)), `kinds picked from .${set}`).toBe(true);
  });
});

// ---- How long the app waits (spec/features/map.md, "A service that does not answer"): "given up
// on after about 8 seconds ...; looking up names for places ("Asking for many places at once")
// waits about 30 seconds, a little longer than the 25 it asks Overpass to finish within, so the
// app never gives up on an answer Overpass is still allowed to send."

/** Answers each ask with `respond` after `ms`, honouring the signal as fetch does. */
const answeringAfter = (ms: number, respond: () => Response): typeof globalThis.fetch => (_input, init) => {
  const s = init?.signal ?? undefined;
  if (s?.aborted) return Promise.reject(abortError());
  return new Promise<Response>((resolve, reject) => {
    s?.addEventListener("abort", () => { reject(abortError()); });
    setTimeout(() => { resolve(respond()); }, ms);
  });
};

interface WaitHarness {
  name: string;
  /** Gives up on `near` after `timeoutMs` and on `nearEach` after `manyTimeoutMs`; answers the three places after `answerMs`. */
  answeringAfter(timeoutMs: number, manyTimeoutMs: number, answerMs: number): PointsOfInterest;
  /** As above, never answering. */
  silent(timeoutMs: number, manyTimeoutMs: number): PointsOfInterest;
}

const waitHarnesses: WaitHarness[] = [
  {
    name: "overpass",
    answeringAfter: (t, many, ms) => overpass(answeringAfter(ms, json(threePointsAnswer)), t, quick, many),
    silent: (t, many) => overpass(silentFetch, t, quick, many),
  },
  {
    name: "fakePointsOfInterest",
    answeringAfter: (t, many, ms) => {
      const fake = fakePointsOfInterest(t, many);
      fake.answer((p) => (samePoint(p, arashiyamaPoint) ? [station, cafe] : samePoint(p, templePoint) ? [tenryuji] : []), ms);
      return fake;
    },
    silent: (t, many) => {
      const fake = fakePointsOfInterest(t, many);
      fake.answer([station], 60_000);
      return fake;
    },
  },
];

const timed = async (asking: Promise<unknown>) => {
  const started = Date.now();
  const settled = await asking.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  return { ...settled, ms: Date.now() - started };
};

describe.each(waitHarnesses)("$name waits longer for many places than for one", (h) => {
  it("uses an answer for many places that comes after the time for one place and before its own", async () => {
    const found = await h.answeringAfter(20, 2_000, 120).nearEach(threePoints, { names: "local" }, signal());
    expect(found).toHaveLength(3);
    expect(found[0]?.map((c) => c.providerId)).toContain("osm:N1001");
  });

  it("gives up on many places once their own time is up, not at the time for one place, with an error that is not an abort", async () => {
    const got = await timed(h.silent(20, 200).nearEach(threePoints, { names: "local" }, signal()));
    expect(got.ok).toBe(false);
    expect(got.ok ? undefined : got.error).toMatchObject({ name: "TimeoutError" });
    expect(String(got.ok ? "" : got.error)).toMatch(/did not answer/);
    expect(got.ms).toBeGreaterThanOrEqual(180);
  });

  // "every nearEach ask (one point or several)": an import of one new place is still a lookup of names.
  it("waits the time for many places when asked about a single place as many", async () => {
    const got = await timed(h.silent(20, 200).nearEach([arashiyamaPoint], { names: "local" }, signal()));
    expect(got.ok).toBe(false);
    expect(got.ms).toBeGreaterThanOrEqual(180);
  });

  // map.md, "A service that does not answer": "An import's own lookup, which its summary waits for,
  // keeps the 8 seconds, so a slow or unreachable service never holds the summary back"
  it("gives up on many places after the time for one ask when someone is waiting on the answer", async () => {
    const got = await timed(h.answeringAfter(20, 2_000, 300).nearEach([arashiyamaPoint, templePoint], { names: "local", waiting: true }, signal()));
    expect(got.ok).toBe(false);
    expect(got.ok ? undefined : got.error).toMatchObject({ name: "TimeoutError" });
    expect(got.ms).toBeLessThan(250);
  });

  it("still gives up on one place after the time for one place", async () => {
    const got = await timed(h.answeringAfter(20, 2_000, 300).near(arashiyamaPoint, { names: "local" }, signal()));
    expect(got.ok).toBe(false);
    expect(got.ok ? undefined : got.error).toMatchObject({ name: "TimeoutError" });
    expect(got.ms).toBeLessThan(250);
  });

  it("still rejects as aborted when the caller aborts many places first", async () => {
    const controller = new AbortController();
    const asked = h.silent(20, 200).nearEach(threePoints, { names: "local" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("how long the app waits by default", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("waits about 30 seconds for many places, a little longer than it asks Overpass to finish within", async () => {
    expect(MANY_TIMEOUT_MS).toBe(30_000);
    const query = await queryFor(threePoints);
    const asksWithinS = Number(/\[\s*timeout\s*:\s*(\d+)\s*\]/.exec(query)?.[1]);
    expect(asksWithinS).toBe(25);
    expect(MANY_TIMEOUT_MS).toBeGreaterThan(asksWithinS * 1000);
  });

  it.each([
    { name: "overpass", make: () => overpass(silentFetch) },
    {
      name: "fakePointsOfInterest",
      make: () => {
        const fake = fakePointsOfInterest();
        fake.answer([station], 10 * 60_000);
        return fake;
      },
    },
  ])("$name gives up on one place after about 8 seconds and on many after 30", async ({ make }) => {
    vi.useFakeTimers();
    const poi = make();
    const state = { one: "waiting", many: "waiting" };
    poi.near(arashiyamaPoint, { names: "local" }, signal()).then(() => (state.one = "answered"), (e: unknown) => (state.one = (e as Error).name));
    poi.nearEach(threePoints, { names: "local" }, signal()).then(() => (state.many = "answered"), (e: unknown) => (state.many = (e as Error).name));

    await vi.advanceTimersByTimeAsync(7_900);
    expect(state).toEqual({ one: "waiting", many: "waiting" });
    await vi.advanceTimersByTimeAsync(200);
    expect(state).toEqual({ one: "TimeoutError", many: "waiting" });
    await vi.advanceTimersByTimeAsync(MANY_TIMEOUT_MS - 8_100 - 100);
    expect(state.many).toBe("waiting");
    await vi.advanceTimersByTimeAsync(200);
    expect(state.many).toBe("TimeoutError");
  });
});

// ---- Street furniture and small amenities (spec/features/map.md, "Points of interest need no
// key": "Nor is street furniture and the small amenities found on any street, which a visit is
// never to ... They are left out of both services' answers, so they are never a candidate a lookup
// offers and never name a place. A thing Overpass knows by such a kind and also by a kind that
// counts (amenity=toilets and tourism=attraction) counts by the second"; photo-import.md,
// "Otherwise a new place"). The case: a public telephone under 30 m from a temple in Kurama named
// the place "電話" on a real trip, December 2026. Photon's side is in photon-poi.test.ts.

/** The kinds the spec names in words, as OpenStreetMap tags them. */
const LEFT_OUT = [
  "amenity=telephone", "amenity=toilets", "amenity=vending_machine", "amenity=parking", "amenity=parking_entrance", "amenity=bicycle_parking",
  "amenity=atm", "amenity=bench", "amenity=waste_basket", "amenity=recycling", "amenity=drinking_water", "amenity=shelter", "amenity=post_box",
  "amenity=charging_station", "amenity=fire_hydrant", "amenity=clock", "leisure=picnic_table", "tourism=information",
] as const;
const tagsOf = (tag: string): Record<string, string> => {
  const [key = "", value = ""] = tag.split("=");
  return { [key]: value, name: "Something" };
};

describe("kindOf: street furniture and small amenities", () => {
  it.each(LEFT_OUT)("is no kind for %s", (tag) => {
    expect(kindOf(tagsOf(tag))).toBeUndefined();
  });

  // Places people do go to stay candidates.
  it.each(["amenity=place_of_worship", "amenity=cafe", "amenity=bicycle_rental", "amenity=bus_station", "amenity=taxi", "tourism=attraction", "leisure=park"])("is still a kind for %s", (tag) => {
    expect(kindOf(tagsOf(tag))).toBe(tag);
  });

  it("reads toilets that are also an attraction as an attraction", () => {
    expect(kindOf({ amenity: "toilets", tourism: "attraction", name: "Golden toilet" })).toBe("tourism=attraction");
  });

  // The rule holds for every left-out amenity and every kind that counts under a later key.
  it("reads any left-out amenity that also has a kind that counts by the kind that counts", () => {
    const leftOutAmenity = fc.constantFrom(...LEFT_OUT.filter((t) => t.startsWith("amenity=")).map((t) => t.slice("amenity=".length)));
    const counting = fc.constantFrom(["tourism", "attraction"], ["tourism", "museum"], ["shop", "convenience"], ["leisure", "park"], ["historic", "monument"]);
    fc.assert(fc.property(leftOutAmenity, counting, (amenity, [key, value]) => {
      expect(kindOf({ amenity, [key]: value, name: "Something" })).toBe(`${key}=${value}`);
    }));
  });
});

describe("overpass: street furniture is never a candidate", () => {
  // At Kurama-dera's gate: a public telephone 10 m north of the point, and the temple's grounds,
  // an area the point lies in. Written by hand in Overpass's shape, as the other answers here.
  const kuramaGate = { lat: 35.1183, lng: 135.7712 };
  const kuramaAnswer = JSON.stringify({
    version: 0.6,
    generator: "Overpass API 0.7.62.5 1bd436f1",
    elements: [
      { type: "node", id: 8101, lat: kuramaGate.lat + 10 / 111_195, lon: kuramaGate.lng, tags: { amenity: "telephone", name: "電話", operator: "NTT西日本" } },
      { type: "area", id: 2400008001, tags: { amenity: "place_of_worship", name: "鞍馬寺", "name:en": "Kurama-dera", religion: "buddhist" } },
    ],
  });

  it("offers the temple the point lies in and not the telephone 10 m off", async () => {
    const { fetch } = recordingFetch(json(kuramaAnswer));
    const found = await overpass(fetch).near(kuramaGate, { names: "local" }, signal());
    expect(found).toEqual([{ name: "鞍馬寺", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W8001" }]);
  });

  it("leaves it out of an ask about many places too", async () => {
    const marker = (k: number) => ({ type: "sep", id: 1, tags: { i: String(k) } });
    const answer = JSON.stringify({ elements: [marker(0), ...(JSON.parse(kuramaAnswer) as { elements: unknown[] }).elements] });
    const { fetch } = recordingFetch(json(answer));
    const [found] = await overpass(fetch).nearEach([kuramaGate], { names: "local" }, signal());
    expect(found?.map((c) => c.name)).toEqual(["鞍馬寺"]);
  });

  // photo-import.md, "Otherwise a new place": names are only offered, so the temple is what is
  // offered; were one close candidate to name the place again, it would be the temple, not "電話".
  it("leaves the temple the only candidate offered, and the one a close candidate would name", async () => {
    const { fetch } = recordingFetch(json(kuramaAnswer));
    const found = await overpass(fetch).near(kuramaGate, { names: "local" }, signal());
    expect(chooseName(found)).toMatchObject({ kind: "choose", candidates: [{ name: "鞍馬寺", providerId: "osm:W8001" }] });
    expect(chooseName(found, "name-one-close")).toMatchObject({ kind: "named", candidate: { name: "鞍馬寺", providerId: "osm:W8001" } });
  });
});

// ---- The preload at import (the plan's "PR B addition: preload at import", revisions 1 and 2;
// spec/features/map.md, "Asking for many places at once", "A busy service", "Points of interest
// need no key"): Overpass is asked about up to 25 places in one query, the same query, endpoint and
// filters as the fallback's, but asked to finish within the seconds the import can still wait, and
// never asked again: busy means the import goes on without it at once.
//
//   interface Preloader { circles(points, options, serverSeconds: number, signal): Promise<PoiCircle[]> }
//   function overpassPreloader(send?: typeof fetch): Preloader
//   function fakePreloader(): Preloader & { calls; answer(found | (point) => Found[], after?); fail(error | undefined) }

describe("overpassPreloader", () => {
  it.each([7, 4, 1])("asks Overpass to finish within the %i s it is given", async (seconds) => {
    const { fetch, asked } = recordingFetch(json(threePointsAnswer));
    await overpassPreloader(fetch).circles(threePoints, { names: "local", waiting: true }, seconds, signal());
    expect(asked).toHaveLength(1);
    expect(asked[0]?.query).toContain(`[timeout:${String(seconds)}]`);
    expect(asked[0]?.query.match(/\[timeout:\d+\]/g)).toHaveLength(1);
  });

  it("sends the fallback's query to the fallback's endpoint, the server timeout aside", async () => {
    const fallback = recordingFetch(json(threePointsAnswer));
    await overpass(fallback.fetch).nearEach(threePoints, { names: "local" }, signal());
    const preload = recordingFetch(json(threePointsAnswer));
    await overpassPreloader(preload.fetch).circles(threePoints, { names: "local", waiting: true }, 7, signal());
    const sent = (a: Asked | undefined) => ({ url: a?.url.href, method: a?.method, fields: a?.fields, query: a?.query.replace(/\[timeout:\d+\]/, "[timeout:N]") });
    expect(sent(preload.asked[0])).toEqual(sent(fallback.asked[0]));
  });

  it("answers each place with a complete 100 m circle, what the fallback finds there", async () => {
    const { fetch } = recordingFetch(json(threePointsAnswer));
    const circles = await overpassPreloader(fetch).circles(threePoints, { names: "local", waiting: true }, 7, signal());
    const live = await overpass(recordingFetch(json(threePointsAnswer)).fetch).nearEach(threePoints, { names: "local" }, signal());
    expect(circles.map((c) => c.centre)).toEqual(threePoints);
    for (const c of circles) expect([c.radiusMeters, c.complete]).toEqual([100, true]);
    expect(circles.map((c) => c.answer)).toEqual(live);
  });

  // Revision 1, item 7: "A busy preload makes exactly one Overpass request, with no retry."
  it.each([429, 502, 503, 504])("makes exactly one request when Overpass answers %i, and rejects as busy", async (status) => {
    const { fetch, asked } = recordingFetch(inTurn(busy(status), json(threePointsAnswer)));
    const circles = overpassPreloader(fetch).circles(threePoints, { names: "local", waiting: true }, 7, signal());
    await expect(circles).rejects.toBeInstanceOf(BusyError);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(asked).toHaveLength(1);
  });

  it("makes one request whatever Retry-After asks, and rejects as busy", async () => {
    const { fetch, asked } = recordingFetch(inTurn(busy(429, { "Retry-After": "0" }), json(threePointsAnswer)));
    await expect(overpassPreloader(fetch).circles(threePoints, { names: "local", waiting: true }, 7, signal())).rejects.toMatchObject({ name: "BusyError" });
    expect(asked).toHaveLength(1);
  });

  it("rejects with an error, not as busy, on another failure, after one request", async () => {
    const { fetch, asked } = recordingFetch(() => new Response("Internal Server Error", { status: 500 }));
    const circles = overpassPreloader(fetch).circles(threePoints, { names: "local", waiting: true }, 7, signal());
    await expect(circles).rejects.toBeInstanceOf(Error);
    await expect(circles).rejects.not.toBeInstanceOf(BusyError);
    expect(asked).toHaveLength(1);
  });

  it("gives up when its signal aborts, rejecting with the abort", async () => {
    const controller = new AbortController();
    const circles = overpassPreloader(recordingFetch(json(threePointsAnswer)).fetch).circles(threePoints, { names: "local", waiting: true }, 7, controller.signal);
    controller.abort();
    await expect(circles).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("fakePreloader", () => {
  it("fails by default, so a preload nobody set up changes nothing", async () => {
    const pre = fakePreloader();
    await expect(pre.circles([arashiyamaPoint], { names: "local", waiting: true }, 7, signal())).rejects.toThrow("preload off");
    expect(pre.calls).toHaveLength(1);
  });

  it("answers as told, a complete circle however much it holds, and records each ask with its server timeout", async () => {
    const pre = fakePreloader();
    const many = Array.from({ length: 20 }, (_, i) => ({ ...cafe, name: `Café ${String(i)}`, providerId: `osm:N${String(9100 + i)}` }));
    pre.answer(many);
    const [circle] = await pre.circles([arashiyamaPoint], { names: "local", waiting: true }, 4, signal());
    expect(circle).toMatchObject({ centre: arashiyamaPoint, radiusMeters: 100, complete: true });
    expect(circle?.answer).toHaveLength(20);
    expect(pre.calls).toEqual([{ points: [arashiyamaPoint], options: { names: "local", waiting: true }, serverSeconds: 4 }]);
  });

  it("rejects the whole ask when told to fail, or when the answer throws for one of its points", async () => {
    const pre = fakePreloader();
    pre.answer((p) => {
      if (samePoint(p, templePoint)) throw Object.assign(new Error("Overpass is busy"), { name: "BusyError" });
      return [station];
    });
    await expect(pre.circles([arashiyamaPoint, templePoint], { names: "local", waiting: true }, 7, signal())).rejects.toMatchObject({ name: "BusyError" });
    pre.fail(new Error("down (test)"));
    await expect(pre.circles([arashiyamaPoint], { names: "local", waiting: true }, 7, signal())).rejects.toThrow("down (test)");
    pre.fail(undefined);
    expect((await pre.circles([arashiyamaPoint], { names: "local", waiting: true }, 7, signal()))[0]?.answer).toEqual([station]);
  });
});
