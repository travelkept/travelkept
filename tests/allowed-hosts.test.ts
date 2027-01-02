import { readdirSync, readFileSync, statSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { IndexHtmlTransformContext, IndexHtmlTransformResult, Plugin } from "vite";
import { describe, expect, it } from "vitest";
import config from "../vite.config";
import { allowedHosts, cspContent, cspPlugin, linkOnlyHosts } from "../scripts/allowed-hosts";

// Where the user's data may go (spec/platform.md, "Where data goes", the user's decision, January
// 2027; spec/features/map.md, "What is sent"; spec/features/sync.md, "Signing in"; the privacy-check
// plan, items 1 and 2). scripts/allowed-hosts.ts is the one list of the hosts the app may contact:
// the Content-Security-Policy of the build is made from it, and a host named in the app's code
// that is on neither it nor the short list of links the user opens fails here. What the built
// index.html carries, and what a whole session sends, is checked in tests/e2e/built-privacy.spec.ts.

const root = fileURLToPath(new URL("../", import.meta.url));
const srcDir = fileURLToPath(new URL("../src/", import.meta.url));

/** The hosts the plan derived from the code: the map, name lookup, points of interest, and Google for sync. */
const planned = ["tiles.openfreemap.org", "photon.komoot.io", "overpass-api.de", "accounts.google.com", "www.googleapis.com", "oauth2.googleapis.com"];

/** Every file of src/ that is not a test, by its path from the repository's root ("src/ui/app.css"). */
function sourceFiles(): string[] {
  return readdirSync(srcDir, { recursive: true, encoding: "utf8" })
    .map((path) => `${srcDir}${path}`)
    .filter((path) => statSync(path).isFile())
    .filter((path) => !/\.test\.tsx?$/.test(path))
    .map((path) => relative(root, path).split("\\").join("/"));
}

/** The hosts of the https addresses written in `text`. */
const httpsHosts = (text: string): string[] => [...text.matchAll(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi)].map((m) => (m[1] ?? "").toLowerCase());

/** The CSP as directive name → its sources. */
function directives(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (!name) continue;
    expect(out.has(name), `${name} appears once`).toBe(false);
    out.set(name.toLowerCase(), sources);
  }
  return out;
}
const csp = () => directives(cspContent());
const sourcesOf = (name: string) => csp().get(name) ?? [];
const httpsSources = (sources: string[]) => sources.filter((s) => s.startsWith("https://"));

