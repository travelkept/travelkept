import { readdirSync, readFileSync, statSync } from "node:fs";
import { expect, it } from "vitest";

// The README's pictures (README.md, "Features") live in docs/images, made by `npm run readme-shots`
// (tests/e2e/both-readme-shots.spec.ts). Each one the README shows must be there and small enough
// to load quickly, and every picture there must be one the README shows, so none is left behind
// when the README stops using it.

const readme = readFileSync("README.md", "utf8");
const shown = [...readme.matchAll(/<img src="docs\/images\/([^"]+)"|!\[[^\]]*\]\(docs\/images\/([^)]+)\)/g)].map((m) => m[1] ?? m[2] ?? "");
const kept = readdirSync("docs/images");

it("finds every picture the README shows in docs/images", () => {
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.filter((name) => !kept.includes(name))).toEqual([]);
});

it("keeps only pictures the README shows", () => {
  expect(kept.filter((name) => !shown.includes(name))).toEqual([]);
});

it("keeps each picture at most 200 KB", () => {
  expect(kept.filter((name) => statSync(`docs/images/${name}`).size > 200 * 1024)).toEqual([]);
});

it("makes every picture the README shows with the spec that writes them", () => {
  const spec = readFileSync("tests/e2e/both-readme-shots.spec.ts", "utf8");
  const made = (name: string) => spec.includes(`"${name}"`) || (/^trip-(phone|desktop)\.png$/.test(name) && spec.includes("`trip-${"));
  expect(shown.filter((name) => !made(name))).toEqual([]);
});
