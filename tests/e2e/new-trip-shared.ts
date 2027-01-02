import { type Locator, type Page } from "@playwright/test";

// Steps shared by both-new-trip.spec.ts and one-new-trip.spec.ts.

export const form = (page: Page) => ({
  name: page.getByLabel("Name", { exact: true }),
  zone: page.getByLabel("Home zone"),
  create: page.getByRole("button", { name: "Create trip" }),
});

/** Sets the home zone field, whether it is typed into or chosen from a list. */
export async function setZone(field: Locator, zone: string) {
  if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption(zone);
  else await field.fill(zone);
}
