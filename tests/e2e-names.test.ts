import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";
import config from "../playwright.config";

// Playwright skips a spec no project matches, without a word; a misnamed spec once went unrun.
it("runs every end-to-end spec in some project", () => {
  const patterns = (config.projects ?? []).flatMap((p) => [p.testMatch ?? []].flat().map(String));
  const glob = (pattern: string) => new RegExp(`^${pattern.replace(/\./g, "\\.").replace(/\*/g, ".*")}$`);
  const unmatched = readdirSync(new URL("./e2e", import.meta.url))
    .filter((f) => f.endsWith(".spec.ts"))
    .filter((f) => !patterns.some((p) => glob(p).test(f)));
  expect(unmatched, `rename to match one of: ${patterns.join(", ")}`).toEqual([]);
});

// one-*.spec.ts runs only at phone size (spec/implementation-guidelines.md, "Verification by
// running"): it holds behaviour the same at either size, drives the phone's route and takes no
// screenshots, and every flow that differs by size keeps a test at each size elsewhere.
const e2eDir = new URL("./e2e/", import.meta.url);
const e2eFiles = readdirSync(e2eDir).filter((f) => f.endsWith(".ts"));
const source = (f: string) => readFileSync(new URL(f, e2eDir), "utf8");

/** Every function declared in tests/e2e, by name, with the text of its body. */
function e2eFunctions(): Map<string, string> {
  const found = new Map<string, string>();
  for (const f of e2eFiles) {
    const sf = ts.createSourceFile(f, source(f), ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node) => {
      if (ts.isFunctionDeclaration(n) && n.name && n.body) found.set(n.name.text, `${found.get(n.name.text) ?? ""}\n${n.body.getText(sf)}`);
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) {
        found.set(n.name.text, `${found.get(n.name.text) ?? ""}\n${n.initializer.body.getText(sf)}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return found;
}
const calls = (text: string, name: string) => new RegExp(`\\b${name}\\(`).test(text);

/** The functions whose body matches `direct`, or calls one that does. */
function reaching(direct: RegExp): Set<string> {
  const fns = e2eFunctions();
  const out = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, body] of fns) {
      if (out.has(name)) continue;
      if (direct.test(body) || [...out].some((n) => calls(body, n))) {
        out.add(name);
        grew = true;
      }
    }
  }
  return out;
}

const sizeProbe = /onPhone\(|isPhone\(|project\.name|test\.info\(\)\.project|gestures?Here\(|setViewportSize\(|viewportSize\(|test\.use\(\{ viewport|isMobile|hasTouch/;
const oneSpecs = e2eFiles.filter((f) => f.startsWith("one-") && f.endsWith(".spec.ts"));

it("keeps one-* specs free of anything that depends on the size", () => {
  const found = oneSpecs.flatMap((f) => source(f).split("\n").map((line, i) => [f, i + 1, line] as const)).filter(([, , line]) => sizeProbe.test(line));
  expect(found.map(([f, n, line]) => `${f}:${String(n)}: ${line.trim()}`)).toEqual([]);
});

it("takes no screenshot in one-* specs, directly or through a helper", () => {
  const shooters = reaching(/screenshot\(|toHaveScreenshot\(/);
  const found = oneSpecs.flatMap((f) => (/screenshot\(|toHaveScreenshot\(/.test(source(f)) ? [`${f}: screenshot`] : [...shooters].filter((n) => calls(source(f), n)).map((n) => `${f}: ${n}`)));
  expect(found).toEqual([]);
});

// What only a desktop does: the mouse, its right button and wheel, and keys a phone has none of.
const desktopAction = /page\.mouse\.|button: "right"|"right-click"|contextmenu|\.wheel\(|"Escape"|"Arrow(Left|Right|Up|Down)"|"(PageUp|PageDown|Home|End|Tab)"|ControlOrMeta/;

/** Every function in tests/e2e with its whole text, parameters included, and every constant's value. */
function e2eTexts(): { fns: Map<string, string>; consts: Map<string, string> } {
  const fns = new Map<string, string>();
  const consts = new Map<string, string>();
  for (const f of e2eFiles) {
    const sf = ts.createSourceFile(f, source(f), ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node) => {
      if (ts.isFunctionDeclaration(n) && n.name) fns.set(n.name.text, `${fns.get(n.name.text) ?? ""}\n${n.getText(sf)}`);
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        const into = ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer) ? fns : consts;
        into.set(n.name.text, `${into.get(n.name.text) ?? ""}\n${n.initializer.getText(sf)}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return { fns, consts };
}

it("drives no desktop-only action in a one-* spec, directly, through a helper or over a list", () => {
  const { fns, consts } = e2eTexts();
  // A helper doing a desktop action without testing the size, or calling one that does.
  const desktopOnly = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, text] of fns) {
      if (desktopOnly.has(name) || sizeProbe.test(text)) continue;
      if (desktopAction.test(text) || [...desktopOnly].some((d) => calls(text, d))) {
        desktopOnly.add(name);
        grew = true;
      }
    }
  }
  const found = oneSpecs.flatMap((f) => {
    const text = source(f);
    // What each loop runs over, its named constants spelt out.
    const lists = [...text.matchAll(/for \(const \w+ of ([^)]*)\)|([\w.]+)\.forEach\(/g)].map((m) => m[1] ?? m[2] ?? "");
    const spelt = lists.flatMap((l) => [l, ...[...l.matchAll(/\w+/g)].map((w) => consts.get(w[0]) ?? "")]).join("\n");
    return [
      ...text.split("\n").filter((line) => desktopAction.test(line)).map((line) => `${f}: ${line.trim()}`),
      ...(desktopAction.test(spelt) ? [`${f}: a loop runs over ${spelt.match(desktopAction)?.[0] ?? ""}`] : []),
      ...[...desktopOnly].filter((d) => calls(text, d)).map((d) => `${f}: calls ${d}`),
    ];
  });
  expect(found).toEqual([]);
});

it("names no desktop-only way in a one-* test or group", () => {
  const titled = /\btest(\.describe)?\(\s*[`"'][^`"']*(desktop|right-click|right click|mouse|wheel|arrow key|\bkeys?\b|escape)/i;
  const found = oneSpecs.flatMap((f) => source(f).split("\n").filter((line) => titled.test(line)).map((line) => `${f}: ${line.trim()}`));
  expect(found).toEqual([]);
});

it("still drives at desktop size every helper whose route depends on the size", () => {
  const fns = e2eFunctions();
  // Helpers that test the size themselves; one that only calls such a helper takes its route.
  const branching = new Set([...fns].filter(([, body]) => sizeProbe.test(body)).map(([name]) => name));
  const desktopSpecs = e2eFiles.filter((f) => /^(both|desktop)-.*\.spec\.ts$/.test(f)).map(source).join("\n");
  const oneText = oneSpecs.map(source).join("\n");
  // Driven at desktop size: called from a both-* or desktop-* spec, or from a helper that is.
  const driven = new Set([...fns.keys()].filter((n) => calls(desktopSpecs, n)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const name of fns.keys()) {
      if (driven.has(name)) continue;
      if ([...driven].some((d) => calls(fns.get(d) ?? "", name))) {
        driven.add(name);
        grew = true;
      }
    }
  }
  // Reached from a one-* spec: called from one, or from a helper that is.
  const reached = new Set([...fns.keys()].filter((n) => calls(oneText, n)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const name of fns.keys()) {
      if (reached.has(name)) continue;
      if ([...reached].some((r) => calls(fns.get(r) ?? "", name))) {
        reached.add(name);
        grew = true;
      }
    }
  }
  const undriven = [...branching].filter((n) => reached.has(n) && !driven.has(n));
  expect(undriven, "only a one-* spec reaches these; keep a both-* or desktop-* test that does").toEqual([]);
});

// The run is split by test (playwright.config.ts, fullyParallel), so CI's shards come out even:
// any test may run alone, in any worker, in any order. Nothing set up once for a file's tests may
// be shared between them.
it("runs every end-to-end test on its own", () => {
  expect(config.fullyParallel, "fullyParallel in playwright.config.ts").toBe(true);
  const shared = /test\.(beforeAll|afterAll)\(|test\.describe\.serial\(|mode: "serial"/;
  const found = e2eFiles.filter((f) => shared.test(source(f)));
  expect(found, "a hook or mode that makes tests depend on one another").toEqual([]);
});
