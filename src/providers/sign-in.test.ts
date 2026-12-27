import { describe, expect, it } from "vitest";
import { appSignIn, fakeSignIn, googleSignIn, SIGN_IN_SCOPES, type GoogleAccountsLike, type SignIn, type TokenResponseLike } from "./index";

// Google sign-in on the web: spec/features/sync.md, "Signing in" ("What the app asks for",
// "Renewing in a browser", "Fresh sign-ins"), and spec/drive-spike.md, "Sign-in on the web" (the
// token model: a token in a popup's answer, expires_in in seconds, the email read from the
// user-info endpoint with the same token). Google's script and the user-info endpoint are stood
// in for, so nothing here reaches the network. The same contract is then run against the fake the
// end-to-end tests use, so the two answer alike.

// Put together, so a secret scanner reading the source does not take it for a real client.
const clientId = `123456789012-abcdef0123456789.${["apps", "googleusercontent", "com"].join(".")}`;
const appdata = "https://www.googleapis.com/auth/drive.appdata";
const driveFile = "https://www.googleapis.com/auth/drive.file";
const userinfo = "https://www.googleapis.com/oauth2/v3/userinfo";
const now = Date.UTC(2026, 11, 25, 9, 0, 0);
const email = "ana@example.com";

type TokenConfig = Parameters<GoogleAccountsLike["oauth2"]["initTokenClient"]>[0];
type Asked = { prompt?: string; login_hint?: string } | undefined;

/** What Google's window does at the next request. */
type Behaviour =
  | { kind: "token"; token?: string; expiresIn?: number | string; scope?: string }
  | { kind: "error"; error: string; description?: string }
  | { kind: "window"; type: string; message?: string }
  /** Google's answer exactly as given, for the shapes a token response can take. */
  | { kind: "answer"; answer: TokenResponseLike };

/** A stand-in for `google.accounts`: records what it was asked and answers as scripted. */
function standInGoogle() {
  const configs: TokenConfig[] = [];
  const asked: Asked[] = [];
  const queue: Behaviour[] = [];
  const google: GoogleAccountsLike = {
    oauth2: {
      initTokenClient(config) {
        configs.push(config);
        return {
          requestAccessToken(options) {
            asked.push(options);
            const behaviour = queue.shift();
            if (!behaviour) throw new Error("the test scripted no answer for this request");
            // Google answers later, never inside the page's own call.
            setTimeout(() => {
              if (behaviour.kind === "answer") {
                config.callback(behaviour.answer);
              } else if (behaviour.kind === "token") {
                config.callback({ access_token: behaviour.token ?? "ya29.test-token", expires_in: behaviour.expiresIn ?? 3599, scope: behaviour.scope ?? SIGN_IN_SCOPES.join(" ") });
              } else if (behaviour.kind === "error") {
                const answer: TokenResponseLike = { access_token: "", expires_in: 0, scope: "", error: behaviour.error };
                if (behaviour.description !== undefined) answer.error_description = behaviour.description;
                config.callback(answer);
              } else {
                config.error_callback?.(behaviour.message === undefined ? { type: behaviour.type } : { type: behaviour.type, message: behaviour.message });
              }
            }, 0);
          },
        };
      },
      hasGrantedAllScopes(answer, first, ...rest) {
        const granted = new Set(answer.scope.split(" "));
        return [first, ...rest].every((s) => granted.has(s));
      },
    },
  };
  return { google, configs, asked, queue };
}

