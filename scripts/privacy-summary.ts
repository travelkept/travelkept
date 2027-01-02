// The privacy check's summary (.github/workflows/privacy-check.yml): each host the walk of
// tests/e2e/built-privacy.spec.ts contacted, how often, and with what kind of data.
//
// node scripts/privacy-summary.ts <report.json>   prints it as markdown

import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** What the walk writes to test-results/privacy-report.json. */
export interface PrivacyReport {
  hosts: { host: string; requests: number; kinds: string[] }[];
}

/** The summary of `report`, or of a walk that failed before it could write one. */
export function summaryMarkdown(report: PrivacyReport | undefined): string {
  const title = "## Where the data went\n\n";
  if (report === undefined) return `${title}The privacy walk did not finish, so there is no report.\n`;
  if (report.hosts.length === 0) return `${title}No outside host was contacted.\n`;
  const rows = report.hosts.map((h) => `| ${h.host} | ${String(h.requests)} | ${h.kinds.join(", ") || "nothing of yours"} |`);
  return `${title}${["| Host | Requests | What was sent |", "|---|---|---|", ...rows].join("\n")}\n`;
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(invoked).href) {
  const path = process.argv[2];
  if (path === undefined) throw new Error("usage: privacy-summary.ts <report.json>");
  const report = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as PrivacyReport) : undefined;
  process.stdout.write(summaryMarkdown(report));
}
