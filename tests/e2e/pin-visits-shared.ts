import { expect, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { isPhone, mapArea, pin } from "./map-helpers";

// Steps shared by both-pin-visits.spec.ts and one-pin-visits.spec.ts.

// A place visited more than once (spec/features/map.md, "Overview"; "Map and timeline together";
// spec/features/timeline.md, "Following the map"). The pier of pierTwice is visited on Day 1 and
// again on Day 2, the second time on the date before ("-1"); the market and the station once.

export const pier = "Ferry Pier";

export const pierPin = (page: Page) => pin(page, "Ferry Pier, 2 visits");

/** The visits listed on a pin's card, one button each, in time order. */
export const visits = (page: Page, place: string) => mapArea(page).getByRole("list", { name: place, exact: true }).getByRole("button");

export const firstPierVisit = "Day 1 · Thu 22 Oct · 10:00";

export const markedCurrent = /^(true|step|location|page|date|time)$/;

/** The log whose card is nearest the middle of the phone's row: the current one there. */
const middleOfRow = (page: Page) =>
  page.getByRole("region", { name: "Logs by day" }).evaluate((row) => {
    const box = row.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    let nearest = "";
    let best = Infinity;
    for (const card of row.querySelectorAll("[data-log-id]")) {
      const b = card.getBoundingClientRect();
      const d = Math.abs(b.left + b.width / 2 - middle);
      if (d < best) [best, nearest] = [d, card.getAttribute("data-log-id") ?? ""];
    }
    return nearest;
  });

/** The log is current: on a desktop its card is marked so; on a phone its card is the row's middle one. */
export async function expectCurrent(page: Page, logId: string): Promise<void> {
  if (isPhone()) await expect.poll(() => middleOfRow(page), { message: `${logId} is current`, timeout: 10_000 }).toBe(logId);
  else await expect(logById(page, logId)).toHaveAttribute("aria-current", "true");
}
