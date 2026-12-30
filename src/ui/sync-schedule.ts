/** How long after a save the sync runs, so a burst of saves is one run. */
const AFTER_SAVE_MS = 3000;
/** How often it runs while the app stays open. */
const EVERY_MS = 5 * 60_000;

export interface SyncSchedule {
  /** Runs shortly, once however often this is asked meanwhile. */
  soon: () => void;
  /** Drops a run asked for and not yet started. */
  cancel: () => void;
  stop: () => void;
}

/**
 * When sync runs by itself (spec/features/sync.md, "Sync status"): shortly after a save, when the
 * device comes back online, and every few minutes while the app is open.
 */
export function syncSchedule({ run, onOnline }: { run: () => void; onOnline: (callback: () => void) => () => void }): SyncSchedule {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => { clearTimeout(waiting); };
  const offOnline = onOnline(run);
  const every = setInterval(run, EVERY_MS);
  return {
    soon() {
      cancel();
      waiting = setTimeout(run, AFTER_SAVE_MS);
    },
    cancel,
    stop() {
      cancel();
      clearInterval(every);
      offOnline();
    },
  };
}
