import { readdirSync, readFileSync, statSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// The production build, served from a folder as a hosted copy is: spec/platform.md, "Hosting and
// keys" (any path works, no secret is built in, the demo trip is not in the build) and
// "Installing". The project's baseURL is the app's folder, so pages are opened with "./", never "/".

interface Icon {
  src: string;
  sizes: string;
  type?: string;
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

const newTripHeading = (page: Page) => page.getByRole("heading", { name: "New trip" });

/** The folder the app is served from, which the project's baseURL names. */
function appFolder(): string {
  const base = test.info().project.use.baseURL;
  if (!base) throw new Error("the built project has no baseURL");
  return base;
}

test("opens in its folder with the new-trip form", async ({ page }) => {
  await page.goto("./");
  expect(page.url()).toBe(appFolder());

  await expect(newTripHeading(page)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("built-new-trip.png"), animations: "disabled" });
});

test("creates a trip that is still there after a reload", async ({ page }) => {
  await page.goto("./");
  await expect(newTripHeading(page)).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Taipei day");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();

  await page.reload();

  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
});

test("links a manifest for TravelKept whose start, scope and icons are all inside its folder", async ({ page, request }) => {
  await page.goto("./");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href, "a manifest link").toBeTruthy();
  const manifestURL = new URL(href ?? "", page.url()).toString();

  const response = await request.get(manifestURL);
  expect(response.ok(), `${manifestURL} loads`).toBe(true);
  const manifest = JSON.parse(await response.text()) as Record<string, unknown>;

  expect(manifest).toMatchObject({ name: "TravelKept", short_name: "TravelKept" });
  // An id keeps the installed app the same app if its start URL ever changes.
  expect(manifest.id).toEqual(expect.stringMatching(/\S/));

  // spec/platform.md, "Installing": the start URL is the app's own folder, not "/".
  expect(new URL(manifest.start_url as string, manifestURL).toString()).toBe(appFolder());
  if (manifest.scope !== undefined) expect(new URL(manifest.scope as string, manifestURL).toString()).toBe(appFolder());

  const icons = manifest.icons as Icon[];
  expect(icons.length).toBeGreaterThan(0);
  for (const icon of icons) {
    expect(icon.type ?? "image/png").toBe("image/png");
    const [width, height] = icon.sizes.split("x").map(Number);
    expect(await fetchPng(request, new URL(icon.src, manifestURL).toString()), icon.src).toEqual({ width, height });
  }
});

test("links an Apple touch icon that loads, 180 by 180", async ({ page, request }) => {
  await page.goto("./");
  const href = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect(href, "an apple-touch-icon link").toBeTruthy();

  expect(await fetchPng(request, new URL(href ?? "", page.url()).toString())).toEqual({ width: 180, height: 180 });
});

// "The demo trip is not in the build. It is for development only."
test("shows the new-trip form at ?demo, not the demo trip", async ({ page }) => {
  await page.goto("./?demo");

  await expect(newTripHeading(page)).toBeVisible();
  await expect(page.getByText("Japan & Hawaii")).toHaveCount(0);
});

test.describe("the files of the build", () => {
  const dist = new URL("../../dist/", import.meta.url);

  /** Every file in dist, by its path inside dist, with its bytes as text. */
  function distFiles(): { path: string; text: string }[] {
    return (readdirSync(dist, { recursive: true, encoding: "utf8" }))
      .filter((path) => statSync(new URL(path, dist)).isFile())
      // latin1 keeps every byte, so binary files are searched too.
      .map((path) => ({ path, text: readFileSync(new URL(path, dist)).toString("latin1") }));
  }

  test("hold no Google API key", () => {
    const files = distFiles();
    expect(files.length).toBeGreaterThan(0);
    const withKey = files.filter((f) => /AIza[0-9A-Za-z_-]{35}/.test(f.text)).map((f) => f.path);
    expect(withKey).toEqual([]);
  });

  test("hold nothing of the demo trip", () => {
    // Text only tests/demo-trip.ts has: the trip's name and two of its log descriptions.
    const demoText = ["Japan & Hawaii", "Deer everywhere. Bought shika senbei.", "Landed the evening before we left Tokyo."];
    const found = distFiles().flatMap((f) => demoText.filter((t) => f.text.includes(t)).map((t) => `${f.path}: ${t}`));
    expect(found).toEqual([]);
  });

  // "Any path works": no link names the origin's root.
  test("link from index.html by relative paths only", () => {
    const html = readFileSync(new URL("index.html", dist), "utf8");
    const rooted = [...html.matchAll(/\b(?:href|src)\s*=\s*["']([^"']*)["']/g)]
      .map((m) => m[1] ?? "")
      .filter((value) => value.startsWith("/"));
    expect(rooted).toEqual([]);
  });

  test("name the start, scope and icons in the manifest by relative paths only", () => {
    const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", dist), "utf8")) as {
      start_url?: string;
      scope?: string;
      icons?: Icon[];
    };
    const paths = [manifest.start_url, manifest.scope, ...(manifest.icons ?? []).map((i) => i.src)];
    expect(manifest.start_url).toBeDefined();
    expect(paths.filter((p) => p?.startsWith("/"))).toEqual([]);
  });
});
