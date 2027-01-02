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
  /**
   * Looks for a new version now and says what it found, for "Check for updates"
   * (spec/platform.md, "Working offline"): "found" when one is downloading or ready, whose notice
   * follows, "latest" when there is none. Rejects when the check fails, such as offline. Absent
   * where there is no service worker, since then nothing can tell.
   */
  checkNow?: (() => Promise<UpdateCheck>) | undefined;
}

/** What a check asked for by the user found. */
export type UpdateCheck = "found" | "latest";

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
    isReady: () => ready,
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

  // A browser that blocks service workers answers with no registration, though its type says otherwise.
  const registered: Promise<ServiceWorkerRegistration | undefined> = container.register(workerScript);
  registered.then(
    (r) => {
      // Then there is no service worker, so nothing can tell whether a newer version exists.
      if (!r) {
        delete source.checkNow;
        return;
      }
      registration = r;
      if (r.waiting && container.controller) told.ready();
      r.addEventListener("updatefound", () => { watchInstall(r.installing); });
      checkForUpdate();
      env.every(hour, checkForUpdate);
    },
    (e: unknown) => { told.error(e); },
  );

  const source: UpdateSource = {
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
    checkNow: async () => {
      const r = await registered;
      if (!r) throw new Error("There is no service worker to check for a new version with.");
      await r.update();
      // A new worker is downloading or waiting behind the one in control: the notice follows, or
      // is already there. The first install has no worker in control, so it is no new version.
      const found = told.isReady() || ((r.installing !== null || r.waiting !== null) && container.controller !== null);
      return found ? "found" : "latest";
    },
  };
  return source;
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

/** What the end-to-end tests set on the window for the next "Check for updates". */
interface ScriptedCheck {
  updateAnswer?: "latest" | "found" | "fail";
  /** How long the check takes, so the tests can see it working. */
  updateCheckMs?: number;
}

/**
 * A stand-in for the end-to-end tests, where the development server keeps no copy to update: a
 * check answers what the window's `updateAnswer` says, "latest" unless set, and "found" shows the
 * new version's notice as a real one would.
 */
export function scriptedUpdates(): UpdateSource {
  const told = listeners();
  return {
    ...quiet(told, () => { location.reload(); }),
    checkNow: async () => {
      const { updateAnswer = "latest", updateCheckMs = 0 } = window as ScriptedCheck;
      await new Promise((resolve) => setTimeout(resolve, updateCheckMs));
      if (updateAnswer === "fail") throw new TypeError("Failed to update a ServiceWorker for scope ('/') with script ('/sw.js'): An unknown error occurred when fetching the script.");
      if (updateAnswer === "found") told.ready();
      return updateAnswer;
    },
  };
}

/** A stand-in that reports a new version right after the page loads, for trying the notice in development. */
export function readyUpdates(): UpdateSource {
  const told = listeners();
  told.ready();
  return quiet(told, () => { location.reload(); });
}
