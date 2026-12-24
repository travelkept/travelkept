import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { insideLoop, lassoRun, loopIsTooSmall, runTap, type LogId } from "./index";

// Drawing around places: spec/features/timeline.md, "Choosing logs", "Drawing around places".
// These are the rules with many cases behind it: which points a drawn loop encloses ("What the
// loop catches"), which lines are too small to count ("Letting go"), the run a loop ticks with the
// logs between ("The logs between", "After a loop catches logs"), and what a tap does to that run
// afterwards ("Ticking by hand after a loop"). What a user sees of it is in tests/e2e/both-lasso*.

type Pt = { x: number; y: number };
const P = (x: number, y: number): Pt => ({ x, y });
const L = (...ids: string[]) => ids as LogId[];

// ---- insideLoop: the even-odd rule over the loop closed from its end back to its start.

describe("insideLoop", () => {
  const square = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)];

  it("holds a point inside a square and not one outside it", () => {
    expect(insideLoop(P(5, 5), square)).toBe(true);
    expect(insideLoop(P(1, 9), square)).toBe(true);
    expect(insideLoop(P(15, 5), square)).toBe(false);
    expect(insideLoop(P(-1, 5), square)).toBe(false);
    expect(insideLoop(P(5, 11), square)).toBe(false);
    expect(insideLoop(P(5, -3), square)).toBe(false);
  });

  // "Letting go closes the loop, joining its end to its start": the loop is never given closed.
  it("closes the loop from its last point back to its first", () => {
    const triangle = [P(0, 0), P(20, 0), P(0, 20)];
    expect(insideLoop(P(4, 4), triangle)).toBe(true);
    expect(insideLoop(P(15, 15), triangle)).toBe(false);
  });

  it("reads a loop the same whichever way it was drawn", () => {
    const backwards = [...square].reverse();
    expect(insideLoop(P(5, 5), backwards)).toBe(true);
    expect(insideLoop(P(15, 5), backwards)).toBe(false);
  });

  it("leaves out the notch of a concave loop", () => {
    // A "C" opening to the right: the notch between its arms is outside.
    const c = [P(0, 0), P(10, 0), P(10, 3), P(3, 3), P(3, 7), P(10, 7), P(10, 10), P(0, 10)];
    expect(insideLoop(P(5, 5), c)).toBe(false);
    expect(insideLoop(P(9, 5), c)).toBe(false);
    expect(insideLoop(P(1, 5), c)).toBe(true);
    expect(insideLoop(P(5, 1.5), c)).toBe(true);
    expect(insideLoop(P(5, 8.5), c)).toBe(true);
  });

  it("holds both lobes of a loop that crosses itself, and not the wedges between them", () => {
    // A bow tie: drawn corner to corner, crossing at (5, 5).
    const bowTie = [P(0, 0), P(10, 10), P(10, 0), P(0, 10)];
    expect(insideLoop(P(2, 5), bowTie)).toBe(true);
    expect(insideLoop(P(8, 5), bowTie)).toBe(true);
    expect(insideLoop(P(5, 2), bowTie)).toBe(false);
    expect(insideLoop(P(5, 8), bowTie)).toBe(false);
  });

  it("counts by the even-odd rule where a loop winds over itself", () => {
    // A five-pointed star drawn in one stroke: its tips are inside, its middle, wound twice, is not.
    const star = [0, 1, 2, 3, 4].map((k) => {
      const a = Math.PI / 2 + (k * 4 * Math.PI) / 5;
      return P(100 * Math.cos(a), 100 * Math.sin(a));
    });
    expect(insideLoop(P(0, 0), star)).toBe(false);
    expect(insideLoop(P(0, 80), star)).toBe(true);
    expect(insideLoop(P(0, 200), star)).toBe(false);
  });

  // Loops of small whole coordinates, and points a quarter off the grid that lie on none of their edges.
  const coord = fc.integer({ min: -20, max: 20 });
  const loopArb = fc.array(fc.record({ x: coord, y: coord }), { minLength: 3, maxLength: 12 });
  const pointArb = fc.record({ x: coord.map((v) => v + 0.25), y: coord.map((v) => v + 0.5) });
  /** Whether `p` lies on the segment from `a` to `b`, in exact arithmetic (all values are quarters). */
  const onSegment = (p: Pt, a: Pt, b: Pt) => {
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    return cross === 0 && Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
  };
  const onLoop = (p: Pt, loop: Pt[]) => loop.some((a, i) => onSegment(p, a, loop[(i + 1) % loop.length] ?? a));

  it("does not depend on where along the loop the drawing started or which way it went", () => {
    fc.assert(
      fc.property(loopArb, pointArb, fc.nat(), (loop, p, shift) => {
        fc.pre(!onLoop(p, loop));
        const k = shift % loop.length;
        const rotated = [...loop.slice(k), ...loop.slice(0, k)];
        const inside = insideLoop(p, loop);
        expect(insideLoop(p, rotated)).toBe(inside);
        expect(insideLoop(p, [...loop].reverse())).toBe(inside);
      }),
    );
  });

  it("never holds a point beyond the loop's bounding box", () => {
    fc.assert(
      fc.property(loopArb, fc.integer({ min: 1, max: 50 }), fc.constantFrom("left", "right", "above", "below"), (loop, away, side) => {
        const xs = loop.map((q) => q.x), ys = loop.map((q) => q.y);
        const mid = P((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
        const p =
          side === "left" ? P(Math.min(...xs) - away, mid.y)
          : side === "right" ? P(Math.max(...xs) + away, mid.y)
          : side === "above" ? P(mid.x, Math.min(...ys) - away)
          : P(mid.x, Math.max(...ys) + away);
        expect(insideLoop(p, loop)).toBe(false);
      }),
    );
  });
});

