// Which commit a build is made from, shown beside the version (spec/platform.md, "Versions"), since
// the public copy deploys on every merge while the version changes only when bumped by hand.
// vite.config.ts defines what this answers as a constant in the bundle.

// Only a commit's hex digits are bundled, so the value cannot carry anything else.
const COMMIT = /^[0-9a-f]{7,40}$/;

/**
 * The build's short commit, its first 7 hex digits: continuous integration's `GITHUB_SHA`, else
 * what `git` answers for the checkout, else "" for a build with neither, such as one from a zip.
 */
export function buildCommit(env: { GITHUB_SHA?: string | undefined }, git: () => string | undefined): string {
  const full = (env.GITHUB_SHA || git() || "").trim().toLowerCase();
  return COMMIT.test(full) ? full.slice(0, 7) : "";
}
