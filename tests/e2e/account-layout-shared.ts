import { expect, type Page } from "@playwright/test";
import { panel } from "./sign-in-shared";

// What phone-account-sheet.spec.ts and desktop-account-panel.spec.ts share: the PR 4 plan, rev 2 C.
// On a phone the account panel is a bottom sheet with the page dimmed behind it (the app's sheet
// pattern), full width; on a desktop it stays a popover by the account button.

/** Whether something that is not a dialog covers the whole viewport with a visible tint: a scrim. */
export const hasScrim = (page: Page) =>
  page.evaluate(() => {
    const { innerWidth: w, innerHeight: h } = window;
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (el.getAttribute("role") === "dialog") continue;
      const style = getComputedStyle(el);
      if (style.position !== "fixed" || style.visibility === "hidden" || style.display === "none") continue;
      const box = el.getBoundingClientRect();
      if (box.left > 1 || box.top > 1 || box.right < w - 1 || box.bottom < h - 1) continue;
      const parts = /rgba?\(([^)]+)\)/.exec(style.backgroundColor)?.[1]?.split(",") ?? [];
      const alpha = parts.length === 4 ? Number(parts[3]) : parts.length === 3 ? 1 : 0;
      if (alpha > 0.05) return true;
    }
    return false;
  });

/** The most a sheet leaves on each side. */
const MARGIN = 16;

export async function expectSheet(page: Page) {
  const viewport = page.viewportSize();
  const box = await panel(page).boundingBox();
  if (!viewport || !box) throw new Error("no viewport or panel");
  expect(box.width).toBeGreaterThanOrEqual(viewport.width - 2 * MARGIN);
  expect(box.x).toBeLessThanOrEqual(MARGIN);
  // At the bottom of the screen.
  expect(box.y + box.height).toBeGreaterThanOrEqual(viewport.height - MARGIN);
  expect(box.y).toBeGreaterThan(viewport.height / 4);
  expect(await hasScrim(page)).toBe(true);
}
