import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { artifactName, type Candidate, comparableHash, decide, distHash, viteBuild, workflowPath } from "../scripts/ci-reuse";

// A push to main skips the checks only for code a pull request's verify run already passed on
// (.github/workflows/verify.yml). Every doubt must fall back to the full run.

const repo = "travelkept/travelkept";
const tree = "a".repeat(40);

function candidate(run: Partial<Candidate["run"]> = {}, rest: Partial<Omit<Candidate, "run">> = {}): Candidate {
  return {
    artifactId: 7,
    name: artifactName(tree),
    expired: false,
    ...rest,
    run: { id: 100, event: "pull_request", conclusion: "success", path: workflowPath, headRepository: repo, ...run },
  };
}

describe("deciding whether main may reuse a pull request's run", () => {
  it("reuses a successful pull request run of this workflow, in this repository, on the same tree", () => {
    expect(decide(tree, repo, [candidate()])).toMatchObject({ reuse: true, artifactId: 7, runId: 100 });
  });

  it("runs everything when no pull request run tested the tree", () => {
    expect(decide(tree, repo, [])).toMatchObject({ reuse: false });
  });

  const refusals: [string, Candidate][] = [
    ["a failed run", candidate({ conclusion: "failure" })],
    ["a cancelled run", candidate({ conclusion: "cancelled" })],
    ["a run still going", candidate({ conclusion: null })],
    ["a run on a push", candidate({ event: "push" })],
    ["a run of another workflow", candidate({ path: ".github/workflows/android.yml" })],
    ["a fork's pull request, which runs the workflow as the fork wrote it", candidate({ headRepository: "someone/travelkept" })],
    ["a run whose repository is unknown", candidate({ headRepository: null })],
    ["an artifact for another tree", candidate({}, { name: artifactName("b".repeat(40)) })],
    ["an expired artifact", candidate({}, { expired: true })],
  ];
  for (const [what, refused] of refusals) {
    it(`runs everything rather than trust ${what}`, () => {
      const decision = decide(tree, repo, [refused]);
      expect(decision.reuse).toBe(false);
      expect(decision.reason).toContain("run 100");
    });
  }

  it("runs everything when the tree is not a tree id", () => {
    expect(decide("", repo, [candidate()]).reuse).toBe(false);
    expect(decide("HEAD", repo, [candidate()]).reuse).toBe(false);
  });

  it("reuses the latest passing run when the same tree was tested more than once", () => {
    const decision = decide(tree, repo, [
      candidate({ id: 100 }, { artifactId: 1 }),
      candidate({ id: 300, conclusion: "failure" }, { artifactId: 3 }),
      candidate({ id: 200 }, { artifactId: 2 }),
    ]);
    expect(decision).toMatchObject({ reuse: true, artifactId: 2, runId: 200 });
  });
});

describe("the hash of a build", () => {
  function folder(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "dist-"));
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    return dir;
  }

  it("is the same for the same files, wherever the folder is", () => {
    const files = { "index.html": "<html>", "assets/app.js": "run()", "sw.js": "cache" };
    expect(distHash(folder(files))).toBe(distHash(folder(files)));
  });

  it("changes when a file's contents change", () => {
    expect(distHash(folder({ "assets/app.js": "run()" }))).not.toBe(distHash(folder({ "assets/app.js": "run(1)" })));
  });

  it("changes when a file is renamed, added or removed", () => {
    const base = distHash(folder({ "a.js": "x" }));
    expect(distHash(folder({ "b.js": "x" }))).not.toBe(base);
    expect(distHash(folder({ "a.js": "x", "b.js": "" }))).not.toBe(base);
    expect(distHash(folder({}))).not.toBe(base);
  });

  it("tells a file in a folder from one with the folder in its name", () => {
    expect(distHash(folder({ "assets/a.js": "x" }))).not.toBe(distHash(folder({ "assets-a.js": "x" })));
  });
});

// A pull request's run builds GitHub's test merge and main builds the squashed commit: the same
// tree under another commit, which the build names (spec/platform.md, "Versions"). Main refused to
// deploy #143 for that alone (January 2027), so the hash compared must not depend on the commit.
describe("the comparable hash of a build", () => {
  const sha = (digit: string) => digit.repeat(40);
  const built: string[] = [];
  function build(commit: string): string {
    const dir = mkdtempSync(join(tmpdir(), "built-"));
    built.push(dir);
    viteBuild(dir, { ...process.env, GITHUB_SHA: commit });
    return dir;
  }

  it("is the same for the same code built from two commits, whose files differ", { timeout: 180_000 }, () => {
    try {
      const merge = build(sha("1"));
      const squash = build(sha("2"));
      expect(distHash(merge), "the commit is in the build").not.toBe(distHash(squash));
      // Each folder is checked against a rebuild from its own commit, as in each run.
      expect(comparableHash(merge, viteBuild, { ...process.env, GITHUB_SHA: sha("1") })).toBe(comparableHash(squash, viteBuild, { ...process.env, GITHUB_SHA: sha("2") }));
    } finally {
      for (const dir of built) rmSync(dir, { recursive: true, force: true });
    }
  });

  /** A stand-in for the build: writes one file naming the commit it was given. */
  const fakeBuild = (seen: { outDir: string; commit: string | undefined }[]) => (outDir: string, env: NodeJS.ProcessEnv) => {
    seen.push({ outDir, commit: env.GITHUB_SHA });
    writeFileSync(join(outDir, "index.html"), `built from ${env.GITHUB_SHA ?? ""}`);
  };

  it("checks the folder is this checkout's build, then hashes a fresh one with the placeholder commit", () => {
    const seen: { outDir: string; commit: string | undefined }[] = [];
    const dir = mkdtempSync(join(tmpdir(), "dist-"));
    writeFileSync(join(dir, "index.html"), `built from ${sha("9")}`);
    const hash = comparableHash(dir, fakeBuild(seen), { GITHUB_SHA: sha("9") });
    expect(seen.map((s) => s.commit)).toEqual([sha("9"), "0000000"]);
    for (const s of seen) expect(s.outDir).not.toBe(dir);
    expect(hash).not.toBe(distHash(dir));
  });

  it("refuses a folder that is not what this checkout builds", () => {
    const dir = mkdtempSync(join(tmpdir(), "dist-"));
    writeFileSync(join(dir, "index.html"), `built from ${sha("9")}, then changed`);
    expect(() => comparableHash(dir, fakeBuild([]), { GITHUB_SHA: sha("9") })).toThrow(/is not this checkout's build/);
  });

  it("refuses a folder that holds no build", () => {
    expect(() => comparableHash(mkdtempSync(join(tmpdir(), "empty-")), () => undefined)).toThrow(/holds no build/);
  });
});
