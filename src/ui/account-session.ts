import { useEffect, useRef, useState } from "react";
import { justGranted, skippedFailure, syncStatus, TOKEN_MARGIN_MS, type Account, type AccountStatus, type PhotoProgress, type SyncFailure, type TripId } from "../domain";
import type { SignIn, SignInAnswer } from "../providers";
import {
  answerQuestion, countWaiting, forgetAccount, hasSynced, isKeptHere, isUploaded, keptFrom, noteBinned, pendingQuestion, readAccount, readSyncState, saveAccount, saveSyncState, signingIn, syncedAt, syncTrips, uploadKept,
  type SyncOptions, type SyncRemote, type SyncResult, type SyncState, type TripStore,
} from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { syncSchedule, type SyncSchedule } from "./sync-schedule";
import { currentWords } from "./current-words";
import { brands } from "./words";

/** What syncing needs from the rest of the app. */
export interface SyncEnv {
  store: TripStore;
  /** The account's remote storage, asked with the token of the moment. */
  remote: (getToken: () => string) => SyncRemote;
  rewriteCopy: SyncOptions["rewriteCopy"];
  newTripId: () => TripId;
  isOnline: () => boolean;
  onOnline: (callback: () => void) => () => void;
  lock: NonNullable<SyncOptions["lock"]>;
  /** Shows what a run wrote: `changed` are the trips whose files it changed here. */
  onRan: (changed: ReadonlySet<TripId>) => Promise<void>;
  checkForUpdate: () => void;
}

export interface AccountSession {
  signIn: SignIn;
  email: string | undefined;
  status: AccountStatus;
  /**
   * Asks Google, from a tap: `renew` for the account shown, otherwise whichever the user chooses.
   * `ready` says `prepare` has resolved, so the window can be asked for within the tap itself.
   */
  connect: (renew: boolean, ready: boolean) => Promise<void>;
  signOut: () => void;
  /** Google's window is open from a tap, so another tap waits, even after the panel was closed. */
  asking: boolean;
  /** Runs a whole sync at once, while the token lasts or where it renews with no tap. */
  syncNow: () => void;
  /** Whether the device says it has a network now. */
  isOnline: () => boolean;
  /** The token has run out and only a tap can renew it: syncing now asks Google first. */
  needsTap: boolean;
  checkForUpdate: () => void;
  /** Whether this device has ever synced, so a delete reaches Drive and other devices. */
  synced: boolean;
  /** The question whether to upload the device's trips to this account, while it waits for an answer. */
  question: { email: string; trips: number } | undefined;
  answer: (answer: "upload" | "keep") => void;
  /** Whether the trip is in an account's Drive. */
  uploaded: (id: TripId) => boolean;
  /** Trips that stay on this device: kept by choice, or another account's. */
  kept: number;
  /** Makes those trips this account's, to be uploaded. */
  uploadKept: () => void;
  /** Whether the trip is one of those. */
  keptHere: (id: TripId) => boolean;
  /** The other account whose Drive has the trip, undefined for none. */
  keptFrom: (id: TripId) => string | undefined;
  /** The name of the trip whose photos are moving. */
  syncingTrip: string | undefined;
}

const liveToken = (account: Account | undefined) =>
  account?.token !== undefined && !account.expired && Date.now() < account.token.expiresAt - TOKEN_MARGIN_MS ? account.token.value : undefined;

/**
 * The account signed in and its sync, held above the screens so its token lasts while the user
 * moves between them. None where sign-in is not offered. Sync runs at sign-in, a few seconds after
 * each save, when the device comes back online, every few minutes and on "Try again", only while a
 * token lasts (spec/features/sync.md).
 */
