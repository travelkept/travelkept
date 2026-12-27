import { readdirSync, readFileSync, statSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { signInClientId } from "../../scripts/sign-in-client";
import { expectCardMeta, expectedLogs, fixturePaths, importFiles, logCard } from "./import-helpers";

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

// "The Google sign-in client is built in": a copy that names a client offers sign-in, one that
// names none does not. The build here ran with this test's environment.
test("offers sign-in exactly when the build names a client", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("Name", { exact: true }).fill("Taipei day");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name: "Taipei day" })).toBeVisible();
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();

  await expect(page.getByRole("button", { name: "Account" })).toHaveCount(signInClientId(process.env) === "" ? 0 : 1);
});

// "The demo trip is not in the build. It is for development only."
test("shows the new-trip form at ?demo, not the demo trip", async ({ page }) => {
  await page.goto("./?demo");

  await expect(newTripHeading(page)).toBeVisible();
  await expect(page.getByText("Japan & Hawaii")).toHaveCount(0);
});

test.describe("working offline once opened", () => {
  // spec/platform.md, "Working offline". The fixtures' zone, so their times read as the spec says.
  test.use({ timezoneId: "Asia/Taipei" });

  /**
   * Opens the app online and waits until a service worker controls the page, reloading once if
   * the first open only installed it. Gives the registration's scope and script URL.
   */
  async function openUntilControlled(page: Page): Promise<{ scope: string; script: string }> {
    await page.goto("./");
    await expect(newTripHeading(page)).toBeVisible();
    await expect
      .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? "none"), {
        message: "a service worker is registered and active",
        timeout: 20_000,
      })
      .toBe("activated");
    if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) {
      await page.reload();
      await expect(newTripHeading(page)).toBeVisible();
    }
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), { message: "the page is controlled" }).toBe(true);
    return page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return { scope: registration?.scope ?? "", script: registration?.active?.scriptURL ?? "" };
    });
  }

  /** Fetches `url` from inside the page, so through the service worker; gives the status and size. */
  const fetchInPage = (page: Page, url: string) =>
    page.evaluate(async (u) => {
      try {
        const response = await fetch(u);
        return { ok: response.ok, size: (await response.arrayBuffer()).byteLength };
      } catch (e) {
        return { ok: false, size: 0, error: String(e) };
      }
    }, url);

  // The hand-test page for sharing (public/tools/drive-share-test.html) is served with the build,
  // and the app's service worker gives it, not the app, once the app has been opened.
  test("serves the Drive share test page, not the app, once the service worker controls the folder", async ({ page }) => {
    await openUntilControlled(page);
    await page.goto("./tools/drive-share-test.html");
    await expect(page.getByRole("heading", { name: "Drive share test" })).toBeVisible();
    await expect(newTripHeading(page)).toHaveCount(0);
  });

  // "Scope under any folder": the worker covers the app's folder, and only it.
  test("registers a service worker scoped to its folder, its script inside that folder", async ({ page }) => {
    const { scope, script } = await openUntilControlled(page);

    expect(scope).toBe(appFolder());
    expect(script.startsWith(appFolder()), `${script} is inside ${appFolder()}`).toBe(true);
  });

  test("opens with no network once opened, served by its service worker", async ({ page, context }) => {
    await openUntilControlled(page);

    await context.setOffline(true);
    const response = await page.reload();

    await expect(newTripHeading(page)).toBeVisible();
    expect(response?.fromServiceWorker(), "the page came from the service worker").toBe(true);
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  });

  // "What is kept": every file of the build, the manifest and icons too.
  test("loads its manifest and every icon with no network", async ({ page, context }) => {
    await openUntilControlled(page);
    await context.setOffline(true);
    await page.reload();
    await expect(newTripHeading(page)).toBeVisible();

    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
    const manifestURL = new URL(manifestHref ?? "", page.url()).toString();
    const manifestText = await page.evaluate(async (u) => (await fetch(u)).text(), manifestURL);
    const icons = (JSON.parse(manifestText) as { icons: Icon[] }).icons.map((i) => new URL(i.src, manifestURL).toString());
    const touchHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
    icons.push(new URL(touchHref ?? "", page.url()).toString());

    expect(icons.length).toBeGreaterThan(1);
    for (const url of icons) {
      const result = await fetchInPage(page, url);
      expect(result, url).toMatchObject({ ok: true });
      expect(result.size, url).toBeGreaterThan(0);
    }
  });

  test("creates a trip and imports photos with no network, and keeps them after a reload", async ({ page, context }) => {
    await openUntilControlled(page);
    await context.setOffline(true);
    await page.reload();
    await expect(newTripHeading(page)).toBeVisible();

    await page.getByLabel("Name", { exact: true }).fill("Offline day");
    await page.getByRole("button", { name: "Create trip" }).click();
    await expect(page.getByRole("heading", { name: "Offline day" })).toBeVisible();
    await importFiles(page, fixturePaths());
    await page.getByRole("dialog", { name: /photos? imported$/ }).getByRole("button", { name: "Close" }).click();
    const logs = expectedLogs();
    for (const log of logs) await expectCardMeta(logCard(page, log), log);

    await page.reload();

    await expect(page.getByRole("heading", { name: "Offline day" })).toBeVisible();
    for (const log of logs) await expectCardMeta(logCard(page, log), log);
  });

  // spec/features/trips.md, "Several trips": "a reload stays in that trip", with no network too.
  test("reopens the trip its address names on a reload with no network", async ({ page, context }) => {
    await openUntilControlled(page);
    await page.getByLabel("Name", { exact: true }).fill("Offline day");
    await page.getByRole("button", { name: "Create trip" }).click();
    await expect(page.getByRole("heading", { name: "Offline day" })).toBeVisible();
    await expect(page).toHaveURL(/[?&]trip=[^&]+/);
    const address = page.url();

    await context.setOffline(true);
    await page.reload();

    expect(page.url()).toBe(address);
    await expect(page.getByRole("heading", { name: "Offline day" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Trips" })).toHaveCount(0);
  });

  // "No notice on the first install."
  test("shows no new-version notice on the first install", async ({ page }) => {
    await openUntilControlled(page);

    await expect(newTripHeading(page)).toBeVisible();
    await expect(page.getByText("A new version is ready")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reload", exact: true })).toHaveCount(0);
  });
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

  /** The files the service worker plugin generates: the worker, Workbox, and its register script. */
  const generated = () => distFiles().filter((f) => /^(?:sw\.js|workbox-[\w-]+\.js|registerSW\.js)$/.test(f.path));

  // spec/platform.md, "Working offline", "What is kept": every file of the build is precached.
  test("list every file of the build in the service worker", () => {
    const sw = distFiles().find((f) => f.path === "sw.js");
    expect(sw, "dist holds sw.js").toBeDefined();
    const missing = distFiles()
      .map((f) => f.path.replaceAll("\\", "/"))
      .filter((path) => path !== "sw.js" && !/^workbox-[\w-]+\.js$/.test(path))
      .filter((path) => !(sw?.text ?? "").includes(path));
    expect(missing).toEqual([]);
  });

  // "Any path works": the worker, its precache list and its registration name no root-absolute path.
  test("name build files by relative paths only in the service worker files", () => {
    const files = generated();
    expect(files.map((f) => f.path)).toContain("sw.js");
    const rooted = files.flatMap((f) =>
      [
        // A quoted path to a file of the build from the origin's root: "/index.html", "/assets/x.js".
        ...f.text.matchAll(/["'`](\/[\w.-]+(?:\/[\w.-]+)*\.(?:html|js|css|png|webmanifest|json|svg|ico|wasm))["'`]/g),
        // A scope or registration at the origin's root.
        ...f.text.matchAll(/scope\s*:\s*["'`](\/)["'`]/g),
        ...f.text.matchAll(/register\(\s*["'`](\/[^"'`]*)["'`]/g),
      ].map((m) => `${f.path}: ${m[1] ?? ""}`),
    );
    expect(rooted).toEqual([]);
  });

  // "When a new version arrives": the new worker waits until the app's Reload sends this message
  // (src/platform/update.ts), so the worker must act on it or Reload would never start it.
  test("hold a service worker that takes over when told to skip waiting", () => {
    const sw = distFiles().find((f) => f.path === "sw.js");
    expect(sw, "dist holds sw.js").toBeDefined();
    expect(sw?.text).toContain("SKIP_WAITING");
  });

  // The stand-in update source is for development only, like the demo trip.
  test("hold nothing of the development update switch", () => {
    const withSwitch = distFiles().filter((f) => f.text.includes("update-ready")).map((f) => f.path);
    expect(withSwitch).toEqual([]);
  });

  // "The built files are checked for a client secret as for keys."
  test("hold no Google OAuth client secret", () => {
    const files = distFiles();
    expect(files.length).toBeGreaterThan(0);
    const withSecret = files.filter((f) => /GOCSPX-[0-9A-Za-z_-]{20,}/.test(f.text)).map((f) => f.path);
    expect(withSecret).toEqual([]);
  });

  // The fake sign-in and the switch that turns sign-in off are for development only, like the
  // demo trip.
  test("hold nothing of the development sign-in switch or the fake sign-in", () => {
    const devOnly = ["no-sign-in", "fakeSignIn", "setPrepare"];
    const found = distFiles().flatMap((f) => devOnly.filter((t) => f.text.includes(t)).map((t) => `${f.path}: ${t}`));
    expect(found).toEqual([]);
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
