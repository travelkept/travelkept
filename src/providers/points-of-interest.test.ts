import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PoiCandidate } from "../domain";
import { fakePointsOfInterest, overpass, type PointsOfInterest } from "./index";

// spec/features/map.md, "Map provider" ("Points of interest need no key", "What is sent") and
// spec/features/photo-import.md, "Placing photos": once an import is saved, the app asks, one new
// place at a time, for named points of interest near the place's point (sights, restaurants,
// cafés, shops, parks, historic sites and stations) within 75 m, and the areas the point lies in.
// A candidate's distance is from the point to the nearest edge of the point of interest, and zero
// when the point lies inside its area. Its kind is kept as OpenStreetMap's tag ("amenity=cafe").
// Names are in the device's language when the data has a name in it, otherwise the place's own.
//
// Points of interest are one role behind one interface. The real one asks Overpass; the fake,
// with no network, stands in for it in the end-to-end tests. The same contract runs on both so
// the fake cannot drift (spec/implementation-guidelines.md, "Fakes are first-class").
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
//   interface PoiOptions { language: string } // the device's language, "en-GB", "zh-TW"
//   interface PointsOfInterest {
//     // Named points of interest within 75 m of `point`, and the areas it lies in (at 0 m), as
//     // PoiCandidate (src/domain): name, tag, distanceMeters, providerId ("osm:N123", "osm:W1",
//     // "osm:R1"). [] when there are none. Rejects with an error named "AbortError" once `signal`
//     // aborts, and with an error when the service fails or does not answer.
//     near(point: { lat: number; lng: number }, options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[]>
//   }
//     // Asking about many places at once (spec/features/map.md, "Asking for many places at once"):
//     // one ask of up to 10 points, answering one list per point, in the order of `points`, each
//     // holding only what is near that point. Rejects as `near` does; the whole ask fails together.
//     nearEach(points: { lat: number; lng: number }[], options: PoiOptions, signal: AbortSignal): Promise<PoiCandidate[][]>
//   }
//   // Overpass: POST to https://overpass-api.de/api/interpreter, one query. Given up on after
//   // `timeoutMs` (about 8 s by default). A busy Overpass fails with an error named "BusyError";
//   // no error keeps what the service wrote back, only its status code at most ("A busy service").
//   function overpass(fetch?: typeof globalThis.fetch, timeoutMs?: number): PointsOfInterest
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
//   function fakePointsOfInterest(timeoutMs?: number): FakePointsOfInterest // finds nothing until told
//
// In the development server's e2e mode, src/main.tsx uses fakePointsOfInterest(3000) and puts it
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

const station: PoiCandidate = { name: "Arashiyama Station", tag: "railway=station", distanceMeters: 18, providerId: "osm:N1001" };
const cafe: PoiCandidate = { name: "% Arabica Kyoto Arashiyama", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N1002" };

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
function recordingFetch(respond: () => Response) {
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
      setTimeout(() => { resolve(respond()); }, 5);
    });
  };
  return { fetch, asked };
}