describe("the list of allowed hosts", () => {
  it("names exactly the hosts the app sends to: OpenFreeMap, Photon, Overpass and Google for sync", () => {
    expect(allowedHosts.map((h) => h.host).sort()).toEqual([...planned].sort());
  });

  it("names each host once, with the paths the app uses, its purpose, when it is used and what it receives", () => {
    const hosts = allowedHosts.map((h) => h.host);
    expect(new Set(hosts).size).toBe(hosts.length);
    for (const h of allowedHosts) {
      expect(h.host, "a bare host name").toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
      expect(h.paths.length, `${h.host}: its paths`).toBeGreaterThan(0);
      for (const path of h.paths) expect(path, `${h.host}: a path starts with /`).toMatch(/^\//);
      expect(h.purpose.trim(), `${h.host}: its purpose`).not.toBe("");
      expect(h.when.trim(), `${h.host}: when it is used`).not.toBe("");
      expect(h.sends.trim(), `${h.host}: what it receives`).not.toBe("");
    }
  });

  // spec/features/map.md, "What is sent": a search is Photon's /api, what is there and points of
  // interest its /reverse, Overpass its interpreter; spec/features/sync.md: Drive and the account's email.
  it("gives each host the paths the spec names for it", () => {
    const paths = (host: string) => allowedHosts.find((h) => h.host === host)?.paths ?? [];
    expect(paths("photon.komoot.io")).toEqual(expect.arrayContaining(["/api", "/reverse"]));
    expect(paths("overpass-api.de")).toEqual(expect.arrayContaining(["/api/interpreter"]));
    expect(paths("accounts.google.com")).toEqual(expect.arrayContaining(["/gsi/client"]));
    expect(paths("www.googleapis.com")).toEqual(expect.arrayContaining(["/oauth2/v3/userinfo", "/drive/v3/files", "/upload/drive/v3/files"]));
    expect(paths("oauth2.googleapis.com")).toEqual(expect.arrayContaining(["/tokeninfo"]));
    for (const path of paths("accounts.google.com")) expect(path, "Google's sign-in is only its /gsi/ files").toMatch(/^\/gsi\//);
  });

  it("keeps the links the user opens apart from the hosts the app fetches", () => {
    const fetched = new Set(allowedHosts.map((h) => h.host));
    for (const link of linkOnlyHosts) {
      expect(fetched.has(link.host), `${link.host} is a link, not fetched`).toBe(false);
      expect(link.files.length, `${link.host}: the files it is allowed in`).toBeGreaterThan(0);
    }
  });
});

describe("the hosts named in the app's code", () => {
  // A new fetch to a new host fails here until the host is added to the list, and so to the CSP.
  it("are each allowed, or a link the user opens from the file the list names", () => {
    const allowed = new Set(allowedHosts.map((h) => h.host));
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(0);
    const strays: string[] = [];
    for (const file of files) {
      for (const host of httpsHosts(readFileSync(`${root}${file}`, "utf8"))) {
        if (allowed.has(host)) continue;
        if (linkOnlyHosts.some((l) => l.host === host && l.files.includes(file))) continue;
        strays.push(`${file}: https://${host}`);
      }
    }
    expect([...new Set(strays)]).toEqual([]);
  });

  it("still name each link where the list says it is, so the list holds no stale entry", () => {
    const stale: string[] = [];
    for (const link of linkOnlyHosts) {
      for (const file of link.files) {
        const text = (() => {
          try {
            return readFileSync(`${root}${file}`, "utf8");
          } catch {
            return "";
          }
        })();
        if (!httpsHosts(text).includes(link.host)) stale.push(`${file}: https://${link.host}`);
      }
    }
    expect(stale).toEqual([]);
  });

  // The plan's links: Open in maps (Google Maps, Amap), the APK download (github.com), Google's
  // storage page (one.google.com) and the map's attribution.
  it("include the links the plan found, each on the link-only list", () => {
    const links = linkOnlyHosts.map((l) => l.host);
    for (const host of ["www.google.com", "uri.amap.com", "github.com", "one.google.com", "www.openstreetmap.org"]) expect(links, host).toContain(host);
  });
});

describe("the Content-Security-Policy", () => {
  it("falls back to the app's own address", () => {
    expect(sourcesOf("default-src")).toEqual(["'self'"]);
  });

  // spec/platform.md, "Where data goes": the build's CSP lists exactly the allowed hosts.
  it("lets the page connect only to its own address and the allowed hosts, Google's sign-in only under /gsi/", () => {
    const expected = ["'self'", ...allowedHosts.map((h) => (h.host === "accounts.google.com" ? "https://accounts.google.com/gsi/" : `https://${h.host}`))];
    expect([...sourcesOf("connect-src")].sort()).toEqual(expected.sort());
  });

  it("names no host outside the allowed list in any directive", () => {
    const allowed = new Set(allowedHosts.map((h) => h.host));
    for (const [name, sources] of csp()) {
      for (const source of httpsSources(sources)) expect(allowed.has(new URL(source).hostname), `${name}: ${source}`).toBe(true);
      expect(sources, `${name}: no wildcard`).not.toContain("*");
      expect(sources, `${name}: no plain https:`).not.toContain("https:");
    }
  });

  // The HEIC decoder is WebAssembly (spec/features/photo-import.md, "Reading metadata"), which
  // needs 'wasm-unsafe-eval'; nothing needs eval or inline scripts.
  it("runs the app's own scripts and WebAssembly, Google's sign-in script, and no eval or inline script", () => {
    const script = sourcesOf("script-src");
    expect(script).toContain("'self'");
    expect(script).toContain("'wasm-unsafe-eval'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(script).not.toContain("'unsafe-inline'");
    for (const source of httpsSources(script)) expect(source, "the only outside script is Google's sign-in").toMatch(/^https:\/\/accounts\.google\.com\/gsi\//);
  });

  // The app sets styles only through the DOM, which a policy allows; a style element or attribute
  // in the page is refused, so nothing injected can style the page.
  it("allows the app's own style sheets and Google's sign-in styles, and no inline style", () => {
    const style = sourcesOf("style-src");
    expect(style).toContain("'self'");
    expect(style).not.toContain("'unsafe-inline'");
    for (const source of httpsSources(style)) expect(source, "the only outside style is Google's sign-in").toMatch(/^https:\/\/accounts\.google\.com\/gsi\//);
  });

  // MapLibre runs its worker from a blob; the photo worker is one of the app's own files.
  it("lets workers start from the app's own files and from blobs", () => {
    expect(sourcesOf("worker-src")).toEqual(expect.arrayContaining(["'self'", "blob:"]));
  });

  // Photos are shown from blobs, and small images from data addresses.
  it("shows images from the app's own files, data and blobs", () => {
    expect(sourcesOf("img-src")).toEqual(expect.arrayContaining(["'self'", "data:", "blob:"]));
  });

  it("allows no plugins, no other base address and no form posting anywhere", () => {
    expect(sourcesOf("object-src")).toEqual(["'none'"]);
    expect(sourcesOf("base-uri")).toEqual(["'self'"]);
    expect(sourcesOf("form-action")).toEqual(["'none'"]);
  });

  it("frames only Google's sign-in", () => {
    for (const source of sourcesOf("frame-src")) expect(source).toMatch(/^https:\/\/accounts\.google\.com\/gsi\//);
  });

  // A CSP in a meta tag ignores frame-ancestors and report-uri, so the build leaves them out.
  it("leaves out what a meta tag cannot carry", () => {
    expect(csp().has("frame-ancestors")).toBe(false);
    expect(csp().has("report-uri")).toBe(false);
    expect(csp().has("report-to")).toBe(false);
    expect(csp().has("sandbox")).toBe(false);
  });
});

// ---- The Vite plugin that puts the CSP into the build's index.html.

const page = "<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"UTF-8\" />\n    <title>TravelKept</title>\n  </head>\n  <body>\n    <div id=\"root\"></div>\n  </body>\n</html>\n";

const unescapeHtml = (s: string) => s.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** What the plugin's transformIndexHtml makes of `html`, as the HTML Vite writes. */
async function transformed(plugin: Plugin, html: string): Promise<string> {
  const hook = plugin.transformIndexHtml;
  if (hook === undefined) throw new Error("the plugin has no transformIndexHtml");
  const handler = typeof hook === "function" ? hook : hook.handler;
  const context = { path: "/index.html", filename: `${root}index.html` } as IndexHtmlTransformContext;
  const result = (await handler.call(undefined as never, html, context)) as IndexHtmlTransformResult | undefined;
  if (result === undefined) return html;
  if (typeof result === "string") return result;
  const tags = Array.isArray(result) ? result : result.tags;
  const base = Array.isArray(result) ? html : result.html;
  let out = base;
  for (const tag of tags) {
    const attrs = Object.entries(tag.attrs ?? {})
      .map(([k, v]) => (v === true ? k : `${k}="${String(v).replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"`))
      .join(" ");
    const element = `<${tag.tag} ${attrs}>`;
    const to = tag.injectTo ?? "head-prepend";
    if (to === "head-prepend") out = out.replace(/<head[^>]*>/i, (m) => `${m}${element}`);
    else if (to === "head") out = out.replace(/<\/head>/i, `${element}</head>`);
    else if (to === "body-prepend") out = out.replace(/<body[^>]*>/i, (m) => `${m}${element}`);
    else out = out.replace(/<\/body>/i, `${element}</body>`);
  }
  return out;
}

/** The CSP meta tags in `html`, each with its content and whether it lies in the head. */
function cspMetas(html: string): { content: string; inHead: boolean }[] {
  const head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? "";
  const metas = (text: string) =>
    [...text.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).filter((tag) => /http-equiv\s*=\s*["']?Content-Security-Policy["']?/i.test(tag));
  const contentOf = (tag: string) => unescapeHtml(/content\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? /content\s*=\s*'([^']*)'/i.exec(tag)?.[1] ?? "");
  const inHead = metas(head);
  return metas(html).map((tag) => ({ content: contentOf(tag), inHead: inHead.includes(tag) }));
}

describe("the plugin that adds the CSP to the build", () => {
  it("puts one CSP meta tag in the page's head, holding exactly the CSP", async () => {
    const metas = cspMetas(await transformed(cspPlugin(), page));
    expect(metas).toHaveLength(1);
    expect(metas[0]?.inHead).toBe(true);
    expect(metas[0]?.content).toBe(cspContent());
  });

  it("keeps the rest of the page", async () => {
    const out = await transformed(cspPlugin(), page);
    expect(out).toContain("<title>TravelKept</title>");
    expect(out).toContain('<div id="root"></div>');
  });

  // The development server gets none: its e2e mode uses fakes, and Vite's reloading needs inline
  // scripts and a WebSocket (the plan, item 2).
  it("applies to the build only, not to the development server", () => {
    const plugin = cspPlugin();
    const apply = plugin.apply;
    if (typeof apply === "function") {
      const env = (command: "build" | "serve") => ({ command, mode: command === "build" ? "production" : "development", isPreview: false, isSsrBuild: false });
      expect(apply({}, env("build"))).toBe(true);
      expect(apply({}, env("serve"))).toBe(false);
      expect(apply({}, { ...env("serve"), mode: "e2e" })).toBe(false);
    } else {
      expect(apply).toBe("build");
    }
  });

  it("is in the app's Vite configuration", () => {
    const plugins: Plugin[] = [];
    const collect = (option: unknown) => {
      if (Array.isArray(option)) for (const o of option) collect(o);
      else if (typeof option === "object" && option !== null && "name" in option) plugins.push(option as Plugin);
    };
    collect(config.plugins);
    expect(plugins.map((p) => p.name)).toContain(cspPlugin().name);
  });
});
