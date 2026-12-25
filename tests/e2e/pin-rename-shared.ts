import { type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { mapArea } from "./map-helpers";

// Steps shared by both-pin-rename.spec.ts and one-pin-rename.spec.ts.

export const card = logById;

export const renameOnCard = (page: Page) => mapArea(page).getByRole("button", { name: "Rename", exact: true });
