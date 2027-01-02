import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { afterAll, beforeAll } from "vitest";
import { artifactName, type Candidate, comparableHash, decide, differencesBeyondCommit, distHash, sameButForNames, sortedPrecache, viteBuild, workflowPath } from "../scripts/ci-reuse";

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
  const folders: string[] = [];
  const fresh = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    folders.push(dir);
    return dir;
  };
  afterAll(() => { for (const dir of folders) rmSync(dir, { recursive: true, force: true }); });

  // Real builds of this checkout: GitHub's test merge, main's squash, and the comparable one.
  const mergeCommit = "170806bf6656b6b8c152473e5cd499aec59e7bf0";
  let merge = "";
  let squash = "";
  let comparable = "";
  beforeAll(() => {
    merge = fresh("merge-");
    squash = fresh("squash-");
    comparable = fresh("comparable-");
    // This commit moved a file in the service worker's list when this was written, as CI's did.
    viteBuild(merge, { ...process.env, GITHUB_SHA: mergeCommit });
    viteBuild(squash, { ...process.env, GITHUB_SHA: sha("2") });
    viteBuild(comparable, { ...process.env, GITHUB_SHA: "0000000" });
  }, 180_000);

  /** A copy of main's build with `change` made to the file whose name matches `name`. */
  function tampered(name: RegExp, change: (text: string) => string): string {
    const copy = fresh("tampered-");
    cpSync(squash, copy, { recursive: true });
    const file = readdirSync(copy, { recursive: true }).map(String).find((f) => name.test(f));
    if (file === undefined) throw new Error(`no file matches ${String(name)}`);
    writeFileSync(join(copy, file), change(readFileSync(join(copy, file), "latin1")), "latin1");
    return copy;
  }

  it("is the same for the same code built from two commits, whose files differ", { timeout: 180_000 }, () => {
    expect(distHash(merge), "the commit is in the build").not.toBe(distHash(squash));
    // Each folder is checked against a rebuild from its own commit, as in each run.
    expect(comparableHash(merge, viteBuild, { ...process.env, GITHUB_SHA: mergeCommit })).toBe(comparableHash(squash, viteBuild, { ...process.env, GITHUB_SHA: sha("2") }));
  });

  // "2222222" is also in a number in the bundle (.00222…), which must be left alone.
  it("finds nothing but the commit between main's build and the comparable one", () => {
    expect(differencesBeyondCommit(squash, comparable, "2222222")).toEqual([]);
  });

  it("finds nothing but the commit in a build whose service worker lists its files in another order", () => {
    expect(differencesBeyondCommit(merge, comparable, mergeCommit.slice(0, 7))).toEqual([]);
  });

  it("finds a deployed file that differs in anything else", () => {
    expect(differencesBeyondCommit(tampered(/manifest\.webmanifest$/, (t) => t.replace("TravelKept", "TravelKepx")), comparable, "2222222")).toEqual([
      "manifest.webmanifest differs from manifest.webmanifest in more than the commit",
    ]);
    const code = tampered(/^assets[\\/]index-.*\.js$/, (t) => t.replace("2222222", "2222222x"));
    expect(differencesBeyondCommit(code, comparable, "2222222").join()).toMatch(/assets\/index-.*differs/);
  });

  it("finds a service worker that keeps another file, though its names may differ", () => {
    const worker = tampered(/^sw\.js$/, (t) => t.replace("manifest.webmanifest", "manifest.webmanifesx"));
    expect(differencesBeyondCommit(worker, comparable, "2222222")).toEqual(["sw.js differs from sw.js in more than the commit"]);
  });

  it("finds the build naming another commit than the one it was made from", () => {
    expect(differencesBeyondCommit(squash, comparable, "3333333")).not.toEqual([]);
  });

  it("finds a file only one build has", () => {
    const extra = tampered(/^index\.html$/, (t) => t);
    writeFileSync(join(extra, "extra.js"), "");
    expect(differencesBeyondCommit(extra, comparable, "2222222")).toEqual(["extra.js: 1 in the deployed build and 0 in the comparable one"]);
  });

  it("takes scripts as the same whose names alone differ, one to one", () => {
    expect(sameButForNames("let a=b(c);", "let x=y(z);")).toBe(true);
    expect(sameButForNames("let a=b(a);", "let x=y(z);")).toBe(false);
    expect(sameButForNames("let a=1;", "let a=2;")).toBe(false);
    expect(sameButForNames('f("a")', 'f("b")')).toBe(false);
    expect(sameButForNames("let a;", "var a;")).toBe(false);
    // Longer words are what the program says, not names the minifier chose.
    expect(sameButForNames("let a=/tiles\\.openfreemap\\.org/;", "let a=/tiles\\.evil\\.org/;")).toBe(false);
    expect(sameButForNames("self.skipWaiting()", "self.clientsClaim()")).toBe(false);
    expect(sameButForNames("let a=`map-tiles`;", "let a=`all-stuff`;")).toBe(false);
    expect(sameButForNames("f({cacheName:a})", "f({other:a})")).toBe(false);
  });

  // The list is sorted by address, so a file renamed with the commit can move in it (CI, January 2027).
  it("takes a service worker's list of files in any order, and nothing else", () => {
    const list = (...urls: string[]) => urls.map((u) => `{url:"${u}",revision:null}`).join(",");
    expect(sortedPrecache(`e([${list("b.js", "a.js")}]);`)).toBe(sortedPrecache(`e([${list("a.js", "b.js")}]);`));
    expect(sortedPrecache(`e([${list("b.js", "a.js")}]);`)).not.toBe(sortedPrecache(`e([${list("a.js", "c.js")}]);`));
    expect(sortedPrecache("f(b,a)")).toBe("f(b,a)");
  });

  /** A stand-in for the build: writes one file naming the short commit it was given. */
  const fakeBuild = (seen: { outDir: string; commit: string | undefined }[]) => (outDir: string, env: NodeJS.ProcessEnv) => {
    seen.push({ outDir, commit: env.GITHUB_SHA });
    writeFileSync(join(outDir, "index.html"), `built from ${(env.GITHUB_SHA ?? "").slice(0, 7)}`);
  };

  it("checks the folder is this checkout's build, then hashes a fresh one with the placeholder commit", () => {
    const seen: { outDir: string; commit: string | undefined }[] = [];
    const dir = fresh("dist-");
    writeFileSync(join(dir, "index.html"), "built from 9999999");
    const hash = comparableHash(dir, fakeBuild(seen), { GITHUB_SHA: sha("9") });
    expect(seen.map((s) => s.commit)).toEqual([sha("9"), "0000000"]);
    for (const s of seen) expect(s.outDir).not.toBe(dir);
    expect(hash).not.toBe(distHash(dir));
  });

  it("refuses a folder that is not what this checkout builds", () => {
    const dir = fresh("dist-");
    writeFileSync(join(dir, "index.html"), "built from 9999999, then changed");
    expect(() => comparableHash(dir, fakeBuild([]), { GITHUB_SHA: sha("9") })).toThrow(/is not this checkout's build/);
  });

  it("refuses a folder that holds no build", () => {
    expect(() => comparableHash(fresh("empty-"), () => undefined)).toThrow(/holds no build/);
  });
});
