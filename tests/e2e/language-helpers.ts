import { expect, type Locator, type Page } from "@playwright/test";

// Checking a screen for its interface language (spec/platform.md, "The interface language").
//
// What follows the interface language: every word the app itself shows, and the names it gives
// for assistive technology, including the map's controls. What does not: place names, the user's
// own words, time zones' standard names, the map data's credit as its provider writes it, and an
// error's details. So a screen in Chinese is checked by collecting every piece of text a person
// or a screen reader meets on it and failing on any word in Latin letters that is not one of
// those.

/** Chinese asked for in the address, on a test device set to English (platform.md, "The interface language"). */
const chinese = "lang=zh-TW";

/** `path` with the Chinese preview asked for: "/?lang=zh-TW", "/?demo&lang=zh-TW". */
export const inChinese = (path = "/") => `${path}${path.includes("?") ? "&" : "?"}${chinese}`;

/** What a scan lets through besides the app's own words. */
interface Scan {
  /** Words that are not the app's: place names and the user's titles in the test's trip. */
  allow?: readonly (string | RegExp)[];
  /** Parts of the screen that are not checked, each with the reason in a comment where it is given. */
  skip?: readonly string[];
}

/** Always let through: the app's name, the build's short commit beside its version, time zones' standard names (platform.md). */
const always: readonly RegExp[] = [
  /TravelKept/g,
  /· [0-9a-f]{7}\b/g,
  /\b(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+\-/]+/g,
  /\b(?:UTC|GMT)(?=[+\-−\s)]|$)/g,
];

/** The map data's credit, as its provider writes it, is not the app's own words (platform.md). */
const mapCredit = ".maplibregl-ctrl-attrib-inner";

interface Piece {
  text: string;
  where: string;
}

/**
 * Every piece of text shown or named inside `root` (the page when none): visible text, and the
 * aria-label, aria-description, title, alt and placeholder of visible elements, a button input's
 * value, a select's chosen option, an SVG's title and CSS-generated text.
 */
async function pieces(page: Page, root: Locator | undefined, skip: readonly string[]): Promise<Piece[]> {
  const target = root ?? page.locator("body");
  return target.evaluate((top, skipped) => {
    const out: { text: string; where: string }[] = [];
    const describe = (el: Element) => {
      const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
      return `${el.tagName.toLowerCase()}${cls}`;
    };
    const skippedHere = (el: Element) => skipped.some((s) => el.closest(s) !== null);
    const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true });
    const add = (text: string | null | undefined, el: Element) => {
      const t = (text ?? "").replace(/\s+/g, " ").trim();
      if (t) out.push({ text: t, where: describe(el) });
    };
    const walker = document.createTreeWalker(top, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) {
      if (n instanceof Text) {
        const parent = n.parentElement;
        if (!parent || skippedHere(parent)) continue;
        // An SVG's <title> is its name for assistive technology, though never drawn.
        const svgTitle = parent.closest("svg title");
        if (svgTitle) {
          const svg = svgTitle.closest("svg");
          if (svg && seen(svg)) add(n.data, parent);
          continue;
        }
        if (parent.closest("option, script, style, template")) continue;
        if (seen(parent)) add(n.data, parent);
        continue;
      }
      if (!(n instanceof Element) || skippedHere(n) || !seen(n)) continue;
      for (const name of ["aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "title", "alt", "placeholder"]) add(n.getAttribute(name), n);
      if (n instanceof HTMLInputElement && ["button", "submit", "reset"].includes(n.type)) add(n.value, n);
      if (n instanceof HTMLSelectElement) for (const o of Array.from(n.selectedOptions)) add(o.text, n);
      for (const pseudo of ["::before", "::after"]) {
        const content = getComputedStyle(n, pseudo).content;
        if (content.startsWith('"')) add(content.slice(1, -1), n);
      }
    }
    return out;
  }, [mapCredit, ...skip]);
}

/**
 * The words in Latin letters on the screen (or inside `root`) that are not let through by `scan`,
 * each with the text it was found in and where.
 */
async function latinWords(page: Page, scan: Scan = {}, root?: Locator): Promise<string[]> {
  const found: string[] = [];
  for (const { text, where } of await pieces(page, root, scan.skip ?? [])) {
    let rest = text;
    for (const a of [...(scan.allow ?? []), ...always]) rest = typeof a === "string" ? rest.split(a).join(" ") : rest.replace(new RegExp(a.source, "g"), " ");
    const words = rest.match(/[A-Za-z]+/g);
    if (words) found.push(`${words.join(" ")}  in "${text}"  (${where})`);
  }
  // The same word in the same place, as on every card, is listed once.
  return [...new Set(found)];
}

/** Fails, listing them, when any word in Latin letters outside `scan` is on the screen or inside `root`. */
export async function expectNoEnglish(page: Page, scan: Scan = {}, root?: Locator): Promise<void> {
  // The text is read at once, not retried: the screen is already settled by the caller's waits.
  expect(await latinWords(page, scan, root), "English words left on a Chinese screen").toEqual([]);
}

/**
 * The elements inside `containers` whose text does not fit: wider content than the box shows,
 * with 1px of slack for rounding. A box that scrolls sideways by design (a row of cards) is not
 * itself counted, but what is inside it is, nor is text kept only for assistive technology.
 * Checked: each container and every element in it that is laid out as a box and holds text.
 */
async function overflowing(containers: Locator): Promise<{ checked: number; over: string[] }> {
  const all = await containers.evaluateAll((els) => {
    const over: string[] = [];
    let checked = 0;
    for (const top of els) {
      if (!top.checkVisibility()) continue;
      for (const el of [top, ...Array.from(top.querySelectorAll("*"))]) {
        if (!(el instanceof HTMLElement) || !el.checkVisibility()) continue;
        const style = getComputedStyle(el);
        if (style.display === "inline" || style.display === "contents") continue;
        if (["auto", "scroll"].includes(style.overflowX)) continue;
        if (!Array.from(el.childNodes).some((c) => c instanceof Text && c.data.trim() !== "") && el !== top) continue;
        if (el.clientWidth === 0) continue;
        // Text kept only for assistive technology sits in a 1px clipped box: it is never drawn.
        let hidden = false;
        for (let a: Element | null = el; a && !hidden; a = a.parentElement) hidden = a.getBoundingClientRect().width <= 1;
        if (hidden) continue;
        checked += 1;
        if (el.scrollWidth > el.clientWidth + 1) over.push(`"${el.textContent.trim().slice(0, 60)}" ${String(el.scrollWidth)}px in ${String(el.clientWidth)}px (${el.tagName.toLowerCase()}.${el.className})`);
      }
    }
    return { checked, over };
  });
  return all;
}

/** Fails when text inside `containers` does not fit, or when there was nothing to check. */
export async function expectFits(containers: Locator, what: string): Promise<void> {
  const { checked, over } = await overflowing(containers);
  expect(checked, `${what}: something to check`).toBeGreaterThan(0);
  expect(over, `${what}: text that does not fit`).toEqual([]);
}

/** The page's language, as marked on <html lang>. */
export const pageLanguage = (page: Page) => page.locator("html").getAttribute("lang");

