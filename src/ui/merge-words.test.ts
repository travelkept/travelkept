import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { instantFromWallClock, type LocalTime, type LogId, type Place, type PlaceId, type TripId } from "../domain";
import { apartWords, mergeReason, namesGoWords, timeChoiceWords } from "./merge-words";

// spec/features/timeline.md, "Merging logs", "What can be merged": the line says why the merge waits.

const tea = { title: "Teahouse", time: "13:00", day: 1 };
const yu = { title: "Yu Garden", time: "11:00", day: 1 };

describe("mergeReason", () => {
  it("says nothing when the logs can be merged", () => {
    expect(mergeReason({ kind: "ok" }, [], [1, 1])).toBeUndefined();
  });

  it("asks for two or more when fewer are chosen", () => {
    expect(mergeReason({ kind: "too-few" }, [], [])).toBe("Choose two or more logs one after another");
  });

  it("names the one log in the way by its title and time", () => {
    expect(mergeReason({ kind: "between", logs: ["t" as LogId] }, [tea], [1, 1])).toBe("Teahouse at 13:00 is between them");
  });

  it("names the first log in the way and counts the rest", () => {
    expect(mergeReason({ kind: "between", logs: ["y" as LogId, "t" as LogId, "z" as LogId] }, [yu, tea, tea], [1, 1])).toBe("Yu Garden at 11:00 and 2 more are between them");
  });

  // "no chosen log has a place: 'Choose at least one log with a place'".
  it("asks for a log with a place when no chosen log has one", () => {
    expect(mergeReason({ kind: "no-place" }, [], [1, 1])).toBe("Choose at least one log with a place");
    expect(mergeReason({ kind: "no-place" }, [], [1, 2])).toBe("Choose at least one log with a place");
  });

  it("names the day when the chosen logs are not all on one", () => {
    expect(mergeReason({ kind: "between", logs: ["t" as LogId] }, [tea], [1, 3])).toBe("Teahouse on Day 1 at 13:00 is between them");
    expect(mergeReason({ kind: "between", logs: ["t" as LogId, "y" as LogId] }, [tea, yu], [1, 3])).toBe("Teahouse on Day 1 at 13:00 and 1 more are between them");
  });
});

// "What can be merged", a chosen log that cannot be merged: "<title> at 15:10 has no photos" for one
// written by hand, "<title> at 15:10 has no point on the map" for one with a place to find, naming the first such
// log in the timeline (with its day when the chosen logs are not all on one day), and adding "and
// 2 more can't be merged" when there are more. `way` describes the logs the check names, here the
// chosen logs that cannot be merged, each saying what it lacks.
describe("mergeReason for a chosen log that cannot be merged", () => {
  const note = { title: "The Bund", time: "08:00", day: 1, lacks: "photos" as const };
  const find = { title: "Dumpling shop", time: "08:30", day: 1, lacks: "point" as const };
  const loose = { title: "Market", time: "15:10", day: 3, lacks: "point" as const };
  const cannot = (n: number) => ({ kind: "cannot" as const, logs: Array.from({ length: n }, (_, i) => `c${String(i)}` as LogId) });

  it("says a log written by hand has no photos", () => {
    expect(mergeReason(cannot(1), [note], [1, 1])).toBe("The Bund at 08:00 has no photos");
  });

  it("says a log with a place to find has no point on the map", () => {
    expect(mergeReason(cannot(1), [find], [1, 1])).toBe("Dumpling shop at 08:30 has no point on the map");
    expect(mergeReason(cannot(1), [loose], [3, 3])).toBe("Market at 15:10 has no point on the map");
  });

  it("names the day when the chosen logs are not all on one", () => {
    expect(mergeReason(cannot(1), [loose], [1, 3])).toBe("Market on Day 3 at 15:10 has no point on the map");
    expect(mergeReason(cannot(1), [note], [1, 2])).toBe("The Bund on Day 1 at 08:00 has no photos");
  });

  it("names the first and counts the rest", () => {
    expect(mergeReason(cannot(2), [note, find], [1, 1])).toBe("The Bund at 08:00 has no photos and 1 more can't be merged");
    expect(mergeReason(cannot(3), [find, note, loose], [1, 3])).toBe("Dumpling shop on Day 1 at 08:30 has no point on the map and 2 more can't be merged");
  });
});

// "Confirming": "When any two of the places are more than 1 km apart, a line says how far apart the
// farthest two are, rounded up to a tenth of a kilometre, 'These places are 2.3 km apart'."
describe("apartWords", () => {
  it("says how far apart the places are in kilometres, to a tenth", () => {
    expect(apartWords(2300)).toBe("These places are 2.3 km apart");
  });

  it("rounds up, never down", () => {
    expect(apartWords(1040)).toBe("These places are 1.1 km apart");
    expect(apartWords(2301)).toBe("These places are 2.4 km apart");
    expect(apartWords(1989.87)).toBe("These places are 2.0 km apart");
  });

  it("keeps the tenth on a whole number of kilometres and on long distances", () => {
    expect(apartWords(2000)).toBe("These places are 2.0 km apart");
    expect(apartWords(12_345)).toBe("These places are 12.4 km apart");
  });

  it("never says less than the distance, nor a tenth more", () => {
    fc.assert(
      fc.property(fc.double({ min: 1000.001, max: 20_000_000, noNaN: true }), (meters) => {
        const match = /^These places are (\d+)\.(\d) km apart$/.exec(apartWords(meters));
        expect(match).not.toBeNull();
        const km = Number(`${match?.[1] ?? ""}.${match?.[2] ?? ""}`);
        expect(km * 1000).toBeGreaterThanOrEqual(meters - 1e-6);
        expect(km * 1000).toBeLessThan(meters + 100 + 1e-6);
      }),
    );
  });
});

