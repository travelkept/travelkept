import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";

// A new version of the built app arriving through its real service worker: spec/platform.md,
// "Working offline", "When a new version arrives", "Update the app" and "Without a service
// worker". A new version is published by changing the bytes of sw.js the browser fetches on its
// next update check: the original worker plus a few lines that answer "new" when asked which
// version it is, so the test can tell which worker controls the page.
test.use({ timezoneId: "Asia/Taipei" });

const readyText = "A new version is ready";
const reloadButton = (page: Page) => page.getByRole("button", { name: "Reload", exact: true });
const newTripHeading = (page: Page) => page.getByRole("heading", { name: "New trip" });

const newVersionLines = `
;self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "WHICH_VERSION") event.ports[0].postMessage("new");
});
`;

/**
 * A copy of the hosted app at its own address, in front of the preview server, that serves sw.js as
 * built until `publish` is called and then with the new version's lines added, as a host would
 * after a new deploy. Playwright's routing sees the first fetch of a worker's script but not the
 * browser's later update checks, so the bytes are changed by a server instead. Its own port is its
 * own origin, so its worker and storage are its own too.
 */
async function publishableHost(): Promise<{ url: string; publish: () => void; close: () => Promise<void> }> {
  const upstream = new URL(test.info().project.use.baseURL ?? "");
  let published = false;
  const server = createServer((request, response) => {
    void (async () => {
      const answer = await fetch(new URL(request.url ?? "/", upstream.origin));
      const path = new URL(request.url ?? "/", upstream.origin).pathname;
      let body = Buffer.from(await answer.arrayBuffer());
      if (published && path.endsWith("/sw.js")) body = Buffer.concat([body, Buffer.from(newVersionLines)]);
      const headers: Record<string, string> = {};
      answer.headers.forEach((value, key) => {
        if (!["content-length", "content-encoding", "transfer-encoding", "connection"].includes(key)) headers[key] = value;
      });
      response.writeHead(answer.status, headers);
      response.end(body);
    })().catch((e: unknown) => {
      response.writeHead(502);
      response.end(String(e));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://localhost:${String(port)}${upstream.pathname}`,
    publish: () => { published = true; },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => { resolve(); }); }),
  };
}

// Each test gets its own copy of the app at its own address, closed after it.
let host: Awaited<ReturnType<typeof publishableHost>>;
test.beforeEach(async () => { host = await publishableHost(); });
test.afterEach(async () => { await host.close(); });

/** Opens the app online and waits until a service worker controls the page. */
async function openUntilControlled(page: Page, url = "./") {
  await page.goto(url);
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
}

/** Which worker controls the page: "new" when the published one does, "old" when the first one does. */
const controllingVersion = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const controller = navigator.serviceWorker.controller;
        if (!controller) {
          resolve("none");
          return;
        }
        const channel = new MessageChannel();
        channel.port1.onmessage = (event) => { resolve(String(event.data)); };
        controller.postMessage({ type: "WHICH_VERSION" }, [channel.port2]);
        // The first worker does not answer this question.
        setTimeout(() => { resolve("old"); }, 1_000);
      }),
  );

/** The registration's workers: whether one waits, and the state of the active one. */
const workers = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return { waiting: registration?.waiting != null, active: registration?.active?.state ?? "none" };
  });

/** Asks the browser to look for a new version now. */
const checkNow = (page: Page) =>
  page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())?.update();
  });

/** Publishes a new version and waits until it is installed and waiting behind the one in control. */
async function newVersionWaiting(page: Page, worker: { publish: () => void }) {
  worker.publish();
  await checkNow(page);
  await expect.poll(async () => (await workers(page)).waiting, { message: "the new worker waits", timeout: 20_000 }).toBe(true);
}

test("says a new version is ready once the new worker is waiting", async ({ page }) => {
  await openUntilControlled(page, host.url);
  await expect(page.getByText(readyText)).toHaveCount(0);

  await newVersionWaiting(page, host);

  await expect(page.getByText(readyText)).toBeVisible();
  await expect(reloadButton(page)).toBeEnabled();
  expect(await controllingVersion(page)).toBe("old");
  await page.screenshot({ path: test.info().outputPath("built-update-notice.png"), animations: "disabled" });
});

