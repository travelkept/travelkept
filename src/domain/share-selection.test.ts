import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  canTickPhoto,
  noSelection,
  photoTicked,
  selectAllToShare,
  shareCounts,
  toggleShareLog,
  toggleSharePhoto,
  type LocalTime,
  type Log,
  type LogId,
  type PhotoId,
  type ShareSelection,
  type ShareTrip,
  type TripId,
} from "./index";

// Step 1 of sharing a trip as an image, "Choose what to share" (spec/features/sharing.md, written
// in this change from the PR 6 plan): logs grouped by day, each with a checkbox and its photos.
// Tapping a log toggles it with all its photos; tapping a photo toggles that photo; a log is ticked
// when any of its photos is, and unticking its last photo unticks it; a log with no photos toggles
// alone. "Select all", "Clear", and the count "3 logs · 8 photos". Nothing ticked at the start.
// Photos with no copy on this device can't be ticked and are not counted; ticking a log ticks only
// its photos that are here. What a user sees of it is in tests/e2e/both-share.spec.ts.
//
// Signatures, exported from src/domain/index.ts:
//
//   interface SharePhoto { id: PhotoId; logId: LogId; time: LocalTime; onDevice: boolean }
//   interface ShareTrip { name: string; places: readonly Place[]; logs: readonly Log[]; photos: readonly SharePhoto[] }
//   interface ShareSelection { logs: ReadonlySet<LogId>; photos: ReadonlySet<PhotoId> }
//   const noSelection: ShareSelection                          // nothing ticked; also what "Clear" gives
//   function toggleShareLog(trip, selection, logId): ShareSelection
//   function toggleSharePhoto(trip, selection, photoId): ShareSelection
//   function selectAllToShare(trip): ShareSelection
//   function canTickPhoto(trip, photoId): boolean              // false for a photo with no copy here
//   function shareCounts(trip, selection): { logs: number; photos: number }

const tripId = "trip-1" as TripId;
const plus9 = { kind: "offset", minutes: 540 } as const;
const at = (minutes: number): LocalTime => ({ instant: Date.UTC(2026, 9, 22, 0, 0) + minutes * 60_000, zone: plus9, zoneSource: "metadata" });
const log = (id: string, minutes: number): Log => ({ id: id as LogId, tripId, time: at(minutes), createdAt: 0 });
const photo = (id: string, logId: string, minutes: number, onDevice = true) => ({ id: id as PhotoId, logId: logId as LogId, time: at(minutes), onDevice });

/** a: three photos; b: two, one of them not on this device; c: none; d: one, not on this device. */
const trip: ShareTrip = {
  name: "Japan",
  places: [],
  logs: [log("a", 0), log("b", 60), log("c", 120), log("d", 180)],
  photos: [photo("a1", "a", 0), photo("a2", "a", 1), photo("a3", "a", 2), photo("b1", "b", 60), photo("b2", "b", 61, false), photo("d1", "d", 180, false)],
};

const L = (id: string) => id as LogId;
const P = (id: string) => id as PhotoId;
const ticked = (s: ShareSelection) => ({ logs: [...s.logs].sort(), photos: [...s.photos].sort() });

describe("choosing what to share", () => {
  it("starts with nothing ticked", () => {
    expect(ticked(noSelection)).toEqual({ logs: [], photos: [] });
    expect(shareCounts(trip, noSelection)).toEqual({ logs: 0, photos: 0 });
  });

  it("ticks a log with all its photos when the log is tapped", () => {
    expect(ticked(toggleShareLog(trip, noSelection, L("a")))).toEqual({ logs: ["a"], photos: ["a1", "a2", "a3"] });
  });

  it("unticks a log and all its photos when a ticked log is tapped", () => {
    const one = toggleShareLog(trip, noSelection, L("a"));
    const partly = toggleSharePhoto(trip, one, P("a2"));
    expect(ticked(toggleShareLog(trip, partly, L("a")))).toEqual({ logs: [], photos: [] });
  });

  it("ticks only the photos that are on this device when a log is ticked", () => {
    expect(ticked(toggleShareLog(trip, noSelection, L("b")))).toEqual({ logs: ["b"], photos: ["b1"] });
  });

  it("toggles a log with no photos alone", () => {
    const on = toggleShareLog(trip, noSelection, L("c"));
    expect(ticked(on)).toEqual({ logs: ["c"], photos: [] });
    expect(ticked(toggleShareLog(trip, on, L("c")))).toEqual({ logs: [], photos: [] });
  });

  it("ticks a log whose photos are all elsewhere, with none of them", () => {
    expect(ticked(toggleShareLog(trip, noSelection, L("d")))).toEqual({ logs: ["d"], photos: [] });
  });

  it("ticks a photo's log when one of its photos is tapped", () => {
    expect(ticked(toggleSharePhoto(trip, noSelection, P("a2")))).toEqual({ logs: ["a"], photos: ["a2"] });
  });

  it("unticks one photo and keeps its log ticked while another of its photos is", () => {
    const all = toggleShareLog(trip, noSelection, L("a"));
    expect(ticked(toggleSharePhoto(trip, all, P("a1")))).toEqual({ logs: ["a"], photos: ["a2", "a3"] });
  });

  it("unticks the log when its last ticked photo is unticked", () => {
    const one = toggleSharePhoto(trip, noSelection, P("a3"));
    expect(ticked(toggleSharePhoto(trip, one, P("a3")))).toEqual({ logs: [], photos: [] });
  });

  it("leaves the selection as it is when a photo that is not on this device is tapped", () => {
    expect(ticked(toggleSharePhoto(trip, noSelection, P("b2")))).toEqual({ logs: [], photos: [] });
    const b = toggleShareLog(trip, noSelection, L("b"));
    expect(ticked(toggleSharePhoto(trip, b, P("b2")))).toEqual(ticked(b));
  });

  it("says a photo with no copy on this device cannot be ticked", () => {
    expect(canTickPhoto(trip, P("a1"))).toBe(true);
    expect(canTickPhoto(trip, P("b2"))).toBe(false);
    expect(canTickPhoto(trip, P("d1"))).toBe(false);
  });

  it("ticks every log and every photo that is here with Select all", () => {
    expect(ticked(selectAllToShare(trip))).toEqual({ logs: ["a", "b", "c", "d"], photos: ["a1", "a2", "a3", "b1"] });
  });

  it("unticks everything with Clear", () => {
    expect(shareCounts(trip, noSelection)).toEqual({ logs: 0, photos: 0 });
    // Clear is the empty selection, whatever was ticked.
    expect(ticked(noSelection)).toEqual({ logs: [], photos: [] });
  });

  // "3 logs · 8 photos": photos not on this device are never counted.
  it("counts the ticked logs and photos, never a photo that is not here", () => {
    expect(shareCounts(trip, selectAllToShare(trip))).toEqual({ logs: 4, photos: 4 });
    const some = toggleSharePhoto(trip, toggleShareLog(trip, noSelection, L("b")), P("a1"));
    expect(shareCounts(trip, some)).toEqual({ logs: 2, photos: 2 });
    // Ticked while it was still being read, then found not to be here: not counted.
    const gone: ShareTrip = { ...trip, photos: trip.photos.map((p) => (p.id === P("a1") ? { ...p, onDevice: false } : p)) };
    expect(shareCounts(gone, selectAllToShare(trip))).toEqual({ logs: 4, photos: 3 });
  });
});

