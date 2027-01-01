import { expect, type Locator, type Page } from "@playwright/test";

// The fake points of interest (src/providers/points-of-interest.ts, `fakePointsOfInterest`), which
// src/main.tsx puts on `window.pointsOfInterest` in the development server's e2e mode, given up on
// after 3 seconds. What the tests use of it:
//
//   calls: { points: { lat: number; lng: number }[]; options: { names: string; waiting?: boolean } }[]
//     // one entry per ask, every point it carried, in order (`near` asks carry one point)
//   answer(found: Candidate[] | ((point) => Candidate[]), afterMs?: number): void
//     // what every later ask finds for each of its points; a function that throws for any point
//     // makes the whole ask reject with what it threw, as one Overpass query fails together
//   fail(error: Error | undefined): void   // every later ask rejects with it
//
// A busy Overpass is an error named "BusyError"; one that does not answer is an answer slower than
// the 3 seconds the fake is waited for, which fails with an error named "TimeoutError".

export interface Candidate {
  name: string;
  tag: string;
  distanceMeters: number;
  providerId: string;
}
export interface Point {
  lat: number;
  lng: number;
}
/** One ask of the fake: every point it carried, in order, and the names asked for ("local": each place's own). */
export interface PoiAsk {
  points: Point[];
  /** `waiting` is the import's: the ask gives up after about 8 seconds in all (spec/features/map.md, "A service that does not answer"). */
  options: { names: string; waiting?: boolean };
}
/** How an ask fails: as a busy Overpass ("BusyError"), or any other error ("Error"). */
export interface Failure {
  name: string;
  message: string;
}
/** What the fake answers for one point: its candidates, or a failure of the whole ask holding it. */
export type PointAnswer = { at: Point; found: Candidate[] } | { at: Point; fails: Failure };

/** What the fake answers: per point, else `otherwise` (nothing by default), after `afterMs`; or every ask fails. */
export interface PoiSetup {
  byPoint?: PointAnswer[];
  otherwise?: Candidate[];
  afterMs?: number;
  /** Every answer waits until the test calls `releasePoiAnswers(page)`, in place of `afterMs`. */
  held?: boolean;
  fail?: Failure;
}

interface FakePoi {
  calls: PoiAsk[];
  answer(found: Candidate[] | ((point: Point) => Candidate[]), after?: number | PromiseLike<unknown>): void;
  fail(error: Error | undefined): void;
}
type FakeWindow = Window & { pointsOfInterest?: FakePoi };
const missing = "No fake points of interest on window.pointsOfInterest: src/main.tsx puts fakePointsOfInterest() there in e2e mode";

export const busyFailure: Failure = { name: "BusyError", message: "Overpass is busy" };
/** A failure that is not busyness, as Overpass's message gives it: the status code, nothing it wrote back. */
export const brokenFailure: Failure = { name: "Error", message: "Overpass answered 500" };

/**
 * Sets the fake up before the app's own code runs, on every load of the page, so a trip that looks
 * up names as it opens asks the fake as set up. Call before the page is loaded. The setting up runs
 * in the page, so it holds everything it needs.
 */
export async function poiFromStart(page: Page, setup: PoiSetup): Promise<void> {
  await page.addInitScript((setup: PoiSetup) => {
    const configure = (fake: FakePoi) => {
      if (setup.fail) {
        fake.fail(Object.assign(new Error(setup.fail.message), { name: setup.fail.name }));
        return;
      }
      fake.fail(undefined);
      const same = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
      fake.answer((point) => {
        const hit = (setup.byPoint ?? []).find((a) => same(a.at, point));
        if (hit && "fails" in hit) throw Object.assign(new Error(hit.fails.message), { name: hit.fails.name });
        return hit ? hit.found : (setup.otherwise ?? []);
      }, setup.held ? new Promise<void>((resolve) => { Object.assign(window, { releasePoiAnswers: resolve }); }) : (setup.afterMs ?? 0));
    };
    let fake: FakePoi | undefined;
    // src/main.tsx assigns the fake to the window; it is set up the moment it is.
    Object.defineProperty(window, "pointsOfInterest", {
      configurable: true,
      get: () => fake,
      set: (value: FakePoi) => {
        fake = value;
        // Kept to be said by the test rather than thrown here, where it would stop the app loading.
        try {
          configure(value);
        } catch (e) {
          Object.assign(window, { poiSetupError: String(e) });
        }
      },
    });
  }, setup);
}

