import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { copyName, orderTrips, timeline, tripSummary, type Log, type LogId, type Photo, type PhotoId, type TripContents, type TripId, type Zone } from "./index";

// The rules behind the trip list: spec/features/trips.md, "Several trips" (a row's span, photo
// count and cover; the order of the rows) and "Exporting a trip" (the name "Keep both" gives).
// What a user sees of them is in tests/e2e/both-trip-list.spec.ts.

const tripId = "trip-1" as TripId;
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const honolulu: Zone = { kind: "iana", name: "Pacific/Honolulu" };

function log(id: string, instant: number, zone: Zone = tokyo, createdAt = 0): Log {
  return { id: id as LogId, tripId, time: { instant, zone, zoneSource: "metadata" }, createdAt };
}

function photo(id: string, logOf: Log, instant: number): Photo {
  return {
    id: id as PhotoId,
    tripId,
    logId: logOf.id,
    contentHash: id.padEnd(64, "0"),
    time: { instant, zone: logOf.time.zone, zoneSource: "metadata" },
    timeSource: "metadata",
    coords: { kind: "absent" },
  };
}

const contentsOf = (logs: Log[], photos: Photo[] = [], name = "Kyoto weekend"): TripContents => ({
  trip: { id: tripId, name, homeZone: tokyo },
  places: [],
  logs,
  photos,
});

describe("tripSummary", () => {
  it("gives a trip with no logs its name and id, no span, no cover and no photos", () => {
    const summary = tripSummary(contentsOf([]));

    expect(summary).toMatchObject({ id: tripId, name: "Kyoto weekend", photoCount: 0, logCount: 0 });
    expect(summary.firstDay).toBeUndefined();
    expect(summary.lastDay).toBeUndefined();
    expect(summary.coverPhotoId).toBeUndefined();
  });

  it("spans the first and last logs' local dates, whatever order the logs are kept in", () => {
    const first = log("first", Date.UTC(2026, 9, 20, 1, 0)); // 10:00 on 20 Oct in Tokyo
    const middle = log("middle", Date.UTC(2026, 9, 22, 1, 0));
    const last = log("last", Date.UTC(2026, 9, 24, 1, 0));

    const summary = tripSummary(contentsOf([middle, last, first]));

    expect(summary).toMatchObject({ firstDay: "2026-10-20", lastDay: "2026-10-24", logCount: 3 });
  });

  // "The span is the first and last logs' local dates, as the timeline shows them": read in the
  // log's own zone, not the device's or UTC.
  it("reads each date in the log's own zone", () => {
    const lateUtc = log("late", Date.UTC(2026, 9, 22, 20, 0)); // 05:00 on 23 Oct in Tokyo, 22 Oct in UTC

    expect(tripSummary(contentsOf([lateUtc]))).toMatchObject({ firstDay: "2026-10-23", lastDay: "2026-10-23" });
  });

  // spec/features/timeline.md, "Days": an eastward date-line arrival stays in the day it left, so
  // the span never ends before it starts.
  it("ends the span on the last day the timeline shows after crossing the date line eastward", () => {
    const leaveTokyo = log("leave", Date.UTC(2026, 9, 22, 1, 0)); // 10:00 on 22 Oct in Tokyo
    const landHonolulu = log("land", Date.UTC(2026, 9, 22, 9, 0), honolulu); // 23:00 on 21 Oct in Honolulu

    expect(tripSummary(contentsOf([leaveTokyo, landHonolulu]))).toMatchObject({ firstDay: "2026-10-22", lastDay: "2026-10-22" });
  });

  it("counts the trip's photos and logs", () => {
    const a = log("a", Date.UTC(2026, 9, 20, 1, 0));
    const b = log("b", Date.UTC(2026, 9, 21, 1, 0));
    const note = log("note", Date.UTC(2026, 9, 21, 5, 0));
    const photos = [photo("p1", a, a.time.instant), photo("p2", a, a.time.instant + 60_000), photo("p3", b, b.time.instant)];

    expect(tripSummary(contentsOf([a, b, note], photos))).toMatchObject({ photoCount: 3, logCount: 3 });
  });

  // "its cover (the first photo of its first log, or a plain tile)".
  it("takes the first photo of the first log as the cover", () => {
    const first = log("first", Date.UTC(2026, 9, 20, 1, 0));
    const later = log("later", Date.UTC(2026, 9, 21, 1, 0));
    const photos = [
      photo("later-photo", later, later.time.instant),
      photo("second-of-first", first, first.time.instant + 600_000),
      photo("first-of-first", first, first.time.instant),
    ];

    expect(tripSummary(contentsOf([later, first], photos)).coverPhotoId).toBe("first-of-first");
  });

  const zone = fc.constantFrom<Zone>(tokyo, honolulu, { kind: "offset", minutes: 330 }, { kind: "iana", name: "Pacific/Kiritimati" });
  const logs = fc
    .uniqueArray(
      fc.record({
        id: fc.string({ minLength: 1, maxLength: 6 }),
        instant: fc.integer({ min: 1_790_000_000, max: 1_791_000_000 }).map((s) => s * 1000),
        zone,
        createdAt: fc.integer({ min: 0, max: 3 }),
      }),
      { selector: (r) => r.id, minLength: 1, maxLength: 12 },
    )
    .map((rs) => rs.map((r) => log(r.id, r.instant, r.zone, r.createdAt)));

  it("spans exactly the first and last days the timeline shows, for any logs", () => {
    fc.assert(
      fc.property(logs, (ls) => {
        const days = timeline(ls);
        const summary = tripSummary(contentsOf(ls));

        expect(summary.firstDay).toBe(days[0]?.date);
        expect(summary.lastDay).toBe(days.at(-1)?.date);
        expect((summary.firstDay ?? "") <= (summary.lastDay ?? "")).toBe(true);
        expect(summary.logCount).toBe(ls.length);
      }),
    );
  });

  // spec/features/trips.md, "Import a trip": "Imported from a file · Mina", or "Imported from a
  // file" when the file names no one, on the trip's row.
  it("says who shared a trip imported from a shared file", () => {
    const imported = (importedFrom: { sharedBy?: string; at: number }) => ({ ...contentsOf([]), trip: { ...contentsOf([]).trip, importedFrom } });
    expect(tripSummary(imported({ sharedBy: "Mina", at: Date.UTC(2026, 11, 30) })).importedFrom).toEqual({ sharedBy: "Mina" });
    expect(tripSummary(imported({ at: Date.UTC(2026, 11, 30) })).importedFrom).toEqual({});
  });

  it("says nothing of a file for a trip not imported from a shared one", () => {
    expect(tripSummary(contentsOf([]))).not.toHaveProperty("importedFrom");
  });
});

