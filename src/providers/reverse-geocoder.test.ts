import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeReverseGeocoder, photonReverse, type PlaceResult, type ReverseGeocoder } from "./index";

// spec/features/map.md, "Adding a place on the map" ("What is there") and "Map provider" ("Place
// search and reverse geocoding need no key", "What is sent"): once a point is picked on the map,
// or the preview moved, the app asks what lies within about 50 m and shows the nearest thing with
// a name; an address or a building with none is passed over. Reverse geocoding is one role behind
// its own interface. The real one asks Photon's /reverse; the fake, with no network, stands in for
// it in the end-to-end tests. The same checks run on both so the fake cannot drift
// (spec/implementation-guidelines.md, "Fakes are first-class"). The real one is given a stand-in
// for the browser's fetch that answers with responses recorded from Photon, so no test reaches
// the network.
//
// Signatures, exported from src/providers/index.ts (the file is src/providers/reverse-geocoder.ts):
//
//   interface ReverseOptions {
//     names: NameLanguage; // which names to give: "local", the place's own (src/domain)
//   }
//   interface ReverseGeocoder {
//     // The nearest thing with a name within about 50 m of `point`, as a PlaceResult (its id names
//     // the provider and the object, its line places it), or undefined when there is none.
//     // Rejects with an error named "AbortError" once `signal` aborts, and with an error when the
//     // service fails.
//     whatIsAt(point: { lat: number; lng: number }, options: ReverseOptions, signal: AbortSignal): Promise<PlaceResult | undefined>;
//   }
//   // Photon's /reverse. Sends only lat, lon, lang, radius (0.05, in km) and limit (5), and takes
//   // the first result with a name of its own.
//   // `timeoutMs`: how long Photon is waited for before the lookup fails (about 8 s by default).
//   function photonReverse(fetch?: typeof globalThis.fetch, timeoutMs?: number): ReverseGeocoder
//
//   interface FakeReverseGeocoder extends ReverseGeocoder {
//     readonly calls: readonly { point: { lat: number; lng: number }; options: ReverseOptions }[]; // every ask, in order
//     // What every later ask finds (undefined: nothing near), answered `afterMs` later (default 0),
//     // so a test can make an older ask answer after a newer one. Each ask keeps what was set
//     // when it was made.
//     answer(result: PlaceResult | undefined, afterMs?: number): void;
//     fail(error: Error | undefined): void; // every later ask rejects with it; undefined undoes that
//   }
//   // Finds nothing until told otherwise. Answers on a later turn, never at once, so an ask
//   // aborted just after it is made still rejects.
//   // `timeoutMs` as photonReverse's: an answer slower than that is given up on.
//   function fakeReverseGeocoder(result?: PlaceResult, timeoutMs?: number): FakeReverseGeocoder
//
// In the development server's e2e mode, src/main.tsx uses fakeReverseGeocoder() and puts it on
// `window.reverseGeocoder`, as it does the fake search on `window.placeSearch`.

const fixture = (name: string) => readFileSync(new URL(`../../tests/fixtures/place-search/${name}`, import.meta.url), "utf8");
/** Photon's /reverse at the Ozuru udon shop in Arashiyama, recorded in December 2026: 嵐山烏冬 first. */
const ozuruAnswer = fixture("photon-reverse-ozuru.json");
/** Photon's /reverse on a street in Berlin, recorded in December 2026: two bare addresses, then a shop. */
const addressFirstAnswer = fixture("photon-reverse-address-first.json");
/** Photon's /reverse in a street of houses in Berlin, recorded in December 2026: addresses only, none named. */
const unnamedAnswer = fixture("photon-reverse-unnamed.json");
/** Photon's /reverse where nothing lies within 50 m. */
const emptyAnswer = JSON.stringify({ type: "FeatureCollection", features: [] });

