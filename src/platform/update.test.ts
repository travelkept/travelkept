import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { workerUpdates, type WorkerEnv } from "./update";

// spec/platform.md, "Working offline": checks at start and every hour, a notice when a new version
// waits, Reload starts it, another window's update shows the same notice, and nothing without a
// service worker. The browser's service worker parts are stood in for by small event targets.

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = "installing";
  messages: unknown[] = [];
  postMessage(message: unknown) { this.messages.push(message); }
  become(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(() => Promise.resolve());
  /** A new worker starts installing, as after a check finds a new version. */
  find(worker: FakeWorker) {
    this.installing = worker;
    this.dispatchEvent(new Event("updatefound"));
  }
}

class FakeContainer extends EventTarget {
  controller: object | null;
  registration = new FakeRegistration();
  register = vi.fn<(script: string) => Promise<FakeRegistration>>(() => Promise.resolve(this.registration));
  constructor(controlled: boolean) {
    super();
    this.controller = controlled ? {} : null;
  }
}

function setup(container: FakeContainer | undefined) {
  const reload = vi.fn();
  const env: WorkerEnv = {
    container: container as unknown as WorkerEnv["container"],
    reload,
    every: (ms, run) => { setInterval(run, ms); },
  };
  const source = workerUpdates(env);
  const ready = vi.fn();
  const failed = vi.fn();
  source.onUpdateReady(ready);
  source.onError(failed);
  return { source, reload, ready, failed };
}

/** Lets the registration's promise settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("workerUpdates", () => {
  test("registers the worker beside the page, so its scope is the app's folder", async () => {
    const container = new FakeContainer(false);
    setup(container);
    await settle();

    expect(container.register).toHaveBeenCalledWith("./sw.js");
  });

  test("checks for a new version at start and then every hour", async () => {
    const container = new FakeContainer(true);
    setup(container);
    await settle();
    expect(container.registration.update).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(container.registration.update).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(container.registration.update).toHaveBeenCalledTimes(3);
  });

  test("is ready when a new worker is already waiting at start", async () => {
    const container = new FakeContainer(true);
    container.registration.waiting = new FakeWorker();
    const { ready } = setup(container);
    await settle();

    expect(ready).toHaveBeenCalledTimes(1);
  });

  test("is ready once a new worker found later has installed", async () => {
    const container = new FakeContainer(true);
    const { ready } = setup(container);
    await settle();
    const worker = new FakeWorker();

    container.registration.find(worker);
    expect(ready).not.toHaveBeenCalled();
    worker.become("installed");

    expect(ready).toHaveBeenCalledTimes(1);
  });

  test("says nothing on the first install, when no worker was in control", async () => {
    const container = new FakeContainer(false);
    const { ready } = setup(container);
    await settle();
    const worker = new FakeWorker();

    container.registration.find(worker);
    worker.become("installed");
    worker.become("activated");

    expect(ready).not.toHaveBeenCalled();
  });

  test("is ready, without reloading, when another window starts the new version", async () => {
    const container = new FakeContainer(true);
    const { ready, reload } = setup(container);
    await settle();

    container.dispatchEvent(new Event("controllerchange"));

    expect(ready).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  test("tells a listener that comes later that a new version is ready", async () => {
    const container = new FakeContainer(true);
    container.registration.waiting = new FakeWorker();
    const { source } = setup(container);
    await settle();
    const late = vi.fn();

    source.onUpdateReady(late);

    expect(late).toHaveBeenCalledTimes(1);
  });

  // "Check for updates" (the user's decision, January 2027): the same check, at once.
  test("a check asked for now finds no new version when none starts downloading", async () => {
    const container = new FakeContainer(true);
    const { source } = setup(container);
    await settle();

    await expect(source.checkNow?.()).resolves.toBe("latest");
    expect(container.registration.update).toHaveBeenCalledTimes(2);
  });

  test("a check asked for now finds a new version that starts downloading", async () => {
    const container = new FakeContainer(true);
    const { source } = setup(container);
    await settle();
    container.registration.update.mockImplementationOnce(() => {
      container.registration.find(new FakeWorker());
      return Promise.resolve();
    });

    await expect(source.checkNow?.()).resolves.toBe("found");
  });

  test("a check asked for now finds the new version already waiting", async () => {
    const container = new FakeContainer(true);
    container.registration.waiting = new FakeWorker();
    const { source } = setup(container);
    await settle();

    await expect(source.checkNow?.()).resolves.toBe("found");
  });

  test("a check asked for now fails when the browser cannot check, as offline", async () => {
    const container = new FakeContainer(true);
    const { source } = setup(container);
    await settle();
    container.registration.update.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));

    await expect(source.checkNow?.()).rejects.toThrow("Failed to fetch");
  });

  test("a check asked for before the worker has registered waits for it", async () => {
    const container = new FakeContainer(true);
    const { source } = setup(container);

    const answer = source.checkNow?.();
    await settle();

    await expect(answer).resolves.toBe("latest");
  });

  test("offers no check without service workers, since nothing can tell", () => {
    const { source } = setup(undefined);

    expect(source.checkNow).toBeUndefined();
  });

  test("applying asks the waiting worker to take over, then reloads once it has", async () => {
    const container = new FakeContainer(true);
    const waiting = new FakeWorker();
    container.registration.waiting = waiting;
    const { source, reload } = setup(container);
    await settle();

    source.applyUpdate();
    expect(waiting.messages).toEqual([{ type: "SKIP_WAITING" }]);
    expect(reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event("controllerchange"));

    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("applying reloads at once when another window already started the new version", async () => {
    const container = new FakeContainer(true);
    const { source, reload } = setup(container);
    await settle();
    container.dispatchEvent(new Event("controllerchange"));

    source.applyUpdate();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("checking now asks the registration again", async () => {
    const container = new FakeContainer(true);
    const { source } = setup(container);
    await settle();
    container.registration.update.mockClear();

    source.checkForUpdate();

    expect(container.registration.update).toHaveBeenCalledTimes(1);
  });

  test("drops a check that fails, as one does offline", async () => {
    const container = new FakeContainer(true);
    container.registration.update.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    const { failed } = setup(container);
    await settle();

    expect(failed).not.toHaveBeenCalled();
  });

  test("reports a registration that fails as an error, once, even to a listener that comes later", async () => {
    const container = new FakeContainer(false);
    const error = new Error("SecurityError");
    container.register.mockImplementation(() => Promise.reject(error));
    const reload = vi.fn();
    const source = workerUpdates({ container: container as unknown as WorkerEnv["container"], reload, every: () => undefined });
    await settle();
    const failed = vi.fn();

    source.onError(failed);
    const again = vi.fn();
    source.onError(again);

    expect(failed).toHaveBeenCalledWith(error);
    expect(again).not.toHaveBeenCalled();
  });

  // A browser that blocks service workers, as Playwright's "block" does: register() resolves with
  // nothing, which once threw on reading `waiting`.
  test("treats no registration as no service worker", async () => {
    const container = new FakeContainer(false);
    container.register.mockImplementation(() => Promise.resolve(undefined as unknown as FakeRegistration));
    const { source, ready, failed, reload } = setup(container);
    await settle();

    source.checkForUpdate();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);

    expect(source.checkNow).toBeUndefined();
    expect(ready).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  test("does nothing in a browser without service workers", async () => {
    const { source, ready, failed, reload } = setup(undefined);
    await settle();

    source.checkForUpdate();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);

    expect(ready).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
