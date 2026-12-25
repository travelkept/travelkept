import { type Page } from "@playwright/test";
import { groupCard, openGroup } from "./group-helpers";

// Steps shared by both-group-open.spec.ts and one-group-open.spec.ts.

export const palace = (page: Page) => groupCard(page, "Forbidden City");

export const title = "Forbidden City · 11:18–13:27";

export const open = (page: Page) => openGroup(page, palace(page), "Forbidden City", title);