// ---- loopIsTooSmall: "A tap, or a line too short to enclose anything (a scribble smaller than
// about a finger's width across), is ignored and drawing goes on."

describe("loopIsTooSmall", () => {
  const finger = 24;

  it("ignores a tap and a line of fewer than three points", () => {
    expect(loopIsTooSmall([], finger)).toBe(true);
    expect(loopIsTooSmall([P(50, 50)], finger)).toBe(true);
    expect(loopIsTooSmall([P(0, 0), P(200, 200)], finger)).toBe(true);
  });

  it("ignores a scribble smaller than a finger's width across", () => {
    expect(loopIsTooSmall([P(0, 0), P(10, 2), P(12, 10), P(3, 12), P(1, 4)], finger)).toBe(true);
    expect(loopIsTooSmall([P(100, 100), P(100, 100), P(100, 100)], finger)).toBe(true);
  });

  // A line with nothing across it encloses nothing, however long.
  it("ignores a long line that is straight or nearly so, at any angle", () => {
    expect(loopIsTooSmall([P(0, 0), P(100, 0), P(200, 0)], finger)).toBe(true);
    expect(loopIsTooSmall([P(0, 0), P(50, 50), P(200, 200), P(20, 20)], finger)).toBe(true);
    expect(loopIsTooSmall([P(0, 0), P(60, 1), P(120, -1), P(200, 0)], finger)).toBe(true);
    expect(loopIsTooSmall([P(0, 0), P(61, 59), P(119, 121), P(200, 200)], finger)).toBe(true);
  });

  it("keeps a loop wider than a finger", () => {
    expect(loopIsTooSmall([P(0, 0), P(40, 0), P(40, 40), P(0, 40)], finger)).toBe(false);
  });

  it("keeps a loop wider than a finger one way though thin the other", () => {
    expect(loopIsTooSmall([P(0, 0), P(100, 0), P(100, 5), P(0, 5)], finger)).toBe(false);
    expect(loopIsTooSmall([P(0, 0), P(5, 0), P(5, 100), P(0, 100)], finger)).toBe(false);
  });

  const loopArb = fc.array(fc.record({ x: fc.integer({ min: -200, max: 200 }), y: fc.integer({ min: -200, max: 200 }) }), { minLength: 0, maxLength: 12 });

  it("does not depend on where on the screen the loop was drawn", () => {
    fc.assert(
      fc.property(loopArb, fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 }), (loop, dx, dy) => {
        expect(loopIsTooSmall(loop.map((q) => P(q.x + dx, q.y + dy)), finger)).toBe(loopIsTooSmall(loop, finger));
      }),
    );
  });

  it("a loop big enough stays big enough drawn larger", () => {
    fc.assert(
      fc.property(loopArb, fc.integer({ min: 1, max: 5 }), (loop, k) => {
        fc.pre(!loopIsTooSmall(loop, finger));
        expect(loopIsTooSmall(loop.map((q) => P(q.x * k, q.y * k)), finger)).toBe(false);
      }),
    );
  });
});

