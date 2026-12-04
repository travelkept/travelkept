// Generates the app's icons (spec/platform.md, "Installing") from one drawing: a white map pin over
// a dotted route, on the app's teal. Run with `npm run icons`; the output in public/icons is
// committed. Chromium, already here for the end-to-end tests, turns the SVG into PNGs.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const teal = "#0d9488";

/**
 * The drawing on a 512 square, its content scaled by `scale` around the center. A maskable icon
 * may be cut to a circle 80% of its width, so it is drawn smaller to keep the pin inside that.
 */
function svg(scale) {
  const content = `
    <path d="M64 448 C 150 360, 190 470, 256 420" fill="none" stroke="#ffffff" stroke-opacity="0.75"
      stroke-width="20" stroke-linecap="round" stroke-dasharray="0 38" />
    <path d="M256 92 a124 124 0 0 1 124 124 c0 92 -124 204 -124 204 s-124 -112 -124 -204 a124 124 0 0 1 124 -124 z"
      fill="#ffffff" />
    <circle cx="256" cy="216" r="48" fill="${teal}" />`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${teal}" />
  <g transform="translate(256 256) scale(${String(scale)}) translate(-256 -256)">${content}</g>
</svg>`;
}

const icons = [
  { file: "icon-192.png", size: 192, scale: 1 },
  { file: "icon-512.png", size: 512, scale: 1 },
  { file: "icon-maskable-512.png", size: 512, scale: 0.7 },
  // iOS rounds the corners itself and shows no transparency, so this is the full square too.
  { file: "apple-touch-icon.png", size: 180, scale: 1 },
];

const out = new URL("../public/icons/", import.meta.url);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
try {
  for (const { file, size, scale } of icons) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const drawing = svg(scale).replace('width="512" height="512"', `width="${String(size)}" height="${String(size)}"`);
    await page.setContent(`<body style="margin:0">${drawing}</body>`);
    writeFileSync(new URL(file, out), await page.screenshot({ type: "png" }));
    await page.close();
  }
} finally {
  await browser.close();
}
