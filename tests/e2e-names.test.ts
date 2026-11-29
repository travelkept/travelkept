import { readdirSync } from "node:fs";
import { expect, it } from "vitest";
import config from "../playwright.config";

// Playwright skips a spec no project matches, without a word; a misnamed spec once went unrun.
it("runs every end-to-end spec in some project", () => {
  const patterns = (config.projects ?? []).flatMap((p) => [p.testMatch ?? []].flat().map(String));
  const glob = (pattern: string) => new RegExp(`^${pattern.replace(/\./g, "\\.").replace(/\*/g, ".*")}$`);
  const unmatched = readdirSync(new URL("./e2e", import.meta.url))
    .filter((f) => f.endsWith(".spec.ts"))
    .filter((f) => !patterns.some((p) => glob(p).test(f)));
  expect(unmatched, `rename to match one of: ${patterns.join(", ")}`).toEqual([]);
});
