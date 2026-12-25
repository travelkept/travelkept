import { type Page } from "@playwright/test";
import { createTripAndImport, fixturePaths } from "./import-helpers";

// Steps shared by both-visits.spec.ts and one-visits.spec.ts.

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const closeSummary = (page: Page) => summary(page).getByRole("button", { name: "Close" }).click();

export const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;

export const pathsOf = (...files: string[]) => fixturePaths(files);

export const cards = (page: Page) => page.locator("[data-log-id]");

export async function importAll(page: Page) {
  await createTripAndImport(page);
  await closeSummary(page);
}
