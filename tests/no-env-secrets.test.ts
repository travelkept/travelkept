import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// "No secret is built in": the build reads no environment variable that could hold one
// (spec/platform.md, "Hosting and keys"). Vite inlines whatever `import.meta.env.X` names into the
// bundle, so the lint config allows only Vite's own flags there. This runs the project's own
// ESLint config on code that is never written to disk, linted in place of an existing file under
// src/ (typed linting only accepts files the TypeScript project knows).

const eslint = new ESLint({ cwd: process.cwd() });

/** The no-restricted-syntax errors ESLint gives `code` as if it were the file at `filePath`. */
async function restrictedSyntax(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  const messages = result?.messages ?? [];
  // A snippet that did not parse would pass every check below by saying nothing.
  expect(messages.filter((m) => m.fatal === true)).toEqual([]);
  return messages.filter((m) => m.ruleId === "no-restricted-syntax");
}

// Anywhere in src a key could be read: the composition root, every area.
const places = ["src/main.tsx", ...["domain", "storage", "providers", "platform", "ui"].map((area) => `src/${area}/index.ts`)];

describe("reading the build's environment", () => {
  for (const filePath of places) {
    it(`refuses a variable of its own, such as a Maps key, in ${filePath}`, async () => {
      const code = "export const key: unknown = import.meta.env.VITE_MAPS_KEY\n";
      const errors = await restrictedSyntax(code, filePath);
      expect(errors.map((e) => e.line)).toContain(1);
    }, 60_000);

    it(`refuses taking the whole environment, which holds every variable, in ${filePath}`, async () => {
      const code = "export const all: unknown = import.meta.env\n";
      const errors = await restrictedSyntax(code, filePath);
      expect(errors.map((e) => e.line)).toContain(1);
    }, 60_000);

    it(`refuses a variable named by a computed key in ${filePath}`, async () => {
      const code = 'export const key: unknown = import.meta.env["VITE_MAPS_KEY"]\n';
      const errors = await restrictedSyntax(code, filePath);
      expect(errors.map((e) => e.line)).toContain(1);
    }, 60_000);

    it(`allows Vite's own flags, DEV, PROD, MODE, BASE_URL and SSR, in ${filePath}`, async () => {
      const code = [
        "export const flags: unknown[] = [",
        "  import.meta.env.DEV,",
        "  import.meta.env.PROD,",
        "  import.meta.env.MODE,",
        "  import.meta.env.BASE_URL,",
        "  import.meta.env.SSR,",
        "]",
        "",
      ].join("\n");
      expect(await restrictedSyntax(code, filePath)).toEqual([]);
    }, 60_000);
  }
});

// The other no-restricted-syntax rules share the rule's name, and a later config entry for the same
// rule replaces an earlier one, so adding this rule must not switch them off.
describe("the other syntax rules, beside it", () => {
  it("still refuse a semicolon in text shown to people in the composition root", async () => {
    const code = 'export const shown = "Saved; done"\n';
    expect((await restrictedSyntax(code, "src/main.tsx")).map((e) => e.line)).toContain(1);
  }, 60_000);

  it("still keep the current time out of src/domain", async () => {
    const code = "export const now = Date.now()\n";
    expect((await restrictedSyntax(code, "src/domain/index.ts")).map((e) => e.line)).toContain(1);
  }, 60_000);
});