/** Lets the answers `poiFromStart` was told to hold arrive. */
export async function releasePoiAnswers(page: Page): Promise<void> {
  await page.evaluate(() => {
    const release = (window as unknown as { releasePoiAnswers?: () => void }).releasePoiAnswers;
    if (!release) throw new Error("no held answers: poiFromStart was not told `held`");
    release();
  });
}

/** Sets the fake up from now on, on the page as it is. */
export async function setPoi(page: Page, setup: PoiSetup): Promise<void> {
  await page.evaluate(({ setup, missing }) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    if (setup.fail) {
      fake.fail(Object.assign(new Error(setup.fail.message), { name: setup.fail.name }));
      return;
    }
    fake.fail(undefined);
    const same = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
    fake.answer((point) => {
      const hit = (setup.byPoint ?? []).find((a) => same(a.at, point));
      if (hit && "fails" in hit) throw Object.assign(new Error(hit.fails.message), { name: hit.fails.name });
      return hit ? hit.found : (setup.otherwise ?? []);
    }, setup.afterMs ?? 0);
  }, { setup, missing });
}

/** Every ask the fake was given since the page loaded, in order. */
export const poiAsks = (page: Page): Promise<PoiAsk[]> =>
  page.evaluate((missing) => {
    const setupError = (window as FakeWindow & { poiSetupError?: string }).poiSetupError;
    if (setupError !== undefined) throw new Error(`The fake points of interest could not be set up: ${setupError}`);
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    return JSON.parse(JSON.stringify(fake.calls)) as PoiAsk[];
  }, missing);

const samePoint = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;

/** Whether an ask carried exactly these points, in any order. */
export function carried(ask: PoiAsk | undefined, points: Point[]): boolean {
  const asked = ask?.points ?? [];
  return asked.length === points.length && points.every((p) => asked.some((q) => samePoint(p, q)));
}

/** Waits until the fake has been asked `n` times in all, and checks it is not asked more just after. */
export async function expectAsks(page: Page, n: number, message?: string): Promise<PoiAsk[]> {
  await expect.poll(async () => (await poiAsks(page)).length, { message: message ?? `asked ${String(n)} times` }).toBe(n);
  return poiAsks(page);
}

// ---- The preload at import (the plan's "PR B addition: preload at import"; spec/features/map.md,
// "Lookups kept on the device", "What is sent"). src/main.tsx puts a second fake on
// `window.poiPreload` in e2e mode (src/providers/points-of-interest.ts, `fakePreloader`), which the
// kept lookups ask, 2 places to a chunk in e2e mode, before an import names its places; by default
// every ask of it fails ("preload off"), so a spec that does not set it up sees the import as before.
// What the tests use of it:
//
//   calls: { points: Point[]; options: { names: string; waiting?: boolean }; serverSeconds: number }[]
//   answer(found: Candidate[] | ((point) => Candidate[]), after?: number): void
//   fail(error: Error | undefined): void

/** One ask of the preload: the places it carried, and the seconds Overpass was asked to finish within. */
export interface PreloadAsk {
  points: Point[];
  options: { names: string; waiting?: boolean };
  serverSeconds: number;
}
/** What the preload answers: per point, else `otherwise` (nothing by default); or every ask fails. */
export interface PreloadSetup {
  byPoint?: PointAnswer[];
  otherwise?: Candidate[];
  fail?: Failure;
}
interface FakePreload {
  calls: PreloadAsk[];
  answer(found: Candidate[] | ((point: Point) => Candidate[]), after?: number): void;
  fail(error: Error | undefined): void;
}
const missingPreload = "No fake preload on window.poiPreload: src/main.tsx puts fakePreloader() there in e2e mode";

