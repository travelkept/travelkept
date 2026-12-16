import { describe, expect, it } from "vitest";
import { placesToName, timeline, type Log, type LogId, type Photo, type PhotoId, type Place, type PlaceId, type TripContents, type TripId, type Zone } from "../domain";
import { hasTodoMark, logTitle, type Card } from "./log-parts";
import { photosByLog } from "./shown-photos";
import { todoCount } from "./TodoList";

// A log's title (spec/features/timeline.md, "Logs in the timeline"): its own title when the user
// gave it one, else its place's name, its place's coordinates, its place to find's name, or "Note".
// And the to-do count (spec/features/photo-import.md, "Name places"): only logs holding photos and
// without a title of their own count for a place to name. What a user sees of both is in
// tests/e2e/both-log-title.spec.ts.

const zone: Zone = { kind: "offset", minutes: 480 };
const tripId = "trip" as TripId;
const time = (hour: number) => ({ instant: Date.UTC(2026, 11, 3, hour - 8), zone, zoneSource: "metadata" as const });
const bund: Place = { id: "bund" as PlaceId, tripId, lat: 31.24, lng: 121.49, name: "The Bund", source: "search" };
const metro: Place = { id: "metro" as PlaceId, tripId, lat: 31.2304, lng: 121.4737, source: "inferred" };
const lane: Place = { id: "lane" as PlaceId, tripId, lat: 31.20803, lng: 121.46417, source: "inferred" };
const log = (id: string, hour: number, fields: Partial<Log> = {}): Log => ({ id: id as LogId, tripId, time: time(hour), createdAt: 0, ...fields });
const photo = (id: string, logId: string, hour: number): Photo => ({
  id: id as PhotoId, tripId, logId: logId as LogId, contentHash: id.padEnd(64, "0"), time: time(hour), timeSource: "metadata", coords: { kind: "present", lat: 31.2, lng: 121.4 },
});

/** The card a log is shown on, at `place`. */
function cardOf(l: Log, place: Place | undefined): Card {
  const day = timeline([l])[0];
  const entry = day?.entries[0];
  if (!day || !entry) throw new Error("no day");
  return { entry, day, place, photos: [] };
}

describe("logTitle", () => {
  it("is the log's own title when it has one, whatever its place", () => {
    expect(logTitle(cardOf(log("ride", 9, { placeId: metro.id, title: "捷運上" }), metro))).toBe("捷運上");
    expect(logTitle(cardOf(log("walk", 9, { placeId: bund.id, title: "Evening walk" }), bund))).toBe("Evening walk");
    expect(logTitle(cardOf(log("find", 9, { toFind: { name: "Dumpling shop" }, title: "Breakfast" }), undefined))).toBe("Breakfast");
    expect(logTitle(cardOf(log("note", 9, { title: "Packing" }), undefined))).toBe("Packing");
  });

  it("is, for a log without one, its place's name, its coordinates, its place to find's name or 'Note', as before titles", () => {
    expect(logTitle(cardOf(log("walk", 9, { placeId: bund.id }), bund))).toBe("The Bund");
    expect(logTitle(cardOf(log("ride", 9, { placeId: metro.id }), metro))).toBe("31.230, 121.474");
    expect(logTitle(cardOf(log("find", 9, { toFind: { name: "Dumpling shop" } }), undefined))).toBe("Dumpling shop");
    expect(logTitle(cardOf(log("note", 9), undefined))).toBe("Note");
  });
});

describe("todoCount and logs with a title of their own", () => {
  /** The to-do count of a trip, its places to name worked out as the trip page does. */
  function countOf(contents: Pick<TripContents, "places" | "logs" | "photos">): number {
    const toName = new Set(placesToName(contents).map((p) => p.id));
    return todoCount(contents.logs, photosByLog(contents.photos, {}), toName, new Set());
  }
  // Day 1 in Shanghai: a metro ride at an unnamed point (2 photos), a lane with no name visited
  // twice (2 photos, then 1), and the Bund (1 photo).
  const places = [bund, metro, lane];
  const photos = [photo("r1", "ride", 9), photo("r2", "ride", 9), photo("n1", "lane-1", 12), photo("n2", "lane-1", 12), photo("n3", "lane-2", 15), photo("b1", "walk", 18)];
  const logs = (titles: Record<string, string>) =>
    [log("ride", 9, { placeId: metro.id }), log("lane-1", 12, { placeId: lane.id }), log("lane-2", 15, { placeId: lane.id }), log("walk", 18, { placeId: bund.id })].map((l) => {
      const title = titles[l.id];
      return title === undefined ? l : { ...l, title };
    });

  it("counts every photo at places to name while no log there has a title", () => {
    expect(countOf({ places, logs: logs({}), photos })).toBe(5);
  });

  it("drops the photos of a place whose every log has a title", () => {
    expect(countOf({ places, logs: logs({ ride: "捷運上" }), photos })).toBe(3);
    expect(countOf({ places, logs: logs({ ride: "捷運上", "lane-1": "Noodles", "lane-2": "Tea" }), photos })).toBe(0);
  });

  it("counts only the untitled logs' photos at a place some of whose logs have a title", () => {
    expect(countOf({ places, logs: logs({ "lane-1": "Noodles" }), photos })).toBe(3);
  });

  it("still counts a titled log's photos for another reason it is on the list", () => {
    const listed = logs({ ride: "捷運上" }).map((l) => (l.id === "ride" ? { ...l, todo: ["time-from-file" as const] } : l));
    expect(countOf({ places, logs: listed, photos })).toBe(5);
  });
});

describe("the card's to-do mark and a log's own title", () => {
  // spec/features/timeline.md, "Reviewing imported logs"; photo-import.md, "Marks in the timeline".
  const withPhotos = (l: Log, place: Place): Card => ({ ...cardOf(l, place), photos: photosByLog([photo(`${l.id}-p`, l.id, 9)], {})[l.id] ?? [] });

  it("marks an untitled log holding photos at a place to name", () => {
    expect(hasTodoMark(withPhotos(log("a", 9, { placeId: metro.id }), metro))).toBe(true);
  });

  it("does not mark a titled log there for the place alone", () => {
    expect(hasTodoMark(withPhotos(log("a", 9, { placeId: metro.id, title: "捷運上" }), metro))).toBe(false);
  });

  it("still marks a titled log there for another reason it is on the list", () => {
    expect(hasTodoMark(withPhotos(log("a", 9, { placeId: metro.id, title: "捷運上", todo: ["time-from-file"] }), metro))).toBe(true);
  });
});
