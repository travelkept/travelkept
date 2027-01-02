import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// A screenshot takes in whatever the page shows around the element: the share preview's rounded
// corners blend with the page behind them, and once made two screenshots of the same drawing
// differ by a shade there (both-share-route.spec.ts failed that way now and then, January 2027).
// So no end-to-end spec compares two screenshots byte for byte; a drawing is compared as the
// canvas holds it (drawnImage in share-helpers.ts).

const dir = new URL("./e2e/", import.meta.url);

it("compares no two screenshots byte for byte", () => {
  const found = readdirSync(dir).filter((f) => f.endsWith(".ts")).flatMap((f) => {
    const text = readFileSync(new URL(f, dir), "utf8");
    const shots = [...text.matchAll(/(?:const|let)\s+(\w+)\s*=\s*await\s+[^;]*?\.screenshot\(/g)].map((m) => m[1] ?? "");
    return shots.filter((name) => new RegExp(`\\b${name}\\.equals\\(|\\.equals\\(${name}\\b`).test(text)).map((name) => `${f}: ${name}`);
  });
  expect(found, "compare the drawing itself, such as the canvas's pixels, not screenshots").toEqual([]);
});
