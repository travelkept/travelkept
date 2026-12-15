/**
 * Longitudes for a set of points, each shifted by whole turns so the set spans the smallest arc
 * (spec/features/map.md, "Map and timeline together"). A trip from Tokyo to Honolulu then reads as
 * one piece across the date line, and one across the 0° meridian is left as it is. Fitting the map
 * and drawing lines both use it, so they agree.
 */
export function unwrapLongitudes(points: readonly { lng: number }[]): number[] {
  if (points.length === 0) return [];
  const turn = (lng: number) => ((lng % 360) + 360) % 360;
  const sorted = points.map((p, i) => ({ at: turn(p.lng), i })).sort((a, b) => a.at - b.at);

  // The smallest arc starts just after the widest gap between neighbouring longitudes, the gap
  // that wraps from the last back to the first included.
  let start = 0;
  let widest = 360 - ((sorted.at(-1)?.at ?? 0) - (sorted[0]?.at ?? 0));
  for (let k = 1; k < sorted.length; k++) {
    const gap = (sorted[k]?.at ?? 0) - (sorted[k - 1]?.at ?? 0);
    if (gap > widest) [widest, start] = [gap, k];
  }

  // Each point goes to its meridian nearest the arc's middle, as a whole number of turns added to
  // its original value, so points already in one piece keep their exact longitudes. Measuring
  // from the middle rather than the start leaves every point at least half the widest gap from
  // the cut, so a point a hair west of the start, or a span of exactly 180° in floating point,
  // can never jump a full turn.
  const anchor = points[sorted[start]?.i ?? 0]?.lng ?? 0;
  const middle = anchor + (360 - widest) / 2;
  return points.map((p) => p.lng + 360 * Math.round((middle - p.lng) / 360));
}