// ---- lassoRun: "What the loop catches", "The logs between" and "After a loop catches logs". It is
// given the whole timeline with each log's day, the day being viewed, and the logs whose places'
// points are inside the loop, whatever their day.

describe("lassoRun", () => {
  const day = L("hotel", "gate", "hall", "tea", "lunch", "garden", "north", "park");
  const logs = [
    ...L("square", "hotel-day-1").map((id) => ({ id, day: 1 })),
    ...day.map((id) => ({ id, day: 2 })),
    ...L("hotel-day-3", "beihai").map((id) => ({ id, day: 3 })),
  ];
  const run = (...ids: string[]) => lassoRun(logs, 2, new Set(L(...ids)));

  it("ticks the run from the first caught to the last, with the logs between", () => {
    expect(run("gate", "hall", "garden", "north")).toEqual({
      ticked: L("gate", "hall", "tea", "lunch", "garden", "north"),
      between: L("tea", "lunch"),
    });
  });

  it("has no logs between when every log of the run is caught", () => {
    expect(run("hall", "gate")).toEqual({ ticked: L("gate", "hall"), between: [] });
  });

  it("ticks only the one log a loop catches", () => {
    expect(run("lunch")).toEqual({ ticked: L("lunch"), between: [] });
  });

  it("ticks nothing when the loop catches nothing", () => {
    expect(run()).toEqual({ ticked: [], between: [] });
  });

  // "Logs of other days at the same places, such as the hotel, are not caught."
  it("leaves out logs not of the day being viewed", () => {
    expect(run("hotel-day-1", "hotel-day-3")).toEqual({ ticked: [], between: [] });
    expect(run("hotel-day-1", "gate", "garden", "hotel-day-3")).toEqual({ ticked: L("gate", "hall", "tea", "lunch", "garden"), between: L("hall", "tea", "lunch") });
    expect(lassoRun(logs, 1, new Set(L("hotel-day-1", "gate", "hotel-day-3")))).toEqual({ ticked: L("hotel-day-1"), between: [] });
  });

  it("ticks the whole day when its first and last logs are caught", () => {
    expect(run("park", "hotel")).toEqual({ ticked: day, between: L("gate", "hall", "tea", "lunch", "garden", "north") });
  });

  const timelineArb = fc
    .uniqueArray(fc.record({ id: fc.string({ minLength: 1, maxLength: 4 }), day: fc.integer({ min: 1, max: 3 }), inside: fc.boolean() }), { selector: (l) => l.id, maxLength: 15 })
    .map((rows) => ({
      logs: [...rows].sort((a, b) => a.day - b.day).map((l) => ({ id: l.id as LogId, day: l.day })),
      inside: new Set(rows.filter((l) => l.inside).map((l) => l.id as LogId)),
    }));

  it("is always one run of the day, from a caught log to a caught log, holding every caught log of that day, with the uncaught ones as between", () => {
    fc.assert(
      fc.property(timelineArb, fc.integer({ min: 1, max: 3 }), ({ logs: all, inside }, viewed) => {
        const { ticked, between } = lassoRun(all, viewed, inside);
        const order = all.filter((l) => l.day === viewed).map((l) => l.id);
        const caught = order.filter((id) => inside.has(id));
        if (caught.length === 0) {
          expect(ticked).toEqual([]);
          expect(between).toEqual([]);
          return;
        }
        const start = order.indexOf(ticked[0] as LogId);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(ticked).toEqual(order.slice(start, start + ticked.length));
        expect(ticked[0]).toBe(caught[0]);
        expect(ticked.at(-1)).toBe(caught.at(-1));
        for (const id of caught) expect(ticked).toContain(id);
        expect(between).toEqual(ticked.filter((id) => !inside.has(id)));
      }),
    );
  });
});

// ---- runTap: "Ticking by hand after a loop". `order` is the whole timeline's logs in order;
// `ticked` is the run ticked now.

