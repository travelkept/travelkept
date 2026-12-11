import { expect, test, type Locator, type Page } from "@playwright/test";

// The phone's trip name and day headings over the map: spec/features/timeline.md, "Layout" ("The
// name and its dates sit on a faint frosted backing the size of the text, as does each day's
// heading in the row of cards, so they stay readable over the map's own labels while the map still
// fills the screen"). Drawn on the demo trip (tests/demo-trip.ts).

const title = (page: Page) => page.locator(".trip-bar .trip-title");
const dayHeadings = (page: Page) => page.locator(".strip .day-head");

interface Backing {
  /** Whether some element under the block's text is frosted or near opaque and covers all its text. */
  found: boolean;
  alpha: number;
  backdrop: string;
  width: number;
  /** The width of the block's text itself. */
  textWidth: number;
}

/**
 * The backing behind a block's text: the block itself or an element inside it whose background is
 * at least 70% opaque or blurs what is behind it, and which covers every line of the text.
 */
function backing(block: Locator): Promise<Backing> {
  return block.evaluate((root): Backing => {
    const alphaOf = (color: string) => {
      const parts = /\(([^)]*)\)/.exec(color)?.[1]?.split(/[\s,/]+/).filter(Boolean) ?? [];
      return parts.length >= 4 ? Number(parts[3]) : parts.length === 3 ? 1 : 0;
    };
    const range = document.createRange();
    range.selectNodeContents(root);
    const text = range.getBoundingClientRect();
    const covers = (r: DOMRect) => r.left <= text.left + 1 && r.right >= text.right - 1 && r.top <= text.top + 1 && r.bottom >= text.bottom - 1;
    for (const el of [root, ...root.querySelectorAll("*")]) {
      const style = getComputedStyle(el);
      const alpha = alphaOf(style.backgroundColor);
      const backdrop = style.backdropFilter || "none";
      if ((alpha >= 0.7 || backdrop !== "none") && covers(el.getBoundingClientRect())) {
        return { found: true, alpha, backdrop, width: el.getBoundingClientRect().width, textWidth: text.width };
      }
    }
    return { found: false, alpha: 0, backdrop: "none", width: 0, textWidth: text.width };
  });
}

/** A backing that is there, frosted or near opaque, and hugs the text rather than spanning the screen. */
async function expectBackingHugsText(block: Locator, what: string): Promise<void> {
  const b = await backing(block);
  expect(b.found, `${what} sits on a backing`).toBe(true);
  expect(b.alpha >= 0.7 || b.backdrop.includes("blur"), `${what}'s backing is frosted (alpha ${String(b.alpha)}, ${b.backdrop})`).toBe(true);
  expect(b.width, `${what}'s backing is the size of the text`).toBeLessThanOrEqual(b.textWidth + 48);
}

test("puts the trip's name and dates on a frosted backing the size of the text", async ({ page }) => {
  await page.goto("/?demo");
  await expect(title(page)).toBeVisible();

  await expectBackingHugsText(title(page), "the trip's name");
  const [backed, bar] = [await backing(title(page)), await page.locator(".trip-bar").boundingBox()];
  expect(backed.width).toBeLessThan((bar?.width ?? 0) - 100);
});

test("puts each day's heading in the row on a frosted backing the size of the text", async ({ page }) => {
  await page.goto("/?demo");
  await expect(dayHeadings(page).first()).toBeVisible();

  const count = await dayHeadings(page).count();
  expect(count).toBeGreaterThan(1);
  for (let i = 0; i < count; i++) await expectBackingHugsText(dayHeadings(page).nth(i), `Day heading ${String(i + 1)}`);
});

// Evidence for review: the name and headings over a map crowded with its own labels. The map in the
// tests draws no labels, so dense dark label text is laid over its drawing, under the pins.
test("shows the name and day headings on their backing over a busy map, for review", async ({ page }) => {
  await page.goto("/?demo");
  await expect(page.locator(".map-canvas canvas")).toBeVisible();
  await page.locator(".map-canvas").evaluate((map) => {
    const labels = document.createElement("div");
    Object.assign(labels.style, {
      position: "absolute", inset: "0", overflow: "hidden", pointerEvents: "none",
      font: "600 13px sans-serif", lineHeight: "15px", color: "#2b2b2b", wordBreak: "break-all",
    });
    labels.textContent = "ARASHIYAMA-KOKUZOCHO 35.015,135.678 ".repeat(600);
    // After the map's drawing, before its pins.
    const drawing = map.querySelector(".maplibregl-canvas-container");
    if (drawing) drawing.after(labels);
    else map.prepend(labels);
  });

  await page.screenshot({ path: test.info().outputPath("busy-map.png"), animations: "disabled" });
  await expectBackingHugsText(title(page), "the trip's name");
  await expectBackingHugsText(dayHeadings(page).first(), "the first day's heading");
});
