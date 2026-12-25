import { expect, type Locator, type Page } from "@playwright/test";
import { at, groupCard, largePhoto, ptA, type GroupLog } from "./group-helpers";
import { isPhone, mapArea } from "./map-helpers";

// Steps shared by both-group-map.spec.ts and one-group-map.spec.ts.

export const ptB = { lat: 39.915, lng: 116.397 };

export const ptC = { lat: 39.917, lng: 116.397 };

export const ptD = { lat: 39.919, lng: 116.397 };

export const stopPoints = [ptA, ptB, ptC, ptD];

export const groupMarker = (page: Page, name: string, stops: number) => mapArea(page).getByRole("button", { name: `${name}, ${String(stops)} stops`, exact: true });

export const tag = (page: Page, name: string, stops: number) => mapArea(page).getByText(`${name} · ${String(stops)}`, { exact: true });

export const outlineName = (page: Page, name: string) => mapArea(page).getByText(name, { exact: true });

export const palaceMarker = (page: Page) => groupMarker(page, "Forbidden City", 6);

export const palaceCard = (page: Page) => groupCard(page, "Forbidden City");

const groupTitle = "Forbidden City · 11:18–13:27";

/** The open group: on a phone its sheet, on a desktop its card showing its photos. */
export const openedGroup = (page: Page) =>
  isPhone() ? page.getByRole("dialog", { name: groupTitle, exact: true }).and(page.locator(".sheet")) : largePhoto(palaceCard(page));

/** That selecting the marker did not open the group: on a phone no sheet shows it; on a desktop,
 *  whose card always shows its photos, the card stays as current as it was. */
export async function expectNotOpened(page: Page, cardWasCurrent: string | null): Promise<void> {
  if (isPhone()) await expect(openedGroup(page)).toHaveCount(0);
  else expect(await palaceCard(page).getAttribute("aria-current")).toBe(cardWasCurrent);
}

const stamp = "2026-12-06T01:00:00Z";

export const extraLog = (id: string, date: string, hhmm: string, placeId?: string): GroupLog => ({ id, time: at(date, hhmm), createdAt: stamp, ...(placeId ? { placeId } : {}) });

export const style = (l: Locator, property: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
