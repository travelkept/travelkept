// A push to main normally re-runs every check the pull request already passed. When the pushed code
// is exactly the code a pull request's verify run tested (the same git tree), main instead only
// builds and deploys (.github/workflows/verify.yml). Any doubt means the full run: untested code is
// never deployed.
//
// node scripts/ci-reuse.ts dist-hash <dir>        prints the comparable hash of the build in <dir>
// node scripts/ci-reuse.ts decide                 on a push: may this run reuse a pull request's?
// node scripts/ci-reuse.ts check-dist <dir> <id>  fails unless <dir> is the build artifact <id> saw
//
// A build names the commit it is made from (spec/platform.md, "Versions"), and a pull request's run
// builds GitHub's test merge while main builds the squashed commit: the same tree, another commit.
// So <dir> is first checked to be exactly this checkout's build, and the hash compared is of the
// same checkout built again with a placeholder commit, which differs from <dir> only in that.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { buildCommit } from "./build-commit.ts";

/** The workflow whose runs count, as GitHub names it in a run's `path`. */
export const workflowPath = ".github/workflows/verify.yml";

/** The artifact a pull request's run leaves for the tree it tested. It holds the served build's hash. */
export const artifactName = (tree: string) => `verified-tree-${tree}`;

/** What `decide` needs to know about one artifact found under the pushed tree's name. */
export interface Candidate {
  artifactId: number;
  name: string;
  expired: boolean;
  run: {
    id: number;
    event: string;
    conclusion: string | null;
    path: string;
    headRepository: string | null;
  };
}

export type Decision =
  | { reuse: true; artifactId: number; runId: number; reason: string }
  | { reuse: false; reason: string };

/** Why `candidate` cannot vouch for `tree` in `repository`, or null when it can. */
function refusal(tree: string, repository: string, candidate: Candidate): string | null {
  const { run } = candidate;
  if (candidate.name !== artifactName(tree)) return `its artifact is named ${candidate.name}`;
  if (candidate.expired) return "its artifact has expired";
  if (run.path !== workflowPath) return `it ran ${run.path}, not ${workflowPath}`;
  if (run.event !== "pull_request") return `it ran on ${run.event}, not pull_request`;
  // A fork's pull request runs the workflow as the fork wrote it, so its artifacts prove nothing.
  if (run.headRepository !== repository) return `it ran on a branch of ${run.headRepository ?? "an unknown repository"}`;
  if (run.conclusion !== "success") return `it concluded ${run.conclusion ?? "nothing yet"}`;
  return null;
}

/** Reuse only a successful verify run of a pull request in this repository that tested this very tree. */
export function decide(tree: string, repository: string, candidates: readonly Candidate[]): Decision {
  if (!/^[0-9a-f]{40,64}$/.test(tree)) return { reuse: false, reason: `"${tree}" is not a git tree id` };
  if (candidates.length === 0) return { reuse: false, reason: `no pull request run tested tree ${tree}` };
  const refused: string[] = [];
  let best: Candidate | null = null;
  for (const candidate of candidates) {
    const why = refusal(tree, repository, candidate);
    if (why !== null) refused.push(`run ${String(candidate.run.id)}: ${why}`);
    else if (best === null || candidate.run.id > best.run.id) best = candidate;
  }
  if (best === null) return { reuse: false, reason: `no run tested tree ${tree} and passed (${refused.join("; ")})` };
  return {
    reuse: true,
    artifactId: best.artifactId,
    runId: best.run.id,
    reason: `pull request run ${String(best.run.id)} passed on tree ${tree}`,
  };
}

/** One hash of every file under `dir`: its path and its contents, in a fixed order. */
export function distHash(dir: string): string {
  const files = filesUnder(dir);
  const all = createHash("sha256");
  for (const file of files) {
    const content = createHash("sha256").update(readFileSync(join(dir, file))).digest("hex");
    all.update(`${file}\0${content}\n`);
  }
  return all.digest("hex");
}

/** The commit a comparable build names, in place of the one it is made from. */
export const placeholderCommit = "0000000";

/** The environment of a comparable build: this one, with the placeholder as continuous integration's commit. */
export function comparableEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...env, GITHUB_SHA: placeholderCommit };
}

