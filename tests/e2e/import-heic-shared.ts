import { type Page } from "@playwright/test";

// Steps shared by both-import-heic.spec.ts and one-import-heic.spec.ts.

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const decoderWasm = /libheif[^/]*\.wasm/;