/** A summary as the list holds it; only what ordering looks at matters. */
const summary = (id: string, firstDay?: string) => ({
  id: id as TripId,
  name: id,
  photoCount: 0,
  logCount: firstDay === undefined ? 0 : 1,
  ...(firstDay === undefined ? {} : { firstDay, lastDay: firstDay }),
});

describe("orderTrips", () => {
  // "Order: trips with no logs first, then by first day, newest first."
  it("puts trips with no logs first, then the others by first day, newest first", () => {
    const trips = [summary("oslo", "2025-06-10"), summary("lisbon"), summary("kyoto", "2026-10-20"), summary("taipei", "2026-03-05")];

    expect(orderTrips(trips).map((t) => t.id)).toEqual(["lisbon", "kyoto", "taipei", "oslo"]);
  });

  it("keeps every trip it is given", () => {
    const trips = [summary("a", "2026-01-01"), summary("b"), summary("c")];

    expect(orderTrips(trips).map((t) => t.id).sort()).toEqual(["a", "b", "c"]);
  });

  // "... and by name where those tie, as a person sorts names (letter case and accents aside)."
  it("orders trips with the same first day by name", () => {
    const trips = [named("c", "Osaka", "2026-10-20"), named("a", "Kyoto", "2026-10-20"), named("b", "Nara", "2026-10-20")];

    expect(orderTrips(trips).map((t) => t.name)).toEqual(["Kyoto", "Nara", "Osaka"]);
  });

  it("orders names leaving letter case aside", () => {
    const trips = [named("z", "Zurich"), named("a", "amsterdam")];

    expect(orderTrips(trips).map((t) => t.name)).toEqual(["amsterdam", "Zurich"]);
  });

  it("orders names leaving accents aside", () => {
    const trips = [named("f", "Faro"), named("e", "Évora"), named("b", "Braga")];

    expect(orderTrips(trips).map((t) => t.name)).toEqual(["Braga", "Évora", "Faro"]);
  });

  const day = fc.integer({ min: 0, max: 2000 }).map((n) => new Date(Date.UTC(2024, 0, 1) + n * 86_400_000).toISOString().slice(0, 10));
  const trips = fc
    .uniqueArray(fc.record({ id: fc.string({ minLength: 1, maxLength: 6 }), firstDay: fc.option(day, { nil: undefined }) }), { selector: (t) => t.id, maxLength: 12 })
    .map((ts) => ts.map((t) => summary(t.id, t.firstDay)));

  it("orders any trips with no-log trips first and first days never getting newer, whatever order they come in", () => {
    fc.assert(
      fc.property(trips.chain((ts) => fc.tuple(fc.constant(ts), fc.shuffledSubarray(ts, { minLength: ts.length, maxLength: ts.length }))), ([ts, shuffled]) => {
        const ordered = orderTrips(ts);
        const keys = ordered.map((t) => t.firstDay ?? null);

        expect(ordered.map((t) => t.id).sort()).toEqual(ts.map((t) => t.id).sort());
        const firstDated = keys.findIndex((k) => k !== null);
        if (firstDated >= 0) expect(keys.slice(firstDated).every((k) => k !== null)).toBe(true);
        const dated = keys.filter((k): k is string => k !== null);
        for (let i = 1; i < dated.length; i++) expect((dated[i - 1] ?? "") >= (dated[i] ?? "")).toBe(true);
        // The input order changes nothing a user could see: the same sequence of days.
        expect(orderTrips(shuffled).map((t) => t.firstDay ?? null)).toEqual(keys);
      }),
    );
  });
});