// spec/features/timeline.md, "Merging logs", "Confirming": the line naming what a merge loses.
describe("namesGoWords", () => {
  const place = (id: string, name?: string): Place => ({ id: id as PlaceId, tripId: "t" as TripId, lat: 31.24, lng: 121.49, source: name ? "search" : "inferred", ...(name !== undefined && { name }) });
  const tower = place("tower", "Shanghai Tower");
  const bund = place("bund", "The Bund");
  const spot = place("spot");

  it("names a named place the merge removes when the place kept has no name", () => {
    expect(namesGoWords([spot, tower], spot, [spot])).toBe("The name Shanghai Tower goes with its place");
  });

  it("says nothing when the named place stays, as another log is still at it", () => {
    expect(namesGoWords([spot, tower], spot, [spot, tower])).toBeUndefined();
  });

  it("says nothing when the place kept has a name", () => {
    expect(namesGoWords([tower, bund], tower, [tower])).toBeUndefined();
  });

  it("says nothing when only unnamed places go", () => {
    const other = place("other");
    expect(namesGoWords([spot, other], spot, [spot])).toBeUndefined();
  });

  it("names every named place that goes", () => {
    const third = place("yu", "Yu Garden");
    expect(namesGoWords([spot, tower, bund, third], spot, [spot])).toBe("The names Shanghai Tower, The Bund and Yu Garden go with their places");
    expect(namesGoWords([spot, tower, bund], spot, [spot])).toBe("The names Shanghai Tower and The Bund go with their places");
  });
});

// "Confirming", the choice of time: "Each choice reads as its time, with its day ('Tue 15 Dec ·
// 18:00') when the times offered are not all on one day, then where it comes from: 'set by you' for
// a time the user set on a chosen log (also when it is the earliest photo's), 'first photo' for the
// earliest photo's, otherwise the title of the log whose time it is ('15:10 · Wangfujing')."
describe("timeChoiceWords", () => {
  const beijing = { kind: "offset", minutes: 480 } as const;
  const at = (hour: number, minute: number, day = 15): LocalTime => ({
    instant: instantFromWallClock({ year: 2026, month: 12, day, hour, minute, second: 0 }, beijing),
    zone: beijing,
    zoneSource: "metadata",
  });
  const choice = (time: LocalTime, setByUser: boolean, firstPhoto: boolean) => ({ time, setByUser, firstPhoto });

  it("says a time the user set is set by you", () => {
    expect(timeChoiceWords(choice(at(18, 0), true, false), false, "Quanjude")).toBe("18:00 · set by you");
  });

  it("says the earliest photo's time is the first photo's", () => {
    expect(timeChoiceWords(choice(at(14, 2), false, true), false, "Forbidden City")).toBe("14:02 · first photo");
  });

  it("names the log whose time it is otherwise", () => {
    expect(timeChoiceWords(choice(at(15, 10), false, false), false, "Wangfujing")).toBe("15:10 · Wangfujing");
  });

  it("says set by you when the time the user set is also the first photo's", () => {
    expect(timeChoiceWords(choice(at(14, 2), true, true), false, "Forbidden City")).toBe("14:02 · set by you");
  });

  it("puts the day first when the times offered are not all on one day", () => {
    expect(timeChoiceWords(choice(at(18, 0), true, false), true, "Quanjude")).toBe("Tue 15 Dec · 18:00 · set by you");
    expect(timeChoiceWords(choice(at(18, 5), false, true), true, "Quanjude")).toBe("Tue 15 Dec · 18:05 · first photo");
    expect(timeChoiceWords(choice(at(10, 0, 16), false, false), true, "Nanluoguxiang")).toBe("Wed 16 Dec · 10:00 · Nanluoguxiang");
  });

  it("reads the time and day on the clock of the time's own zone", () => {
    // 23:30 in Beijing is already the next day in Tokyo.
    const tokyo = { kind: "offset", minutes: 540 } as const;
    const late = { ...at(23, 30), zone: tokyo };
    expect(timeChoiceWords(choice(late, false, false), true, "Bar")).toBe("Wed 16 Dec · 00:30 · Bar");
    expect(timeChoiceWords(choice(at(23, 30), false, false), true, "Bar")).toBe("Tue 15 Dec · 23:30 · Bar");
  });

  it("pads the hour to two digits", () => {
    expect(timeChoiceWords(choice(at(9, 5), false, false), false, "Hutong")).toBe("09:05 · Hutong");
  });
});