const ozuruPoint = { lat: 35.0174538, lng: 135.6765752 };
const ozuru: PlaceResult = { id: "osm:N14380671211", name: "嵐山烏冬", line: "宇多野嵐山山田線, 京都市, 日本", lat: 35.0174157, lng: 135.6765782 };

const abortError = () => new DOMException("The operation was aborted.", "AbortError");
const json = (body: string) => () => new Response(body, { status: 200, headers: { "content-type": "application/json" } });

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

/** One implementation, set up for the contract: answering, finding nothing, failing, and what reached the service. */
interface Harness {
  name: string;
  /** A lookup that finds the Ozuru udon shop. */
  answering(): ReverseGeocoder;
  /** A lookup that finds nothing with a name. */
  findingNothing(): ReverseGeocoder;
  /** A lookup whose service fails. */
  failing(): ReverseGeocoder;
  /** The point the last lookup sent, and the names it asked for: Photon's `lang`, or the fake's recorded choice. */
  sent(): { point: { lat: number; lng: number } | undefined; names: string | undefined };
}

function photonHarness(): Harness {
  let recording = recordingFetch(() => new Response(null, { status: 500 }));
  const make = (respond: () => Response) => {
    recording = recordingFetch(respond);
    return photonReverse(recording.fetch);
  };
  return {
    name: "photonReverse",
    answering: () => make(json(ozuruAnswer)),
    findingNothing: () => make(json(unnamedAnswer)),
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
  let fake = fakeReverseGeocoder();
  return {
    name: "fakeReverseGeocoder",
    answering: () => {
      fake = fakeReverseGeocoder(ozuru);
      return fake;
    },
    findingNothing: () => {
      fake = fakeReverseGeocoder();
      return fake;
    },
    failing: () => {
      fake = fakeReverseGeocoder(ozuru);
      fake.fail(new Error("the service is down (test)"));
      return fake;
    },
    sent: () => {
      const call = fake.calls.at(-1);
      return { point: call?.point, names: call?.options.names };
    },
  };
}

describe.each([photonHarness(), fakeHarness()])("ReverseGeocoder contract: $name", (h) => {
  it("answers with the nearest named thing: an identifier, a name, a line and a point", async () => {
    const found = await h.answering().whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal);
    expect(found?.id).toMatch(/^[a-z]+:\S+$/);
    expect(found?.name).toBe("嵐山烏冬");
    expect(typeof found?.line).toBe("string");
    expect(found?.lat).toBeCloseTo(ozuruPoint.lat, 3);
    expect(found?.lng).toBeCloseTo(ozuruPoint.lng, 3);
  });

  // "What is sent": the exact point where the user is putting the place, and the language asked for,
  // which is the place's own ("By name": so is "the line saying what is at a picked point").
  it("sends the point and that the place's own names are wanted", async () => {
    await h.answering().whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal);
    const sent = h.sent();
    expect(sent.point?.lat).toBeCloseTo(ozuruPoint.lat, 5);
    expect(sent.point?.lng).toBeCloseTo(ozuruPoint.lng, 5);
    // Photon's word for the place's own names is lang=default; the fake records the choice as given.
    expect(sent.names).toBe(h.name === "photonReverse" ? "default" : "local");
  });

  // "Nothing within 50 m ... shows only the coordinates"; "an address or a building with none is passed over".
  it("answers nothing, not an error, when nothing with a name is near", async () => {
    await expect(h.findingNothing().whatIsAt({ lat: 52.44, lng: 13.27 }, { names: "local" }, new AbortController().signal)).resolves.toBeUndefined();
  });

  // "Only the latest answer counts": an older lookup is aborted.
  it("rejects as aborted when the lookup is aborted after it was asked", async () => {
    const controller = new AbortController();
    const asked = h.answering().whatIsAt(ozuruPoint, { names: "local" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects as aborted when asked with a signal already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(h.answering().whatIsAt(ozuruPoint, { names: "local" }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  // "A failed lookup says so quietly": a failure is an error, not "nothing here".
  it("rejects when the service fails, not with nothing found", async () => {
    await expect(h.failing().whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal)).rejects.toBeInstanceOf(Error);
  });
});

describe("photonReverse", () => {
  const ask = async (body: string, point = ozuruPoint) => {
    const { fetch } = recordingFetch(json(body));
    return photonReverse(fetch).whatIsAt(point, { names: "local" }, new AbortController().signal);
  };

  it("reads the Ozuru udon shop from Photon's recorded answer, placed by its street and town", async () => {
    const found = await ask(ozuruAnswer);
    expect(found).toMatchObject({ id: "osm:N14380671211", name: "嵐山烏冬", lat: 35.0174157, lng: 135.6765782 });
    // map.md's example: "Near 嵐山烏冬, 宇多野嵐山山田線, 京都市".
    expect(found?.line).toContain("宇多野嵐山山田線");
    expect(found?.line).toContain("京都市");
  });

  // "... shows the nearest thing with a name (an address or a building with none is passed over)".
  it("passes over bare addresses nearer than the first thing with a name", async () => {
    const found = await ask(addressFirstAnswer, { lat: 52.487, lng: 13.354 });
    expect(found).toMatchObject({ id: "osm:N11449543952", name: "Hupfer Interior Design" });
  });

  // A named feature Photon gives without a usable point is passed over for the next named one.
  it("takes the first named place that can be read, passing over a named one with no point", async () => {
    const answer = JSON.parse(ozuruAnswer) as { features: { geometry?: unknown }[] };
    const [first, ...rest] = answer.features;
    const broken = { ...first, geometry: { type: "Point", coordinates: [] } };
    const found = await ask(JSON.stringify({ ...answer, features: [broken, ...rest] }));
    expect(found).toMatchObject({ id: "osm:N7273834409", name: "スヌーピーショコラ" });
  });

  it("finds nothing where Photon answers only addresses with no name", async () => {
    await expect(ask(unnamedAnswer, { lat: 52.44, lng: 13.27 })).resolves.toBeUndefined();
  });

  it("finds nothing where Photon answers nothing within 50 m", async () => {
    await expect(ask(emptyAnswer, { lat: 35.012, lng: 135.67 })).resolves.toBeUndefined();
  });

  it("asks Photon's public /reverse, with no key", async () => {
    const { fetch, asked } = recordingFetch(json(ozuruAnswer));
    await photonReverse(fetch).whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal);
    expect(asked[0]?.origin).toBe("https://photon.komoot.io");
    expect(asked[0]?.pathname).toBe("/reverse");
  });

  // "What is sent": "the exact point ..., the language asked for and how far to look". Nothing else.
  it("sends nothing but the point, the language, how far to look and how many to give", async () => {
    const { fetch, asked } = recordingFetch(json(ozuruAnswer));
    await photonReverse(fetch).whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal);
    expect([...new Set(asked[0]?.searchParams.keys())].sort()).toEqual(["lang", "lat", "limit", "lon", "radius"]);
    // "within about 50 m": Photon's radius is in kilometres.
    expect(Number(asked[0]?.searchParams.get("radius"))).toBeCloseTo(0.05, 5);
    // Enough to reach past the bare addresses that are often nearest.
    expect(Number(asked[0]?.searchParams.get("limit"))).toBeGreaterThan(1);
  });

  // As for search ("By name"): always the place's own names, asked for explicitly, since left out
  // Photon answers in the browser's language preference.
  it("always asks Photon for the place's own names, as lang=default, sent once", async () => {
    const { fetch, asked } = recordingFetch(json(ozuruAnswer));
    const reverse = photonReverse(fetch);
    await reverse.whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal);
    await reverse.whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal);
    expect(asked.map((u) => u.searchParams.getAll("lang"))).toEqual([["default"], ["default"]]);
  });

  // "By name": "So do ... the line saying what is at a picked point": "京都駅", "京都市, 日本".
  it("says what is at Kyoto Station in the place's own names, from a constructed answer", async () => {
    const body = readFileSync(new URL("../../tests/fixtures/place-search/constructed-photon-kyoto-station.json", import.meta.url), "utf8");
    const { fetch } = recordingFetch(json(body));
    const found = await photonReverse(fetch).whatIsAt({ lat: 34.9858, lng: 135.7588 }, { names: "local" }, new AbortController().signal);
    expect(found?.name).toBe("京都駅");
    expect(found?.line).toContain("京都市");
    expect(found?.line).toContain("日本");
    expect(JSON.stringify(found)).not.toMatch(/Kyoto|Japan/);
  });

  it("rejects, saying what Photon answered, when it answers with an error", async () => {
    const { fetch } = recordingFetch(() => new Response("Bad Gateway", { status: 502 }));
    await expect(photonReverse(fetch).whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal)).rejects.toThrow(/502/);
  });

  it("rejects when Photon's answer is not a list of places", async () => {
    const { fetch } = recordingFetch(json(JSON.stringify({ message: "unexpected" })));
    await expect(photonReverse(fetch).whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal)).rejects.toBeInstanceOf(Error);
  });
});

