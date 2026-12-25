import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// The sign-in client ID the build defines (spec/platform.md, "Hosting and keys", "Where it is
// named") is read in one place: the composition root, which hands it to the provider. Any other
// file reading the build's constant would be a second path for what the build bakes in, so the
// lint config refuses the identifier everywhere else. Linted in place of existing files, as in
// tests/no-env-secrets.test.ts.

const eslint = new ESLint({ cwd: process.cwd() });

async function restrictedSyntax(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  const messages = result?.messages ?? [];
  expect(messages.filter((m) => m.fatal === true)).toEqual([]);
  return messages.filter((m) => m.ruleId === "no-restricted-syntax");
}

const code = "export const clientId: string = __SIGN_IN_CLIENT_ID__\n";
const elsewhere = [
  ...["domain", "storage", "providers", "platform", "ui"].map((area) => `src/${area}/index.ts`),
  "src/ui/App.tsx",
  "src/ui/TripList.tsx",
];

describe("reading the build's sign-in client ID", () => {
  for (const filePath of elsewhere) {
    it(`is refused in ${filePath}`, async () => {
      expect((await restrictedSyntax(code, filePath)).map((e) => e.line)).toContain(1);
    }, 60_000);
  }

  it("is allowed in the composition root", async () => {
    expect(await restrictedSyntax(code, "src/main.tsx")).toEqual([]);
  }, 60_000);

  // The rule shares no-restricted-syntax with the others; adding it must not switch them off.
  it("leaves the composition root's other rules on beside it", async () => {
    const both = 'export const clientId: string = __SIGN_IN_CLIENT_ID__\nexport const shown = "Saved; done"\nexport const all: unknown = import.meta.env\n';
    const lines = (await restrictedSyntax(both, "src/main.tsx")).map((e) => e.line);
    expect(lines).not.toContain(1);
    expect(lines).toContain(2);
    expect(lines).toContain(3);
  }, 60_000);

  it("leaves the domain's rule on the current time on beside it", async () => {
    const both = "export const clientId: string = __SIGN_IN_CLIENT_ID__\nexport const now = Date.now()\n";
    const lines = (await restrictedSyntax(both, "src/domain/index.ts")).map((e) => e.line);
    expect(lines).toContain(1);
    expect(lines).toContain(2);
  }, 60_000);
});
