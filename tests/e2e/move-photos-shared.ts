import { logById } from "./card-helpers";

// Steps shared by both-move-photos.spec.ts and one-move-photos.spec.ts.

export const card = logById;

export const cards = (page: import("@playwright/test").Page) => page.locator("[data-log-id]");
