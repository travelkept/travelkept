import { describe, expect, it } from "vitest";
import type { AccountStatus } from "../domain";
import { accountWords } from "./account-words";

// What the account panel says for each sync state, and the one thing to do about it:
// spec/features/sync.md, "Sync status", with the plan's settled words (PR 3b): trips are counted,
// "2 trips changed on this device"; "Couldn't sync: Drive is full" with "Manage storage", which
// opens Google's storage page; "Google didn't give access to Drive" with "Sign in again"; "Drive is
// busy" and "Drive didn't answer" with "Try again"; trips skipped as unreadable, "Couldn't sync 1
// trip: <reason>" with "Try again", or the app-update check for one saved by a newer version.
// What a user sees of them is in tests/e2e/both-sync.spec.ts.
//
// An action may carry `href` (a link the panel opens) instead of being a button; the tests read
// only its label and, for "Manage storage", its address.

const two = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
const words = (status: AccountStatus) => accountWords(status).words;
const label = (status: AccountStatus) => accountWords(status).action?.label;

describe("the account panel's words", () => {
  it("offers sign-in when signed out", () => {
    expect(accountWords({ kind: "signed-out" })).toMatchObject({ words: "Keep your trips on every device, in your own Google Drive.", action: { label: "Sign in with Google" } });
  });

  it("says when it last synced, in the device's own time, with nothing to do", () => {
    const at = new Date(2026, 11, 25, 14, 32).getTime();
    expect(words({ kind: "synced", at })).toBe(`Synced at ${two(14, 32)}`);
    expect(label({ kind: "synced", at })).toBeUndefined();
    const early = new Date(2026, 11, 25, 9, 5).getTime();
    expect(words({ kind: "synced", at: early })).toBe(`Synced at ${two(9, 5)}`);
  });

  it("counts the trips synced so far while syncing", () => {
    expect(words({ kind: "syncing", done: 3, total: 12 })).toBe("Syncing 3 of 12");
    expect(label({ kind: "syncing", done: 3, total: 12 })).toBeUndefined();
  });

  it("says Pending offline with the trips changed on this device, and asks nothing", () => {
    expect(words({ kind: "pending", changes: 2 })).toBe("Pending: offline, 2 trips changed on this device");
    expect(words({ kind: "pending", changes: 1 })).toBe("Pending: offline, 1 trip changed on this device");
    expect(label({ kind: "pending", changes: 2 })).toBeUndefined();
  });

  it("offers a quiet Tap to sync with the trips changed on this device", () => {
    const shown = accountWords({ kind: "tap-to-sync", changes: 2 });
    expect(shown.words).toContain("2 trips changed on this device");
    expect(shown.action).toMatchObject({ label: "Tap to sync", quiet: true });
    expect(accountWords({ kind: "tap-to-sync", changes: 1 }).words).toContain("1 trip changed on this device");
  });

  it("says Drive is full, with Manage storage opening Google's storage page", () => {
    const shown = accountWords({ kind: "failed", failure: { kind: "quota", detail: "storageQuotaExceeded" } });
    expect(shown.words).toBe("Couldn't sync: Drive is full");
    expect(shown.action?.label).toBe("Manage storage");
    expect((shown.action as { href?: string } | undefined)?.href).toBe("https://one.google.com/storage");
  });

  it("says Google didn't give access to Drive, with Sign in again", () => {
    const failed: AccountStatus = { kind: "failed", failure: { kind: "forbidden", detail: "insufficientPermissions" } };
    expect(words(failed)).toBe("Couldn't sync: Google didn't give access to Drive");
    expect(label(failed)).toBe("Sign in again");
  });

  it("says Drive is busy, with Try again", () => {
    const failed: AccountStatus = { kind: "failed", failure: { kind: "rate", detail: "userRateLimitExceeded" } };
    expect(words(failed)).toBe("Couldn't sync: Drive is busy");
    expect(label(failed)).toBe("Try again");
  });

  it("says Drive didn't answer, with Try again", () => {
    const failed: AccountStatus = { kind: "failed", failure: { kind: "server", detail: "503" } };
    expect(words(failed)).toBe("Couldn't sync: Drive didn't answer");
    expect(label(failed)).toBe("Try again");
  });

  it("counts the trips it couldn't sync because a copy can't be read, with Try again", () => {
    const one: AccountStatus = { kind: "failed", failure: { kind: "trips", count: 1, reason: "invalid", detail: "trip.json: logs[0].time" } };
    expect(words(one)).toBe("Couldn't sync 1 trip: its file can't be read");
    expect(label(one)).toBe("Try again");
    const several: AccountStatus = { kind: "failed", failure: { kind: "trips", count: 2, reason: "invalid", detail: "" } };
    expect(words(several)).toBe("Couldn't sync 2 trips: their files can't be read");
  });

  // The plan: "for a newer version the app-update check" instead of "Try again".
  it("offers the app-update check for a trip saved by a newer version", () => {
    const newer: AccountStatus = { kind: "failed", failure: { kind: "trips", count: 1, reason: "newer-version", detail: "schemaVersion 2" } };
    expect(words(newer)).toBe("Couldn't sync 1 trip: saved by a newer version of the app");
    expect(label(newer)).not.toBe("Try again");
    expect(label(newer)).toMatch(/update/i);
  });

  it("says a trip's record of removal can't be read, with Try again", () => {
    const removal: AccountStatus = { kind: "failed", failure: { kind: "trips", count: 1, reason: "removal", detail: "" } };
    expect(words(removal)).toBe("Couldn't sync 1 trip: its record of removal can't be read");
    expect(label(removal)).toBe("Try again");
  });

  // In the Android app the token renews with no tap; when that fails it is said (spec/platform.md,
  // "The Android app").
  it("says Google didn't renew the sign-in, with Try again", () => {
    const status: AccountStatus = { kind: "failed", failure: { kind: "sign-in", detail: "Play services failed" } };
    expect(words(status)).toBe("Couldn't sync: Google didn't renew the sign-in");
    expect(label(status)).toBe("Try again");
  });

  it("says Sign-in expired, with Sign in again", () => {
    expect(accountWords({ kind: "sign-in-expired" })).toMatchObject({ words: "Sign-in expired", action: { label: "Sign in again" } });
  });

  it("never says sync is still to come", () => {
    const all: AccountStatus[] = [
      { kind: "synced", at: Date.now() },
      { kind: "syncing", done: 0, total: 1 },
      { kind: "pending", changes: 1 },
      { kind: "tap-to-sync", changes: 1 },
      { kind: "failed", failure: { kind: "server", detail: "" } },
    ];
    for (const status of all) expect(words(status) ?? "").not.toMatch(/don't sync yet/);
  });
});