describe("runTap", () => {
  const order = L("a", "b", "c", "d", "e", "f", "g");
  const run = L("c", "d", "e");

  it("unticks the first ticked log", () => {
    expect(runTap(order, run, "c" as LogId)).toEqual({ ticked: L("d", "e") });
  });

  it("unticks the last ticked log", () => {
    expect(runTap(order, run, "e" as LogId)).toEqual({ ticked: L("c", "d") });
  });

  it("adds the log just before the first", () => {
    expect(runTap(order, run, "b" as LogId)).toEqual({ ticked: L("b", "c", "d", "e") });
  });

  it("adds the log just after the last", () => {
    expect(runTap(order, run, "f" as LogId)).toEqual({ ticked: L("c", "d", "e", "f") });
  });

  it("refuses to untick a log in the middle of the run", () => {
    expect(runTap(order, run, "d" as LogId)).toEqual({ refused: "inner" });
  });

  it("refuses to add a log not next to the run", () => {
    expect(runTap(order, run, "a" as LogId)).toEqual({ refused: "far" });
    expect(runTap(order, run, "g" as LogId)).toEqual({ refused: "far" });
  });

  it("adds across a day's end: the run is the timeline's, not the day's", () => {
    // `order` is the whole timeline, so the next log is the one after, whatever its day.
    expect(runTap(L("d1-a", "d1-b", "d2-a", "d2-b"), L("d1-a", "d1-b"), "d2-a" as LogId)).toEqual({ ticked: L("d1-a", "d1-b", "d2-a") });
  });

  it("a run of one: unticking it leaves nothing, and either neighbour joins it", () => {
    expect(runTap(order, L("c"), "c" as LogId)).toEqual({ ticked: [] });
    expect(runTap(order, L("c"), "b" as LogId)).toEqual({ ticked: L("b", "c") });
    expect(runTap(order, L("c"), "d" as LogId)).toEqual({ ticked: L("c", "d") });
    expect(runTap(order, L("c"), "e" as LogId)).toEqual({ refused: "far" });
  });

  it("a run of two: either end unticks, and there is no middle", () => {
    expect(runTap(order, L("c", "d"), "c" as LogId)).toEqual({ ticked: L("d") });
    expect(runTap(order, L("c", "d"), "d" as LogId)).toEqual({ ticked: L("c") });
  });

  it("a run at the timeline's start or end grows only the other way", () => {
    expect(runTap(order, L("a", "b"), "c" as LogId)).toEqual({ ticked: L("a", "b", "c") });
    expect(runTap(order, L("f", "g"), "e" as LogId)).toEqual({ ticked: L("e", "f", "g") });
  });

  const setup = fc.uniqueArray(fc.string({ minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 15 }).chain((ids) => {
    const timelineOrder = ids as LogId[];
    const n = timelineOrder.length;
    return fc.record({
      order: fc.constant(timelineOrder),
      start: fc.integer({ min: 0, max: n - 1 }),
      length: fc.integer({ min: 1, max: n }),
      tap: fc.integer({ min: 0, max: n - 1 }),
    }).map(({ order: o, start, length, tap }) => ({ order: o, ticked: o.slice(start, Math.min(n, start + length)), id: o[tap] as LogId }));
  });

  it("always leaves one run in the timeline's order, changed by the one log tapped, or refuses for the reason that holds", () => {
    fc.assert(
      fc.property(setup, ({ order: o, ticked, id }) => {
        const result = runTap(o, ticked, id);
        const first = o.indexOf(ticked[0] as LogId), last = o.indexOf(ticked.at(-1) as LogId), at = o.indexOf(id);
        const isEnd = at === first || at === last;
        const isNext = at === first - 1 || at === last + 1;
        if ("refused" in result) {
          expect(isEnd || isNext).toBe(false);
          expect(result.refused).toBe(at > first && at < last ? "inner" : "far");
          return;
        }
        expect(isEnd || isNext).toBe(true);
        const after = result.ticked;
        if (after.length > 0) {
          const s = o.indexOf(after[0] as LogId);
          expect(after).toEqual(o.slice(s, s + after.length));
        }
        if (isEnd) expect(after).toEqual(ticked.filter((x) => x !== id));
        else expect([...after].sort()).toEqual([...ticked, id].sort());
      }),
    );
  });
});
