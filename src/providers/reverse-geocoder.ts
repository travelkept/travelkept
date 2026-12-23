/**
 * Reverse geocoding (spec/features/map.md, "Adding a place on the map", "What is there"): what
 * lies at a point picked on the map. One role behind one interface: Photon's /reverse is the real
 * one, the fake stands in for it in the end-to-end tests, and the same contract tests run on both.
 */
import type { NameLanguage } from "../domain";
import { giveUpAfter, SERVICE_TIMEOUT_MS } from "./give-up";
import { askPhoton, PHOTON_LANG, toResult, type PlaceResult } from "./place-search";

export interface ReverseOptions {
  /** Which names to give. */
  names: NameLanguage;
}

export interface ReverseGeocoder {
  /**
   * The nearest thing with a name within about 50 m of `point`, or undefined when there is none.
   * Rejects with an error named "AbortError" once `signal` aborts, and with an error when the
   * service fails.
   */
  whatIsAt(point: { lat: number; lng: number }, options: ReverseOptions, signal: AbortSignal): Promise<PlaceResult | undefined>;
}

const PHOTON_REVERSE = "https://photon.komoot.io/reverse";
/** "Within about 50 m", in Photon's kilometres. */
const RADIUS_KM = 0.05;
/**
 * More than one, since the nearest things are often bare addresses or buildings with no name,
 * which are passed over for the first with a name (recorded in Berlin, December 2026).
 */
const LIMIT = 5;

/** Whether a Photon feature has a name of its own, rather than one made from its address. */
const named = (feature: unknown) => {
  const properties = typeof feature === "object" && feature !== null && "properties" in feature ? feature.properties : undefined;
  const name = typeof properties === "object" && properties !== null && "name" in properties ? properties.name : undefined;
  return typeof name === "string" && name !== "";
};

/**
 * Photon's /reverse (photon.komoot.io), which needs no key. Sends only the point, the language asked for,
 * how far to look and how many to give (spec/features/map.md, "What is sent"). `send` is the
 * browser's fetch, given so tests can answer for it.
 */
export function photonReverse(send: typeof globalThis.fetch = fetch, timeoutMs = SERVICE_TIMEOUT_MS): ReverseGeocoder {
  return {
    async whatIsAt(point, options, signal) {
      const url = new URL(PHOTON_REVERSE);
      url.searchParams.set("lat", String(point.lat));
      url.searchParams.set("lon", String(point.lng));
      url.searchParams.set("lang", PHOTON_LANG[options.names]);
      url.searchParams.set("radius", String(RADIUS_KM));
      url.searchParams.set("limit", String(LIMIT));
      // The first named feature that reads as a place: one with a name but no usable point is passed over too.
      for (const feature of await askPhoton(send, url, signal, timeoutMs)) {
        const result = named(feature) ? toResult(feature) : undefined;
        if (result) return result;
      }
      return undefined;
    },
  };
}

export interface FakeReverseGeocoder extends ReverseGeocoder {
  /** Every lookup asked for, in order. */
  readonly calls: readonly { point: { lat: number; lng: number }; options: ReverseOptions }[];
  /**
   * What every later lookup finds (undefined: nothing near), answered `afterMs` later. Each lookup
   * keeps what was set when it was asked, so a test can make an older one answer after a newer one.
   */
  answer(result: PlaceResult | undefined, afterMs?: number): void;
  /** Every later lookup rejects with it; undefined undoes that. */
  fail(error: Error | undefined): void;
}

/**
 * A lookup with no network, answering what it was told; it finds nothing until told otherwise. It
 * answers on a later turn, never at once, so a lookup aborted just after it is asked still
 * rejects, as a real one would.
 */
export function fakeReverseGeocoder(result?: PlaceResult, timeoutMs = SERVICE_TIMEOUT_MS): FakeReverseGeocoder {
  let answer = { result, afterMs: 0 };
  let failure: Error | undefined;
  const calls: { point: { lat: number; lng: number }; options: ReverseOptions }[] = [];
  return {
    calls,
    answer(next, afterMs = 0) {
      answer = { result: next, afterMs };
    },
    fail(error) {
      failure = error;
    },
    whatIsAt(point, options, outer) {
      calls.push({ point: { lat: point.lat, lng: point.lng }, options });
      const given = answer, failing = failure;
      // Given up on as the real one is, so a test can make the service seem not to answer.
      return giveUpAfter("The lookup", timeoutMs, outer, (signal) => new Promise<PlaceResult | undefined>((resolve, reject) => {
        const aborted = () => { reject(new DOMException("The lookup was aborted.", "AbortError")); };
        if (signal.aborted) {
          aborted();
          return;
        }
        signal.addEventListener("abort", aborted, { once: true });
        setTimeout(() => {
          signal.removeEventListener("abort", aborted);
          if (signal.aborted) return;
          if (failing) reject(failing);
          else resolve(given.result && { ...given.result });
        }, given.afterMs);
      }));
    },
  };
}
