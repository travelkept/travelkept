import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The docs tell people and agents which command to run (AGENTS.md, "A change is done when..."):
// every command they name must exist, and the two that decide when a change is done must do what
// the docs say. The full end-to-end suite is CI's; a change runs only what it touches before it is
// pushed.

const scripts = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts;

/** Every Markdown file people or agents read for how to work: the top-level docs, spec/ and .claude/. */
function docs(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : path.endsWith(".md") ? [path] : [];
    });
  return ["AGENTS.md", "README.md", ...walk("spec"), ...walk(".claude")];
}

describe("the commands the docs name", () => {
  it("names only commands package.json has", () => {
    const named = docs().flatMap((file) => [...readFileSync(file, "utf8").matchAll(/npm run ([\w:-]+)/g)].map((m) => ({ file, name: m[1] ?? "" })));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter(({ name }) => !(name in scripts)).map(({ file, name }) => `${file}: npm run ${name}`)).toEqual([]);
  });

  it("runs every check and the whole end-to-end suite in verify, as CI does", () => {
    expect(scripts.verify).toBe("npm run checks && npm run e2e");
  });

  it("runs the checks and only the end-to-end specs a change touches in verify:local", () => {
    const local = scripts["verify:local"] ?? "";
    expect(local.startsWith("npm run checks && npm run e2e -- ")).toBe(true);
    expect(local).toContain("--only-changed=origin/main");
    // A change that touches no spec still passes, rather than failing for finding no tests.
    expect(local).toContain("--pass-with-no-tests");
  });

  it("says in AGENTS.md that the full end-to-end suite is CI's and a pull request waits for it", () => {
    // Read as one line, so how the paragraph is wrapped does not matter.
    const agents = readFileSync("AGENTS.md", "utf8").replace(/\s+/g, " ");
    expect(agents).toContain("`npm run verify:local`");
    expect(agents).toMatch(/full end-to-end suite is CI's job/);
    expect(agents).toMatch(/reported ready only once CI's verify is green/);
  });
});
