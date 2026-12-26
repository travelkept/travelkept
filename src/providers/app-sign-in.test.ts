import { describe, expect, it } from "vitest";
import { appSignIn, type SignIn } from "./index";

// Google sign-in inside the Android app: spec/platform.md, "The Android app" ("Google sign-in for
// Drive"); spec/drive-spike.md, "Sign-in in the Android app"; spec/features/sync.md, "Signing in"
// ("What the app asks for"). The app asks Android's own Google authorization for a token and hands
// it to the page; the page reads the email, the lifetime and the granted scopes from Google's
// tokeninfo endpoint with that token, and decides as the web does. The app and the endpoint are
// stood in for, so nothing here reaches the network. The contract it shares with the web's
// sign-in is in sign-in.test.ts.

const appdata = "https://www.googleapis.com/auth/drive.appdata";
const driveFile = "https://www.googleapis.com/auth/drive.file";
const userEmail = "https://www.googleapis.com/auth/userinfo.email";
const tokenInfo = "https://oauth2.googleapis.com/tokeninfo";
const now = Date.UTC(2026, 11, 25, 9, 0, 0);
const email = "ana@example.com";

type AppAnswer = { kind: "granted"; token: string } | { kind: "refused"; reason: string } | { kind: "closed" } | { kind: "fail"; message: string };

/** A stand-in for the app's bridge: records what it is asked and answers as queued. */
function standInApp() {
  const asked: { account: string | undefined; forget: string | undefined }[] = [];
  const signedOut: { token: string | undefined; account: string | undefined }[] = [];
  const queue: AppAnswer[] = [];
  const app = {
    authorize(account: string | undefined, forget: string | undefined) {
      asked.push({ account, forget });
      const answer = queue.shift();
      if (!answer) return Promise.reject(new Error("the test queued no answer for this request"));
      return new Promise<{ kind: "granted"; token: string } | { kind: "refused"; reason: string } | { kind: "closed" }>((resolve, reject) => {
        setTimeout(() => {
          if (answer.kind === "fail") reject(new Error(answer.message));
          else resolve(answer);
        }, 0);
      });
    },
    signOut(token?: string, account?: string) {
      signedOut.push({ token, account });
    },
  };
  return { app, asked, signedOut, queue };
}

interface Info {
  email?: string;
  expires_in?: string | number;
  scope?: string;
}

/** A stand-in for fetch that plays Google's tokeninfo endpoint and records each request. */
function standInTokenInfo(answer: (token: string) => Response | Promise<Response> = () => info({})) {
  const requests: { url: string; method: string; contentType: string | null; body: string }[] = [];
  const fetchStandIn: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const body = await request.text();
    requests.push({ url: request.url, method: request.method, contentType: request.headers.get("Content-Type"), body });
    return answer(new URLSearchParams(body).get("access_token") ?? "");
  };
  return { fetch: fetchStandIn, requests };
}

/** tokeninfo's answer as Google gives it: every value text. */
const info = (over: Info) => Response.json({ email, expires_in: "3599", scope: [appdata, driveFile, userEmail, "openid"].join(" "), ...over });

function harness(answer?: (token: string) => Response | Promise<Response>, timeoutMs?: number) {
  const app = standInApp();
  const http = standInTokenInfo(answer);
  const signIn = appSignIn(app.app, timeoutMs === undefined ? { fetch: http.fetch, now: () => now } : { fetch: http.fetch, now: () => now, timeoutMs });
  return { ...app, ...http, signIn };
}

async function ask(signIn: SignIn, hint?: string) {
  await signIn.prepare();
  return signIn.request(hint);
}

