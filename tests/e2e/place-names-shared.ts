import { expect, type Locator, type Page } from "@playwright/test";
import { storeTrip } from "./card-helpers";
import { utc, type EditTrip } from "./edit-helpers";
import { savedTrip } from "./import-helpers";
import { mapArea } from "./map-helpers";

// Steps shared by both-place-names.spec.ts and one-place-names.spec.ts.

interface Candidate {
  name: string;
  tag: string;
  distanceMeters: number;
  providerId: string;
}

interface PoiCall {
  points: { lat: number; lng: number }[];
  options: { names: string };
}

interface FakePointsOfInterest {
  calls: PoiCall[];
  answer(candidates: Candidate[], afterMs?: number): void;
  fail(error: Error | undefined): void;
}

export type FakeWindow = Window & { pointsOfInterest?: FakePointsOfInterest };

export const missing = "No fake points of interest on window.pointsOfInterest: src/main.tsx puts fakePointsOfInterest() there in e2e mode";

/** Tells the fake what every later ask finds, answered `afterMs` later. */
export const answerPoi = (page: Page, candidates: Candidate[], afterMs = 0) =>
  page.evaluate(({ candidates, afterMs, missing }) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    fake.answer(candidates, afterMs);
  }, { candidates, afterMs, missing });

/** Every ask the fake was given, in order. */
export const poiCalls = (page: Page): Promise<PoiCall[]> =>
  page.evaluate((missing) => {
    const fake = (window as FakeWindow).pointsOfInterest;
    if (!fake) throw new Error(missing);
    return JSON.parse(JSON.stringify(fake.calls)) as PoiCall[];
  }, missing);

export const ximen: Candidate = { name: "Ximen Station", tag: "railway=station", distanceMeters: 18.4, providerId: "osm:N1001" };

const fongDa: Candidate = { name: "Fong Da Coffee", tag: "amenity=cafe", distanceMeters: 22, providerId: "osm:N1002" };

// A kind the app has no word of its own for: the tag's value, put into words.
// Its name is long on purpose: a button for it must wrap inside its row at a phone's width.
const fitness: Candidate = { name: "Riverside Fitness and Wellness Centre of Taipei", tag: "leisure=fitness_station", distanceMeters: 41, providerId: "osm:N1003" };

export const several = [ximen, fongDa, fitness];

export const buttonNames = ["Ximen Station · Station · 18 m", "Fong Da Coffee · Café · 22 m", "Riverside Fitness and Wellness Centre of Taipei · Fitness station · 41 m"];

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const closeSummary = (page: Page) => summary(page).getByRole("button", { name: "Close" }).click();

const namePlaces = (page: Page) => page.getByRole("heading", { name: /^Name places · \d+$/ }).locator("xpath=ancestor::*[.//li][1]");

export const placeRows = (page: Page) => namePlaces(page).getByRole("listitem");

export const candidateButtons = (where: Locator) => where.getByRole("button", { name: / · \d+ m$/ });

export const typeAName = (where: Locator) => where.getByRole("button", { name: "Type a name", exact: true });

/** A log card in the timeline, by the time it shows. */
export const cardAt = (page: Page, hhmm: string) => page.locator("[data-log-id]").filter({ hasText: hhmm });

export const nearPoint = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

export interface SavedPlace {
  id: string;
  lat: number;
  lng: number;
  name?: string;
  source: string;
  providerId?: string;
  candidates?: Candidate[];
}

export const savedPlaces = async (page: Page) => (await savedTrip(page)).tripJson.places as SavedPlace[];

export const savedPlaceAt = async (page: Page, spot: { lat: number; lng: number }) => (await savedPlaces(page)).find((p) => nearPoint(p, spot));

// ---- A trip with places to name, written straight into the browser's storage.

const temple = { lat: 25.0333, lng: 121.5 };

const at = (hhmm: string) => ({ instant: utc(hhmm), zone: "+08:00", zoneSource: "metadata" });

let hashes = 0;

export const photo = (id: string, logId: string, hhmm: string, fields: Record<string, unknown> = {}) => {
  hashes += 1;
  return { id, logId, contentHash: String(hashes).padStart(12, "0").padEnd(64, "b"), time: at(hhmm), timeSource: "metadata", coords: { kind: "present", ...temple }, ...fields };
};

/**
 * A day in Taipei on Thursday 1 October 2026:
 * - morning, at the unnamed place by the temple, 10:00 – 10:10: two photos;
 * - lunch, Garden, 12:00: one photo;
 * - evening, back at the unnamed place, 19:00: one photo;
 * - note, at the unnamed place, 20:00: written by hand, "Tea", no photos;
 * - walk, at another unnamed place with candidates, 21:00: written by hand, no photos.
 * The place by the temple offers Ximen Station, Fong Da Coffee and Riverside Fitness and Wellness Centre of Taipei. Its three
 * photos are the trip's whole to-do count.
 */
export interface NamesTrip extends Omit<EditTrip, "places" | "photos"> {
  places: SavedPlace[];
  photos: ReturnType<typeof photo>[];
}

export const namesTrip: NamesTrip = {
  schemaVersion: 1,
  trip: { id: "taipei-names", name: "Taipei names", homeZone: "Asia/Taipei" },
  places: [
    { id: "spot", ...temple, source: "inferred", candidates: several },
    { id: "garden", lat: 25.0667, lng: 121.5, name: "Garden", source: "search" },
    { id: "quiet", lat: 25.1, lng: 121.6, source: "inferred", candidates: [fongDa, fitness] },
  ],
  logs: [
    { id: "morning", time: at("10:00"), createdAt: utc("09:00"), placeId: "spot" },
    { id: "lunch", time: at("12:00"), createdAt: utc("09:00"), placeId: "garden" },
    { id: "evening", time: at("19:00"), createdAt: utc("09:00"), placeId: "spot" },
    { id: "note", time: at("20:00"), createdAt: utc("09:00"), placeId: "spot", description: "Tea" },
    { id: "walk", time: at("21:00"), createdAt: utc("09:00"), placeId: "quiet", description: "Walk" },
  ],
  photos: [
    photo("m1", "morning", "10:00"),
    photo("m2", "morning", "10:10"),
    photo("l1", "lunch", "12:00", { coords: { kind: "present", lat: 25.0667, lng: 121.5 } }),
    photo("e1", "evening", "19:00"),
  ],
};

export async function openNamesTrip(page: Page, trip: NamesTrip = namesTrip): Promise<void> {
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
  await expect(mapArea(page).locator(".maplibregl-canvas")).toBeVisible();
}
