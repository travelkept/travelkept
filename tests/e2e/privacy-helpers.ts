// The privacy walk's recorder and stand-ins (tests/e2e/built-privacy.spec.ts; the privacy-check
// plan, item 3, "PM decisions after the plan" and its revisions). Every request the browser makes
// goes through one route for "**/*": it is recorded (method, host, path, query and body), then the
// app's own address is passed on to the preview server and every other host is answered here, so
// nothing leaves the machine for a third party:
// - OpenFreeMap from tests/fixtures/map (openfreemap-helpers.ts);
// - Photon and Overpass with canned answers, the first of Photon's /reverse answered 503 (busy), so
//   that lookup goes on to Overpass (spec/features/map.md, "A busy service");
// - Google with a stand-in for its sign-in script at /gsi/client, which grants the fake Drive's
//   token at once, the account's email at /oauth2/v3/userinfo, and Drive by tests/drive-mock.ts;
// - any other host is refused, and still recorded, so the spec fails on it.
// A request the browser made that the route never saw (the context's "request" event) is reported
// too, since it could have bypassed the recorder.
import { readFileSync } from "node:fs";
import type { BrowserContext, Request, Route } from "@playwright/test";
import { driveMock, type DriveMock } from "../drive-mock";
import { answerOpenFreeMap } from "./openfreemap-helpers";

const cors = { "access-control-allow-origin": "*" };
const fixture = (path: string) => readFileSync(new URL(`../fixtures/${path}`, import.meta.url));

/** One request as the recorder saw it. */
export interface Sent {
  method: string;
  url: string;
  /** "tiles.openfreemap.org", or "localhost:5175" for the app's own address. */
  host: string;
  /** Whether it went to the app's own address. */
  own: boolean;
  path: string;
  query: URLSearchParams;
  body: Buffer;
  /** How the recorder answered it: passed to the app's server, answered by a stand-in, or refused. */
  answer: "app" | "stand-in" | "refused";
}

/** The account the stand-in Google signs in. */
export const account = "ana@example.com";

/** The typed text of the walk's search, distinct from every other string of the walk. */
export const searchText = "Bopiliao";

/** What Photon's /api finds for it: one place in Taipei's Wanhua, near the trip's places. */
const searchAnswer = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { osm_type: "W", osm_id: 900000123, osm_key: "tourism", osm_value: "attraction", type: "house", name: "Bopiliao Historic Block", street: "Guangzhou Street", district: "Wanhua District", city: "Taipei", country: "Taiwan", countrycode: "TW" },
      geometry: { type: "Point", coordinates: [121.5017, 25.0369] },
    },
  ],
};

/**
 * A stand-in for Google Identity Services' script, with the part of `google.accounts.oauth2` the
 * app uses (GoogleAccountsLike in src/providers): a token client that grants `token` for every
 * scope asked, a moment after it is asked, as Google's window does once the user agrees. What the
 * app asked is kept on `window.gisAsked`.
 */
const gisStandIn = (token: string) => `(() => {
  const asked = [];
  window.gisAsked = asked;
  window.google = { accounts: { oauth2: {
    initTokenClient(config) {
      asked.push({ call: "initTokenClient", client_id: config.client_id, scope: config.scope });
      return {
        requestAccessToken(options) {
          asked.push({ call: "requestAccessToken", options: options || {} });
          setTimeout(() => config.callback({ access_token: ${JSON.stringify(token)}, expires_in: 3599, scope: config.scope, token_type: "Bearer" }), 50);
        },
      };
    },
    hasGrantedAllScopes(answer, ...scopes) {
      const granted = String(answer.scope || "").split(" ");
      return scopes.every((s) => granted.includes(s));
    },
    revoke(_token, done) { if (done) done({ successful: true }); },
  } } };
})();`;

export interface Recorder {
  /** Every request the route saw, in order. */
  sent: Sent[];
  /** The fake Drive answering www.googleapis.com/drive and /upload. */
  drive: DriveMock;
  /** Requests the browser made that the route never saw. */
  unrouted(): string[];
}

/** Whether `url` never leaves the page: data and blob addresses are made on the device. */
const onDevice = (url: string) => url.startsWith("data:") || url.startsWith("blob:");

/**
 * Records and answers every request of `context`, as the file's head says. `app` is the app's
 * own origin ("http://localhost:5175").
 */