describe("signing in through the Android app", () => {
  it("renews quietly, as the app needs no tap to renew", () => {
    expect(harness().signIn.renewsQuietly).toBe(true);
  });

  it("is ready at once, asking the app nothing until asked", async () => {
    const h = harness();
    await expect(h.signIn.prepare()).resolves.toBeUndefined();
    expect(h.asked).toEqual([]);
    expect(h.requests).toEqual([]);
  });

  it("asks the app for a fresh sign-in with no account, and for a renewal with the account", async () => {
    const h = harness();
    h.queue.push({ kind: "granted", token: "ya29.one" }, { kind: "granted", token: "ya29.two" });
    await ask(h.signIn);
    await ask(h.signIn, email);
    expect(h.asked.map((a) => a.account)).toEqual([undefined, email]);
  });

  it("gives the app's token, when it runs out, and the email, read from Google's tokeninfo with that token", async () => {
    const h = harness();
    h.queue.push({ kind: "granted", token: "ya29.app" });
    expect(await ask(h.signIn)).toEqual({ kind: "granted", token: "ya29.app", expiresAt: now + 3_599_000, email });
    expect(h.requests).toHaveLength(1);
    const [request] = h.requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe(tokenInfo);
    expect(request?.contentType).toMatch(/^application\/x-www-form-urlencoded/);
    expect(new URLSearchParams(request?.body).get("access_token")).toBe("ya29.app");
    // The token goes in the body, never in the address, where logs would keep it.
    expect(request?.url).not.toContain("ya29.app");
  });

  it("reads the lifetime whether Google gives it as text or a number", async () => {
    const h = harness(() => info({ expires_in: 1800 }));
    h.queue.push({ kind: "granted", token: "ya29.app" });
    expect(await ask(h.signIn)).toMatchObject({ kind: "granted", expiresAt: now + 1_800_000 });
  });

  // As on the web: a lifetime that cannot be read is the hour Google's tokens last (the user's
  // decision; spec/features/sync.md, "Signing in").
  it.each([undefined, "", "soon", 0, -5])("takes a lifetime given as %j for an hour", async (expires) => {
    const h = harness(() => Response.json({ email, ...(expires !== undefined && { expires_in: expires }), scope: appdata }));
    h.queue.push({ kind: "granted", token: "ya29.app" });
    expect(await ask(h.signIn)).toMatchObject({ kind: "granted", expiresAt: now + 3_600_000 });
  });

  // "Without the app's own space the sign-in does not go through."
  it("is refused when the app's own Drive space is not in the token's scope", async () => {
    const h = harness(() => info({ scope: [driveFile, userEmail].join(" ") }));
    h.queue.push({ kind: "granted", token: "ya29.no-appdata" });
    const answer = await ask(h.signIn);
    expect(answer).toMatchObject({ kind: "refused" });
    expect(answer.kind === "refused" ? answer.reason : "").not.toBe("");
  });

  // "Without the visible files, it does."
  it("goes through when only the files the app makes were not granted", async () => {
    const h = harness(() => info({ scope: [appdata, userEmail].join(" ") }));
    h.queue.push({ kind: "granted", token: "ya29.no-files" });
    expect(await ask(h.signIn)).toMatchObject({ kind: "granted", token: "ya29.no-files", email });
  });

  it("is refused with the app's reason, reading nothing from Google", async () => {
    const h = harness();
    h.queue.push({ kind: "refused", reason: "consent refused (test)" });
    expect(await ask(h.signIn)).toEqual({ kind: "refused", reason: "consent refused (test)" });
    expect(h.requests).toEqual([]);
  });

  it("answers closed when the user backed out of Google's sheet", async () => {
    const h = harness();
    h.queue.push({ kind: "closed" });
    expect(await ask(h.signIn)).toEqual({ kind: "closed" });
    expect(h.requests).toEqual([]);
  });

  it("fails when the app could not sign in", async () => {
    const h = harness();
    h.queue.push({ kind: "fail", message: "Play services error 8 (test)" });
    await expect(ask(h.signIn)).rejects.toThrow("Play services error 8 (test)");
  });

  it("fails when tokeninfo answers no", async () => {
    const h = harness(() => Response.json({ error: "invalid_token", error_description: "Invalid Value (test)" }, { status: 400 }));
    h.queue.push({ kind: "granted", token: "ya29.app" });
    await expect(ask(h.signIn)).rejects.toThrow();
  });

  it("fails when tokeninfo cannot be reached", async () => {
    const h = harness(() => Promise.reject(new TypeError("Failed to fetch (test)")));
    h.queue.push({ kind: "granted", token: "ya29.app" });
    await expect(ask(h.signIn)).rejects.toThrow();
  });

  it("fails when tokeninfo gives no email", async () => {
    const h = harness(() => Response.json({ expires_in: "3599", scope: [appdata, driveFile].join(" ") }));
    h.queue.push({ kind: "granted", token: "ya29.app" });
    await expect(ask(h.signIn)).rejects.toThrow();
  });

  // spec/implementation-guidelines.md, "Errors": a connection that hangs is given up on.
  it("gives up on tokeninfo when Google does not answer", async () => {
    const h = harness(() => new Promise<Response>(() => undefined), 20);
    h.queue.push({ kind: "granted", token: "ya29.app" });
    await expect(ask(h.signIn)).rejects.toThrow(/did not answer/);
  });

  // The app clears the page's last token from Play services' cache before asking, so a stale
  // token is not handed back.
  it("tells the app which token it last had at the next request", async () => {
    const h = harness();
    h.queue.push({ kind: "granted", token: "ya29.first" }, { kind: "granted", token: "ya29.second" }, { kind: "closed" });
    await ask(h.signIn);
    await ask(h.signIn, email);
    await ask(h.signIn, email);
    expect(h.asked).toEqual([
      { account: undefined, forget: undefined },
      { account: email, forget: "ya29.first" },
      { account: email, forget: "ya29.second" },
    ]);
  });

  // Decided: sign-out revokes the app's access natively, so the app is given the token and the account.
  it("signs out in the app with the last token and its account", async () => {
    const h = harness(() => info({ email: "bob@example.com" }));
    h.queue.push({ kind: "granted", token: "ya29.last" });
    await ask(h.signIn);
    h.signIn.signOut?.();
    expect(h.signedOut).toEqual([{ token: "ya29.last", account: "bob@example.com" }]);
  });

  // After a reload the page remembers the account but has no token.
  it("signs out in the app with the remembered account when it has no token", () => {
    const h = harness();
    expect(h.signIn.signOut).toBeTypeOf("function");
    h.signIn.signOut?.("ana@example.com");
    expect(h.signedOut).toEqual([{ token: undefined, account: "ana@example.com" }]);
  });
});
