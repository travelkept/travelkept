import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { fakeCityLookup, photonCity, photonPacer, photonPointsOfInterest, type CityLookup } from "./index";

// The city a place lies in, for the image a trip is shared as (spec/features/sharing.md, written in
// this change from the PR 6 plan; spec/features/map.md, "What is sent", which this change extends:
// the city lookup sends each ticked place's point, no names, no photos). One role behind one
// interface: Photon's /reverse is the real one (its city, else town, else village, else county,
// in the app-wide choice of names, map.md "Labels in the local language"); the fake stands in for it
// in the end-to-end tests. The same contract runs on both (spec/implementation-guidelines.md,
// "Fakes are first-class"). The real one is given a stand-in for fetch, so no test reaches the network.
//
// Signatures, exported from src/providers/index.ts:
//
//   interface CityOptions { names: NameLanguage }
//   interface CityLookup {
//     // The city at `point`, or undefined when the service knows none. Rejects with an error named
//     // "AbortError" once `signal` aborts, and with an error when the service fails or does not answer.
//     cityAt(point: { lat: number; lng: number }, options: CityOptions, signal: AbortSignal): Promise<string | undefined>;
//   }
//   function photonCity(fetch?: typeof globalThis.fetch, timeoutMs?: number): CityLookup
//   interface FakeCityLookup extends CityLookup {
//     readonly calls: readonly { point: { lat: number; lng: number }; options: CityOptions }[];
//     // What every later ask finds, answered `afterMs` later (default 0); a function answers per point.
//     answer(found: string | undefined | ((point: { lat: number; lng: number }) => string | undefined), afterMs?: number): void;
//     fail(error: Error | undefined): void;   // every later ask rejects with it; undefined undoes that
//   }
//   function fakeCityLookup(found?: string, timeoutMs?: number): FakeCityLookup   // finds nothing until told
//
// In the development server's e2e mode, src/main.tsx uses fakeCityLookup() and puts it on
// `window.cityLookup`, as it does the other fakes.

/** Photon's /reverse at the Ozuru udon shop in Arashiyama, recorded in December 2026: in 京都市. */
const ozuruAnswer = readFileSync(new URL("../../tests/fixtures/place-search/photon-reverse-ozuru.json", import.meta.url), "utf8");
const ozuruPoint = { lat: 35.0174538, lng: 135.6765752 };

/** A constructed Photon answer whose one feature carries these address fields. */
const answerWith = (properties: Record<string, string>) =>
  JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { osm_type: "N", osm_id: 1, osm_key: "place", osm_value: "house", type: "house", country: "日本", ...properties }, geometry: { type: "Point", coordinates: [139.1, 35.2] } }] });
const emptyAnswer = JSON.stringify({ type: "FeatureCollection", features: [] });

const abortError = () => new DOMException("The operation was aborted.", "AbortError");
const json = (body: string) => () => new Response(body, { status: 200, headers: { "content-type": "application/json" } });

function recordingFetch(respond: () => Response) {
  const asked: URL[] = [];
  const fetch: typeof globalThis.fetch = (input, init) => {
    asked.push(new URL(input instanceof Request ? input.url : input.toString()));
    const signal = init?.signal ?? undefined;
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise<Response>((resolve, reject) => {
      signal?.addEventListener("abort", () => { reject(abortError()); });
      setTimeout(() => { resolve(respond()); }, 5);
    });
  };
  return { fetch, asked };
}

interface Harness {
  name: string;
  answering(): CityLookup;
  findingNothing(): CityLookup;
  failing(): CityLookup;
  sent(): { point: { lat: number; lng: number } | undefined; names: string | undefined };
}

function photonHarness(): Harness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: () => Response) => {
    recording = recordingFetch(respond);
    return photonCity(recording.fetch);
  };
  return {
    name: "photonCity",
    answering: () => make(json(ozuruAnswer)),
    findingNothing: () => make(json(emptyAnswer)),
    failing: () => make(() => new Response("Bad Gateway", { status: 502 })),
    sent: () => {
      const last = recording.asked.at(-1);
      const lat = last?.searchParams.get("lat");
      const lon = last?.searchParams.get("lon");
      return { point: lat && lon ? { lat: Number(lat), lng: Number(lon) } : undefined, names: last?.searchParams.get("lang") ?? undefined };
    },
  };
}

function fakeHarness(): Harness {
  let fake = fakeCityLookup();
  return {
    name: "fakeCityLookup",
    answering: () => {
      fake = fakeCityLookup("京都市");
      return fake;
    },
    findingNothing: () => {
      fake = fakeCityLookup();
      return fake;
    },
    failing: () => {
      fake = fakeCityLookup("京都市");
      fake.fail(new Error("the service is down (test)"));
      return fake;
    },
    sent: () => {
      const call = fake.calls.at(-1);
      return { point: call?.point, names: call?.options.names };
    },
  };
}

