import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { artifactName, type Candidate, decide, distHash, workflowPath } from "../scripts/ci-reuse";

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