// The rules hold whatever the user taps, in any order.
describe("choosing what to share, for every sequence of taps", () => {
  const tap = fc.oneof(
    fc.record({ kind: fc.constant("log" as const), id: fc.constantFrom("a", "b", "c", "d") }),
    fc.record({ kind: fc.constant("photo" as const), id: fc.constantFrom("a1", "a2", "a3", "b1", "b2", "d1") }),
    fc.record({ kind: fc.constant("all" as const), id: fc.constant("") }),
  );
  const run = (taps: { kind: "log" | "photo" | "all"; id: string }[]) =>
    taps.reduce<ShareSelection>((s, t) => (t.kind === "log" ? toggleShareLog(trip, s, L(t.id)) : t.kind === "photo" ? toggleSharePhoto(trip, s, P(t.id)) : selectAllToShare(trip)), noSelection);

  it("never ticks a photo that is not here, and a ticked photo's log is always ticked", () => {
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 30 }), (taps) => {
        const s = run(taps);
        for (const id of s.photos) {
          const p = trip.photos.find((x) => x.id === id);
          expect(p?.onDevice).toBe(true);
          expect(s.logs.has(p?.logId ?? L("?"))).toBe(true);
        }
      }),
    );
  });

  it("keeps a log with photos here ticked exactly when one of its photos is", () => {
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 30 }), (taps) => {
        const s = run(taps);
        for (const l of trip.logs) {
          const here = trip.photos.filter((p) => p.logId === l.id && p.onDevice);
          if (here.length === 0) continue;
          expect(s.logs.has(l.id)).toBe(here.some((p) => s.photos.has(p.id)));
        }
      }),
    );
  });

  it("counts what is ticked", () => {
    fc.assert(
      fc.property(fc.array(tap, { maxLength: 30 }), (taps) => {
        const s = run(taps);
        expect(shareCounts(trip, s)).toEqual({ logs: s.logs.size, photos: s.photos.size });
      }),
    );
  });

  it("toggling the same log twice from nothing leaves nothing ticked", () => {
    fc.assert(
      fc.property(fc.constantFrom("a", "b", "c", "d"), (id) => {
        expect(ticked(toggleShareLog(trip, toggleShareLog(trip, noSelection, L(id)), L(id)))).toEqual({ logs: [], photos: [] });
      }),
    );
  });
});

// "Select all" while a photo is still being read ticks it, as it may be here. Once it turns out to
// have no copy on this device, its box shows unticked, as it is neither counted nor drawn.
describe("a photo ticked while it was being read", () => {
  const reading: ShareTrip = { ...trip, photos: trip.photos.map((p) => ({ ...p, onDevice: true })) };
  const all = selectAllToShare(reading);

  it("shows ticked while it may be here", () => {
    expect(photoTicked(reading, all, P("b2"))).toBe(true);
  });

  it("shows unticked, and is not counted, once it is not on this device", () => {
    expect(photoTicked(trip, all, P("b2"))).toBe(false);
    expect(photoTicked(trip, all, P("b1"))).toBe(true);
    expect(shareCounts(trip, all).photos).toBe(shareCounts(trip, selectAllToShare(trip)).photos);
  });

  it("shows ticked exactly the photos that are counted, for any selection", () => {
    fc.assert(
      fc.property(fc.subarray(trip.photos.map((p) => p.id)), (ids) => {
        const selection: ShareSelection = { logs: new Set(), photos: new Set(ids) };
        expect(trip.photos.filter((p) => photoTicked(trip, selection, p.id)).length).toBe(shareCounts(trip, selection).photos);
      }),
    );
  });
});
