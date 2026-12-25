import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import config from "../playwright.config";

// CI splits `npm run verify` across parallel jobs (.github/workflows/verify.yml). A step added to
// verify but not to the workflow would pass on every pull request without ever running there.

const scripts = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  scripts: Record<string, string>;
}).scripts;
const workflow = readFileSync(new URL("../.github/workflows/verify.yml", import.meta.url), "utf8");
const runs = [...workflow.matchAll(/^\s*(?:- )?run: (.+)$/gm)].map((m) => (m[1] ?? "").trim());
const verifySteps = (scripts["verify"] ?? "").split("&&").map((s) => s.trim());
const projects = (config.projects ?? []).map((p) => p.name ?? "");

/** The `--` arguments of each workflow line that runs the end-to-end tests. */
const e2eRuns = runs.flatMap((run) => {
  const m = /^npm run e2e(?: -- (.*))?$/.exec(run);
  // Split before each flag, so a `${{ }}` expression with spaces stays one argument.
  return m ? [(m[1] ?? "").split(/\s+(?=--)/).filter(Boolean)] : [];
});

describe("the verify workflow", () => {
  it("runs every step of npm run verify", () => {
    expect(verifySteps.length).toBeGreaterThan(0);
    for (const step of verifySteps) {
      expect(step, "verify is made of `npm run <script>` steps").toMatch(/^npm run [\w:-]+$/);
      if (step === "npm run e2e") continue;
      expect(runs, `the workflow runs ${step}`).toContain(step);
    }
  });

  it("runs every end-to-end project, filtered only by project and shard", () => {
    expect(verifySteps).toContain("npm run e2e");
    expect(e2eRuns.length).toBeGreaterThan(0);
    const covered = new Set<string>();
    for (const args of e2eRuns) {
      const named = args.filter((a) => a.startsWith("--project=")).map((a) => a.slice("--project=".length));
      const others = args.filter((a) => !a.startsWith("--project=") && !a.startsWith("--shard="));
      expect(others, "no other filter, such as --grep or a file, may leave tests out").toEqual([]);
      for (const name of named.length > 0 ? named : projects) covered.add(name);
    }
    expect([...covered].sort()).toEqual([...projects].sort());
  });

  it("runs every shard it splits the tests into", () => {
    const shards = e2eRuns.flat().filter((a) => a.startsWith("--shard="));
    expect(shards.length).toBeGreaterThan(0);
    for (const shard of shards) {
      const m = /^--shard=\$\{\{ matrix\.shard \}\}\/(\d+)$/.exec(shard);
      expect(m, `${shard} takes its index from the matrix`).not.toBeNull();
      const total = Number(m?.[1]);
      const matrix = /^\s*shard: \[([\d, ]+)\]$/m.exec(workflow)?.[1]?.split(",").map((n) => Number(n.trim()));
      expect(matrix).toEqual(Array.from({ length: total }, (_, i) => i + 1));
    }
  });

  it("lets every shard finish when one fails", () => {
    expect(workflow).toMatch(/^\s*fail-fast: false$/m);
  });

  it("deploys code it did not test only after checking it is the build a pull request's tests served", () => {
    // The pull request's run records the hash of the build its built-app tests served...
    expect(workflow).toContain("node scripts/ci-reuse.ts dist-hash dist > tested/dist-sha256");
    // ...and main, skipping the tests, builds again and compares before uploading for the deploy.
    const build = workflow.slice(workflow.indexOf("\n  build:"), workflow.indexOf("\n  verify:"));
    const check = build.indexOf("node scripts/ci-reuse.ts check-dist dist");
    expect(build.indexOf("run: npm run build")).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(build.indexOf("run: npm run build"));
    expect(build.indexOf("upload-pages-artifact")).toBeGreaterThan(check);
  });
});
