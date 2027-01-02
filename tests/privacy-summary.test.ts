import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { summaryMarkdown, type PrivacyReport } from "../scripts/privacy-summary";

// The privacy check's summary (the privacy-check plan, item 4, and revision 10): the workflow run
// that the README's badge opens shows a table of each host contacted, how many requests went
// there, and what kind of data they carried, from test-results/privacy-report.json written by
// tests/e2e/built-privacy.spec.ts. When the walk did not finish there is no report, and the
// summary says so instead of showing nothing.

const report: PrivacyReport = {
  hosts: [
    { host: "tiles.openfreemap.org", requests: 42, kinds: ["the map area in view"] },
    { host: "photon.komoot.io", requests: 7, kinds: ["typed search text", "a place's coordinates"] },
    { host: "www.googleapis.com", requests: 13, kinds: ["sign-in token", "your trip, to your own Drive"] },
  ],
};

/** The table's rows: each line that starts with "|", split into its cells. */
function rows(markdown: string): string[][] {
  return markdown
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"))
    .map((line) => line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()));
}
/** The rows below the header and its separator. */
const bodyRows = (markdown: string) => rows(markdown).filter((cells) => !cells.every((c) => /^:?-{3,}:?$/.test(c))).slice(1);
const missingLine = /did(?: not|n't) finish/i;

describe("the privacy summary", () => {
  it("is a markdown table of host, requests and what was sent", () => {
    const all = rows(summaryMarkdown(report));
    const [header, separator] = all;
    expect(header?.map((c) => c.toLowerCase())).toEqual(["host", "requests", "what was sent"]);
    expect(separator?.every((c) => /^:?-{3,}:?$/.test(c))).toBe(true);
  });

  it("has one row per host with its number of requests and every kind of data seen", () => {
    const body = bodyRows(summaryMarkdown(report));
    expect(body).toHaveLength(3);
    for (const h of report.hosts) {
      const row = body.find((cells) => cells[0]?.includes(h.host));
      expect(row, h.host).toBeDefined();
      expect(row?.[1], `${h.host}: requests`).toBe(String(h.requests));
      for (const kind of h.kinds) expect(row?.[2], `${h.host}: ${kind}`).toContain(kind);
    }
  });

  it("says no host was contacted when the walk contacted none", () => {
    const text = summaryMarkdown({ hosts: [] });
    expect(bodyRows(text)).toEqual([]);
    expect(text.trim()).not.toBe("");
    expect(text).not.toMatch(missingLine);
  });

  // Revision 10: the walk failed before it wrote its report.
  it("says the walk did not finish when there is no report, with no table", () => {
    const text = summaryMarkdown(undefined);
    expect(text).toMatch(missingLine);
    expect(rows(text)).toEqual([]);
  });

  it("has one row for every host of any report, with its count", () => {
    const host = fc
      .array(fc.stringMatching(/^[a-z][a-z0-9-]{0,10}$/), { minLength: 2, maxLength: 4 })
      .map((labels) => labels.join("."));
    const kinds = fc.array(fc.constantFrom("nothing of yours", "the map area in view", "a place's coordinates", "typed search text", "sign-in token", "your trip, to your own Drive"), { maxLength: 3 });
    const reports = fc.uniqueArray(fc.record({ host, requests: fc.nat({ max: 100_000 }), kinds }), { selector: (h) => h.host, maxLength: 8 });
    fc.assert(
      fc.property(reports, (hosts) => {
        const body = bodyRows(summaryMarkdown({ hosts }));
        expect(body).toHaveLength(hosts.length);
        for (const h of hosts) {
          const found = body.filter((cells) => cells[0]?.replaceAll("`", "") === h.host);
          expect(found, h.host).toHaveLength(1);
          expect(found[0]?.[1]).toBe(String(h.requests));
          for (const kind of h.kinds) expect(found[0]?.[2]).toContain(kind);
        }
      }),
    );
  });
});

// The workflow runs `node scripts/privacy-summary.ts test-results/privacy-report.json >>
// "$GITHUB_STEP_SUMMARY"`, also when the walk failed.
describe("the summary script run by the workflow", () => {
  const script = fileURLToPath(new URL("../scripts/privacy-summary.ts", import.meta.url));
  const run = (path: string) => spawnSync(process.execPath, [script, path], { encoding: "utf8" });

  it("prints the table for the report it is given", () => {
    const dir = mkdtempSync(join(tmpdir(), "privacy-summary-"));
    const path = join(dir, "privacy-report.json");
    writeFileSync(path, JSON.stringify(report));
    const out = run(path);
    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
    expect(out.stdout.trim()).toBe(summaryMarkdown(report).trim());
  });

  it("prints that the walk did not finish when the report is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "privacy-summary-"));
    const out = run(join(dir, "no-such-report.json"));
    expect(out.stdout).toMatch(missingLine);
    expect(out.stdout.trim()).toBe(summaryMarkdown(undefined).trim());
  });
});
