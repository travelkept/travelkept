import { describe, expect, it } from "vitest";
import { selectAllToShare, sharePickList, type LocalTime, type Log, type LogId, type PhotoId, type ShareTrip, type TripId } from "./index";

// The pick list of step 1 (spec/features/sharing.md): what is hidden from it cannot be shared, and
// is counted. Nothing is hidden unless a check is given.

const time: LocalTime = { instant: 0, zone: { kind: "offset", minutes: 0 }, zoneSource: "metadata" };
const log = (id: string): Log => ({ id: id as LogId, tripId: "t" as TripId, time, createdAt: 0 });
const photo = (id: string, logId: string) => ({ id: id as PhotoId, logId: logId as LogId, time, onDevice: true });
const trip: ShareTrip = { name: "Japan", places: [], logs: [log("a"), log("b")], photos: [photo("a1", "a"), photo("a2", "a"), photo("b1", "b")] };

describe("the pick list", () => {
  it("offers everything by default", () => {
    expect(sharePickList(trip)).toEqual({ trip, hidden: 0 });
  });

  it("leaves out hidden items, a hidden log with its photos, and counts them", () => {
    const list = sharePickList(trip, (item) => item.id === "b" || item.id === "a2");
    expect(list.hidden).toBe(2);
    expect([...selectAllToShare(list.trip).logs]).toEqual(["a"]);
    expect([...selectAllToShare(list.trip).photos]).toEqual(["a1"]);
  });
});