/**
 * Sets the preload's fake up before the app's own code runs, on every load of the page, as
 * `poiFromStart` does for the points of interest. Call before the page is loaded.
 */
export async function preloadFromStart(page: Page, setup: PreloadSetup): Promise<void> {
  await page.addInitScript((setup: PreloadSetup) => {
    const configure = (fake: FakePreload) => {
      if (setup.fail) {
        fake.fail(Object.assign(new Error(setup.fail.message), { name: setup.fail.name }));
        return;
      }
      fake.fail(undefined);
      const same = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
      fake.answer((point) => {
        const hit = (setup.byPoint ?? []).find((a) => same(a.at, point));
        if (hit && "fails" in hit) throw Object.assign(new Error(hit.fails.message), { name: hit.fails.name });
        return hit ? hit.found : (setup.otherwise ?? []);
      }, 0);
    };
    let fake: FakePreload | undefined;
    Object.defineProperty(window, "poiPreload", {
      configurable: true,
      get: () => fake,
      set: (value: FakePreload) => {
        fake = value;
        try {
          configure(value);
        } catch (e) {
          Object.assign(window, { preloadSetupError: String(e) });
        }
      },
    });
  }, setup);
}

/** Every ask the preload's fake was given since the page loaded, in order. */
export const preloadAsks = (page: Page): Promise<PreloadAsk[]> =>
  page.evaluate((missing) => {
    const setupError = (window as Window & { preloadSetupError?: string }).preloadSetupError;
    if (setupError !== undefined) throw new Error(`The fake preload could not be set up: ${setupError}`);
    const fake = (window as Window & { poiPreload?: FakePreload }).poiPreload;
    if (!fake) throw new Error(missing);
    return JSON.parse(JSON.stringify(fake.calls)) as PreloadAsk[];
  }, missingPreload);

// ---- What the to-do list shows of looking up names (spec/features/photo-import.md, "Name places",
// "One status line"). The status line is an element with role "status" at the top of the "Name
// places" group, holding its words and, when waiting, the button "Look again now". The note on
// the trip page, "Found names for 2 places", is a role "status" element too, outside the list.

export const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");
export const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");
export const statusLine = (page: Page) => namePlaces(page).getByRole("status");
export const lookAgainNow = (page: Page) => namePlaces(page).getByRole("button", { name: "Look again now", exact: true });
export const foundNote = (page: Page, text?: string) => page.getByRole("status").filter({ hasText: text ?? /^Found names for \d+ places?$/ });
export const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });
export const lookUpAgain = (where: Locator) => where.getByRole("button", { name: "Look up again", exact: true });

/**
 * The countdown's "m:ss" for `seconds` and the second or two before, since the page's clock runs
 * on between the app's showing it and the test's reading it.
 */
function aboutIn(seconds: number): string {
  const as = (s: number) => `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
  return `(?:${[seconds, seconds - 1, seconds - 2].filter((s) => s >= 0).map(as).join("|")})`;
}

/** The status line's words when waiting, `lead` then the countdown near `seconds`. */
const waitingLine = (lead: string, seconds: number) => new RegExp(`${lead.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} looking again in ${aboutIn(seconds)}`);
export const busyLine = (seconds: number) => waitingLine("The place-lookup service is busy,", seconds);
export const noAnswerLine = (seconds: number) => waitingLine("The place-lookup service didn't answer,", seconds);
export const failedLine = (seconds: number) => waitingLine("Couldn't look up names,", seconds);
export const offlineLine = "No network, will look again when connected";

/**
 * The colour a block shows: its own background, or the nearest ancestor's that has one, since the
 * bar may be coloured on a wrapper.
 */
export const shownBackground = (where: Locator): Promise<string> =>
  where.evaluate((el) => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const colour = getComputedStyle(e).backgroundColor;
      if (colour !== "rgba(0, 0, 0, 0)" && colour !== "transparent") return colour;
    }
    return "transparent";
  });
