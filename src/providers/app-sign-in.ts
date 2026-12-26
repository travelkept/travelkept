import { giveUpAfter, SERVICE_TIMEOUT_MS } from "./give-up";
import { SIGN_IN_SCOPES, type SignIn } from "./sign-in";

// Google sign-in inside the Android app (spec/platform.md, "The Android app", "Google sign-in for
// Drive"; spec/drive-spike.md, "Sign-in in the Android app"). Android's own authorization gives the
// app a token and nothing about it, so the page asks Google whose it is, how long it lasts and what
// was granted.

const TOKEN_INFO = "https://oauth2.googleapis.com/tokeninfo";

/** What the sign-in needs of the app's bridge; the composition root passes the real one. */
export interface SignInApp {
  authorize(account: string | undefined, forget: string | undefined): Promise<{ kind: "granted"; token: string } | { kind: "refused"; reason: string } | { kind: "closed" }>;
  signOut(token: string | undefined, account: string | undefined): void;
}

export function appSignIn(
  app: SignInApp,
  deps: { fetch: typeof fetch; now: () => number; timeoutMs?: number } = {
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
  },
): SignIn {
  const timeoutMs = deps.timeoutMs ?? SERVICE_TIMEOUT_MS;
  const never = new AbortController().signal;
  // In memory only, as the token is (spec/features/sync.md, "Signing in").
  let lastToken: string | undefined;
  let lastEmail: string | undefined;

  const infoOf = async (token: string): Promise<{ email: string; expiresIn: number; scopes: string[] }> => {
    // The token goes in the body, never in the address, where logs would keep it.
    const response = await giveUpAfter("Google", timeoutMs, never, (signal) => deps.fetch(TOKEN_INFO, { method: "POST", body: new URLSearchParams({ access_token: token }), signal }));
    if (!response.ok) throw new Error(`Couldn't read the account's details: ${String(response.status)} ${await response.text()}`);
    const { email, expires_in, scope } = (await response.json()) as { email?: unknown; expires_in?: unknown; scope?: unknown };
    if (typeof email !== "string" || email === "") throw new Error("Google gave no email for the account");
    const expiresIn = Number(expires_in);
    if (!Number.isFinite(expiresIn)) throw new Error("Google didn't say how long the sign-in lasts");
    return { email, expiresIn, scopes: typeof scope === "string" ? scope.split(" ") : [] };
  };

  return {
    renewsQuietly: true,
    prepare: () => Promise.resolve(),
    async request(hint) {
      const answer = await app.authorize(hint, lastToken);
      if (answer.kind !== "granted") return answer;
      // Kept even if what follows fails, so the next request gets a fresh token.
      lastToken = answer.token;
      const { email, expiresIn, scopes } = await infoOf(answer.token);
      // As on the web: without the app's own space there is nowhere to sync to.
      if (!scopes.includes(SIGN_IN_SCOPES[0])) return { kind: "refused", reason: `${SIGN_IN_SCOPES[0]} was not granted` };
      lastEmail = email;
      return { kind: "granted", token: answer.token, expiresAt: deps.now() + expiresIn * 1000, email };
    },
    signOut(account) {
      // After a reload nothing was seen here, so the caller's remembered account is what is revoked.
      app.signOut(lastToken, account ?? lastEmail);
      lastToken = undefined;
      lastEmail = undefined;
    },
  };
}
