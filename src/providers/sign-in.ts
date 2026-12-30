import { giveUpAfter, SERVICE_TIMEOUT_MS } from "./give-up";

// Google sign-in with the token model of Google Identity Services (spec/features/sync.md, "Signing
// in"; spec/drive-spike.md, "Sign-in on the web"): a popup answers the page with a token that lasts
// about an hour, with no server in between.

export const SIGN_IN_SCOPES = [
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.file",
  "email",
] as const;

const SCRIPT = "https://accounts.google.com/gsi/client";
const USER_INFO = "https://www.googleapis.com/oauth2/v3/userinfo";

export type SignInAnswer =
  /** `expiresAt` is in milliseconds since the epoch. */
  | { kind: "granted"; token: string; expiresAt: number; email: string }
  /** Google answered no, or did not grant the app's own Drive space. */
  | { kind: "refused"; reason: string }
  /** The user closed Google's window. */
  | { kind: "closed" };

export interface SignIn {
  /** Loads what Google's window needs ahead of a tap, so the tap can open it at once. */
  prepare(): Promise<void>;
  /**
   * Asks for access: with a `hint`, a renewal for that account with no choice to make, and without,
   * Google's account chooser. Call it straight from a tap, after `prepare` resolved, or the browser
   * blocks the window. Rejects when the window cannot open or the email cannot be read.
   */
  request(hint: string | undefined): Promise<SignInAnswer>;
  /** A token can be renewed with no tap, as in the Android app (spec/features/sync.md, "Signing in"). */
  renewsQuietly?: boolean;
  /** Drops what the platform itself keeps of the sign-in, for `account` when the caller knows it. */
  signOut?: (account?: string) => void;
}

/**
 * How many seconds a token lasts, from what Google said. One that cannot be read is taken as the
 * hour Google's tokens last, or the token would never count as live and nothing would sync.
 */
export function tokenSeconds(expiresIn: unknown): number {
  const seconds = Number(expiresIn);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 3600;
}

export interface TokenResponseLike {
  access_token: string;
  /** Google's answer may leave it out. */
  expires_in: number | string | undefined;
  scope: string;
  error?: string;
  error_description?: string;
}

/** The part of Google's `google.accounts` object the sign-in uses. */
export interface GoogleAccountsLike {
  oauth2: {
    initTokenClient(config: {
      client_id: string;
      scope: string;
      callback: (answer: TokenResponseLike) => void;
      error_callback?: (error: { type: string; message?: string }) => void;
    }): { requestAccessToken(options?: { prompt?: string; login_hint?: string }): void };
    hasGrantedAllScopes(answer: TokenResponseLike, first: string, ...rest: string[]): boolean;
  };
}

