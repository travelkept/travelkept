import { expect, type Page } from "@playwright/test";
import { createTrip, fixturePaths, imported, importFiles, savedTrip, type Saved } from "./import-helpers";
import { photoWork } from "./worker-helpers";

// Steps shared by both-import-worker.spec.ts and one-import-worker.spec.ts.

export const summary = (page: Page) => page.getByRole("dialog", { name: /photos? imported$/ });

export const importedNames = imported.map((f) => f.file);

export const once = Object.fromEntries(importedNames.map((n) => [n, 1]));

export const startLine = /^Couldn't start the background photo reader, so this import ran more slowly: /;

/**
 * What the import's summary says, the line about the background photo reader left out: its
 * heading, lines and the photos it names, and the error the damaged photo could not be read with.
 */
async function summaryOf(page: Page) {
  const dialog = summary(page);
  await expect(dialog).toBeVisible();
  const lines = (await dialog.locator("h1, h2, h3, p, li").allInnerTexts()).filter((t) => !startLine.test(t));
  const damaged = dialog.getByRole("listitem").filter({ hasText: "damaged.jpg" });
  await damaged.getByRole("button", { name: "View details" }).click();
  const details = await dialog.locator("pre").innerText();
  await damaged.getByRole("button", { name: "Hide details" }).click();
  // Leaving out when it happened, which differs between any two imports.
  const damagedError = details.split("\n").filter((l) => !l.startsWith("Time:"));
  return { lines, damagedError };
}

export interface Run {
  saved: Saved;
  shown: Awaited<ReturnType<typeof summaryOf>>;
  work: Awaited<ReturnType<typeof photoWork>>;
}

/** Creates a trip, imports the whole fixture set, and gives what was saved, shown and where it ran. */
export async function importWholeSet(page: Page): Promise<Run> {
  await createTrip(page);
  await importFiles(page, fixturePaths());
  const saved = await savedTrip(page);
  const shown = await summaryOf(page);
  return { saved, shown, work: await photoWork(page) };
}
