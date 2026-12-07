import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Which arrangement of the timeline is shown is decided by the window's width, in one place
// (spec/features/timeline.md, "Layout"): the media query that sets `--arrangement: list` on the trip
// screen. Every other width query in the stylesheet must switch at the same width, or between the
// two the code would render one arrangement while the styles draw the other.

const css = readFileSync("src/ui/app.css", "utf8");

/** Each width media query in the stylesheet with the text of its block up to the next query. */
function widthQueries(): { kind: "min" | "max"; px: number; block: string }[] {
  const found = [...css.matchAll(/@media \((min|max)-width: (\d+)px\)/g)];
  return found.map((m, i) => ({
    kind: m[1] as "min" | "max",
    px: Number(m[2]),
    block: css.slice(m.index, found[i + 1]?.index ?? css.length),
  }));
}

describe("the stylesheet's breakpoint", () => {
  const queries = widthQueries();
  const deciding = queries.filter((q) => q.kind === "min" && /--arrangement:\s*list/.test(q.block));

  it("sets the list arrangement in exactly one width query", () => {
    expect(deciding).toHaveLength(1);
  });

  it("switches every other width query at the same width", () => {
    const at = deciding[0]?.px ?? Number.NaN;
    for (const q of queries) {
      // A max-width query covers the widths below the breakpoint, so it ends one pixel before it.
      expect(q.kind === "min" ? q.px : q.px + 1, `@media (${q.kind}-width: ${String(q.px)}px)`).toBe(at);
    }
  });
});
