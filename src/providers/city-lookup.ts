/**
 * The city a point lies in (spec/features/sharing.md, "Sharing as an image"), for the image a trip
 * is shared as. One role behind one interface: Photon's /reverse is the real one, the fake stands in
 * for it in the end-to-end tests, and the same contract tests run on both.
 */
import type { NameLanguage } from "../domain";
import { giveUpAfter, SERVICE_TIMEOUT_MS } from "./give-up";
import { photonPacer, type Acquire } from "./photon-poi";
import { askPhoton, PHOTON_LANG } from "./place-search";

export interface CityOptions {
  /** Which names to give. */
  names: NameLanguage;
}

export interface CityLookup {
  /**
   * The city at `point`, or undefined when the service knows none. Rejects with an error named
   * "AbortError" once `signal` aborts, and with an error when the service fails or does not answer.
   */
  cityAt(point: { lat: number; lng: number }, options: CityOptions, signal: AbortSignal): Promise<string | undefined>;
}

const PHOTON_REVERSE = "https://photon.komoot.io/reverse";
/** Where a Photon address says which town it is in, nearest first. */
const CITY_FIELDS = ["city", "town", "village", "county"] as const;

function cityOf(feature: unknown): string | undefined {
  const properties = typeof feature === "object" && feature !== null && "properties" in feature ? feature.properties : undefined;
  if (typeof properties !== "object" || properties === null) return undefined;
  const fields = properties as Record<string, unknown>;
  return CITY_FIELDS.map((k) => fields[k]).find((v): v is string => typeof v === "string" && v !== "");
}

/**
 * Photon's /reverse (photon.komoot.io), which needs no key. Sends only the point and the language
 * (spec/features/map.md, "What is sent"). `acquire` is the pace shared with the app's other lookups
 * that go one point to a request.
 */
export function photonCity(send: typeof globalThis.fetch = fetch, timeoutMs = SERVICE_TIMEOUT_MS, acquire: Acquire = photonPacer()): CityLookup {
  return {
    async cityAt(point, options, signal) {
      const release = await acquire(signal);
      try {
        const url = new URL(PHOTON_REVERSE);
        url.searchParams.set("lat", String(point.lat));
        url.searchParams.set("lon", String(point.lng));
        url.searchParams.set("lang", PHOTON_LANG[options.names]);
        url.searchParams.set("limit", "1");
        return cityOf((await askPhoton(send, url, signal, timeoutMs))[0]);
      } finally {
        release();
      }
    },
  };
}

type Found = string | undefined | ((point: { lat: number; lng: number }) => string | undefined);

export interface FakeCityLookup extends CityLookup {
  /** Every lookup asked for, in order. */
  readonly calls: readonly { point: { lat: number; lng: number }; options: CityOptions }[];
  /** What every later ask finds, answered `afterMs` later; a function answers per point. */
  answer(found: Found, afterMs?: number): void;
  /** Every later ask rejects with it; undefined undoes that. */
  fail(error: Error | undefined): void;
}

/**
 * A lookup with no network, answering what it was told; it finds nothing until told otherwise. It
 * answers on a later turn, never at once, so a lookup aborted just after it is asked still rejects,
 * as a real one would.
 */
export function fakeCityLookup(found?: string, timeoutMs = SERVICE_TIMEOUT_MS): FakeCityLookup {
  let answer: { found: Found; afterMs: number } = { found, afterMs: 0 };
  let failure: Error | undefined;
  const calls: { point: { lat: number; lng: number }; options: CityOptions }[] = [];
  return {
    calls,
    answer(next, afterMs = 0) {
      answer = { found: next, afterMs };
    },
    fail(error) {
      failure = error;
    },
    cityAt(point, options, outer) {
      calls.push({ point: { lat: point.lat, lng: point.lng }, options });
      const given = answer, failing = failure;
      return giveUpAfter("The lookup", timeoutMs, outer, (signal) => new Promise<string | undefined>((resolve, reject) => {
        // `giveUpAfter` has settled the ask by the time its signal aborts, so only the timer is left.
        const timer = setTimeout(() => {
          if (failing) reject(failing);
          else resolve(typeof given.found === "function" ? given.found(point) : given.found);
        }, given.afterMs);
        signal.addEventListener("abort", () => { clearTimeout(timer); }, { once: true });
      }));
    },
  };
}
