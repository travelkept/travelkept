import { type Locator, type Page } from "@playwright/test";
import { groupCard } from "./group-helpers";
import { namePlaces } from "./poi-helpers";

// Steps shared by both-group-todo.spec.ts and one-group-todo.spec.ts.

export const palace = (page: Page) => groupCard(page, "Forbidden City");

export const groupRow = (page: Page) => namePlaces(page).getByRole("listitem").filter({ hasText: "Forbidden City: 3 unnamed stops" });

export const fineAsIs = (row: Locator) => row.getByRole("button", { name: "Fine as is", exact: true });

export const nameThem = (row: Locator) => row.getByRole("button", { name: "Name them", exact: true });

export const namePlacesHeading = (page: Page, n: number) => page.getByRole("heading", { name: `Name places · ${String(n)}`, exact: true });