describe("fakeReverseGeocoder", () => {
  const signal = () => new AbortController().signal;

  it("finds nothing until told what to answer", async () => {
    await expect(fakeReverseGeocoder().whatIsAt(ozuruPoint, { names: "local" }, signal())).resolves.toBeUndefined();
  });

  it("keeps what was set when each lookup was asked, so an older slow answer can arrive after a newer one", async () => {
    const fake = fakeReverseGeocoder();
    const other: PlaceResult = { ...ozuru, id: "osm:N7273834409", name: "スヌーピーショコラ" };
    fake.answer(ozuru, 50);
    const older = fake.whatIsAt(ozuruPoint, { names: "local" }, signal());
    fake.answer(other, 0);
    const newer = fake.whatIsAt(ozuruPoint, { names: "local" }, signal());
    const order: string[] = [];
    await Promise.all([older.then((r: PlaceResult | undefined) => order.push(r?.name ?? "")), newer.then((r: PlaceResult | undefined) => order.push(r?.name ?? ""))]);
    expect(order).toEqual(["スヌーピーショコラ", "嵐山烏冬"]);
  });

  it("stops failing once told to", async () => {
    const fake = fakeReverseGeocoder(ozuru);
    fake.fail(new Error("down (test)"));
    await expect(fake.whatIsAt(ozuruPoint, { names: "local" }, signal())).rejects.toThrow("down (test)");
    fake.fail(undefined);
    await expect(fake.whatIsAt(ozuruPoint, { names: "local" }, signal())).resolves.toMatchObject({ name: "嵐山烏冬" });
  });
});

// spec/features/map.md, "Map provider": "A service that does not answer is given up on after about 8
// seconds, and that counts as a failure", said quietly for a lookup. It is not the user's own abort.
/** Stands in for a fetch to a service that never answers, ignoring any signal, as a hung connection does. */
const silentFetch: typeof globalThis.fetch = () => new Promise<Response>(() => undefined);

describe.each([
  { name: "photonReverse", make: () => photonReverse(silentFetch, 30) },
  {
    name: "fakeReverseGeocoder",
    make: () => {
      const fake = fakeReverseGeocoder(undefined, 30);
      fake.answer(ozuru, 60_000);
      return fake;
    },
  },
])("$name gives up on a service that does not answer", ({ make }) => {
  it("rejects once the time is up, with an error that is not an abort", async () => {
    const asked = make().whatIsAt(ozuruPoint, { names: "local" }, new AbortController().signal);
    await expect(asked).rejects.toThrow(/did not answer/);
    await expect(asked).rejects.not.toMatchObject({ name: "AbortError" });
  });

  it("still rejects as aborted when the caller aborts first", async () => {
    const controller = new AbortController();
    const asked = make().whatIsAt(ozuruPoint, { names: "local" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });
});
