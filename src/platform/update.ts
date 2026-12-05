// New versions of the app, kept by its service worker (spec/platform.md, "Working offline").

/** Tells the app when a new version is waiting, and starts it when the user asks. */
export interface UpdateSource {
  /** Calls `listener` once a new version is ready, at once if one already is; returns how to stop. */
  onUpdateReady: (listener: () => void) => () => void;
  /**
   * Calls `listener` with each failure to set up the service worker. One that happened before
   * anything listened is handed to the first listener, so it is shown once and never lost.
   */
  onError: (listener: (error: unknown) => void) => () => void;
  /** Starts the new version: the waiting worker takes over and the page reloads. */
  applyUpdate: () => void;
  /** Asks the browser to look for a new version now. */
  checkForUpdate: () => void;
}

/** The parts of the browser the worker source uses, so tests can stand in for them. */
export interface WorkerEnv {
  /** The browser's service workers, or undefined in a browser without them. */
  container: Pick<ServiceWorkerContainer, "register" | "addEventListener" | "controller"> | undefined;
  reload: () => void;
  every: (ms: number, run: () => void) => void;
}

/** The worker's file, beside the page, so its scope is the app's folder wherever it is hosted. */
const workerScript = "./sw.js";
const hour = 60 * 60 * 1000;

/** Keeps who listens and what they were told, shared by the real source and the stand-in. */
function listeners() {
  let ready = false;
  const onReady = new Set<() => void>();
  const onError = new Set<(error: unknown) => void>();
  const unheard: unknown[] = [];
  return {
    ready: () => {
      if (ready) return;
      ready = true;
      for (const listener of onReady) listener();
    },
    error: (error: unknown) => {
      if (onError.size === 0) unheard.push(error);
      for (const listener of onError) listener(error);
    },
    onUpdateReady: (listener: () => void) => {
      onReady.add(listener);
      if (ready) listener();
      return () => { onReady.delete(listener); };
    },
    onError: (listener: (error: unknown) => void) => {
      onError.add(listener);
      for (const error of unheard.splice(0)) listener(error);
      return () => { onError.delete(listener); };
    },
  };
}

/**
 * Registers the app's service worker and watches for new versions: at start and every hour. A
 * new version is ready when a new worker is installed and waiting behind the one in control, or
 * when another window started it and this page's controller changed. The first install has no
 * worker in control, so it reports nothing. A browser without service workers gets a source that
 * does nothing: the app works online only, as before.
 */
export function workerUpdates(env: WorkerEnv): UpdateSource {
  const told = listeners();
  const { container } = env;
  if (!container) return quiet(told, env.reload);

  let registration: ServiceWorkerRegistration | undefined;
  let applying = false;
  const hadController = container.controller !== null;

  container.addEventListener("controllerchange", () => {
    // This window asked for the new version, so it reloads into it. Otherwise another window
    // started it: this one says so and waits, never reloading by itself.
    if (applying) env.reload();
    else if (hadController) told.ready();
  });

  const checkForUpdate = () => {
    // NOTE: a check fails when there is no network, which is normal offline, so the failure is
    // dropped; the next check tries again. A check asked for before the worker is registered
    // does nothing, since registering checks right after it is done.
    registration?.update().catch(() => undefined);
  };

  const watchInstall = (worker: ServiceWorker | null) => {
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && container.controller) told.ready();
    });
  };

  container.register(workerScript).then(
    (r) => {
      registration = r;
      if (r.waiting && container.controller) told.ready();
      r.addEventListener("updatefound", () => { watchInstall(r.installing); });
      checkForUpdate();
      env.every(hour, checkForUpdate);
    },
    (e: unknown) => { told.error(e); },
  );

  return {
    onUpdateReady: told.onUpdateReady,
    onError: told.onError,
    applyUpdate: () => {
      const waiting = registration?.waiting;
      // Ready because another window already started the new version: a reload is all it takes.
      if (!waiting) {
        env.reload();
        return;
      }
      applying = true;
      // The generated worker waits for this message before taking over; controllerchange follows.
      waiting.postMessage({ type: "SKIP_WAITING" });
    },
    checkForUpdate,
  };
}

/** The browser's service worker, checked every hour while the app is open. */
export function browserUpdates(): UpdateSource {
  // Typed as always there, but missing in some browsers and in pages not served securely.
  const container = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  return workerUpdates({
    container,
    reload: () => { location.reload(); },
    every: (ms, run) => { setInterval(run, ms); },
  });
}

/** A source with no worker behind it: it only says what it was told. */
function quiet(told: ReturnType<typeof listeners>, reload: () => void): UpdateSource {
  return { onUpdateReady: told.onUpdateReady, onError: told.onError, applyUpdate: reload, checkForUpdate: () => undefined };
}

/** No service worker and no new version: development, where nothing is kept. */
export function noUpdates(): UpdateSource {
  return quiet(listeners(), () => { location.reload(); });
}

/** A stand-in that reports a new version right after the page loads, for trying the notice in development. */
export function readyUpdates(): UpdateSource {
  const told = listeners();
  told.ready();
  return quiet(told, () => { location.reload(); });
}
