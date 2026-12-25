// A push to main normally re-runs every check the pull request already passed. When the pushed code
// is exactly the code a pull request's verify run tested (the same git tree), main instead only
// builds and deploys (.github/workflows/verify.yml). Any doubt means the full run: untested code is
// never deployed.
//
// node scripts/ci-reuse.ts dist-hash <dir>        prints one hash of every file in a built folder
// node scripts/ci-reuse.ts decide                 on a push: may this run reuse a pull request's?
// node scripts/ci-reuse.ts check-dist <dir> <id>  fails unless <dir> is the build artifact <id> saw

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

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
  const files = (readdirSync(dir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
  const all = createHash("sha256");
  for (const file of files) {
    const content = createHash("sha256").update(readFileSync(join(dir, file))).digest("hex");
    all.update(`${file}\0${content}\n`);
  }
  return all.digest("hex");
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
  const actual = distHash(dir);
  if (actual !== expected) {
    throw new Error(`this build (${actual}) differs from the one the pull request's tests served (${expected}); not deploying`);
  }
  report({}, `The build matches the one the pull request's end-to-end tests served (${actual}).`);
}

async function main(args: readonly string[]): Promise<void> {
  const [command, ...rest] = args;
  if (command === "dist-hash" && rest[0] !== undefined) console.log(distHash(rest[0]));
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