export function useAccount(signIn: SignIn | undefined, onError: (report: ErrorReport) => void, env: SyncEnv): AccountSession | undefined {
  const [account, setAccountState] = useState<Account | undefined>(() => {
    const email = readAccount();
    return email === undefined ? undefined : { email };
  });
  // Read by a run and the triggers, which outlive the render that made them.
  const current = useRef(account);
  const setAccount = (next: Account | undefined) => {
    current.current = next;
    setAccountState(next);
  };
  const latest = useRef(env);
  latest.current = env;
  const [asking, setAsking] = useState(false);
  // Raised on signing out, so an answer still on its way does not sign back in.
  const signedOut = useRef(0);

  const [sync, setSync] = useState<SyncState>(() => readSyncState());
  const update = (change: (state: SyncState) => SyncState) => {
    const before = readSyncState();
    const next = change(before);
    // A run asks for the state as it is now this way, which is nothing to keep or count again.
    if (next === before) return next;
    try {
      saveSyncState(next);
    } catch (e) {
      onError(errorReport(currentWords().errors.rememberSync, e));
    }
    setSync(next);
    return next;
  };

  const [counts, setCounts] = useState<{ waiting: number; kept: TripId[] }>({ waiting: 0, kept: [] });
  const count = async () => {
    const email = current.current?.email;
    if (email === undefined) return;
    const { store } = latest.current;
    const state = readSyncState();
    try {
      const waiting = await countWaiting(store, state, email);
      const kept = (await store.list()).map((t) => t.id).filter((id) => isKeptHere(state, email, id));
      setCounts({ waiting, kept });
    } catch (e) {
      onError(errorReport(currentWords().errors.countSync, e));
    }
  };

  const [running, setRunning] = useState<{ done: number; total: number; photos?: PhotoProgress; trip?: string }>();
  const [failure, setFailure] = useState<SyncFailure>();
  const run = useRef<AbortController>(undefined);
  const again = useRef(false);
  const remote = useRef<SyncRemote>(undefined);
  const schedule = useRef<SyncSchedule>(undefined);

  // In the Android app sync renews the token itself, with no tap, when it needs one and has none
  // (spec/platform.md, "The Android app"). Set once sign-in is offered, below.
  const renew = useRef<() => void>(undefined);
  const renewing = useRef(false);
  const finish = (result: SyncResult) => {
    switch (result.kind) {
      case "stopped":
        return;
      case "failed": {
        if (result.error !== "unauthorized") {
          setFailure({ kind: result.error, detail: result.detail });
        } else if (justGranted(current.current, Date.now())) {
          // A token just granted has not run out, so asking for another would only go round.
          setFailure({ kind: "refused", detail: result.detail });
        } else {
          // Drive refusing the token is the token run out: nothing more is asked with it.
          if (current.current) setAccount({ email: current.current.email });
          setFailure(undefined);
          if (signIn?.renewsQuietly === true) renew.current?.();
        }
        return;
      }
      case "synced": {
        setFailure(skippedFailure(result.skipped));
        if (result.skipped.some((s) => s.reason === "changed")) schedule.current?.soon();
      }
    }
  };

  const start = () => {
    const email = current.current?.email;
    const { isOnline, store } = latest.current;
    if (email === undefined || !isOnline() || pendingQuestion(readSyncState())) return;
    if (liveToken(current.current) === undefined) {
      renew.current?.();
      return;
    }
    if (run.current) {
      again.current = true;
      return;
    }
    const controller = new AbortController();
    run.current = controller;
    again.current = false;
    setRunning({ done: 0, total: 0 });
    const changed = new Set<TripId>();
    remote.current ??= latest.current.remote(() => current.current?.token?.value ?? "");
    const storage = remote.current;
    const work = async () => {
      const total = (await store.tripIds()).length;
      if (run.current === controller) setRunning({ done: 0, total });
      const { result } = await syncTrips(store, storage, readSyncState(), {
        account: email,
        now: Date.now,
        newTripId: latest.current.newTripId,
        // Asked when the copy is made: the language may be changed while a run goes on.
        copySuffix: (n) => currentWords().tripDialogs.copySuffix(n),
        rewriteCopy: latest.current.rewriteCopy,
        lock: (id) => latest.current.lock(id),
        signal: controller.signal,
        onProgress: (done, all, photos) => {
          if (run.current !== controller) return;
          setRunning({ done, total: all, ...(photos && { trip: photos.name, photos: { done: photos.done, total: photos.total, dir: photos.dir } }) });
        },
        justGranted: () => justGranted(current.current, Date.now()),
        keep: update,
        onLocalChange: (id) => { changed.add(id); },
      });
      return result;
    };
    void work()
      .then(
        (result) => (run.current === controller ? result : undefined),
        (e: unknown) => {
          onError(errorReport(currentWords().errors.syncTrips, e));
          return undefined;
        },
      )
      .then(async (result) => {
        await latest.current.onRan(changed);
        // Counted before the run reads as over, so the status never shows what waited before it.
        await count();
        if (run.current !== controller) return;
        run.current = undefined;
        setRunning(undefined);
        if (result) finish(result);
        if (again.current) start();
      })
      .catch((e: unknown) => { onError(errorReport(currentWords().errors.showSynced, e)); });
  };

  const stop = () => {
    run.current?.abort();
    run.current = undefined;
    again.current = false;
    schedule.current?.cancel();
    setRunning(undefined);
    setFailure(undefined);
  };

  const startLater = useRef(start);
  startLater.current = start;
  // Renders again when the device comes back online, which the status reads.
  const [, setTick] = useState(0);
  const countLater = useRef(count);
  countLater.current = count;
  useEffect(() => {
    if (!signIn) return;
    const runs = syncSchedule({
      run: () => { startLater.current(); },
      onOnline: (callback) => latest.current.onOnline(() => {
        setTick((n) => n + 1);
        callback();
      }),
    });
    schedule.current = runs;
    const offChange = latest.current.store.onChange(() => {
      setSync(readSyncState());
      void countLater.current();
      runs.soon();
    });
    return () => {
      offChange();
      runs.stop();
    };
  }, [signIn]);
  // A run counts again when it ends, rather than after each trip.
  useEffect(() => { if (!run.current) void countLater.current(); }, [account?.email, sync]);

  // Renders again when the token runs out, so the status says so with nothing else happening.
  const [expiry, setExpiry] = useState(0);
  useEffect(() => {
    if (account?.token === undefined) return;
    const wait = account.token.expiresAt - TOKEN_MARGIN_MS - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => { setExpiry((n) => n + 1); }, wait);
    return () => { clearTimeout(timer); };
  }, [account, expiry]);

  if (!signIn) return undefined;

  /** The device's trips, those in Recently deleted marked in the state, which the question leaves out. */
  const deviceTrips = async () => {
    const { store } = latest.current;
    const listed = (await store.list()).map((t) => t.id);
    const binned = (await store.recentlyDeleted()).map((t) => t.id);
    update((s) => noteBinned(s, binned));
    return [...listed, ...binned];
  };

  const take = async (answer: SignInAnswer, hint: string | undefined, before: number) => {
    switch (answer.kind) {
      case "closed":
        return;
      case "refused":
        // A refused renewal is told by the status. A refused choice would otherwise say nothing.
        if (hint === undefined) onError(errorReport(currentWords().errors.signIn(brands.google), answer.reason, currentWords().errors.noDriveAccess(brands.google)));
        else setAccount({ email: hint, expired: true });
        return;
      case "granted": {
        // A renewal for another account than the one shown is not taken.
        if (hint !== undefined && answer.email !== hint) {
          setAccount({ email: hint, expired: true });
          return;
        }
        const trips = await deviceTrips();
        if (signedOut.current !== before) return;
        if (current.current?.email !== answer.email) stop();
        // Asked before anything can run (spec/features/sync.md, "Signing in").
        // A renewal is no sign-in: the account was asked about when it signed in.
        if (hint === undefined) update((s) => signingIn(s, answer.email, trips));
        setAccount({ email: answer.email, token: { value: answer.token, expiresAt: answer.expiresAt, grantedAt: Date.now() } });
        setFailure(undefined);
        try {
          saveAccount(answer.email);
        } catch (e) {
          onError(errorReport(currentWords().errors.rememberAccount, e));
        }
        start();
      }
    }
  };

  const connect = async (renew: boolean, ready: boolean) => {
    setAsking(true);
    try {
      await ask(renew, ready);
    } finally {
      setAsking(false);
    }
  };

  const ask = async (renew: boolean, ready: boolean) => {
    const hint = renew ? account?.email : undefined;
    const before = signedOut.current;
    if (!ready) {
      try {
        await signIn.prepare();
      } catch (e) {
        onError(errorReport(currentWords().errors.reachSignIn(brands.google), e));
        throw e;
      }
    }
    try {
      const answer = await signIn.request(hint);
      if (signedOut.current === before) await take(answer, hint, before);
    } catch (e) {
      onError(errorReport(currentWords().errors.signIn(brands.google), e));
    }
  };

  renew.current = () => {
    const email = current.current?.email;
    if (!signIn.renewsQuietly || email === undefined || current.current?.expired === true || renewing.current) return;
    renewing.current = true;
    const before = signedOut.current;
    // Said in the status, never as a notice: no one tapped anything ("Sign-in is quiet").
    signIn.request(email)
      .then(
        async (answer) => { if (signedOut.current === before) await take(answer, email, before); },
        (e: unknown) => { if (signedOut.current === before) setFailure({ kind: "sign-in", detail: e instanceof Error ? e.message : String(e) }); },
      )
      .catch((e: unknown) => { onError(errorReport(currentWords().errors.signIn(brands.google), e)); })
      .finally(() => { renewing.current = false; });
  };

  const signOut = () => {
    signedOut.current += 1;
    try {
      forgetAccount();
    } catch (e) {
      onError(errorReport(currentWords().errors.signOut, e));
      return;
    }
    stop();
    signIn.signOut?.(account?.email);
    setAccount(undefined);
  };

  const answerNow = (choice: "upload" | "keep") => {
    void deviceTrips().then((trips) => {
      update((s) => answerQuestion(s, choice, trips));
      start();
    }, (e: unknown) => { onError(errorReport(currentWords().errors.readTrips, e)); });
  };

  const email = account?.email;
  const at = email === undefined ? undefined : syncedAt(sync, email);
  const status = syncStatus(account, Date.now(), counts.waiting, {
    online: env.isOnline(),
    renewsQuietly: signIn.renewsQuietly === true,
    ...(at !== undefined && { syncedAt: at }),
    ...(running && { running: { done: running.done, total: running.total, ...(running.photos && { photos: running.photos }) } }),
    ...(failure && { failure }),
  });
  const asked = pendingQuestion(sync);
  return {
    signIn, email, status, connect, signOut, asking,
    syncNow: () => {
      // The Android app may hand out the refused token again unless it is dropped first, and
      // renewing is how it is told to forget it.
      if (signIn.renewsQuietly === true && failure?.kind === "refused" && email !== undefined) setAccount({ email });
      start();
    },
    isOnline: env.isOnline,
    needsTap: signIn.renewsQuietly !== true && liveToken(account) === undefined,
    checkForUpdate: env.checkForUpdate,
    synced: hasSynced(sync),
    uploaded: (id) => isUploaded(sync, id),
    question: asked !== undefined && asked.email === email ? asked : undefined,
    answer: answerNow,
    // While the question waits, whose those trips are is not settled.
    kept: email === undefined || asked !== undefined ? 0 : counts.kept.length,
    uploadKept: () => {
      if (email !== undefined) update((s) => uploadKept(s, email, counts.kept));
    },
    keptHere: (id) => isKeptHere(sync, email, id),
    keptFrom: (id) => keptFrom(sync, email, id),
    syncingTrip: running?.photos && running.trip,
  };
}