/** Every file under `dir`, as paths with forward slashes, sorted. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/** A built file's path with the content hash Vite puts in its name taken out. */
const unhashed = (path: string) => path.replace(/-[A-Za-z0-9_-]{8}(\.[A-Za-z0-9]+)$/, "-[hash]$1");

const md5 = (bytes: Buffer) => createHash("md5").update(bytes).digest("hex");

const keywords = new Set("await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while with yield async get set".split(" "));

/** Code as tokens: quoted strings whole, words, numbers, and every other character alone. */
const tokens = (code: string) => code.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_$][\w$]*|\d[\w.]*|\s+|[^]/g) ?? [];

/**
 * Whether two minified scripts are the same program but for the names the minifier chose, which it
 * picks afresh when the list of files in the service worker changes: every token equal, except the
 * minifier's own names, of one or two characters, which must map one to one. Every longer word,
 * in code, a regular expression or a template string, as well as every keyword, quoted string and
 * number, must match exactly.
 */
/** A name the minifier chose: one or two characters, not a keyword. */
const minified = (token: string) => /^[A-Za-z_$][\w$]?$/.test(token) && !keywords.has(token);

export function sameButForNames(ours: string, theirs: string): boolean {
  const a = tokens(ours);
  const b = tokens(theirs);
  if (a.length !== b.length) return false;
  const forth = new Map<string, string>();
  const back = new Map<string, string>();
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? "";
    const y = b[i] ?? "";
    if (x === y && !minified(x)) continue;
    if (!minified(x) || !minified(y)) return false;
    if ((forth.get(x) ?? y) !== y || (back.get(y) ?? x) !== x) return false;
    forth.set(x, y);
    back.set(y, x);
  }
  return true;
}

/**
 * `text` with `commit` put back to the placeholder only where `expected` has the placeholder at the
 * same place, so seven digits that happen to match elsewhere, as in a number, are left as they are.
 */
function commitPutBack(text: string, expected: string, commit: string): string {
  let out = "";
  let from = 0;
  for (let at = text.indexOf(commit); at !== -1; at = text.indexOf(commit, at + commit.length)) {
    if (expected.slice(at, at + placeholderCommit.length) !== placeholderCommit) continue;
    out += text.slice(from, at) + placeholderCommit;
    from = at + commit.length;
  }
  return out + text.slice(from);
}

/**
 * A service worker with its list of files to keep in one order: the list is sorted by address, so a
 * file whose hashed name changed with the commit can move in it. Only a run of whole entries, as
 * `{url:"…",revision:"…"}` or `revision:null`, is sorted, so nothing else in the script moves.
 */
