import { describe, expect, it } from "vitest";
import { changeTime, mergeTrip, type LogId, type Photo, type PhotoId, type TripContents, type TripId } from "./index";

const tripId = "trip-1" as TripId;
const zone = { kind: "offset", minutes: 540 } as const;
const time = { instant: Date.UTC(2026, 9, 22), zone, zoneSource: "metadata" } as const;
const trip = { id: tripId, name: "Japan", homeZone: zone };
const log = (id: string, stamp: number) => ({ id: id as LogId, tripId, time, createdAt: 0, changedAt: changeTime(stamp) });
const photo = (logId: string, stamp: number): Photo => ({ id: "p" as PhotoId, tripId, logId: logId as LogId, contentHash: "a".repeat(64), time, timeSource: "metadata", coords: { kind: "absent" }, changedAt: changeTime(stamp) });

describe("mergeTrip", () => {
  // One device moved a photo into a log at the very time another deleted that log. The photo goes
  // with the log, and must stay gone when the copy from before the move is merged in later.
  it("keeps a photo that went with its deleted log from coming back from an older copy", () => {
    const older: TripContents = { trip, places: [], logs: [log("a", 1), log("b", 1)], photos: [photo("a", 1)] };
    const moved: TripContents = { ...older, logs: [log("a", 2), log("b", 2)], photos: [photo("b", 2)] };
    const deleted: TripContents = { ...older, logs: [log("a", 1)], removed: [{ kind: "log", id: "b", at: changeTime(2) }] };
    expect(mergeTrip(mergeTrip(moved, deleted), older).photos).toEqual([]);
  });
});