describe("copyName", () => {
  // spec/features/trips.md, "Exporting a trip", "Keep both": "its name followed by ' (copy)', or
  // ' (copy 2)' and so on when that name is taken".
  it("follows the name with (copy)", () => {
    expect(copyName("Kyoto weekend", ["Kyoto weekend"])).toBe("Kyoto weekend (copy)");
  });

  it("gives (copy 2) when (copy) is taken, then (copy 3)", () => {
    expect(copyName("Kyoto weekend", ["Kyoto weekend", "Kyoto weekend (copy)"])).toBe("Kyoto weekend (copy 2)");
    expect(copyName("Kyoto weekend", ["Kyoto weekend", "Kyoto weekend (copy)", "Kyoto weekend (copy 2)"])).toBe("Kyoto weekend (copy 3)");
  });

  it("takes the first free number in the sequence", () => {
    expect(copyName("Kyoto weekend", ["Kyoto weekend (copy)", "Kyoto weekend (copy 3)"])).toBe("Kyoto weekend (copy 2)");
  });

  it("is not put off by other trips' names", () => {
    expect(copyName("Kyoto weekend", ["Osaka (copy)", "Kyoto", "Kyoto weekend copy"])).toBe("Kyoto weekend (copy)");
  });

  it("never gives a name already taken, for any names", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 12 }), fc.array(fc.integer({ min: 1, max: 8 }), { maxLength: 8 }), fc.array(fc.string({ maxLength: 12 }), { maxLength: 4 }), (name, numbers, others) => {
        const taken = [name, ...numbers.map((n) => (n === 1 ? `${name} (copy)` : `${name} (copy ${String(n)})`)), ...others];

        const copy = copyName(name, taken);

        expect(taken).not.toContain(copy);
        expect(copy.startsWith(`${name} (copy`)).toBe(true);
      }),
    );
  });
});

/** A summary with a name of its own, for orders that tie on the first day. */
const named = (id: string, name: string, firstDay?: string) => ({ ...summary(id, firstDay), name });
