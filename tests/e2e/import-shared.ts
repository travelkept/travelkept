import { type Locator, type Page } from "@playwright/test";
import { count, expectedLogs, imported } from "./import-helpers";

// Steps shared by both-import.spec.ts and one-import.spec.ts.

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

// "After import": counts of things to do count photos, not logs.
const onList = imported.filter((f) => (f.todo ?? []).length > 0);

// The to-do count holds estimated photos still marked, and those at a place with no name, on the
// trip page and in the summary alike (spec/features/photo-import.md, "Dealing with the to-do
// list"). The fake points of interest find nothing, so every place the import made is unnamed and
// every imported photo is on the list, whether it is at a place or waits for one.
export const tripTodo = onList.length + count("estimated") + count("placed");

export const logs = expectedLogs();

export const unnamed = (spot: { lat: number; lng: number }) => `${spot.lat.toFixed(3)}, ${spot.lng.toFixed(3)}`;

/** The block a to-do group heading belongs to: its nearest ancestor holding list items. */
export const group = (todo: Locator, heading: string) =>
  todo.getByRole("heading", { name: heading, exact: true }).locator("xpath=ancestor::*[.//li][1]").getByRole("listitem");

/** The to-do list: the block under the "To do" heading that holds its "Back to the trip" button. */
export const todoList = (page: Page) =>
  page.getByRole("heading", { name: "To do", exact: true }).locator("xpath=ancestor::*[.//button[@aria-label='Back to the trip' or normalize-space()='Back to the trip']][1]");