// "A plain browser reload does not start it."
test("keeps the old version and the notice after a plain browser reload", async ({ page }) => {
  await openUntilControlled(page, host.url);
  await newVersionWaiting(page, host);
  await expect(page.getByText(readyText)).toBeVisible();

  await page.reload();

  await expect(newTripHeading(page)).toBeVisible();
  await expect(page.getByText(readyText)).toBeVisible();
  expect(await workers(page)).toEqual({ waiting: true, active: "activated" });
  expect(await controllingVersion(page)).toBe("old");
});

// "It starts only when the user presses Reload."
test("starts the new version when Reload is pressed, and the notice goes", async ({ page }) => {
  await openUntilControlled(page, host.url);
  await newVersionWaiting(page, host);
  await page.evaluate(() => Object.assign(window, { beforeReload: true }));

  const navigated = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await reloadButton(page).click();
  await navigated;

  await expect(newTripHeading(page)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { beforeReload?: boolean }).beforeReload), "the page reloaded").toBeUndefined();
  await expect.poll(() => controllingVersion(page), { message: "the new worker controls the page" }).toBe("new");
  expect(await workers(page)).toEqual({ waiting: false, active: "activated" });
  await expect(page.getByText(readyText)).toHaveCount(0);
});

// "A service worker that fails to register is an error, shown as one."
for (const [name, answer] of [
  ["is missing", { status: 404, contentType: "text/plain", body: "Not found" }],
  ["is not valid JavaScript", { status: 200, contentType: "text/javascript", body: "this is not ( JavaScript" }],
] as const) {
  test(`opens online and shows an error when its service worker ${name}`, async ({ page, context }) => {
    await context.route("**/sw.js", (route) => route.fulfill(answer));

    await page.goto("./");

    await expect(newTripHeading(page)).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Couldn't keep the app for offline use");
    await expect(page.getByText(readyText)).toHaveCount(0);
  });
}

// "Update the app": a trip saved by a newer version is refused, and the notice and its Reload are
// how the user updates.
test("refuses a trip from a newer version and offers the waiting new version with Reload", async ({ page }) => {
  await openUntilControlled(page, host.url);
  const trip = { schemaVersion: 2, trip: { id: "kyoto", name: "Kyoto weekend", homeZone: "Asia/Tokyo" }, places: [], logs: [], photos: [] };
  await page.evaluate(async (text) => {
    const top = await navigator.storage.getDirectory();
    const folder = await top.getDirectoryHandle("kyoto", { create: true });
    const stream = await (await folder.getFileHandle("trip.json", { create: true })).createWritable();
    await stream.write(new Blob([text]));
    await stream.close();
  }, JSON.stringify(trip));
  host.publish();

  await page.reload();

  await expect(page.getByRole("alert")).toContainText(`Trip "kyoto" was saved by a newer version of the app. To open it, update the app`);
  await expect(page.getByText(readyText)).toBeVisible({ timeout: 20_000 });
  await expect(reloadButton(page)).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath("built-update-newer-trip.png"), animations: "disabled" });

  const navigated = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await reloadButton(page).click();
  await navigated;
  await expect.poll(() => controllingVersion(page), { message: "the new worker controls the page" }).toBe("new");
});

// "Check for updates", in the Settings sheet, runs the same check through the real worker (the
// user's decision, January 2027): nothing published says the version is the latest; a new deploy
// brings the usual notice.
async function checkFromMenu(page: Page) {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Settings…", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Check for updates", exact: true }).click();
}

test("checking for updates with nothing new says the version is the latest", async ({ page }) => {
  await openUntilControlled(page, host.url);

  await checkFromMenu(page);

  await expect(page.getByRole("status").filter({ hasText: /^You're on the latest version \(\d+\.\d+\.\d+( · [0-9a-f]{7})?\)/ })).toBeVisible();
  await expect(page.getByText(readyText)).toHaveCount(0);
});

test("checking for updates after a new deploy brings the notice with Reload", async ({ page }) => {
  await openUntilControlled(page, host.url);
  host.publish();

  await checkFromMenu(page);

  await expect(page.getByText(readyText)).toBeVisible({ timeout: 20_000 });
  await expect(reloadButton(page)).toBeEnabled();
  await expect(page.getByText(/^You're on the latest version/)).toHaveCount(0);
});
