import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { accountStatus, TOKEN_MARGIN_MS, type Account } from "./index";

// The signed-in states a browser can be in: spec/features/sync.md, "Signing in" and "Sync status".
// The token lasts an hour and is kept in memory only. Once it has run out the status is "Tap to
// sync" only while changes wait on this device; with nothing to sync it reads as signed in.
// "Sign-in expired" only when Google refused. A token counts as run out a minute early, so a
// request never starts with one about to lapse.

const now = Date.UTC(2026, 11, 25, 9, 0, 0);
const email = "ana@example.com";
const token = (expiresAt: number) => ({ value: "ya29.test", expiresAt });

describe("the account's status", () => {
  it("is signed out with no account", () => {
    expect(accountStatus(undefined, now, 0)).toEqual({ kind: "signed-out" });
    expect(accountStatus(undefined, now, 3)).toEqual({ kind: "signed-out" });
  });

  it("is signed in while the token lasts, whatever waits to sync", () => {
    expect(accountStatus({ email, token: token(now + 3_600_000) }, now, 0)).toEqual({ kind: "signed-in" });
    expect(accountStatus({ email, token: token(now + 3_600_000) }, now, 2)).toEqual({ kind: "signed-in" });
  });

  it("reads as signed in when the token has run out and nothing waits to sync", () => {
    expect(accountStatus({ email }, now, 0)).toEqual({ kind: "signed-in" });
    expect(accountStatus({ email, token: token(now - 1) }, now, 0)).toEqual({ kind: "signed-in" });
  });

  it("is Tap to sync, with the count, when the token has run out and changes wait", () => {
    expect(accountStatus({ email }, now, 2)).toEqual({ kind: "tap-to-sync", changes: 2 });
    expect(accountStatus({ email, token: token(now) }, now, 1)).toEqual({ kind: "tap-to-sync", changes: 1 });
  });

  it("counts the token as run out a minute before it does", () => {
    expect(TOKEN_MARGIN_MS).toBe(60_000);
    expect(accountStatus({ email, token: token(now + TOKEN_MARGIN_MS + 1) }, now, 1)).toEqual({ kind: "signed-in" });
    expect(accountStatus({ email, token: token(now + TOKEN_MARGIN_MS) }, now, 1)).toEqual({ kind: "tap-to-sync", changes: 1 });
  });

  it("is Sign-in expired once Google refused, with or without a token or changes", () => {
    expect(accountStatus({ email, expired: true }, now, 0)).toEqual({ kind: "sign-in-expired" });
    expect(accountStatus({ email, expired: true, token: token(now + 3_600_000) }, now, 2)).toEqual({ kind: "sign-in-expired" });
  });
});

describe("the account's status, for any account, time and changes", () => {
  const accounts: fc.Arbitrary<Account> = fc.record(
    {
      email: fc.emailAddress(),
      token: fc.record({ value: fc.string({ minLength: 1 }), expiresAt: fc.integer({ min: 0, max: 4_000_000_000_000 }) }),
      expired: fc.constant(true as const),
    },
    { requiredKeys: ["email"] },
  );
  const times = fc.integer({ min: 0, max: 4_000_000_000_000 });
  const changes = fc.nat(1000);

  it("is never signed out for an account", () => {
    fc.assert(fc.property(accounts, times, changes, (account, at, n) => accountStatus(account, at, n).kind !== "signed-out"));
  });

  it("is Sign-in expired exactly when Google refused", () => {
    fc.assert(fc.property(accounts, times, changes, (account, at, n) => (accountStatus(account, at, n).kind === "sign-in-expired") === (account.expired === true)));
  });

  it("asks for a tap exactly when the token has run out and something waits to sync", () => {
    fc.assert(
      fc.property(accounts, times, changes, (account, at, n) => {
        const ranOut = account.token === undefined || at >= account.token.expiresAt - TOKEN_MARGIN_MS;
        return (accountStatus(account, at, n).kind === "tap-to-sync") === (account.expired !== true && ranOut && n > 0);
      }),
    );
  });

  it("never asks for a tap with nothing to sync", () => {
    fc.assert(fc.property(accounts, times, (account, at) => accountStatus(account, at, 0).kind !== "tap-to-sync"));
  });
});
