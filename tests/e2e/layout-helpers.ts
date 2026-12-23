// Reading where things are on screen to compare them with each other.
import type { Locator } from "@playwright/test";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where each locator's element is, all read in one go from the same frame, in the order given.
 * Read one after the other with boundingBox(), a list still scrolling (smoothly, to a log just
 * opened, say) moves the later ones between the reads, by a few pixels, which is enough to fail a
 * check of what sits above or beside what.
 */
export async function boxesNow(first: Locator, ...rest: Locator[]): Promise<Box[]> {
  const others = await Promise.all(rest.map((l) => l.elementHandle()));
  return first.evaluate((head, tail) => [head, ...tail].map((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }), others);
}
