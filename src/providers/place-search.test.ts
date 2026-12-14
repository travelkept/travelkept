import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakePlaceSearch, photon, type PlaceResult, type PlaceSearch } from "./index";

// spec/features/map.md, "Map provider", "Place search needs no key" and "What is sent", and "By
// name": place search is one role behind its own interface. The real one asks Photon; the fake,
// with no network, stands in for it in the end-to-end tests. The same checks run on both so the
// fake cannot drift (spec/implementation-guidelines.md, "Fakes are first-class"). The real one is
// given a stand-in for the browser's fetch that answers with a response recorded from Photon, so
// no test reaches the network.
//
// Signatures, exported from src/providers/index.ts:
//
//   interface SearchOptions {
//     bias?: { lat: number; lng: number } | undefined; // the point to rank results around
//     language: string;                                // the device's language, "en-GB", "zh-TW"
//   }
//   interface PlaceResult {
//     id: string;   // the provider's identifier, naming the provider and the object: "osm:W336641107"
//     name: string;
//     line: string; // placing it: street, town, country
//     lat: number;
//     lng: number;
//   }
//   interface PlaceSearch {
//     // Rejects with an error named "AbortError" once `signal` aborts, and with an error when the
//     // service fails.
//     search(text: string, options: SearchOptions, signal: AbortSignal): Promise<PlaceResult[]>;
//   }
//   // `timeoutMs`: how long Photon is waited for before the search fails (about 8 s by default).
//   function photon(fetch: typeof globalThis.fetch, timeoutMs?: number): PlaceSearch
//
//   interface FakePlaceSearch extends PlaceSearch {
//     readonly calls: readonly { text: string; options: SearchOptions }[]; // every search asked for, in order
//     answer(results: readonly PlaceResult[]): void; // what every later search finds, whatever its text
//     // What later searches for exactly `text` find, answered `afterMs` later, so a test can make an
//     // older search answer after a newer one.
//     answerFor(text: string, results: readonly PlaceResult[], afterMs: number): void;
//     fail(error: Error | undefined): void;          // every later search rejects with it; undefined undoes
//   }
//   // Answers on a later turn, never at once, so a search aborted just after it is asked still rejects.
//   // `timeoutMs` as photon's: an answer slower than that is given up on, as a real one would be.
//   function fakePlaceSearch(results?: readonly PlaceResult[], timeoutMs?: number): FakePlaceSearch

/** Photon's answer for 清水寺 near Kyoto, recorded in December 2026. */
const recorded = readFileSync(new URL("../../tests/fixtures/place-search/photon-kiyomizu.json", import.meta.url), "utf8");

const kiyomizu: PlaceResult = { id: "osm:W336641107", name: "清水寺", line: "音羽道, 京都市, 日本", lat: 34.994303, lng: 135.7844389 };
const kyoto = { lat: 35.0116, lng: 135.7681 };

const abortError = () => new DOMException("The operation was aborted.", "AbortError");

/** Stands in for the browser's fetch: records every address asked for and honours the signal as fetch does. */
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

/** One implementation, set up for the contract: answering, failing, and what reached the service. */
interface Harness {
  name: string;
  /** A search that answers with Kiyomizu-dera among its results. */
  answering(): PlaceSearch;
  /** A search whose service fails. */
  failing(): PlaceSearch;
  /** The text, bias and language the last search sent. */
  sent(): { text: string | undefined; bias: { lat: number; lng: number } | undefined; language: string | undefined };
}

function photonHarness(): Harness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: () => Response) => {
    recording = recordingFetch(respond);
    return photon(recording.fetch);
  };
  return {
    name: "photon",
    answering: () => make(() => new Response(recorded, { status: 200, headers: { "content-type": "application/json" } })),
    failing: () => make(() => new Response("Service Unavailable", { status: 503 })),
    sent: () => {
      const last = recording.asked.at(-1);
      const lat = last?.searchParams.get("lat");
      const lon = last?.searchParams.get("lon");
      return {
        text: last?.searchParams.get("q") ?? undefined,
        bias: lat && lon ? { lat: Number(lat), lng: Number(lon) } : undefined,
        language: last?.searchParams.get("lang") ?? undefined,
      };
    },
  };
}

function fakeHarness(): Harness {
  let fake = fakePlaceSearch();
  return {
    name: "fakePlaceSearch",
    answering: () => {
      fake = fakePlaceSearch([kiyomizu]);
      return fake;
    },
    failing: () => {
      fake = fakePlaceSearch([kiyomizu]);
      fake.fail(new Error("the service is down (test)"));
      return fake;
    },
    sent: () => {
      const call = fake.calls.at(-1);
      return { text: call?.text, bias: call?.options.bias, language: call?.options.language };
    },
  };
}