/** A stand-in for fetch that plays the user-info endpoint and records each request. */
function standInFetch(answer: () => Response = () => Response.json({ email })) {
  const requests: Request[] = [];
  const fetchStandIn: typeof fetch = (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    try {
      return Promise.resolve(answer());
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
  };
  return { fetch: fetchStandIn, requests };
}

function gis(answer?: () => Response) {
  const google = standInGoogle();
  const http = standInFetch(answer);
  let loads = 0;
  const signIn = googleSignIn(clientId, {
    load: () => {
      loads += 1;
      return Promise.resolve(google.google);
    },
    fetch: http.fetch,
    now: () => now,
  });
  return { ...google, ...http, signIn, loads: () => loads };
}

/** Prepares, then asks, as a tap does once Google's window is ready. */
async function ask(signIn: SignIn, hint?: string) {
  await signIn.prepare();
  return signIn.request(hint);
}

/** "pending" when `promise` has not settled shortly after. */
async function state(promise: Promise<unknown>): Promise<"pending" | "resolved" | "rejected"> {
  const timeout = new Promise<"pending">((resolve) => setTimeout(() => { resolve("pending"); }, 30));
  return Promise.race([promise.then(() => "resolved" as const, () => "rejected" as const), timeout]);
}

describe("signing in with Google's own window", () => {
  it("asks for the app's own Drive space, the files it makes, and the email, with the copy's client", async () => {
    expect([...SIGN_IN_SCOPES]).toEqual([appdata, driveFile, "email"]);
    const g = gis();
    g.queue.push({ kind: "token" });
    await ask(g.signIn);
    expect(g.configs.length).toBeGreaterThan(0);
    for (const config of g.configs) {
      expect(config.client_id).toBe(clientId);
      expect(config.scope).toBe(SIGN_IN_SCOPES.join(" "));
    }
  });

  it("opens the account chooser for a fresh sign-in", async () => {
    const g = gis();
    g.queue.push({ kind: "token" });
    await ask(g.signIn);
    expect(g.asked).toHaveLength(1);
    expect(g.asked[0]?.prompt).toBe("select_account");
    expect(g.asked[0]?.login_hint).toBeUndefined();
  });

  it("renews for the remembered account with no choice to make", async () => {
    const g = gis();
    g.queue.push({ kind: "token" });
    await ask(g.signIn, email);
    expect(g.asked).toEqual([{ prompt: "", login_hint: email }]);
  });

  it("gives the token, when it runs out, and the email read with that token", async () => {
    const g = gis();
    g.queue.push({ kind: "token", token: "ya29.granted", expiresIn: 3599 });
    expect(await ask(g.signIn)).toEqual({ kind: "granted", token: "ya29.granted", expiresAt: now + 3_599_000, email });
    expect(g.requests).toHaveLength(1);
    expect(g.requests[0]?.url).toBe(userinfo);
    expect(g.requests[0]?.method).toBe("GET");
    expect(g.requests[0]?.headers.get("Authorization")).toBe("Bearer ya29.granted");
  });

  it("reads a lifetime Google gives as text", async () => {
    const g = gis();
    g.queue.push({ kind: "token", expiresIn: "3600" });
    expect(await ask(g.signIn)).toMatchObject({ kind: "granted", expiresAt: now + 3_600_000 });
  });

  // The PR 4 plan, rev 2 B and rev 3 (b): a token whose lifetime cannot be read was never taken as
  // live, so nothing synced after sign-in. Google says a token lasts an hour (spec/features/sync.md,
  // "Signing in"), so a lifetime that is missing, empty, not a number or 0 is taken as that. The
  // answers are shaped as Google Identity Services gives them: access_token, token_type "Bearer",
  // scope, with or without expires_in. TokenResponseLike's expires_in is optional for this.
  describe("the token's lifetime, as Google gives it", () => {
    const answer = (expires?: number | string): TokenResponseLike => {
      const base = { access_token: "ya29.granted", token_type: "Bearer", scope: SIGN_IN_SCOPES.join(" ") };
      return (expires === undefined ? base : { ...base, expires_in: expires }) as TokenResponseLike;
    };

    it.each([
      ["as text", "3599", now + 3_599_000],
      ["as a number", 3599, now + 3_599_000],
    ])("reads a lifetime given %s", async (_how, expires, expiresAt) => {
      const g = gis();
      g.queue.push({ kind: "answer", answer: answer(expires) });
      expect(await ask(g.signIn)).toMatchObject({ kind: "granted", token: "ya29.granted", expiresAt, email });
    });

    it.each([
      ["missing", undefined],
      ["empty", ""],
      ["not a number", "abc"],
      ["0", 0],
      ["0 as text", "0"],
      ["negative", -5],
    ])("takes a lifetime that is %s as an hour", async (_how, expires) => {
      const g = gis();
      g.queue.push({ kind: "answer", answer: answer(expires) });
      const granted = await ask(g.signIn);
      expect(granted).toMatchObject({ kind: "granted", token: "ya29.granted", email });
      expect((granted as { expiresAt?: number }).expiresAt).toBe(now + 3_600_000);
    });
  });

  it("is refused when Google answers with an error, and looks up no email", async () => {
    const g = gis();
    g.queue.push({ kind: "error", error: "access_denied", description: "The user denied access (test)" });
    const answer = await ask(g.signIn, email);
    expect(answer).toMatchObject({ kind: "refused" });
    expect(answer.kind === "refused" ? answer.reason : "").toMatch(/access_denied/);
    expect(g.requests).toEqual([]);
  });

  // "Without the app's own space the sign-in does not go through."
  it("is refused when the app's own Drive space was not granted", async () => {
    const g = gis();
    g.queue.push({ kind: "token", scope: [driveFile, "email"].join(" ") });
    const answer = await ask(g.signIn);
    expect(answer).toMatchObject({ kind: "refused" });
    expect(answer.kind === "refused" ? answer.reason : "").not.toBe("");
  });

  // "Without the visible files, it does."
  it("goes through when only the files the app makes were not granted", async () => {
    const g = gis();
    g.queue.push({ kind: "token", token: "ya29.no-files", scope: [appdata, "email"].join(" ") });
    expect(await ask(g.signIn)).toMatchObject({ kind: "granted", token: "ya29.no-files", email });
  });

  it("answers closed when the user closes Google's window", async () => {
    const g = gis();
    g.queue.push({ kind: "window", type: "popup_closed" });
    expect(await ask(g.signIn)).toEqual({ kind: "closed" });
  });

  it("fails when Google's window cannot open", async () => {
    const g = gis();
    g.queue.push({ kind: "window", type: "popup_failed_to_open", message: "Failed to open popup window (test)" });
    await expect(ask(g.signIn)).rejects.toThrow();
  });

  it("fails on any other trouble with Google's window", async () => {
    const g = gis();
    g.queue.push({ kind: "window", type: "unknown", message: "Something odd (test)" });
    await expect(ask(g.signIn)).rejects.toThrow();
  });

  it("fails when the email cannot be read, the endpoint answering no", async () => {
    const g = gis(() => new Response("Unauthorized (test)", { status: 401 }));
    g.queue.push({ kind: "token" });
    await expect(ask(g.signIn)).rejects.toThrow();
  });

  it("fails when the email cannot be read, the network failing", async () => {
    const g = gis(() => {
      throw new TypeError("Failed to fetch (test)");
    });
    g.queue.push({ kind: "token" });
    await expect(ask(g.signIn)).rejects.toThrow();
  });

  it("loads nothing from Google until it is prepared", async () => {
    const g = gis();
    expect(g.loads()).toBe(0);
    await g.signIn.prepare();
    expect(g.loads()).toBe(1);
  });

  it("gives up on Google's script when it hangs, and tries again next time", async () => {
    const google = standInGoogle();
    let loads = 0;
    const signIn = googleSignIn(clientId, {
      load: () => {
        loads += 1;
        return loads === 1 ? new Promise<GoogleAccountsLike>(() => undefined) : Promise.resolve(google.google);
      },
      fetch: standInFetch().fetch,
      now: () => now,
      timeoutMs: 20,
    });
    await expect(signIn.prepare()).rejects.toThrow(/did not answer/);
    await expect(signIn.prepare()).resolves.toBeUndefined();
  });

  it("gives up on the email when Google does not answer", async () => {
    const google = standInGoogle();
    const signIn = googleSignIn(clientId, {
      load: () => Promise.resolve(google.google),
      fetch: () => new Promise<Response>(() => undefined),
      now: () => now,
      timeoutMs: 20,
    });
    google.queue.push({ kind: "token" });
    await expect(ask(signIn)).rejects.toThrow(/did not answer/);
  });

  it("loads Google's script once, however often it is prepared and asked", async () => {
    const g = gis();
    g.queue.push({ kind: "token" }, { kind: "token" });
    await g.signIn.prepare();
    await g.signIn.prepare();
    await g.signIn.request(undefined);
    await ask(g.signIn, email);
    expect(g.loads()).toBe(1);
  });

  // Offline, Google's script does not load; a later tap tries again.
  it("fails to prepare when Google's script cannot load, and tries again next time", async () => {
    const google = standInGoogle();
    let loads = 0;
    const signIn = googleSignIn(clientId, {
      load: () => {
        loads += 1;
        return loads === 1 ? Promise.reject(new Error("Couldn't load https://accounts.google.com/gsi/client (test)")) : Promise.resolve(google.google);
      },
      fetch: standInFetch().fetch,
      now: () => now,
    });
    await expect(signIn.prepare()).rejects.toThrow();
    await expect(signIn.prepare()).resolves.toBeUndefined();
    google.queue.push({ kind: "token" });
    expect(await signIn.request(undefined)).toMatchObject({ kind: "granted", email });
  });
});

// ---- The contract both answer to: the real one with stand-ins, and the fake.

type Scripted =
  | { kind: "granted"; email: string; expiresInSeconds: number }
  | { kind: "refused" }
  | { kind: "closed" }
  | { kind: "fail"; message: string };

interface Harness {
  signIn: SignIn;
  script(answer: Scripted): void;
}

function gisHarness(): Harness {
  const google = standInGoogle();
  let shownEmail = email;
  const signIn = googleSignIn(clientId, { load: () => Promise.resolve(google.google), fetch: standInFetch(() => Response.json({ email: shownEmail })).fetch, now: () => now });
  return {
    signIn,
    script(answer) {
      if (answer.kind === "granted") {
        shownEmail = answer.email;
        google.queue.push({ kind: "token", expiresIn: answer.expiresInSeconds });
      } else if (answer.kind === "refused") google.queue.push({ kind: "error", error: "access_denied" });
      else if (answer.kind === "closed") google.queue.push({ kind: "window", type: "popup_closed" });
      else google.queue.push({ kind: "window", type: "popup_failed_to_open", message: answer.message });
    },
  };
}

function fakeHarness(): Harness {
  const fake = fakeSignIn(() => now);
  return {
    signIn: fake,
    script(answer) {
      fake.next(answer.kind === "refused" ? { kind: "refused", reason: "access_denied" } : answer);
    },
  };
}

/**
 * The Android app's sign-in (src/providers/app-sign-in.ts), with the app's bridge and Google's
 * tokeninfo endpoint stood in for: spec/drive-spike.md, "Sign-in in the Android app".
 */
function appHarness(): Harness {
  const answers: Scripted[] = [];
  const infos: { email: string; expiresIn: number }[] = [];
  let tokens = 0;
  const app = {
    authorize(): Promise<{ kind: "granted"; token: string } | { kind: "refused"; reason: string } | { kind: "closed" }> {
      const answer = answers.shift();
      if (!answer) return Promise.reject(new Error("the test scripted no answer for this request"));
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          if (answer.kind === "granted") {
            tokens += 1;
            infos.push({ email: answer.email, expiresIn: answer.expiresInSeconds });
            resolve({ kind: "granted", token: `ya29.app-${String(tokens)}` });
          } else if (answer.kind === "refused") resolve({ kind: "refused", reason: "consent refused (test)" });
          else if (answer.kind === "closed") resolve({ kind: "closed" });
          else reject(new Error(answer.message));
        }, 0);
      });
    },
    signOut() {
      // Nothing to answer.
    },
  };
  const tokenInfo: typeof fetch = () => {
    const shown = infos.shift();
    if (!shown) return Promise.resolve(new Response("no token (test)", { status: 400 }));
    return Promise.resolve(Response.json({ email: shown.email, expires_in: String(shown.expiresIn), scope: SIGN_IN_SCOPES.slice(0, 2).join(" ") }));
  };
  return {
    signIn: appSignIn(app, { fetch: tokenInfo, now: () => now }),
    script(answer) {
      answers.push(answer);
    },
  };
}

