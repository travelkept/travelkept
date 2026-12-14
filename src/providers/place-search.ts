/**
 * Place search (spec/features/map.md, "Map provider" and "By name"): finding places by name while
 * the user types. One role behind one interface: Photon is the real one, the fake stands in for it
 * in the end-to-end tests, and the same contract tests run on both.
 */
import { giveUpAfter, SERVICE_TIMEOUT_MS } from "./give-up";

export interface SearchOptions {
  /** The point to rank results around. */
  bias?: { lat: number; lng: number } | undefined;
  /** The device's language, as a locale such as "en-GB" or "zh-TW". */
  language: string;
}

export interface PlaceResult {
  /** The provider's identifier, naming the provider and the object: "osm:W336641107". */
  id: string;
  name: string;
  /** What places it: street, town, country. */
  line: string;
  lat: number;
  lng: number;
}

export interface PlaceSearch {
  /** Rejects with an error named "AbortError" once `signal` aborts, and with an error when the service fails. */
  search(text: string, options: SearchOptions, signal: AbortSignal): Promise<PlaceResult[]>;
}

const PHOTON = "https://photon.komoot.io/api";
/**
 * Twice or so what is shown (rankedSearch), so a place near the bias that Photon ranks below
 * matches far away can still be lifted to the top.
 */
const LIMIT = 15;
/**
 * Photon weighs its bias over a scale set by a map zoom level, about a kilometre at its default
 * of 16, so a match a city away gains almost nothing over one in another country. 10 widens it
 * to about the distance a bias may reach (spec/features/map.md, "By name").
 */
const BIAS_ZOOM = 10;

/**
 * The language Photon is asked for: English, German or French when the device's language is one
 * of those, which are all Photon offers; otherwise names in the place's own language. Always
 * explicit, since without it Photon follows the browser's Accept-Language and gives a device set
 * to Chinese English names (checked December 2026).
 */
export function photonLanguage(locale: string): string {
  const primary = locale.split("-")[0]?.toLowerCase() ?? "";
  return ["en", "de", "fr"].includes(primary) ? primary : "default";
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (o: Json, key: string): string | undefined => (typeof o[key] === "string" && o[key] !== "" ? o[key] : undefined);

/**
 * One feature of Photon's answer as a result, or undefined when it lacks what a place needs. The
 * answer comes from outside the app, so its shape is checked, not trusted.
 */
export function toResult(feature: unknown): PlaceResult | undefined {
  if (!isObject(feature) || !isObject(feature.properties) || !isObject(feature.geometry)) return undefined;
  const p = feature.properties;
  const [lng, lat] = Array.isArray(feature.geometry.coordinates) ? (feature.geometry.coordinates as unknown[]) : [];
  const type = text(p, "osm_type");
  const osmId = typeof p.osm_id === "number" || typeof p.osm_id === "string" ? String(p.osm_id) : undefined;
  if (typeof lat !== "number" || typeof lng !== "number" || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !type || !osmId) return undefined;
  const street = text(p, "street");
  const name = text(p, "name") ?? [text(p, "housenumber"), street].filter(Boolean).join(" ");
  if (!name) return undefined;
  const town = text(p, "city") ?? text(p, "town") ?? text(p, "county") ?? text(p, "state");
  const line = [street, town, text(p, "country")].filter((part): part is string => part !== undefined && part !== name);
  return { id: `osm:${type}${osmId}`, name, line: [...new Set(line)].join(", "), lat, lng };
}

/**
 * Asks Photon at `url` and gives the features of its answer, unchecked. An error answer, one with
 * no list of features, or none within `timeoutMs` rejects, so a failure is never taken for
 * "nothing found" and a hung connection never for an answer still to come.
 */
export function askPhoton(send: typeof globalThis.fetch, url: URL, signal: AbortSignal, timeoutMs: number): Promise<unknown[]> {
  return giveUpAfter("Photon", timeoutMs, signal, async (giveUp) => {
    const response = await send(url, { signal: giveUp });
    if (!response.ok) throw new Error(`Photon answered ${String(response.status)}: ${(await response.text()).slice(0, 200)}`);
    const body: unknown = await response.json();
    const features = isObject(body) && Array.isArray(body.features) ? (body.features as unknown[]) : undefined;
    if (!features) throw new Error("Photon's answer has no list of places");
    return features;
  });
}

/**
 * Photon (photon.komoot.io), a search over OpenStreetMap's data that needs no key and allows
 * asking while the user types. `send` is the browser's fetch, given so tests can answer for it.
 */
export function photon(send: typeof globalThis.fetch = fetch, timeoutMs = SERVICE_TIMEOUT_MS): PlaceSearch {
  return {
    async search(query, options, signal) {
      const url = new URL(PHOTON);
      url.searchParams.set("q", query);
      url.searchParams.set("lang", photonLanguage(options.language));
      url.searchParams.set("limit", String(LIMIT));
      if (options.bias) {
        url.searchParams.set("lat", options.bias.lat.toFixed(5));
        url.searchParams.set("lon", options.bias.lng.toFixed(5));
        url.searchParams.set("zoom", String(BIAS_ZOOM));
      }
      return (await askPhoton(send, url, signal, timeoutMs)).flatMap((f) => toResult(f) ?? []);
    },
  };
}

export interface FakePlaceSearch extends PlaceSearch {
  /** Every search asked for, in order. */
  readonly calls: readonly { text: string; options: SearchOptions }[];
  /** What every later search finds, whatever its text. */
  answer(results: readonly PlaceResult[]): void;
  /**
   * What later searches for exactly `text` find, answered `afterMs` later, so a test can make an
   * older search answer after a newer one.
   */
  answerFor(text: string, results: readonly PlaceResult[], afterMs: number): void;
  /** Every later search rejects with it; undefined undoes that. */
  fail(error: Error | undefined): void;
}

/**
 * A search with no network, answering what it was told. It answers on a later turn, never at
 * once, so a search aborted just after it is asked still rejects, as a real one would.
 */
export function fakePlaceSearch(results: readonly PlaceResult[] = [], timeoutMs = SERVICE_TIMEOUT_MS): FakePlaceSearch {
  let answer = [...results];
  let failure: Error | undefined;
  const byText = new Map<string, { results: PlaceResult[]; afterMs: number }>();
  const calls: { text: string; options: SearchOptions }[] = [];
  return {
    calls,
    answer(next) {
      answer = [...next];
    },
    answerFor(text, found, afterMs) {
      byText.set(text, { results: [...found], afterMs });
    },
    fail(error) {
      failure = error;
    },
    search(query, options, outer) {
      calls.push({ text: query, options });
      // Given up on as the real one is, so a test can make the service seem not to answer.
      return giveUpAfter("The place search", timeoutMs, outer, (signal) => new Promise<PlaceResult[]>((resolve, reject) => {
        const aborted = () => { reject(new DOMException("The search was aborted.", "AbortError")); };
        if (signal.aborted) {
          aborted();
          return;
        }
        signal.addEventListener("abort", aborted, { once: true });
        const given = byText.get(query);
        setTimeout(() => {
          signal.removeEventListener("abort", aborted);
          if (signal.aborted) return;
          if (failure) reject(failure);
          else resolve([...(given?.results ?? answer)]);
        }, given?.afterMs ?? 0);
      }));
    },
  };
}