export async function recordEverything(context: BrowserContext, app: string): Promise<Recorder> {
  const drive = driveMock({ pageSize: 100 });
  const sent: Sent[] = [];
  const routed = new Set<Request>();
  const requested: Request[] = [];
  let photonReverses = 0;
  const openFreeMap = answerOpenFreeMap({ refused: [], openFreeMap: [] });

  context.on("request", (request) => {
    if (!onDevice(request.url())) requested.push(request);
  });

  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: typeof body === "string" ? body : JSON.stringify(body) });

  const standIn = async (route: Route, url: URL): Promise<"stand-in" | "refused"> => {
    const request = route.request();
    const host = url.host;
    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: { ...cors, "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE", "access-control-allow-headers": (await request.headerValue("access-control-request-headers")) ?? "authorization, content-type", "access-control-max-age": "600" },
      });
      return "stand-in";
    }
    if (host === "tiles.openfreemap.org") {
      await openFreeMap(route);
      return "stand-in";
    }
    if (host === "photon.komoot.io" && url.pathname.startsWith("/api")) {
      await json(route, searchAnswer);
      return "stand-in";
    }
    if (host === "photon.komoot.io" && url.pathname.startsWith("/reverse")) {
      photonReverses += 1;
      // The first lookup finds Photon busy, so it is asked of Overpass ("A busy service").
      if (photonReverses === 1) await route.fulfill({ status: 503, headers: cors, body: "Service Unavailable" });
      else await json(route, fixture("points-of-interest/photon-empty.json").toString("utf8"));
      return "stand-in";
    }
    if (host === "overpass-api.de") {
      await json(route, fixture("points-of-interest/overpass-empty.json").toString("utf8"));
      return "stand-in";
    }
    if (host === "accounts.google.com" && url.pathname === "/gsi/client") {
      await route.fulfill({ status: 200, headers: cors, contentType: "text/javascript", body: gisStandIn(drive.token) });
      return "stand-in";
    }
    if (host === "www.googleapis.com" && url.pathname === "/oauth2/v3/userinfo") {
      const authorized = (await request.headerValue("authorization")) === `Bearer ${drive.token}`;
      await json(route, authorized ? { sub: "100000000000000000001", email: account, email_verified: true } : { error: "invalid_token" }, authorized ? 200 : 401);
      return "stand-in";
    }
    if (host === "www.googleapis.com" && /^\/(upload\/)?drive\/v3\//.test(url.pathname)) {
      const body = request.postDataBuffer();
      const init: RequestInit = { method: request.method(), headers: await request.allHeaders() };
      if (body) init.body = new Uint8Array(body);
      const answer = await drive.fetch(url.href, init);
      const headers: Record<string, string> = { ...cors };
      answer.headers.forEach((value, key) => {
        headers[key] = value;
      });
      await route.fulfill({ status: answer.status, headers, body: Buffer.from(await answer.arrayBuffer()) });
      return "stand-in";
    }
    await route.abort("blockedbyclient");
    return "refused";
  };

  await context.route("**/*", async (route) => {
    const request = route.request();
    const href = request.url();
    if (onDevice(href)) return route.continue();
    routed.add(request);
    const url = new URL(href);
    const own = url.origin === app;
    const record: Sent = { method: request.method(), url: href, host: url.host, own, path: url.pathname, query: url.searchParams, body: request.postDataBuffer() ?? Buffer.alloc(0), answer: "app" };
    sent.push(record);
    if (own) return route.continue();
    record.answer = await standIn(route, url);
  });

  return {
    sent,
    drive,
    unrouted: () => requested.filter((r) => !routed.has(r)).map((r) => `${r.method()} ${r.url()}`),
  };
}

/**
 * Before the page loads: records every Content-Security-Policy violation the page reports
 * (`securitypolicyviolation`), every unhandled rejection, and every alert the app shows, on
 * `window.privacyWatch`.
 */
export const watchPage = `(() => {
  const watch = { violations: [], rejections: [], alerts: [] };
  window.privacyWatch = watch;
  document.addEventListener("securitypolicyviolation", (e) => {
    watch.violations.push(e.violatedDirective + " " + e.blockedURI + " " + (e.sourceFile || "") + ":" + String(e.lineNumber || 0));
  });
  window.addEventListener("unhandledrejection", (e) => {
    watch.rejections.push(String(e.reason && e.reason.stack ? e.reason.stack : e.reason));
  });
  const look = () => {
    for (const el of document.querySelectorAll('[role="alert"]')) {
      const text = (el.textContent || "").trim();
      if (text !== "" && !watch.alerts.includes(text)) watch.alerts.push(text);
    }
  };
  const start = () => new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
  if (document.documentElement) start(); else document.addEventListener("DOMContentLoaded", start);
})();`;

export interface Watched {
  violations: string[];
  rejections: string[];
  alerts: string[];
}