describe.each([
  ["Google's window, stood in for", gisHarness],
  ["the fake", fakeHarness],
  ["the Android app, stood in for", appHarness],
])("the sign-in contract: %s", (_name, harness) => {
  it("prepares", async () => {
    await expect(harness().signIn.prepare()).resolves.toBeUndefined();
  });

  it("gives a token, when it runs out, and the email, on a fresh sign-in", async () => {
    const h = harness();
    h.script({ kind: "granted", email: "bob@example.com", expiresInSeconds: 3600 });
    const answer = await ask(h.signIn);
    expect(answer).toEqual({ kind: "granted", token: expect.any(String) as string, expiresAt: now + 3_600_000, email: "bob@example.com" });
    expect(answer.kind === "granted" ? answer.token : "").not.toBe("");
  });

  it("gives a token on a renewal", async () => {
    const h = harness();
    h.script({ kind: "granted", email, expiresInSeconds: 1800 });
    expect(await ask(h.signIn, email)).toMatchObject({ kind: "granted", expiresAt: now + 1_800_000, email });
  });

  it("answers refused with a reason", async () => {
    const h = harness();
    h.script({ kind: "refused" });
    expect(await ask(h.signIn, email)).toEqual({ kind: "refused", reason: expect.any(String) as string });
  });

  it("answers closed", async () => {
    const h = harness();
    h.script({ kind: "closed" });
    expect(await ask(h.signIn)).toEqual({ kind: "closed" });
  });

  it("fails", async () => {
    const h = harness();
    h.script({ kind: "fail", message: "Popup blocked (test)" });
    await expect(ask(h.signIn)).rejects.toThrow();
  });

  it("answers requests in turn", async () => {
    const h = harness();
    h.script({ kind: "closed" });
    h.script({ kind: "granted", email, expiresInSeconds: 3600 });
    expect(await ask(h.signIn)).toEqual({ kind: "closed" });
    expect(await ask(h.signIn)).toMatchObject({ kind: "granted", email });
  });
});

