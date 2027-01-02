import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { buildCommit } from "../scripts/build-commit";

// What the app shows for its version (spec/platform.md, "Versions"), worked out as the build does:
// package.json's version, and the commit continuous integration or git names for this checkout.

function gitHead(): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
const commit = buildCommit(process.env, gitHead);

/** package.json's version, such as "0.1.0". */
export const packageVersion = version;

/** The version as the app shows it after "TravelKept": "0.1.0 · a1b2c3d", or "0.1.0" with no commit. */
export const shownVersion = commit ? `${version} · ${commit}` : version;
