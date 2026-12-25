import { type Locator } from "@playwright/test";
import { saved } from "./edit-helpers";

// Steps shared by both-place-section.spec.ts and one-place-section.spec.ts.

export const templeName = async (where: Locator) => (await saved(where.page())).places.find((p) => p.id === "temple")?.name;