// ---- What only the fake does, for the end-to-end tests to drive it.

describe("the fake sign-in", () => {
  it("records the hint of every request, oldest first", async () => {
    const fake = fakeSignIn(() => now);
    fake.next({ kind: "granted", email });
    fake.next({ kind: "closed" });
    await ask(fake);
    await ask(fake, email);
    expect(fake.requests).toEqual([undefined, email]);
  });

  it("gives an hour's token unless told otherwise", async () => {
    const fake = fakeSignIn(() => now);
    fake.next({ kind: "granted", email });
    expect(await ask(fake)).toMatchObject({ expiresAt: now + 3_600_000 });
  });

  it("fails with the message it was given", async () => {
    const fake = fakeSignIn(() => now);
    fake.next({ kind: "fail", message: "Popup blocked (test)" });
    await expect(ask(fake)).rejects.toThrow("Popup blocked (test)");
  });

  it("waits to answer a request until an answer is queued", async () => {
    const fake = fakeSignIn(() => now);
    await fake.prepare();
    const answer = fake.request(undefined);
    expect(await state(answer)).toBe("pending");
    expect(fake.requests).toEqual([undefined]);
    fake.next({ kind: "closed" });
    expect(await answer).toEqual({ kind: "closed" });
  });

  it("holds prepare until set ready again", async () => {
    const fake = fakeSignIn(() => now);
    fake.setPrepare("hold");
    const ready = fake.prepare();
    expect(await state(ready)).toBe("pending");
    fake.setPrepare("ready");
    await expect(ready).resolves.toBeUndefined();
  });

  it("fails prepare when set to, and prepares again once set ready", async () => {
    const fake = fakeSignIn(() => now);
    fake.setPrepare("fail");
    await expect(fake.prepare()).rejects.toThrow();
    fake.setPrepare("ready");
    await expect(fake.prepare()).resolves.toBeUndefined();
  });
});
