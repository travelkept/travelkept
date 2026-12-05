import { expect, test, type APIRequestContext } from "@playwright/test";

// The web app manifest and icons that let a browser install the app: spec/platform.md,
// "Installing". They are files, not a screen, so they are checked at one size.

interface Icon {
  src: string;
  sizes: string;
  type?: string;
  purpose?: string;
}

/** The width and height a PNG's header gives, or undefined when the bytes are not a PNG. */
function pngSize(bytes: Buffer): { width: number; height: number } | undefined {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature)) return undefined;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function fetchPng(request: APIRequestContext, url: string) {
  const response = await request.get(url);
  expect(response.ok(), `${url} loads`).toBe(true);
  return pngSize(await response.body());
}

test("links a manifest that installs the app as TravelKept, in its own window, from its own folder, with its icons", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href, "a manifest link").toBeTruthy();
  const url = new URL(href ?? "", page.url()).toString();

  const response = await request.get(url);
  expect(response.ok()).toBe(true);
  const manifest = JSON.parse(await response.text()) as Record<string, unknown>;

  expect(manifest).toMatchObject({ name: "TravelKept", short_name: "TravelKept", display: "standalone" });
  // An id keeps the installed app the same app if its start URL ever changes.
  expect(manifest.id).toEqual(expect.stringMatching(/\S/));
  // The start is the app's own folder, resolved as a browser does, against the manifest's URL;
  // the development server serves it at the root.
  expect(new URL(manifest.start_url as string, url).toString()).toBe(new URL("/", page.url()).toString());
  expect(manifest.theme_color).toEqual(expect.any(String));
  expect(manifest.background_color).toEqual(expect.any(String));

  const icons = manifest.icons as Icon[];
  const has = (size: string, maskable: boolean) => icons.some((i) => i.sizes === size && (i.purpose ?? "any").split(" ").includes(maskable ? "maskable" : "any"));
  expect(has("192x192", false), "a 192 icon").toBe(true);
  expect(has("512x512", false), "a 512 icon").toBe(true);
  expect(has("512x512", true), "a 512 maskable icon").toBe(true);

  // Every icon it names loads and is the size it declares.
  for (const icon of icons) {
    expect(icon.type ?? "image/png").toBe("image/png");
    const [width, height] = icon.sizes.split("x").map(Number);
    expect(await fetchPng(request, new URL(icon.src, url).toString()), icon.src).toEqual({ width, height });
  }
});

test("is titled TravelKept, and named TravelKept on an iPhone's home screen", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle("TravelKept");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "TravelKept");
});

test("links an Apple touch icon, 180 by 180, for adding to an iPhone's home screen", async ({ page, request }) => {
  await page.goto("/");
  const link = page.locator('link[rel="apple-touch-icon"]');
  await expect(link).toHaveAttribute("href", /\.png$/);
  const href = await link.getAttribute("href");

  expect(await fetchPng(request, new URL(href ?? "", page.url()).toString())).toEqual({ width: 180, height: 180 });
});
