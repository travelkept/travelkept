import { type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { gapControl, noPlace } from "./edit-helpers";

// Steps shared by both-todo-actions.spec.ts and one-todo-actions.spec.ts.

export const card = logById;

export const rows = (group: ReturnType<typeof noPlace>) => group.getByRole("listitem");

export const radio = (page: Page, name: string) => gapControl(page).getByRole("radio", { name, exact: true });