function loadGoogle(): Promise<GoogleAccountsLike> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    const fail = () => {
      // Removed, so a later try adds it afresh.
      script.remove();
      reject(new Error(`Couldn't load ${SCRIPT}`));
    };
    script.onload = () => {
      const accounts = (window as { google?: { accounts?: GoogleAccountsLike } }).google?.accounts;
      if (accounts) resolve(accounts);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

export function googleSignIn(
  clientId: string,
  deps: { load: () => Promise<GoogleAccountsLike>; fetch: typeof fetch; now: () => number; timeoutMs?: number } = {
    load: loadGoogle,
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
  },
): SignIn {
  // A connection that hangs rather than fails is given up on, so the user is told instead of
  // waiting on a button that never comes back (spec/implementation-guidelines.md, "Errors").
  const timeoutMs = deps.timeoutMs ?? SERVICE_TIMEOUT_MS;
  const never = new AbortController().signal;
  let google: GoogleAccountsLike | undefined;
  let loading: Promise<void> | undefined;

  const emailOf = async (token: string): Promise<string> => {
    const response = await giveUpAfter("Google", timeoutMs, never, (signal) => deps.fetch(USER_INFO, { headers: { Authorization: `Bearer ${token}` }, signal }));
    if (!response.ok) throw new Error(`Couldn't read the account's email: ${String(response.status)} ${await response.text()}`);
    const { email } = (await response.json()) as { email?: unknown };
    if (typeof email !== "string" || email === "") throw new Error("Google gave no email for the account");
    return email;
  };

  return {
    prepare() {
      loading ??= giveUpAfter("Google's sign-in", timeoutMs, never, () => deps.load()).then(
        (loaded) => { google = loaded; },
        (e: unknown) => {
          loading = undefined;
          throw e;
        },
      );
      return loading;
    },
    async request(hint) {
      const oauth2 = google?.oauth2;
      if (!oauth2) throw new Error("Google's sign-in is not ready");
      // Nothing is awaited before the window is asked for, so it opens from the tap itself.
      const answer = await new Promise<TokenResponseLike | "closed">((resolve, reject) => {
        oauth2
          .initTokenClient({
            client_id: clientId,
            scope: SIGN_IN_SCOPES.join(" "),
            callback: resolve,
            error_callback: ({ type, message }) => {
              if (type === "popup_closed") resolve("closed");
              else reject(new Error(`Google's window failed: ${type}${message ? `, ${message}` : ""}`));
            },
          })
          .requestAccessToken(hint === undefined ? { prompt: "select_account" } : { prompt: "", login_hint: hint });
      });
      if (answer === "closed") return { kind: "closed" };
      if (answer.error) return { kind: "refused", reason: [answer.error, answer.error_description].filter(Boolean).join(": ") };
      // Without the app's own space there is nowhere to sync to. The files it makes in visible
      // Drive can wait for sharing.
      if (!oauth2.hasGrantedAllScopes(answer, SIGN_IN_SCOPES[0])) return { kind: "refused", reason: `${SIGN_IN_SCOPES[0]} was not granted` };
      const expiresAt = deps.now() + tokenSeconds(answer.expires_in) * 1000;
      return { kind: "granted", token: answer.access_token, expiresAt, email: await emailOf(answer.access_token) };
    },
  };
}

type FakeAnswer =
  | { kind: "granted"; email: string; expiresInSeconds?: number }
  | { kind: "refused"; reason: string }
  | { kind: "closed" }
  | { kind: "fail"; message: string };

export interface FakeSignIn extends SignIn {
  /** Queues what the next request without an answer is told. */
  next(answer: FakeAnswer): void;
  /** How `prepare` behaves from now on; "hold" leaves it unresolved until set otherwise. */
  setPrepare(state: "ready" | "hold" | "fail"): void;
  /** The hint of every request, oldest first. */
  requests: (string | undefined)[];
  /** How often `prepare` was called, so a test can see nothing is loaded before the panel opens. */
  readonly prepares: number;
}

/** Stands in for Google in end-to-end tests, answering only as told to. */
export function fakeSignIn(now: () => number = () => Date.now()): FakeSignIn {
  let preparing: "ready" | "hold" | "fail" = "ready";
  const held: { resolve: () => void; reject: (e: Error) => void }[] = [];
  const answers: FakeAnswer[] = [];
  const waiting: ((answer: FakeAnswer) => void)[] = [];
  const requests: (string | undefined)[] = [];
  const unreachable = () => new Error("Couldn't load Google's sign-in (fake)");

  let prepares = 0;
  return {
    requests,
    get prepares() {
      return prepares;
    },
    next(answer) {
      const asked = waiting.shift();
      if (asked) asked(answer);
      else answers.push(answer);
    },
    setPrepare(state) {
      preparing = state;
      if (state === "hold") return;
      for (const { resolve, reject } of held.splice(0)) {
        if (state === "ready") resolve();
        else reject(unreachable());
      }
    },
    prepare() {
      prepares += 1;
      if (preparing === "ready") return Promise.resolve();
      if (preparing === "fail") return Promise.reject(unreachable());
      return new Promise<void>((resolve, reject) => { held.push({ resolve, reject }); });
    },
    async request(hint) {
      requests.push(hint);
      const answer = answers.shift() ?? (await new Promise<FakeAnswer>((resolve) => { waiting.push(resolve); }));
      switch (answer.kind) {
        case "granted":
          return { kind: "granted", token: "fake-token", expiresAt: now() + (answer.expiresInSeconds ?? 3600) * 1000, email: answer.email };
        case "fail":
          throw new Error(answer.message);
        case "refused":
        case "closed":
          return answer;
      }
    },
  };
}
