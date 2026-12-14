import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakePlaceSearch, photon, rankedSearch, type PlaceResult, type PlaceSearch } from "./index";

// spec/features/map.md, "By name": "A near match comes first" and "Traditional and Simplified
// Chinese find the same place". rankedSearch wraps any place search: it also searches the other
// Chinese script, joins the answers (the typed text's first, each place once), and with a bias
// shows the results within about 60 km of it first, keeping the last place for the best one
// elsewhere when near ones would fill the list of 7.
//
//   function rankedSearch(inner: PlaceSearch): PlaceSearch
//
// The Shanghai case runs on Photon itself, given a stand-in for fetch that answers each text with
// a fixture. Those fixtures are CONSTRUCTED in the shape of Photon's answers (ids made up), not
// recorded: the service could not be reached when this was built (spec/open-questions.md, "To
// verify"). The Traditional one holds what the user saw: four shops named 豫園 in Japan.

const fixture = (name: string) => readFileSync(new URL(`../../tests/fixtures/place-search/${name}`, import.meta.url), "utf8");
const traditional = fixture("constructed-photon-yuyuan-traditional.json");
const simplified = fixture("constructed-photon-yuyuan-simplified.json");

/** The middle of a day in Shanghai: the Bund, Xintiandi, Jing'an Temple. */
const shanghai = { lat: 31.2277, lng: 121.4702 };
const signal = () => new AbortController().signal;

/** Photon answering each text with its fixture, or failing for the texts in `failing`. */
function photonAnswering(answers: Record<string, string>, failing: readonly string[] = []) {
  const asked: string[] = [];
  const fetch: typeof globalThis.fetch = (input) => {
    const q = new URL(input instanceof Request ? input.url : input.toString()).searchParams.get("q") ?? "";
    asked.push(q);
    if (failing.includes(q)) return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
    const body = answers[q] ?? JSON.stringify({ type: "FeatureCollection", features: [] });
    return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "application/json" } }));
  };
  return { search: rankedSearch(photon(fetch)), asked };
}

const place = (id: string, lat: number, lng: number, name = id): PlaceResult => ({ id, name, line: "", lat, lng });
const ids = (results: readonly PlaceResult[]) => results.map((r) => r.id);

describe("rankedSearch: the Shanghai case on Photon", () => {
  const both = { 豫園: traditional, 豫园: simplified };

  it("豫園 typed in Traditional near Shanghai lists Yu Garden first, then the station, then Japan", async () => {
    const { search, asked } = photonAnswering(both);
    const results = await search.search("豫園", { bias: shanghai, language: "zh-TW" }, signal());
    expect(asked.sort()).toEqual(["豫园", "豫園"].sort());
    expect(results[0]).toMatchObject({ id: "osm:W9000000010", name: "豫园", line: "安仁街, 上海市, 中国" });
    expect(ids(results)).toEqual([
      "osm:W9000000010", "osm:N9000000012",
      // The rest, the typed text's answer first, then the other's: a bias only ranks.
      "osm:N9000000001", "osm:N9000000002", "osm:N9000000003", "osm:N9000000004", "osm:N9000000011",
    ]);
  });

  it("豫园 typed in Simplified near Shanghai lists Yu Garden first though Photon put a shop in Japan first", async () => {
    const { search } = photonAnswering(both);
    const results = await search.search("豫园", { bias: shanghai, language: "zh-CN" }, signal());
    expect(ids(results).slice(0, 3)).toEqual(["osm:W9000000010", "osm:N9000000012", "osm:N9000000011"]);
  });

  it("with no bias keeps the typed text's answer first, then the other's", async () => {
    const { search } = photonAnswering(both);
    const results = await search.search("豫園", { language: "zh-TW" }, signal());
    expect(ids(results)).toEqual([
      "osm:N9000000001", "osm:N9000000002", "osm:N9000000003", "osm:N9000000004",
      "osm:N9000000011", "osm:W9000000010", "osm:N9000000012",
    ]);
  });

  // "When one of them fails and the other finds nothing, the search has failed ... never as nothing found."
  it("fails when the typed text's search fails and the other finds nothing", async () => {
    const { search } = photonAnswering({}, ["豫園"]);
    await expect(search.search("豫園", { bias: shanghai, language: "zh-TW" }, signal())).rejects.toThrow(/503/);
  });

  it("fails when the other script's search fails and the typed text finds nothing", async () => {
    const { search } = photonAnswering({}, ["豫园"]);
    await expect(search.search("豫園", { bias: shanghai, language: "zh-TW" }, signal())).rejects.toThrow(/503/);
  });

  it("shows what one search found when the other failed", async () => {
    const { search } = photonAnswering(both, ["豫園"]);
    const results = await search.search("豫園", { bias: shanghai, language: "zh-TW" }, signal());
    expect(results[0]?.id).toBe("osm:W9000000010");
  });

  it("fails when every search fails", async () => {
    const { search } = photonAnswering({}, ["豫園", "豫园"]);
    await expect(search.search("豫園", { language: "zh-TW" }, signal())).rejects.toThrow(/503/);
  });
});