const signal = () => new AbortController().signal;

describe.each([photonHarness(), fakeHarness()])("CityLookup contract: $name", (h) => {
  it("answers the city the point lies in", async () => {
    await expect(h.answering().cityAt(ozuruPoint, { names: "local" }, signal())).resolves.toBe("京都市");
  });

  // map.md, "What is sent": the point, and the names asked for; nothing about the trip.
  it("sends the point and the names asked for", async () => {
    await h.answering().cityAt(ozuruPoint, { names: "local" }, signal());
    const sent = h.sent();
    expect(sent.point?.lat).toBeCloseTo(ozuruPoint.lat, 5);
    expect(sent.point?.lng).toBeCloseTo(ozuruPoint.lng, 5);
    expect(sent.names).toBe(h.name === "photonCity" ? "default" : "local");
  });

  it("answers no city, not an error, when the service knows none", async () => {
    await expect(h.findingNothing().cityAt({ lat: 0, lng: -30 }, { names: "local" }, signal())).resolves.toBeUndefined();
  });

  it("rejects as aborted when the lookup is aborted after it was asked", async () => {
    const controller = new AbortController();
    const asked = h.answering().cityAt(ozuruPoint, { names: "local" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects as aborted when asked with a signal already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(h.answering().cityAt(ozuruPoint, { names: "local" }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  // sharing.md: a failed lookup leaves the place's city unknown ("City not known for N places"); it
  // is a failure, not "no city".
  it("rejects when the service fails, not with no city", async () => {
    await expect(h.failing().cityAt(ozuruPoint, { names: "local" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

describe("photonCity", () => {
  const ask = (body: string) => {
    const { fetch } = recordingFetch(json(body));
    return photonCity(fetch).cityAt({ lat: 35.2, lng: 139.1 }, { names: "local" }, signal());
  };

  it("asks Photon's public /reverse, with no key", async () => {
    const { fetch, asked } = recordingFetch(json(ozuruAnswer));
    await photonCity(fetch).cityAt(ozuruPoint, { names: "local" }, signal());
    expect(asked[0]?.origin).toBe("https://photon.komoot.io");
    expect(asked[0]?.pathname).toBe("/reverse");
  });

  it("sends the point and the language, and nothing naming a place, a trip or a photo", async () => {
    const { fetch, asked } = recordingFetch(json(ozuruAnswer));
    await photonCity(fetch).cityAt(ozuruPoint, { names: "local" }, signal());
    const keys = [...new Set(asked[0]?.searchParams.keys())];
    expect(keys).toEqual(expect.arrayContaining(["lat", "lon", "lang"]));
    for (const key of keys) expect(["lat", "lon", "lang", "limit", "radius", "layer"]).toContain(key);
    expect(asked).toHaveLength(1);
  });

  it("takes the city from a recorded answer, in the place's own names", async () => {
    await expect(ask(ozuruAnswer)).resolves.toBe("京都市");
  });

  it.each<[string, Record<string, string>, string]>([
    ["the town when there is no city", { town: "箱根町", county: "足柄下郡" }, "箱根町"],
    ["the village when there is no city or town", { village: "白川村", county: "大野郡" }, "白川村"],
    ["the county when there is nothing nearer", { county: "足柄下郡", state: "神奈川県" }, "足柄下郡"],
    ["the city before a town or a county", { city: "小田原市", town: "箱根町", county: "足柄下郡" }, "小田原市"],
  ])("answers %s", async (_, properties, city) => {
    await expect(ask(answerWith(properties))).resolves.toBe(city);
  });

  it("answers no city where the answer has only a state and a country", async () => {
    await expect(ask(answerWith({ state: "神奈川県" }))).resolves.toBeUndefined();
  });

  it("answers no city where Photon answers nothing", async () => {
    await expect(ask(emptyAnswer)).resolves.toBeUndefined();
  });

  it("rejects, saying what Photon answered, when it answers with an error", async () => {
    const { fetch } = recordingFetch(() => new Response("Bad Gateway", { status: 502 }));
    await expect(photonCity(fetch).cityAt(ozuruPoint, { names: "local" }, signal())).rejects.toThrow(/502/);
  });

  it("rejects when Photon's answer is not a list of places", async () => {
    const { fetch } = recordingFetch(json(JSON.stringify({ message: "unexpected" })));
    await expect(photonCity(fetch).cityAt(ozuruPoint, { names: "local" }, signal())).rejects.toBeInstanceOf(Error);
  });

  // Offline, fetch rejects: a failure, so the city stays unknown.
  it("rejects when the network is not there", async () => {
    const offline: typeof globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
    await expect(photonCity(offline).cityAt(ozuruPoint, { names: "local" }, signal())).rejects.toBeInstanceOf(Error);
  });
});

describe("fakeCityLookup", () => {
  it("finds nothing until told what to answer", async () => {
    await expect(fakeCityLookup().cityAt(ozuruPoint, { names: "local" }, signal())).resolves.toBeUndefined();
  });

  it("answers per point when told to", async () => {
    const fake = fakeCityLookup();
    fake.answer((p) => (p.lat > 35 ? "京都市" : "大阪市"));
    await expect(fake.cityAt(ozuruPoint, { names: "local" }, signal())).resolves.toBe("京都市");
    await expect(fake.cityAt({ lat: 34.69, lng: 135.5 }, { names: "local" }, signal())).resolves.toBe("大阪市");
  });

  it("records every ask, in order", async () => {
    const fake = fakeCityLookup("京都市");
    await fake.cityAt(ozuruPoint, { names: "local" }, signal());
    await fake.cityAt({ lat: 34.69, lng: 135.5 }, { names: "local" }, signal());
    expect(fake.calls.map((c) => c.point)).toEqual([ozuruPoint, { lat: 34.69, lng: 135.5 }]);
  });

  it("stops failing once told to", async () => {
    const fake = fakeCityLookup("京都市");
    fake.fail(new Error("down (test)"));
    await expect(fake.cityAt(ozuruPoint, { names: "local" }, signal())).rejects.toThrow("down (test)");
    fake.fail(undefined);
    await expect(fake.cityAt(ozuruPoint, { names: "local" }, signal())).resolves.toBe("京都市");
  });
});

// map.md, "A service that does not answer": given up on after about 8 seconds, as a failure.
const silentFetch: typeof globalThis.fetch = () => new Promise<Response>(() => undefined);

describe.each([
  { name: "photonCity", make: () => photonCity(silentFetch, 30) },
  {
    name: "fakeCityLookup",
    make: () => {
      const fake = fakeCityLookup(undefined, 30);
      fake.answer("京都市", 60_000);
      return fake;
    },
  },
])("$name gives up on a service that does not answer", ({ make }) => {
  it("rejects once the time is up, with an error that is not an abort", async () => {
    const asked = make().cityAt(ozuruPoint, { names: "local" }, signal());
    await expect(asked).rejects.toThrow(/did not answer/);
    await expect(asked).rejects.not.toMatchObject({ name: "AbortError" });
  });
});

// map.md, "Asking for many places at once": city lookups take their turn with the app's other
// one-point lookups, and give it back however they end.
describe("photonCity and the shared pace", () => {
  const counting = () => {
    const turns = { taken: 0, released: 0 };
    const acquire = () => {
      turns.taken += 1;
      return Promise.resolve(() => { turns.released += 1; });
    };
    return { turns, acquire };
  };

  it.each<[string, () => Response]>([
    ["an answer", json(ozuruAnswer)],
    ["a failure", () => new Response("Bad Gateway", { status: 502 })],
  ])("takes one turn and gives it back after %s", async (_, respond) => {
    const { turns, acquire } = counting();
    await photonCity(recordingFetch(respond).fetch, undefined, acquire).cityAt(ozuruPoint, { names: "local" }, signal()).catch(() => undefined);
    expect(turns).toEqual({ taken: 1, released: 1 });
  });

  it("gives its turn back when the lookup is aborted", async () => {
    const { turns, acquire } = counting();
    const controller = new AbortController();
    const asked = photonCity(silentFetch, undefined, acquire).cityAt(ozuruPoint, { names: "local" }, controller.signal);
    await Promise.resolve();
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
    expect(turns).toEqual({ taken: 1, released: 1 });
  });

  it("has no more than 3 requests out at once, its own and the points of interest's together", async () => {
    vi.useFakeTimers();
    try {
      let sent = 0;
      const held: typeof globalThis.fetch = () => {
        sent += 1;
        return new Promise<Response>(() => undefined);
      };
      const pace = photonPacer();
      const city = photonCity(held, undefined, pace);
      const poi = photonPointsOfInterest(held, undefined, pace);
      const controller = new AbortController();
      const asks = [1, 2, 3].flatMap(() => [
        city.cityAt(ozuruPoint, { names: "local" }, controller.signal),
        poi.near(ozuruPoint, { names: "local" }, controller.signal),
      ]);
      const settled = Promise.allSettled(asks);
      // Long enough for turns to refill, short of the wait before a request is given up on.
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent).toBe(3);
      controller.abort();
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });
});