export function sortedPrecache(code: string): string {
  return code.replace(/\{url:"[^"]*",revision:(?:null|"[0-9a-f]*")\}(?:,\{url:"[^"]*",revision:(?:null|"[0-9a-f]*")\})*/g, (run) =>
    (run.match(/\{url:"[^"]*",revision:(?:null|"[0-9a-f]*")\}/g) ?? []).sort().join(","),
  );
}

/**
 * How the build in `built`, which names `commit`, differs from `comparable`, the same code built
 * naming `placeholderCommit`, in anything but that: nothing when the only differences are the commit
 * itself and what follows from it, which are the content hashes in file names and the service
 * worker's revision of each file whose bytes changed. Each file of `built`, with those put back to
 * the comparable build's, must be byte for byte the comparable build's file; only the service
 * worker, which its minifier writes with fresh names, may differ in those names and in the order
 * of its list of files, sorted by their hashed names.
 */
export function differencesBeyondCommit(built: string, comparable: string, commit: string): string[] {
  if (!/^[0-9a-f]{7}$/.test(commit)) return [`the build names no commit ("${commit}")`];
  const ours = filesUnder(built);
  const theirs = new Set(filesUnder(comparable));
  // Pairs of a deployed file and its comparable one: the same name first, then the one left with
  // the same name once hashes are taken out, which must be one on each side.
  const pairs: [string, string][] = [];
  const leftOurs = new Map<string, string[]>();
  for (const file of ours) {
    if (theirs.has(file)) {
      pairs.push([file, file]);
      theirs.delete(file);
    } else leftOurs.set(unhashed(file), [...(leftOurs.get(unhashed(file)) ?? []), file]);
  }
  const leftTheirs = new Map<string, string[]>();
  for (const file of theirs) leftTheirs.set(unhashed(file), [...(leftTheirs.get(unhashed(file)) ?? []), file]);
  const problems: string[] = [];
  for (const key of new Set([...leftOurs.keys(), ...leftTheirs.keys()])) {
    const a = leftOurs.get(key) ?? [];
    const b = leftTheirs.get(key) ?? [];
    const [ourFile] = a;
    const [theirFile] = b;
    if (a.length === 1 && b.length === 1 && ourFile !== undefined && theirFile !== undefined) pairs.push([ourFile, theirFile]);
    else problems.push(`${key}: ${String(a.length)} in the deployed build and ${String(b.length)} in the comparable one`);
  }
  if (problems.length > 0) return problems;

  // What to put back, longest first so no swap lands inside another: file names, then revisions.
  const swaps = new Map<string, string>();
  for (const [ourFile, theirFile] of pairs) {
    const ourBase = ourFile.split("/").at(-1) ?? ourFile;
    const theirBase = theirFile.split("/").at(-1) ?? theirFile;
    if (ourBase !== theirBase) swaps.set(ourBase, theirBase);
    const ourSum = md5(readFileSync(join(built, ourFile)));
    const theirSum = md5(readFileSync(join(comparable, theirFile)));
    if (ourSum !== theirSum) swaps.set(ourSum, theirSum);
  }
  const ordered = [...swaps].sort(([a], [b]) => b.length - a.length);
  for (const [ourFile, theirFile] of pairs) {
    let text = readFileSync(join(built, ourFile)).toString("latin1");
    for (const [from, to] of ordered) text = text.split(from).join(to);
    const expected = readFileSync(join(comparable, theirFile));
    text = commitPutBack(text, expected.toString("latin1"), commit);
    const same = Buffer.from(text, "latin1").equals(expected) || (ourFile === "sw.js" && sameButForNames(sortedPrecache(text), sortedPrecache(expected.toString("latin1"))));
    if (!same) {
      problems.push(`${ourFile} differs from ${theirFile} in more than the commit`);
    }
  }
  return problems;
}

/**
 * The hash of the build in `dir` that a pull request's run and main's can share. `build` makes the
 * checkout again twice into fresh folders: with `env`, which must give exactly the files in `dir`,
 * so `dir` is this code's build; then with `comparableEnv`. `dir` must differ from that second one
 * in nothing but the commit it names, and the second one is what is hashed.
 */
export function comparableHash(dir: string, build: (outDir: string, env: NodeJS.ProcessEnv) => void, env: NodeJS.ProcessEnv = process.env, git: () => string | undefined = gitHead): string {
  if (!existsSync(join(dir, "index.html"))) throw new Error(`${dir} holds no build`);
  const again = mkdtempSync(join(tmpdir(), "rebuilt-dist-"));
  const comparable = mkdtempSync(join(tmpdir(), "comparable-dist-"));
  try {
    build(again, env);
    const served = distHash(dir);
    const rebuilt = distHash(again);
    if (rebuilt !== served) throw new Error(`${dir} (${served}) is not this checkout's build (${rebuilt})`);
    build(comparable, comparableEnv(env));
    const beyond = differencesBeyondCommit(dir, comparable, buildCommit(env, git));
    if (beyond.length > 0) throw new Error(`${dir} differs from the comparable build in more than its commit: ${beyond.join("; ")}`);
    return distHash(comparable);
  } finally {
    rmSync(again, { recursive: true, force: true });
    rmSync(comparable, { recursive: true, force: true });
  }
}

/** The checkout's commit, as vite.config.ts asks git for it. */
function gitHead(): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}

/**
 * Builds this checkout into `outDir` as `npm run build` does, with `env`; a failed build's messages
 * are in the error. A production build whatever `NODE_ENV` the caller runs under, as a test's is "test".
 */
export function viteBuild(outDir: string, env: NodeJS.ProcessEnv): void {
  execFileSync("npx", ["vite", "build", "--outDir", outDir, "--emptyOutDir", "--logLevel", "error"], { env: { ...env, NODE_ENV: "production" }, stdio: ["ignore", "ignore", "pipe"] });
}