describe("rankedSearch over any search", () => {
  function answeringEach(byText: Record<string, PlaceResult[]>): { search: PlaceSearch; texts: () => string[] } {
    const fake = fakePlaceSearch([]);
    for (const [text, results] of Object.entries(byText)) fake.answerFor(text, results, 0);
    return { search: rankedSearch(fake), texts: () => fake.calls.map((c) => c.text) };
  }

  it("searches only the text when it has no other script", async () => {
    const { search, texts } = answeringEach({ Kiyomizu: [place("a", 35, 135.7)] });
    expect(ids(await search.search("Kiyomizu", { language: "en" }, signal()))).toEqual(["a"]);
    expect(texts()).toEqual(["Kiyomizu"]);
  });

  // "Japanese names written with characters Traditional Chinese shares ... keep their own answer first."
  it("keeps a Japanese name's own answer first, its Simplified form's after", async () => {
    const tokyo = { lat: 35.68, lng: 139.77 };
    const { search, texts } = answeringEach({
      東京駅: [place("station", 35.681, 139.767), place("hotel", 35.68, 139.766)],
      东京駅: [place("shanghai-shop", 31.23, 121.47), place("station", 35.681, 139.767)],
    });
    expect(ids(await search.search("東京駅", { language: "ja" }, signal()))).toEqual(["station", "hotel", "shanghai-shop"]);
    expect(texts()).toEqual(["東京駅", "东京駅"]);
    expect(ids(await search.search("東京駅", { bias: tokyo, language: "ja" }, signal()))).toEqual(["station", "hotel", "shanghai-shop"]);
  });

  // "when the typed text's answer would fill the list, its last place goes to the other's best result"
  it("keeps the last place for the other script's best result when the typed text's answer would fill the list", async () => {
    const shops = Array.from({ length: 8 }, (_, i) => place(`shop${String(i)}`, 35 + i * 0.1, 139));
    const { search } = answeringEach({ 豫園: shops, 豫园: [place("garden", 31.2272, 121.4921), shops[0] ?? place("x", 0, 0)] });
    expect(ids(await search.search("豫園", { language: "zh-TW" }, signal()))).toEqual(["shop0", "shop1", "shop2", "shop3", "shop4", "shop5", "garden"]);
  });

  it("gives the typed text all 7 places when the other script finds nothing new", async () => {
    const shops = Array.from({ length: 8 }, (_, i) => place(`shop${String(i)}`, 35 + i * 0.1, 139));
    const { search } = answeringEach({ 豫園: shops, 豫园: [shops[1] ?? place("x", 0, 0)] });
    expect(ids(await search.search("豫園", { language: "zh-TW" }, signal()))).toEqual(ids(shops.slice(0, 7)));
  });

  // "Suggestions wait for both answers; one that never comes is given up on as any search is."
  it("waits for the other script's answer when it comes later than the typed text's", async () => {
    const fake = fakePlaceSearch([]);
    fake.answerFor("豫園", [place("shop", 35.6, 139.7)], 0);
    fake.answerFor("豫园", [place("garden", 31.2272, 121.4921)], 200);
    expect(ids(await rankedSearch(fake).search("豫園", { bias: shanghai, language: "zh-TW" }, signal()))).toEqual(["garden", "shop"]);
  });

  it("shows the typed text's answer when the other's never comes and is given up on", async () => {
    const fake = fakePlaceSearch([], 100);
    fake.answerFor("豫園", [place("shop", 35.6, 139.7)], 0);
    fake.answerFor("豫园", [place("garden", 31.2272, 121.4921)], 1000);
    expect(ids(await rankedSearch(fake).search("豫園", { bias: shanghai, language: "zh-TW" }, signal()))).toEqual(["shop"]);
  });

  it("shows a place found by both searches once", async () => {
    const garden = place("garden", 31.2272, 121.4921);
    const { search } = answeringEach({ 豫園: [garden], 豫园: [garden] });
    expect(ids(await search.search("豫園", { bias: shanghai, language: "zh-TW" }, signal()))).toEqual(["garden"]);
  });

  it("puts near results first, each group in order, and keeps the order with no bias", async () => {
    const answer = [place("far1", 35.6, 139.7), place("near1", 31.23, 121.49), place("far2", 34.3, 134.0), place("near2", 31.2, 121.45)];
    const { search } = answeringEach({ shop: answer });
    expect(ids(await search.search("shop", { bias: shanghai, language: "en" }, signal()))).toEqual(["near1", "near2", "far1", "far2"]);
    expect(ids(await search.search("shop", { language: "en" }, signal()))).toEqual(["far1", "near1", "far2", "near2"]);
  });

  // "when near ones would fill the list, its last place goes to the best match elsewhere"
  it("keeps the last of 7 places for the best result elsewhere when near ones would fill the list", async () => {
    const near = Array.from({ length: 8 }, (_, i) => place(`near${String(i)}`, 31.22 + i * 0.001, 121.47));
    const { search } = answeringEach({ 豫: [place("far", 35.6, 139.7), place("far2", 34.3, 134.0), ...near] });
    const results = await search.search("豫", { bias: shanghai, language: "zh-CN" }, signal());
    expect(ids(results)).toEqual(["near0", "near1", "near2", "near3", "near4", "near5", "far"]);
  });

  it("shows at most 7, all near when nothing is elsewhere", async () => {
    const near = Array.from({ length: 9 }, (_, i) => place(`near${String(i)}`, 31.22 + i * 0.001, 121.47));
    const { search } = answeringEach({ 豫: near });
    expect(ids(await search.search("豫", { bias: shanghai, language: "zh-CN" }, signal()))).toEqual(ids(near.slice(0, 7)));
  });

  it("passes the bias and language on to every search", async () => {
    const fake = fakePlaceSearch([]);
    await rankedSearch(fake).search("豫園", { bias: shanghai, language: "zh-TW" }, signal());
    expect(fake.calls.map((c) => c.options)).toEqual([
      { bias: shanghai, language: "zh-TW" },
      { bias: shanghai, language: "zh-TW" },
    ]);
  });

  it("rejects with an AbortError once aborted, not a list", async () => {
    const controller = new AbortController();
    const asked = rankedSearch(fakePlaceSearch([place("a", 31.2, 121.4)])).search("豫園", { language: "zh-TW" }, controller.signal);
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: "AbortError" });
  });
});