describe.each([photonHarness(), fakeHarness()])("PlaceSearch contract: $name", (h) => {
  it("answers with results that each have an identifier, a name, a line and a point", async () => {
    const results = await h.answering().search("清水寺", { bias: kyoto, language: "en-GB" }, new AbortController().signal);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r.id).toMatch(/^[a-z]+:\S+$/);
      expect(typeof r.name).toBe("string");
      expect(typeof r.line).toBe("string");
      expect(Math.abs(r.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(r.lng)).toBeLessThanOrEqual(180);
    }
    expect(results.map((r) => r.id)).toContain("osm:W336641107");
  });

  it("sends the text, the bias and the language", async () => {
    await h.answering().search("清水寺", { bias: kyoto, language: "fr-CA" }, new AbortController().signal);
    const sent = h.sent();
    expect(sent.text).toBe("清水寺");
    expect(sent.bias?.lat).toBeCloseTo(kyoto.lat, 4);
    expect(sent.bias?.lng).toBeCloseTo(kyoto.lng, 4);
    expect(sent.language).toMatch(/^fr/);
  });

  it("sends no point when there is no bias", async () => {
    await h.answering().search("清水寺", { language: "en" }, new AbortController().signal);
    expect(h.sent().bias).toBeUndefined();
  });

  it("rejects as aborted when the search is aborted after it was asked", async () => {
    const controller = new AbortController();
    const asked = h.answering().search("清水寺", { language: "en" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects as aborted when asked with a signal already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(h.answering().search("清水寺", { language: "en" }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects when the service fails, not with an empty list", async () => {
    await expect(h.failing().search("清水寺", { language: "en" }, new AbortController().signal)).rejects.toBeInstanceOf(Error);
  });
});

describe("photon", () => {
  const answering = () => recordingFetch(() => new Response(recorded, { status: 200, headers: { "content-type": "application/json" } }));

  it("reads each feature of Photon's answer as a result", async () => {
    const { fetch } = answering();
    const results = await photon(fetch).search("清水寺", { bias: kyoto, language: "ja-JP" }, new AbortController().signal);

    expect(results).toHaveLength(3);
    const [first] = results;
    expect(first).toMatchObject({ id: "osm:W336641107", name: "清水寺", lat: 34.994303, lng: 135.7844389 });
    // "a line placing it (street, town, country)"
    expect(first?.line).toContain("音羽道");
    expect(first?.line).toContain("京都市");
    expect(first?.line).toContain("日本");
    expect(results.map((r) => r.id)).toEqual(["osm:W336641107", "osm:W741754884", "osm:N11810261530"]);
  });

  it("asks Photon's public service, with no key", async () => {
    const { fetch, asked } = answering();
    await photon(fetch).search("清水寺", { language: "en" }, new AbortController().signal);
    expect(asked[0]?.origin).toBe("https://photon.komoot.io");
    expect(asked[0]?.pathname).toBe("/api");
    expect([...(asked[0]?.searchParams.keys() ?? [])].some((k) => /key|token/i.test(k))).toBe(false);
  });

  // "What is sent": the text, the point it is biased toward and how widely to weigh it, and the
  // language; nothing else.
  it("sends nothing but the text, the language, how many to give, and the bias and its reach", async () => {
    const { fetch, asked } = answering();
    await photon(fetch).search("清水寺", { bias: kyoto, language: "en" }, new AbortController().signal);
    expect([...new Set(asked[0]?.searchParams.keys())].sort()).toEqual(["lang", "lat", "limit", "lon", "q", "zoom"]);
  });

  it("sends no bias and no reach when there is no bias", async () => {
    const { fetch, asked } = answering();
    await photon(fetch).search("清水寺", { language: "en" }, new AbortController().signal);
    expect([...new Set(asked[0]?.searchParams.keys())].sort()).toEqual(["lang", "limit", "q"]);
  });

  // "A near match comes first": "The service is also asked to weigh its bias over about that
  // distance" (about 60 km; Photon's zoom 10), and gives more than is shown so near ones can be lifted.
  it("asks Photon to weigh the bias over about a city's reach, and for more than is shown", async () => {
    const { fetch, asked } = answering();
    await photon(fetch).search("清水寺", { bias: kyoto, language: "en" }, new AbortController().signal);
    expect(asked[0]?.searchParams.get("zoom")).toBe("10");
    expect(Number(asked[0]?.searchParams.get("limit"))).toBeGreaterThan(7);
  });

  it("sends the text as typed and the bias as lat and lon", async () => {
    const { fetch, asked } = answering();
    await photon(fetch).search("一蘭 渋谷 & more", { bias: { lat: 35.6595, lng: 139.7005 }, language: "en" }, new AbortController().signal);
    expect(asked[0]?.searchParams.get("q")).toBe("一蘭 渋谷 & more");
    expect(Number(asked[0]?.searchParams.get("lat"))).toBeCloseTo(35.6595, 4);
    expect(Number(asked[0]?.searchParams.get("lon"))).toBeCloseTo(139.7005, 4);
  });

  // "Names come in the place's own language ... or in English, German or French when the device's
  // language is one of those (en-GB counts as English) ... The language is always asked for explicitly."
  it.each([
    ["en", "en"],
    ["en-GB", "en"],
    ["EN-us", "en"],
    ["de-AT", "de"],
    ["fr", "fr"],
    ["fr-CA", "fr"],
    ["ja-JP", "default"],
    ["zh-TW", "default"],
    ["zh-Hant-TW", "default"],
    ["it", "default"],
    ["", "default"],
  ])("asks for names in %j as lang=%s", async (language, lang) => {
    const { fetch, asked } = answering();
    await photon(fetch).search("清水寺", { language }, new AbortController().signal);
    expect(asked[0]?.searchParams.getAll("lang")).toEqual([lang]);
  });

  it("rejects when Photon refuses the request", async () => {
    const { fetch } = recordingFetch(() => new Response('{"message":"language is not supported"}', { status: 400 }));
    await expect(photon(fetch).search("清水寺", { language: "en" }, new AbortController().signal)).rejects.toBeInstanceOf(Error);
  });
});

describe("fakePlaceSearch", () => {
  it("finds nothing until told what to answer", async () => {
    expect(await fakePlaceSearch().search("清水寺", { language: "en" }, new AbortController().signal)).toEqual([]);
  });

  it("answers what it was last told, and records every search", async () => {
    const fake = fakePlaceSearch([kiyomizu]);
    const signal = new AbortController().signal;
    expect(await fake.search("清水", { language: "en" }, signal)).toEqual([kiyomizu]);
    fake.answer([]);
    expect(await fake.search("Nowhere", { bias: kyoto, language: "de" }, signal)).toEqual([]);
    expect(fake.calls).toEqual([
      { text: "清水", options: { language: "en" } },
      { text: "Nowhere", options: { bias: kyoto, language: "de" } },
    ]);
  });

  it("answers a search for a given text when told, later than others", async () => {
    const fake = fakePlaceSearch([kiyomizu]);
    const signal = new AbortController().signal;
    const osaka = { ...kiyomizu, id: "osm:W741754884", line: "清水坂筋線, 大阪市, 日本" };
    fake.answerFor("清水", [osaka], 50);
    const order: string[] = [];
    const older = fake.search("清水", { language: "en" }, signal).then((r) => { order.push("older"); return r; });
    const newer = fake.search("清水寺", { language: "en" }, signal).then((r) => { order.push("newer"); return r; });
    expect(await older).toEqual([osaka]);
    expect(await newer).toEqual([kiyomizu]);
    expect(order).toEqual(["newer", "older"]);
  });

  it("rejects a delayed search as aborted when it is aborted while waiting", async () => {
    const fake = fakePlaceSearch([kiyomizu]);
    fake.answerFor("清水", [kiyomizu], 1000);
    const controller = new AbortController();
    const asked = fake.search("清水", { language: "en" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("succeeds again once its failure is undone", async () => {
    const fake = fakePlaceSearch([kiyomizu]);
    const signal = new AbortController().signal;
    fake.fail(new Error("down (test)"));
    await expect(fake.search("清水寺", { language: "en" }, signal)).rejects.toThrow("down (test)");
    fake.fail(undefined);
    expect(await fake.search("清水寺", { language: "en" }, signal)).toEqual([kiyomizu]);
  });
});

// spec/features/map.md, "Map provider": "A service that does not answer is given up on after about 8
// seconds, and that counts as a failure". A timeout is not the user's own abort, which is never
// reported: it rejects with an error that says the service did not answer.
/** Stands in for a fetch to a service that never answers, ignoring any signal, as a hung connection does. */
const silentFetch: typeof globalThis.fetch = () => new Promise<Response>(() => undefined);

describe.each([
  { name: "photon", make: () => photon(silentFetch, 30) },
  {
    name: "fakePlaceSearch",
    make: () => {
      const fake = fakePlaceSearch([], 30);
      fake.answerFor("清水寺", [kiyomizu], 60_000);
      return fake;
    },
  },
])("$name gives up on a service that does not answer", ({ make }) => {
  it("rejects once the time is up, with an error that is not an abort", async () => {
    const asked = make().search("清水寺", { language: "en" }, new AbortController().signal);
    await expect(asked).rejects.toThrow(/did not answer/);
    await expect(asked).rejects.not.toMatchObject({ name: "AbortError" });
  });

  it("still rejects as aborted when the caller aborts first", async () => {
    const controller = new AbortController();
    const asked = make().search("清水寺", { language: "en" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });
});