/** Every number written in a query. */
const numbersIn = (query: string) => [...query.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

interface Harness {
  name: string;
  /** Points of interest that find the station and the café, among others, in English. */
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

describe.each([overpassHarness(), fakeHarness()])("PointsOfInterest contract: $name", (h) => {
  it("answers candidates, each with a name, a kind as a tag, a distance and an identifier naming the provider", async () => {
    const found = await h.answering().near(arashiyamaPoint, { language: "en-GB" }, signal());
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) {
      expect(c.name).not.toBe("");
      expect(c.tag).toMatch(/^[a-z_:]+=[^=\s]+$/);
      expect(c.distanceMeters).toBeGreaterThanOrEqual(0);
      expect(c.distanceMeters).toBeLessThanOrEqual(75);
      expect(c.providerId).toMatch(/^[a-z]+:\S+$/);
    }
  });

  it("finds the station 18 m off and the café 22 m off, in the device's language", async () => {
    const found = await h.answering().near(arashiyamaPoint, { language: "en-GB" }, signal());
    const st = found.find((c) => c.providerId === "osm:N1001");
    expect(st?.name).toBe("Arashiyama Station");
    expect(st?.tag).toMatch(/^(railway|public_transport)=station$/);
    expect(Math.abs((st?.distanceMeters ?? -99) - 18)).toBeLessThan(1);
    const cf = found.find((c) => c.providerId === "osm:N1002");
    expect(cf).toMatchObject({ name: "% Arabica Kyoto Arashiyama", tag: "amenity=cafe" });
    expect(Math.abs((cf?.distanceMeters ?? -99) - 22)).toBeLessThan(1);
  });

  // "What is sent": "each new place's point ... and how far to look".
  it("sends the place's point", async () => {
    await h.answering().near(arashiyamaPoint, { language: "en-GB" }, signal());
    const sent = h.sentNumbers();
    expect(sent.some((n) => Math.abs(n - arashiyamaPoint.lat) < 1e-5)).toBe(true);
    expect(sent.some((n) => Math.abs(n - arashiyamaPoint.lng) < 1e-5)).toBe(true);
  });

  // "With no candidates, the place stays unnamed": nothing near is an answer, not a failure.
  it("answers no candidates, not an error, when nothing is near", async () => {
    await expect(h.findingNothing().near({ lat: 35.03, lng: 135.65 }, { language: "en" }, signal())).resolves.toEqual([]);
  });

  it("rejects as aborted when the ask is aborted after it was made", async () => {
    const controller = new AbortController();
    const asked = h.answering().near(arashiyamaPoint, { language: "en" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects as aborted when asked with a signal already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(h.answering().near(arashiyamaPoint, { language: "en" }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  // "A service that fails ... leaves the place it was asked about ... unnamed, and the summary shows the error".
  it("rejects when the service fails, not with nothing found", async () => {
    await expect(h.failing().near(arashiyamaPoint, { language: "en" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

describe("overpass", () => {
  const ask = (body: string, point: { lat: number; lng: number }, language = "en-GB") => {
    const { fetch } = recordingFetch(json(body));
    return overpass(fetch).near(point, { language }, signal());
  };
  const byId = (found: PoiCandidate[]) => new Map(found.map((c) => [c.providerId, c]));

  it("reads every named point of interest around the point, and not the ward it lies in", async () => {
    const found = await ask(arashiyamaAnswer, arashiyamaPoint);
    expect(found.map((c) => c.providerId).sort()).toEqual(["osm:N1001", "osm:N1002", "osm:N1003", "osm:W2001"]);
    const got = byId(found);
    expect(got.get("osm:N1003")).toMatchObject({ name: "ローソン 嵐山駅前店", tag: "shop=convenience" });
    expect(got.get("osm:W2001")).toMatchObject({ name: "Arashiyama Park", tag: "leisure=park" });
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
    expect(got.get("osm:W4001")).toEqual({ name: "Tenryū-ji", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W4001" });
    expect(got.get("osm:R5001")).toMatchObject({ name: "Arashiyama", tag: "historic=district", distanceMeters: 0 });
    expect(Math.abs((got.get("osm:N5101")?.distanceMeters ?? -99) - 30)).toBeLessThan(1);
  });

  it("gives a garden the point lies in once, at 0 m, though Overpass gives both its way and its area", async () => {
    const found = await ask(gardenAnswer, gardenPoint);
    expect(found).toEqual([{ name: "Okochi Sanso Garden", tag: "leisure=garden", distanceMeters: 0, providerId: "osm:W6001" }]);
  });

  // "Names are in the device's language when the data has a name in it, otherwise the place's own
  // name, as the map's labels are" (map.md, "Labels in the device's language": Chinese tries the
  // locale's script first, then Chinese in general).
  it.each([
    ["en-GB", "Arashiyama Station", "% Arabica Kyoto Arashiyama"],
    ["zh-TW", "嵐山站", "% Arabica 京都岚山"],
    ["zh-CN", "岚山站", "% Arabica 京都岚山"],
    ["ja-JP", "嵐山駅", "% Arabica 京都嵐山"],
    ["fr-FR", "嵐山駅", "% Arabica 京都嵐山"],
  ])("names places in %s where the data has it, else in their own names", async (language, stationName, cafeName) => {
    const got = byId(await ask(arashiyamaAnswer, arashiyamaPoint, language));
    expect(got.get("osm:N1001")?.name).toBe(stationName);
    expect(got.get("osm:N1002")?.name).toBe(cafeName);
    // A shop named only in its own language keeps that name.
    expect(got.get("osm:N1003")?.name).toBe("ローソン 嵐山駅前店");
  });

  it("finds nothing where Overpass answers nothing", async () => {
    await expect(ask(emptyAnswer, { lat: 35.03, lng: 135.65 })).resolves.toEqual([]);
  });

  // "Points of interest need no key. By default they are Overpass (overpass-api.de)."
  it("posts one query to Overpass's public interpreter, with no key", async () => {
    const { fetch, asked } = recordingFetch(json(arashiyamaAnswer));
    await overpass(fetch).near(arashiyamaPoint, { language: "en" }, signal());
    expect(asked).toHaveLength(1);
    expect(asked[0]?.method).toBe("POST");
    expect(asked[0]?.url.origin).toBe("https://overpass-api.de");
    expect(asked[0]?.url.pathname).toBe("/api/interpreter");
    expect([...(asked[0]?.url.searchParams.keys() ?? [])]).toEqual([]);
  });

  // "What is sent": the point and how far to look, nothing else about the trip: the query is the
  // same whatever the device's language, names being chosen on the device.
  it("asks within 75 m of the point and for the areas it lies in, the same query in any language", async () => {
    const { fetch, asked } = recordingFetch(json(arashiyamaAnswer));
    const poi = overpass(fetch);
    await poi.near(arashiyamaPoint, { language: "en-GB" }, signal());
    await poi.near(arashiyamaPoint, { language: "zh-TW" }, signal());
    const [first, second] = asked;
    expect(first?.query).toMatch(/around:\s*75\s*,/);
    expect(first?.query).toMatch(/is_in/);
    expect(second?.query).toBe(first?.query);
    // A form body carries the query alone.
    if ((first?.fields.length ?? 0) > 0) expect(first?.fields).toEqual(["data"]);
  });

  // "A failed lookup is said in one plain sentence ... with the service's status code at most;
  // what the service wrote back is never shown, nor kept in the error".
  it("rejects with an error giving at most the status code, never what Overpass wrote back", async () => {
    const { fetch } = recordingFetch(() => new Response("<html><body>Internal error: out of memory (test)</body></html>", { status: 500 }));
    const asking = overpass(fetch, undefined, quick).near(arashiyamaPoint, { language: "en" }, signal());
    await expect(asking).rejects.toThrow(/500/);
    await expect(asking).rejects.not.toThrow(/out of memory|\(test\)|<html>/);
  });

  // spec/features/map.md, "A busy service".
  describe("when Overpass is busy", () => {
    it.each([429, 502, 503, 504])("asks again after a %i, and answers what a later ask finds", async (status) => {
      const { fetch, asked } = recordingFetch(inTurn(busy(status), busy(status), json(arashiyamaAnswer)));
      const got = await overpass(fetch, undefined, quick).near(arashiyamaPoint, { language: "en" }, signal());
      expect(got.map((c) => c.providerId)).toContain("osm:N1001");
      expect(asked).toHaveLength(3);
    });

    // "what the service wrote back is never shown, nor kept in the error, since it is long, in
    // English, and says nothing the user can act on".
    it("gives up after a few asks, with a busy error keeping none of what Overpass wrote back", async () => {
      const { fetch, asked } = recordingFetch(busy(502));
      const asking = overpass(fetch, undefined, quick).near(arashiyamaPoint, { language: "en" }, signal());
      await expect(asking).rejects.toMatchObject({ name: "BusyError" });
      await expect(asking).rejects.not.toThrow(/at capacity|\(test\)/);
      expect(asked).toHaveLength(3);
    });

    it("waits as long as Retry-After asks, in place of its own pause", async () => {
      const { fetch, asked } = recordingFetch(inTurn(busy(503, { "Retry-After": "0.05" }), json(emptyAnswer)));
      const started = Date.now();
      // Its own pause would be far longer than the test's time.
      await overpass(fetch, undefined, { backoffMs: [60_000], mostWaitMs: 1000 }).near(arashiyamaPoint, { language: "en" }, signal());
      expect(Date.now() - started).toBeGreaterThanOrEqual(45);
      expect(asked).toHaveLength(2);
    });

    it("gives up at once when Retry-After asks for longer than it waits", async () => {
      const { fetch, asked } = recordingFetch(busy(429, { "Retry-After": "120" }));
      await expect(overpass(fetch, undefined, quick).near(arashiyamaPoint, { language: "en" }, signal())).rejects.toMatchObject({ name: "BusyError" });
      expect(asked).toHaveLength(1);
    });

    it("does not ask again after an error that is not busyness", async () => {
      const { fetch, asked } = recordingFetch(() => new Response("bad query (test)", { status: 400 }));
      const asking = overpass(fetch, undefined, quick).near(arashiyamaPoint, { language: "en" }, signal());
      await expect(asking).rejects.toThrow(/400/);
      await expect(asking).rejects.not.toThrow(/bad query/);
      await expect(asking).rejects.not.toMatchObject({ name: "BusyError" });
      expect(asked).toHaveLength(1);
    });

    it("rejects as aborted when aborted while it waits to ask again", async () => {
      const { fetch, asked } = recordingFetch(busy(503));
      const controller = new AbortController();
      const asking = overpass(fetch, undefined, { backoffMs: [60_000], mostWaitMs: 120_000 }).near(arashiyamaPoint, { language: "en" }, controller.signal);
      await expect.poll(() => asked.length).toBe(1);
      await new Promise((r) => setTimeout(r, 20));
      controller.abort();
      await expect(asking).rejects.toMatchObject({ name: "AbortError" });
      expect(asked).toHaveLength(1);
    });

    it("asks nothing more of the same place than its point and how far to look", async () => {
      const { fetch, asked } = recordingFetch(inTurn(busy(504), json(emptyAnswer)));
      await overpass(fetch, undefined, quick).near(arashiyamaPoint, { language: "en" }, signal());
      expect(asked.map((a) => a.url.origin)).toEqual(["https://overpass-api.de", "https://overpass-api.de"]);
      expect(asked[1]?.query).toBe(asked[0]?.query);
    });
  });

  // Overpass answers 200 with a "remark" when the query ran out of time or memory on its side,
  // with whatever it had found by then: that is a failure, not the answer. The remark is what the
  // service wrote back, so it is not kept in the error (map.md, "A busy service").
  it("rejects when Overpass's answer says the query failed on its side, without its remark", async () => {
    const answer = { ...(JSON.parse(arashiyamaAnswer) as object), remark: "runtime error: Query timed out in \"query\" at line 1 after 26 seconds." };
    const { fetch } = recordingFetch(json(JSON.stringify(answer)));
    const asking = overpass(fetch).near(arashiyamaPoint, { language: "en" }, signal());
    await expect(asking).rejects.toBeInstanceOf(Error);
    await expect(asking).rejects.not.toThrow(/runtime error|Query timed out/);
  });

  it("rejects when the answer is not Overpass's", async () => {
    const { fetch } = recordingFetch(json(JSON.stringify({ message: "unexpected" })));
    await expect(overpass(fetch).near(arashiyamaPoint, { language: "en" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

describe("fakePointsOfInterest", () => {
  it("finds nothing until told what to answer", async () => {
    await expect(fakePointsOfInterest().near(arashiyamaPoint, { language: "en" }, signal())).resolves.toEqual([]);
  });

  it("records every ask: its points and the language", async () => {
    const fake = fakePointsOfInterest();
    await fake.near(arashiyamaPoint, { language: "zh-TW" }, signal());
    await fake.nearEach([templePoint, gardenPoint], { language: "en-GB" }, signal());
    expect(fake.calls).toEqual([
      { points: [arashiyamaPoint], options: { language: "zh-TW" } },
      { points: [templePoint, gardenPoint], options: { language: "en-GB" } },
    ]);
  });

  it("answers each point of an ask by a function of the point, when told one", async () => {
    const fake = fakePointsOfInterest();
    fake.answer((p) => (p.lat === templePoint.lat ? [cafe] : [station]));
    await expect(fake.nearEach([arashiyamaPoint, templePoint], { language: "en" }, signal())).resolves.toEqual([[station], [cafe]]);
    await expect(fake.near(templePoint, { language: "en" }, signal())).resolves.toEqual([cafe]);
  });

  // One Overpass query fails together, so the fake's ask does too.
  it("rejects the whole ask when the function throws for any of its points", async () => {
    const fake = fakePointsOfInterest();
    const busy = Object.assign(new Error("busy (test)"), { name: "BusyError" });
    fake.answer((p) => {
      if (p.lat === templePoint.lat) throw busy;
      return [station];
    });
    await expect(fake.nearEach([arashiyamaPoint, templePoint], { language: "en" }, signal())).rejects.toBe(busy);
    expect(fake.calls).toHaveLength(1);
  });

  it("answers the same candidates for every point when told a list", async () => {
    const fake = fakePointsOfInterest();
    fake.answer([station]);
    await expect(fake.nearEach([arashiyamaPoint, templePoint, gardenPoint], { language: "en" }, signal())).resolves.toEqual([[station], [station], [station]]);
  });

  it("keeps what was set when each ask was made, so an older slow answer can arrive after a newer one", async () => {
    const fake = fakePointsOfInterest();
    fake.answer([station], 50);
    const older = fake.near(arashiyamaPoint, { language: "en" }, signal());
    fake.answer([cafe], 0);
    const newer = fake.near(arashiyamaPoint, { language: "en" }, signal());
    const order: string[] = [];
    await Promise.all([older.then((r) => order.push(r[0]?.name ?? "")), newer.then((r) => order.push(r[0]?.name ?? ""))]);
    expect(order).toEqual([cafe.name, station.name]);
  });

  it("stops failing once told to", async () => {
    const fake = fakePointsOfInterest();
    fake.answer([station]);
    fake.fail(new Error("down (test)"));
    await expect(fake.near(arashiyamaPoint, { language: "en" }, signal())).rejects.toThrow("down (test)");
    fake.fail(undefined);
    await expect(fake.near(arashiyamaPoint, { language: "en" }, signal())).resolves.toEqual([station]);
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
    const asked = make().near(arashiyamaPoint, { language: "en" }, signal());
    await expect(asked).rejects.toThrow(/did not answer/);
    await expect(asked).rejects.not.toMatchObject({ name: "AbortError" });
  });

  it("still rejects as aborted when the caller aborts first", async () => {
    const controller = new AbortController();
    const asked = make().near(arashiyamaPoint, { language: "en" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });
});

// ---- Asking about many places at once (spec/features/map.md, "Asking for many places at once"):
// "Looking up names for several places ... asks Overpass about up to 10 places in one ask, one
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
const tenryuji: PoiCandidate = { name: "Tenryū-ji", tag: "amenity=place_of_worship", distanceMeters: 0, providerId: "osm:W4001" };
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

describe.each([overpassEachHarness(), fakeEachHarness()])("PointsOfInterest.nearEach contract: $name", (h) => {
  it("answers one list per place, in the order asked, each with only what is near that place", async () => {
    const found = await h.threePlaces().nearEach(threePoints, { language: "en-GB" }, signal());
    expect(found).toHaveLength(3);
    const [first, middle, last] = found;
    const st = first?.find((c) => c.providerId === "osm:N1001");
    expect(st?.name).toBe("Arashiyama Station");
    expect(Math.abs((st?.distanceMeters ?? -99) - 18)).toBeLessThan(1);
    expect(first?.map((c) => c.providerId)).not.toContain("osm:W4001");
    // "With no candidates, the place stays unnamed": nothing near is an answer, not a failure.
    expect(middle).toEqual([]);
    expect(last?.find((c) => c.providerId === "osm:W4001")).toMatchObject({ name: "Tenryū-ji", distanceMeters: 0 });
    expect(last?.map((c) => c.providerId)).not.toContain("osm:N1001");
  });

  // "A busy service is asked once for many places, not once per place."
  it("asks once for all the places", async () => {
    await h.threePlaces().nearEach(threePoints, { language: "en-GB" }, signal());
    expect(h.asks()).toBe(1);
  });

  // "What is sent": "each new place's point ... and how far to look, several places to an ask".
  it("sends every place's point", async () => {
    await h.threePlaces().nearEach(threePoints, { language: "en-GB" }, signal());
    const sent = h.sentNumbers();
    for (const p of threePoints) {
      expect(sent.some((n) => Math.abs(n - p.lat) < 1e-5)).toBe(true);
      expect(sent.some((n) => Math.abs(n - p.lng) < 1e-5)).toBe(true);
    }
  });

  it("rejects as aborted when the ask is aborted after it was made", async () => {
    const controller = new AbortController();
    const asked = h.threePlaces().nearEach(threePoints, { language: "en" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects when the service fails, for every place together, not with nothing found", async () => {
    await expect(h.failing().nearEach(threePoints, { language: "en" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

describe("overpass asking about many places at once", () => {
  /** Every `around` search in a query, with where it is and the point it is around. */
  const aroundsIn = (query: string) => [...query.matchAll(/around:\s*(\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/g)].map((m) => ({ at: m.index, meters: Number(m[1]), lat: Number(m[2]), lng: Number(m[3]) }));
  /** Where the marker of place `k` is in the query, or -1. */
  const markerAt = (query: string, k: number) => query.search(new RegExp(`make\\s+sep\\s+i\\s*=\\s*"?${String(k)}"?\\s*;\\s*out\\s*;`));

  it("posts one query holding, after each place's marker, the search within 75 m of that place and what it lies in", async () => {
    const { fetch, asked } = recordingFetch(json(threePointsAnswer));
    await overpass(fetch).nearEach(threePoints, { language: "en" }, signal());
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
      // One search around the place: every clause of it at the place's point, 75 m out.
      expect(own.length).toBeGreaterThan(0);
      for (const a of own) expect(a).toMatchObject({ meters: 75, lat: p.lat, lng: p.lng });
      expect(query.slice(start, end)).toMatch(new RegExp(`is_in\\(\\s*${String(p.lat)}\\s*,\\s*${String(p.lng)}\\s*\\)`));
    });
    // No search around anything but the places asked about.
    for (const a of arounds) expect(threePoints.some((p) => p.lat === a.lat && p.lng === a.lng)).toBe(true);
  });

  it("reads each place's distances from its own point", async () => {
    const { fetch } = recordingFetch(json(threePointsAnswer));
    const [first, , last] = await overpass(fetch).nearEach(threePoints, { language: "en-GB" }, signal());
    const byId = (found: PoiCandidate[] | undefined) => new Map((found ?? []).map((c) => [c.providerId, c]));
    // The park's nearest edge is 40 m from the Arashiyama point; the garden sight 30 m from the temple's.
    expect(Math.abs((byId(first).get("osm:W2001")?.distanceMeters ?? -99) - 40)).toBeLessThan(1);
    expect(Math.abs((byId(last).get("osm:N5101")?.distanceMeters ?? -99) - 30)).toBeLessThan(1);
    expect(byId(last).get("osm:R5001")).toMatchObject({ name: "Arashiyama", distanceMeters: 0 });
    // The ward the Arashiyama point lies in is no point of interest, there as alone.
    expect([...byId(first).keys()].sort()).toEqual(["osm:N1001", "osm:N1002", "osm:N1003", "osm:W2001"]);
  });

  it("names places in the device's language, the query the same in any language", async () => {
    const { fetch, asked } = recordingFetch(json(threePointsAnswer));
    const poi = overpass(fetch);
    const [inChinese] = await poi.nearEach(threePoints, { language: "zh-TW" }, signal());
    await poi.nearEach(threePoints, { language: "en-GB" }, signal());
    expect(inChinese?.find((c) => c.providerId === "osm:N1001")?.name).toBe("嵐山站");
    expect(asked[1]?.query).toBe(asked[0]?.query);
  });

  // An answer missing a place's marker cannot be read back place by place: taking it as "nothing
  // found" would end that place's lookup silently (spec/principles.md), so it is a failure.
  it("rejects an answer that does not hold every place's marker", async () => {
    const { fetch } = recordingFetch(json(arashiyamaAnswer));
    await expect(overpass(fetch).nearEach(threePoints, { language: "en" }, signal())).rejects.toBeInstanceOf(Error);
  });

  // map.md, "A busy service": "Each ask then asks again ... after three asks ... the ask fails as busy."
  it("asks again, the same query, when Overpass is busy, and answers what the later ask finds", async () => {
    const { fetch, asked } = recordingFetch(inTurn(busy(429), json(threePointsAnswer)));
    const found = await overpass(fetch, undefined, quick).nearEach(threePoints, { language: "en" }, signal());
    expect(found).toHaveLength(3);
    expect(asked).toHaveLength(2);
    expect(asked[1]?.query).toBe(asked[0]?.query);
  });

  it("fails as busy, keeping none of what Overpass wrote back, once it stays busy", async () => {
    const { fetch, asked } = recordingFetch(busy(503));
    const asking = overpass(fetch, undefined, quick).nearEach(threePoints, { language: "en" }, signal());
    await expect(asking).rejects.toMatchObject({ name: "BusyError" });
    await expect(asking).rejects.not.toThrow(/at capacity|\(test\)/);
    expect(asked).toHaveLength(3);
  });

  it("fails at once on another error, giving at most its status code", async () => {
    const { fetch, asked } = recordingFetch(() => new Response("Internal error: out of memory (test)", { status: 500 }));
    const asking = overpass(fetch, undefined, quick).nearEach(threePoints, { language: "en" }, signal());
    await expect(asking).rejects.toThrow(/500/);
    await expect(asking).rejects.not.toThrow(/out of memory|\(test\)/);
    await expect(asking).rejects.not.toMatchObject({ name: "BusyError" });
    expect(asked).toHaveLength(1);
  });

  it("is given up on as any ask is, with an error that is not an abort", async () => {
    const asked = overpass(silentFetch, 30).nearEach(threePoints, { language: "en" }, signal());
    await expect(asked).rejects.toMatchObject({ name: "TimeoutError" });
  });
});