/** The file the pull request's run wrote into its artifact. */
export const hashFile = "dist-sha256";

// ---- The command line, run by the workflow. Everything below talks to git, GitHub or the disk.

function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set`);
  return value;
}

async function api(path: string): Promise<Response> {
  const response = await fetch(`${env("GITHUB_API_URL")}/repos/${env("GITHUB_REPOSITORY")}${path}`, {
    headers: { authorization: `Bearer ${env("GITHUB_TOKEN")}`, accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub answered ${String(response.status)} for ${path}`);
  return response;
}

interface ArtifactJson {
  id: number;
  name: string;
  expired: boolean;
  workflow_run: { id: number } | null;
}
interface RunJson {
  id: number;
  event: string;
  conclusion: string | null;
  path: string;
  head_repository: { full_name: string } | null;
}

async function candidatesFor(tree: string): Promise<Candidate[]> {
  const found = (await (await api(`/actions/artifacts?name=${artifactName(tree)}&per_page=100`)).json()) as {
    artifacts: ArtifactJson[];
  };
  const candidates: Candidate[] = [];
  for (const artifact of found.artifacts) {
    if (artifact.workflow_run === null) continue;
    const run = (await (await api(`/actions/runs/${String(artifact.workflow_run.id)}`)).json()) as RunJson;
    candidates.push({
      artifactId: artifact.id,
      name: artifact.name,
      expired: artifact.expired,
      run: {
        id: run.id,
        event: run.event,
        conclusion: run.conclusion,
        path: run.path,
        headRepository: run.head_repository?.full_name ?? null,
      },
    });
  }
  return candidates;
}


function report(output: Record<string, string>, summary: string): void {
  console.log(summary);
  const outputFile = process.env["GITHUB_OUTPUT"];
  if (outputFile !== undefined) {
    appendFileSync(outputFile, Object.entries(output).map(([k, v]) => `${k}=${v}\n`).join(""));
  }
  const summaryFile = process.env["GITHUB_STEP_SUMMARY"];
  if (summaryFile !== undefined) appendFileSync(summaryFile, `${summary}\n`);
}

async function decideCommand(): Promise<void> {
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
  let decision: Decision;
  try {
    decision = decide(tree, env("GITHUB_REPOSITORY"), await candidatesFor(tree));
  } catch (error) {
    decision = { reuse: false, reason: `the lookup failed: ${String(error)}` };
  }
  if (decision.reuse) {
    report(
      { reuse: "true", artifact_id: String(decision.artifactId) },
      `**Build and deploy only:** ${decision.reason}, so its checks and end-to-end tests are not run again.`,
    );
  } else {
    report({ reuse: "false" }, `**Full run:** ${decision.reason}.`);
  }
}

async function checkDistCommand(dir: string, artifactId: string): Promise<void> {
  const { unzipSync, strFromU8 } = await import("fflate");
  const zip = new Uint8Array(await (await api(`/actions/artifacts/${artifactId}/zip`)).arrayBuffer());
  const saved = unzipSync(zip)[hashFile];
  if (saved === undefined) throw new Error(`artifact ${artifactId} holds no ${hashFile}`);
  const expected = strFromU8(saved).trim();
  const actual = comparableHash(dir, viteBuild);
  if (actual !== expected) {
    throw new Error(`this build (${actual}) differs from the one the pull request's tests served (${expected}); not deploying`);
  }
  report({}, `The build matches the one the pull request's end-to-end tests served (${actual}).`);
}

async function main(args: readonly string[]): Promise<void> {
  const [command, ...rest] = args;
  if (command === "dist-hash" && rest[0] !== undefined) console.log(comparableHash(rest[0], viteBuild));
  else if (command === "decide") await decideCommand();
  else if (command === "check-dist" && rest[0] !== undefined && rest[1] !== undefined) await checkDistCommand(rest[0], rest[1]);
  else throw new Error("usage: ci-reuse.ts dist-hash <dir> | decide | check-dist <dir> <artifact id>");
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(invoked).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(String(error));
    process.exit(1);
  });
}
