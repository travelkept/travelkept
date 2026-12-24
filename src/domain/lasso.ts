// The rules of drawing around places while choosing logs (spec/features/timeline.md, "Drawing
// around places").
import type { LogId } from "./model";

/** A point of the screen, in pixels. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Whether `point` is inside the loop, closed from its last point back to its first, by the
 * even-odd rule, so a loop that crosses itself holds what a hand would take it to hold.
 */
export function insideLoop(point: ScreenPoint, loop: readonly ScreenPoint[]): boolean {
  if (loop.length < 3) return false;
  let inside = false;
  let a = loop[loop.length - 1];
  for (const b of loop) {
    if (a && a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    a = b;
  }
  return inside;
}

/**
 * Whether a drawn line is too short to enclose anything, so it is ignored: under `minSpan` across
 * both ways, or so nearly straight that it is under a sixth of `minSpan` wide, as a finger's swipe
 * or the first of two pinching fingers draws.
 */
export function loopIsTooSmall(loop: readonly ScreenPoint[], minSpan: number): boolean {
  const [first] = loop;
  if (!first || loop.length < 3) return true;
  const xs = loop.map((p) => p.x), ys = loop.map((p) => p.y);
  if (Math.max(...xs) - Math.min(...xs) < minSpan && Math.max(...ys) - Math.min(...ys) < minSpan) return true;
  // The width is measured across the chord to the point farthest from the start, so it is the same
  // for a line drawn at any angle.
  const away = (p: ScreenPoint) => (p.x - first.x) ** 2 + (p.y - first.y) ** 2;
  const far = loop.reduce((a, b) => (away(b) > away(a) ? b : a), first);
  const length = Math.hypot(far.x - first.x, far.y - first.y);
  if (length === 0) return true;
  const offsets = loop.map((p) => ((far.x - first.x) * (p.y - first.y) - (far.y - first.y) * (p.x - first.x)) / length);
  return Math.max(...offsets) - Math.min(...offsets) < minSpan / 6;
}

/**
 * The run a loop ticks: from the first to the last log it caught in `order`, the logs of the day
 * being viewed in the timeline's order, with those between that it did not catch.
 */
export function lassoRun(order: readonly LogId[], caught: ReadonlySet<LogId>): { ticked: LogId[]; between: LogId[] } {
  const first = order.findIndex((id) => caught.has(id));
  if (first < 0) return { ticked: [], between: [] };
  const last = order.findLastIndex((id) => caught.has(id));
  const ticked = order.slice(first, last + 1);
  return { ticked, between: ticked.filter((id) => !caught.has(id)) };
}

/**
 * A tap on a log's card after a loop: the run `ticked` stays one run of `order`, the whole
 * timeline, so only an end can be unticked and only a neighbour ticked.
 */
export function runTap(order: readonly LogId[], ticked: readonly LogId[], id: LogId): { ticked: LogId[] } | { refused: "inner" | "far" } {
  const at = order.indexOf(id);
  const first = order.findIndex((x) => ticked.includes(x));
  const last = order.findLastIndex((x) => ticked.includes(x));
  if (at === first || at === last) return { ticked: ticked.filter((x) => x !== id) };
  if (at === first - 1) return { ticked: [id, ...ticked] };
  if (at === last + 1) return { ticked: [...ticked, id] };
  return { refused: at > first && at < last ? "inner" : "far" };
}
