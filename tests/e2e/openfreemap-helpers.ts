// OpenFreeMap answered from tests/fixtures/map for the built app's real base map, with every other
// request off the app's own origin refused, so nothing reaches the network (built-map.spec.ts says
// more). Shared by the built-* specs that draw the real map.
import { existsSync, readFileSync } from "node:fs";
import { test, type BrowserContext, type Route } from "@playwright/test";

const fixtures = new URL("../fixtures/map/", import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, fixtures));
/**
 * The vector tile at z/x/y from tests/fixtures/map/tiles (made by `npm run map-fixtures`: labelled
 * things in Kyoto and Beijing, and roads, water and parks in Beijing and Shanghai), or an empty tile, valid and with no layers, anywhere else.
 */
function tile(pathname: string): Buffer {
  const at = /\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(pathname);
  if (!at) return Buffer.alloc(0);
  const file = new URL(`tiles/${at[1] ?? ""}/${at[2] ?? ""}/${at[3] ?? ""}.pbf`, fixtures);
  return existsSync(file) ? readFileSync(file) : Buffer.alloc(0);
}
// A 1×1 transparent PNG for the sprite sheet.
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const cors = { "access-control-allow-origin": "*" };


/** What a stubbed network saw: requests refused off the app's origin, and those to OpenFreeMap. */
export interface Seen {
  refused: string[];
  openFreeMap: string[];
}

export const serverError = (route: Route) => route.fulfill({ status: 500, headers: cors, body: "Internal Server Error" });

/**
 * Answers OpenFreeMap's addresses from the fixtures; `style` may answer the style differently, and
 * paths matching `failing` get a server error.
 */
export function answerOpenFreeMap(seen: Seen, style?: (route: Route) => Promise<void>, failing?: RegExp) {
  return async (route: Route) => {
    seen.openFreeMap.push(route.request().url());
    const { pathname } = new URL(route.request().url());
    const send = (body: Buffer | string, contentType: string) => route.fulfill({ status: 200, headers: cors, contentType, body });
    if (failing?.test(pathname)) return serverError(route);
    if (pathname.startsWith("/styles/")) return style ? style(route) : send(fixture("style.json"), "application/json");
    if (pathname === "/planet" || pathname === "/planet/") return send(fixture("tilejson.json"), "application/json");
    if (pathname.startsWith("/fonts/")) return send(Buffer.alloc(0), "application/x-protobuf");
    if (pathname.startsWith("/sprites/")) return pathname.endsWith(".png") ? send(pixel, "image/png") : send("{}", "application/json");
    if (pathname.endsWith(".pbf")) return send(tile(pathname), "application/x-protobuf");
    return route.fulfill({ status: 404, headers: cors, body: "" });
  };
}

/** Refuses every request that leaves the app's origin, then answers OpenFreeMap's from fixtures. */
export async function stubNetwork(context: BrowserContext, style?: (route: Route) => Promise<void>, failing?: RegExp): Promise<Seen> {
  const app = new URL(test.info().project.use.baseURL ?? "").origin;
  const seen: Seen = { refused: [], openFreeMap: [] };
  // Registered first, so the OpenFreeMap route below, registered later, takes precedence.
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("data:") || url.startsWith("blob:") || new URL(url).origin === app) return route.fallback();
    seen.refused.push(url);
    return route.abort();
  });
  await context.route("https://tiles.openfreemap.org/**", answerOpenFreeMap(seen, style, failing));
  return seen;
}
