import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { accountStatus, TOKEN_MARGIN_MS, type Account } from "./index";

// The signed-in states a browser can be in before sync exists: spec/features/sync.md, "Signing
// in" and "Sync status". The token lasts an hour and is kept in memory only; once it has run out
// the status is "Tap to sync", routine and never a fault; "Sign-in expired" only when Google
// refused. A token counts as run out a minute early, so a request never starts with one about to
// lapse. What a user sees of each is in tests/e2e/both-sign-in.spec.ts.

const now = Date.UTC(2026, 11, 25, 9, 0, 0);
const email = "ana@example.com";
const token = (expiresAt: number) => ({ value: "ya29.test", expiresAt });

describe("the account's status", () => {
  it("is signed out with no account", () => {
    expect(accountStatus(undefined, now)).toEqual({ kind: "signed-out" });
  });

  it("is signed in while the token lasts", () => {
    expect(accountStatus({ email, token: token(now + 3_600_000) }, now)).toEqual({ kind: "signed-in" });
  });

  it("is Tap to sync for a remembered account with no token, as after a reload", () => {
    expect(accountStatus({ email }, now)).toEqual({ kind: "tap-to-sync" });
  });

  it("is Tap to sync once the token has run out", () => {
    expect(accountStatus({ email, token: token(now - 1) }, now)).toEqual({ kind: "tap-to-sync" });
    expect(accountStatus({ email, token: token(now) }, now)).toEqual({ kind: "tap-to-sync" });
  });

  it("counts the token as run out a minute before it does", () => {
    expect(TOKEN_MARGIN_MS).toBe(60_000);
    expect(accountStatus({ email, token: token(now + TOKEN_MARGIN_MS + 1) }, now)).toEqual({ kind: "signed-in" });
    expect(accountStatus({ email, token: token(now + TOKEN_MARGIN_MS) }, now)).toEqual({ kind: "tap-to-sync" });
    expect(accountStatus({ email, token: token(now + TOKEN_MARGIN_MS - 1) }, now)).toEqual({ kind: "tap-to-sync" });
  });

  it("is Sign-in expired once Google refused, with or without a token", () => {
    expect(accountStatus({ email, expired: true }, now)).toEqual({ kind: "sign-in-expired" });
    expect(accountStatus({ email, expired: true, token: token(now + 3_600_000) }, now)).toEqual({ kind: "sign-in-expired" });
    expect(accountStatus({ email, expired: true, token: token(now - 1) }, now)).toEqual({ kind: "sign-in-expired" });
  });
});

describe("the account's status, for any account and time", () => {
  const accounts: fc.Arbitrary<Account> = fc.record(
    {
      email: fc.emailAddress(),
      token: fc.record({ value: fc.string({ minLength: 1 }), expiresAt: fc.integer({ min: 0, max: 4_000_000_000_000 }) }),
      expired: fc.constant(true as const),
    },
    { requiredKeys: ["email"] },
  );
  const times = fc.integer({ min: 0, max: 4_000_000_000_000 });

  it("is never signed out for an account", () => {
    fc.assert(fc.property(accounts, times, (account, at) => accountStatus(account, at).kind !== "signed-out"));
  });

  it("is Sign-in expired exactly when Google refused", () => {
    fc.assert(fc.property(accounts, times, (account, at) => (accountStatus(account, at).kind === "sign-in-expired") === (account.expired === true)));
  });

  it("is signed in exactly when not refused and the token lasts beyond the margin", () => {
    fc.assert(
      fc.property(accounts, times, (account, at) => {
        const live = account.expired !== true && account.token !== undefined && at < account.token.expiresAt - TOKEN_MARGIN_MS;
        return (accountStatus(account, at).kind === "signed-in") === live;
      }),
    );
  });

  it("only moves from signed in to Tap to sync as time passes, never back", () => {
    fc.assert(
      fc.property(accounts, times, fc.nat(100_000_000), (account, at, later) => {
        const before = accountStatus(account, at).kind;
        const after = accountStatus(account, at + later).kind;
        return before === "signed-in" ? after === "signed-in" || after === "tap-to-sync" : after === before;
      }),
    );
  });
});
