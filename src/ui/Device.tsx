import { useEffect, useRef, useState } from "react";
import type { TripContents, TripId, Zone } from "../domain";
import type { SignIn } from "../providers";
import { readSyncState, type DeletedTrip, type ListedTrip, type ReadArchive, type SyncRemote } from "../storage";
import { useAccount } from "./account-session";
import { tripInAddress, withTrip, type Unopened } from "./address";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { unwindLayers } from "./history-layers";
import { NewTrip } from "./NewTrip";
import { openTrip, TripUrls, type OpenTrip } from "./open-trip";
import { RecentlyDeleted } from "./RecentlyDeleted";
import { importRefusal, refusal } from "./refusal";
import { ImportPreview, SameTripChoice } from "./TripDialogs";
import { TripList } from "./TripList";
import { TripPage, type TripServices } from "./TripPage";
import type { Track } from "./UpdateNotice";

export interface DeviceServices extends TripServices {
  newTripId: () => TripId;
  deviceZone: Zone;
  /** Asks the browser to keep the app's storage, unless it already does (spec/platform.md, "Installing"). */
  keepData: () => Promise<void>;
  /**
   * Google sign-in, absent where this copy or platform offers none, and "update-app" in an Android
   * app too old for it (spec/platform.md, "The Android app", "An app older than its site").
   */
  signIn?: SignIn | "update-app" | undefined;
  /** Where signed-in trips sync to. */
  remoteTrips: (getToken: () => string) => SyncRemote;
}

/**
 * "home" is the trip list, or the new-trip form when the device holds no trip; "new" is the form
 * opened from the list. "opening" reads a trip the user chose before it shows. A "stale" trip was
 * read while earlier work on it still ran, so it is read again once that work ends.
 */
type Screen = { kind: "home" } | { kind: "new" } | { kind: "recently-deleted" } | { kind: "opening"; id: TripId } | { kind: "trip"; trip: OpenTrip; urls: TripUrls; stale: boolean };

const home: Screen = { kind: "home" };

/** Whether the current history entry is the one Recently deleted added. */
const onDeletedEntry = () => (history.state as { recentlyDeleted?: unknown } | null)?.recentlyDeleted === true;

/** The address with `id` as its open trip, or none. */
const address = (id?: TripId) => `${location.pathname}${withTrip(location.search, id)}${location.hash}`;

/**
 * The screen the address asks for, and why a trip it named is not opened. Only one
 * of the device's own readable trip ids is opened, checked before anything is read, so an address
 * can never lead the app to a path of its choosing.
 */
function screenAt(trips: readonly ListedTrip[], deleted: readonly DeletedTrip[]): { screen: Screen; unopened: Unopened | undefined } {
  const id = tripInAddress(location.search);
  if (id === undefined) return { screen: home, unopened: undefined };
  const listed = trips.find((t) => t.id === id);
  if (listed && "summary" in listed) return { screen: { kind: "opening", id: listed.id }, unopened: undefined };
  // A trip that cannot be read is a row of the list, which says why.
  if (listed) return { screen: home, unopened: undefined };
  return { screen: home, unopened: deleted.some((t) => t.id === id) ? "binned" : "absent" };
}

/**
 * The device's trips (spec/features/trips.md): the list, the new-trip form, and the open trip,
 * which the address follows. Opening, creating or importing from the list adds a history entry, so
 * the browser's back returns to it; deleting replaces the entry, so back never leads to a trip that
 * is gone. Work on a trip is counted here rather than on its screen, which is gone once the user
 * leaves while the work goes on (spec/features/trips.md, "Deleting a trip").
 */
export function Device({ services, initialTrips, initialDeleted, checkForUpdate, onError, track }: {
  services: DeviceServices;
  initialTrips: ListedTrip[];
  initialDeleted: DeletedTrip[];
  checkForUpdate: () => void;
  onError: (r: ErrorReport) => void;
  track: Track;
}) {
  const { store } = services;
  const [trips, setTrips] = useState(initialTrips);
  // The latest list, for the history listener, which outlives the render that added it.
  const tripsRef = useRef(trips);
  const [deleted, setDeleted] = useState(initialDeleted);
  const deletedRef = useRef(deleted);
  const [start] = useState(() => screenAt(initialTrips, initialDeleted));
  const [screen, setScreen] = useState<Screen>(start.screen);
  const shown = useRef(screen);
  // Where back leaves Recently deleted for: the form opened from the list has no entry of its own.
  const deletedFrom = useRef<Screen>(home);
  const [unopened, setUnopened] = useState(start.unopened);
  const [importError, setImportError] = useState<ErrorReport | undefined>();
  const [choice, setChoice] = useState<(ReadArchive & { existing: "readable" | "broken" | "newer-version" }) | undefined>();
  // A picked file of a trip the device does not hold, waiting for Import.
  const [preview, setPreview] = useState<ReadArchive | undefined>();
  const [importing, setImporting] = useState(false);
  // How many pieces of work run on each trip; the ref is for reading it outside a render.
  const workRef = useRef<ReadonlyMap<TripId, number>>(new Map());
  const [work, setWork] = useState(workRef.current);

  const count = (id: TripId, by: 1 | -1) => {
    const next = new Map(workRef.current);
    const n = (next.get(id) ?? 0) + by;
    if (n > 0) next.set(id, n);
    else next.delete(id);
    workRef.current = next;
    setWork(next);
  };

  /** Runs `task` as work on trip `id`, which the update notice waits for too. */
  const trackTrip = <T,>(id: TripId, task: Promise<T>): Promise<T> => {
    count(id, 1);
    return track(task).finally(() => { count(id, -1); });
  };

  /** Shows `next`, letting go of the photos of a trip it leaves. */
  const show = (next: Screen) => {
    const previous = shown.current;
    if (previous.kind === "trip" && !(next.kind === "trip" && next.urls === previous.urls)) previous.urls.revokeAll();
    if (next.kind === "trip" || next.kind === "opening") setImportError(undefined);
    shown.current = next;
    setScreen(next);
  };

  /** Removes the trips whose 30 days in Recently deleted are over, as work the update notice waits for. */
  const removeExpired = () =>
    track(store.removeExpired()).catch((e: unknown) => { onError(errorReport("Couldn't remove a trip deleted 30 days ago", e)); });

  const refresh = async () => {
    await removeExpired();
    try {
      const listed = await store.list();
      const gone = await store.recentlyDeleted();
      tripsRef.current = listed;
      deletedRef.current = gone;
      setTrips(listed);
      setDeleted(gone);
      // An emptied Recently deleted goes back to the list, or the form, in place of its entry, so
      // back never returns to it.
      if (gone.length === 0 && shown.current.kind === "recently-deleted") {
        history.replaceState(null, "", address());
        show(home);
      }
    } catch (e) {
      onError(errorReport("Couldn't list your trips", e));
    }
  };

  // The open trip while something on it is being edited.
  const heldTrip = useRef<TripId>(undefined);
  /** A trip's work lock for sync, which the trip's Delete and imports then wait for. */
  const lock = (id: TripId) => {
    if (workRef.current.has(id) || heldTrip.current === id) return undefined;
    count(id, 1);
    return () => { count(id, -1); };
  };

  /** Shows what a sync wrote, in the list and in the trip open here. */
  const showSynced = async (changed: ReadonlySet<TripId>) => {
    const hadTrip = tripsRef.current.length > 0;
    await refresh();
    if (!hadTrip && tripsRef.current.length > 0) keepData();
    const now = shown.current;
    if (now.kind !== "trip") return;
    const id = now.trip.file.contents.trip.id;
    if (!changed.has(id)) return;
    if (!tripsRef.current.some((t) => t.id === id)) {
      // Deleted on another device.
      await unwindLayers();
      await goHome();
      return;
    }
    const opened = await openTrip(store, id, now.urls);
    if (shown.current === now && opened && "trip" in opened) show({ ...now, trip: opened.trip });
  };

  const account = useAccount(services.signIn === "update-app" ? undefined : services.signIn, onError, {
    store,
    remote: services.remoteTrips,
    rewriteCopy: services.writeCopy,
    newTripId: services.newTripId,
    isOnline: services.isOnline,
    onOnline: services.onOnline,
    lock,
    onRan: showSynced,
    checkForUpdate,
  });
  const synced = account?.synced === true;

  // Asked once a trip exists, never before: Firefox prompts for it. The answer is not shown, only a
  // failure to ask, and the trip opens either way.
  const keepData = () => {
    services.keepData().catch((e: unknown) => { onError(errorReport("Couldn't ask the browser to keep your trips", e)); });
  };

  // On each start with a trip, while the browser has not agreed yet. The ref keeps it to one ask
  // when development's strict mode runs effects twice.
  const askedOnStart = useRef(false);
  const removedOnStart = useRef(false);
  useEffect(() => {
    if (removedOnStart.current) return;
    removedOnStart.current = true;
    void removeExpired();
  }, []);
  useEffect(() => {
    // A reload opens the list or form, so the entry it stays on stops being Recently deleted's.
    if (start.screen.kind === "home" && (tripInAddress(location.search) !== undefined || onDeletedEntry())) history.replaceState(null, "", address());
    if (initialTrips.length === 0 || askedOnStart.current) return;
    askedOnStart.current = true;
    keepData();
  }, []);

  // A trip from a newer version looks for a new version of the app, as opening one would
  // (spec/platform.md, "Working offline", "Update the app").
  useEffect(() => {
    const newer = (t: ListedTrip) => "error" in t && t.error.reason === "newer-version";
    if (trips.some(newer) || deleted.some((t) => newer(t) || ("error" in t.deleted && t.deleted.error.reason === "newer-version"))) checkForUpdate();
  }, [trips, deleted, checkForUpdate]);

  useEffect(() => {
    const onPop = () => {
      // A pop between a trip's own entry and the entries its open layers added keeps the address
      // as it is: the trip stays as it is, with the layers closing themselves
      // (spec/features/timeline.md, "Layout"). Reopening it would close them all.
      const named = tripInAddress(location.search);
      const now = shown.current;
      if (named !== undefined && ((now.kind === "trip" && now.trip.file.contents.trip.id === named) || (now.kind === "opening" && now.id === named))) return;
      if (named === undefined && onDeletedEntry()) {
        if (deletedRef.current.length > 0) {
          setUnopened(undefined);
          show({ kind: "recently-deleted" });
          void refresh();
          return;
        }
        history.replaceState(null, "", address());
      }
      const next = screenAt(tripsRef.current, deletedRef.current);
      setUnopened(next.unopened);
      show(named === undefined && now.kind === "recently-deleted" ? deletedFrom.current : next.screen);
      if (next.screen.kind !== "home") return;
      // The trip the entry named cannot be opened, so the address stops naming it.
      if (tripInAddress(location.search) !== undefined) history.replaceState(null, "", address());
      void refresh();
    };
    window.addEventListener("popstate", onPop);
    return () => { window.removeEventListener("popstate", onPop); };
  }, []);

  /** Back to the list, the entry that came before or, for a trip opened from a link, in its place. */
  const goHome = async () => {
    history.replaceState(null, "", address());
    await refresh();
    show(home);
  };

  // Reads the chosen trip with its photos. A run left behind by a newer choice, or by strict mode's
  // second effect, lets go of what it read.
  useEffect(() => {
    if (screen.kind !== "opening") return;
    const id = screen.id;
    let live = true;
    const urls = new TripUrls();
    const stale = workRef.current.has(id);
    openTrip(store, id, urls).then(
      (opened) => {
        if (!live) {
          urls.revokeAll();
          return;
        }
        if (opened && "trip" in opened) {
          show({ kind: "trip", trip: opened.trip, urls, stale });
          return;
        }
        urls.revokeAll();
        if (opened) onError(refusal(`Trip "${id}"`, `Couldn't read trip "${id}"`, opened.refused, checkForUpdate));
        else setUnopened("absent");
        void goHome();
      },
      (e: unknown) => {
        urls.revokeAll();
        if (!live) return;
        onError(errorReport(`Couldn't open trip "${id}"`, e));
        void goHome();
      },
    );
    return () => { live = false; };
  }, [screen]);

  // A trip read while earlier work on it ran, such as a photo import started before the user left
  // and came back, is read again once that work ends, so it shows what the work saved and a new
  // import starts from it.
  useEffect(() => {
    if (screen.kind === "trip" && screen.stale && !work.has(screen.trip.file.contents.trip.id)) show({ kind: "opening", id: screen.trip.file.contents.trip.id });
  }, [screen, work]);

  /**
   * Shows a trip just created or imported: after the list's entry when it came from the list, so
   * back returns there, or in place of the entry of the new-trip form the app opened on.
   */
  const enter = (id: TripId, fromList: boolean) => {
    setUnopened(undefined);
    if (fromList) history.pushState({ fromList: true }, "", address(id));
    else history.replaceState(null, "", address(id));
  };

  const openFromList = (id: TripId) => {
    setUnopened(undefined);
    history.pushState({ fromList: true }, "", address(id));
    show({ kind: "opening", id });
  };

  // Leaves the trip from whatever is open over it in one press: the entries the layers added are
  // stepped back over first, so the entry that is then current is the trip's own.
  const back = () => {
    void unwindLayers().then(() => {
      if ((history.state as { fromList?: unknown } | null)?.fromList === true) history.back();
      else void goHome();
    });
  };

  const deleteTrip = async (id: TripId) => {
    try {
      await trackTrip(id, store.moveToRecentlyDeleted(id));
    } catch (e) {
      onError(errorReport("Couldn't delete the trip", e));
      await refresh();
      return;
    }
    // Only now, with the trip gone: a failed delete leaves its layers open, with their entries.
    await unwindLayers();
    await goHome();
  };

  const restoreTrip = async (id: TripId) => {
    setUnopened(undefined);
    try {
      await trackTrip(id, store.restore(id));
    } catch (e) {
      onError(errorReport("Couldn't restore the trip", e));
    }
    await refresh();
  };

  const removeTrip = async (id: TripId) => {
    setUnopened(undefined);
    try {
      await trackTrip(id, store.removeForGood(id));
    } catch (e) {
      onError(errorReport("Couldn't delete the trip", e));
    }
    await refresh();
  };

  const showRecentlyDeleted = () => {
    setUnopened(undefined);
    deletedFrom.current = screen.kind === "new" ? screen : home;
    history.pushState({ recentlyDeleted: true }, "", address());
    show({ kind: "recently-deleted" });
  };
  const onRecentlyDeleted = deleted.length > 0 ? showRecentlyDeleted : undefined;

  /** Renames trip `id` as work on it; false when it failed, which is reported. */
  const renameTrip = async (id: TripId, name: string): Promise<boolean> => {
    try {
      await trackTrip(id, store.rename(id, name));
    } catch (e) {
      onError(errorReport("Couldn't rename the trip", e));
      return false;
    }
    await refresh();
    return true;
  };

  /** Writes an imported trip as work on trip `id`, then opens it. */
  const opened = async (id: TripId, write: () => Promise<TripId>) => {
    const fromList = tripsRef.current.length > 0;
    await trackTrip(id, write());
    await refresh();
    enter(id, fromList);
    show({ kind: "opening", id });
    keepData();
  };

  /** Runs one step of an import, as work the update notice waits for, showing its failure above the list or form. */
  const importStep = (step: () => Promise<void>) => {
    setImporting(true);
    return track(
      (async () => {
        setImportError(undefined);
        try {
          await step();
        } catch (e) {
          setImportError(errorReport("Couldn't import the trip", e));
          await refresh();
        }
      })(),
    ).finally(() => { setImporting(false); });
  };

  const importZip = (zip: File) =>
    importStep(async () => {
      const read = await store.readArchive(zip);
      if (!read.ok) setImportError(importRefusal(read, checkForUpdate));
      // A folder that is not a trip is replaced without asking (spec/trip-format.md).
      else if (read.existing === "none" || read.existing === "leftover") setPreview(read);
      else setChoice(read);
    });

  /** Imports a previewed file, of a trip the device does not hold. */
  const importPreviewed = (read: ReadArchive) =>
    importStep(async () => {
      // A trip removed for good here, not yet in Drive, comes back as a new one (spec/features/sync.md,
      // "Deleting a trip").
      if (read.existing === "none" && readSyncState().removals.some((r) => r.id === read.contents.trip.id)) {
        const newId = services.newTripId();
        await opened(newId, () => store.importArchive(read, "copy", newId));
      } else await opened(read.contents.trip.id, () => store.importArchive(read, "new"));
    });

  const form = (onBack?: () => void) => (
    <NewTrip
      account={onBack ? undefined : account}
      deviceZone={services.deviceZone}
      error={importError}
      unopened={unopened}
      onBack={onBack}
      onRecentlyDeleted={onRecentlyDeleted}
      onImport={importZip}
      onCreate={async (name, homeZone) => {
        const created = { id: services.newTripId(), name, homeZone };
        const fromList = tripsRef.current.length > 0;
        let contents: TripContents;
        try {
          contents = await store.create(created);
        } catch (e) {
          onError(errorReport("Couldn't create the trip", e));
          return;
        }
        enter(created.id, fromList);
        show({ kind: "trip", trip: { file: { contents, unknown: new Map() }, photos: {} }, urls: new TripUrls(), stale: false });
        keepData();
        await refresh();
      }}
    />
  );

  const importDialog = preview ? (
    <ImportPreview
      read={preview}
      onCancel={() => { setPreview(undefined); }}
      onImport={() => {
        setPreview(undefined);
        void importPreviewed(preview);
      }}
    />
  ) : choice && (
    <SameTripChoice
      read={choice}
      busy={work.has(choice.contents.trip.id)}
      onCancel={() => { setChoice(undefined); }}
      onKeepBoth={() => {
        setChoice(undefined);
        const newId = services.newTripId();
        void importStep(() => opened(newId, () => store.importArchive(choice, "copy", newId)));
      }}
      onReplace={() => {
        setChoice(undefined);
        void importStep(() => opened(choice.contents.trip.id, () => store.importArchive(choice, "replace")));
      }}
      onMerge={() => {
        setChoice(undefined);
        void importStep(() => opened(choice.contents.trip.id, () => store.importArchive(choice, "merge", services.writeCopy)));
      }}
    />
  );

  switch (screen.kind) {
    case "opening":
      return null;
    case "trip": {
      const id = screen.trip.file.contents.trip.id;
      return (
        <TripPage
          key={id}
          opened={screen.trip}
          urls={screen.urls}
          services={services}
          busy={work.has(id)}
          synced={synced && !account.keptHere(id)}
          keptFrom={account?.keptFrom(id)}
          onHeld={(held) => { heldTrip.current = held ? id : undefined; }}
          onError={onError}
          track={(task) => trackTrip(id, task)}
          onBack={back}
          onDelete={() => deleteTrip(id)}
        />
      );
    }
    case "new":
      return (
        <>
          {form(() => { show(home); })}
          {importDialog}
        </>
      );
    case "recently-deleted":
      return (
        <RecentlyDeleted
          trips={deleted}
          store={store}
          synced={(id) => (account?.uploaded(id) ?? false) && !(account?.keptHere(id) ?? false)}
          keptFrom={(id) => account?.keptFrom(id)}
          busyTrip={(id) => work.has(id)}
          onRestore={restoreTrip}
          onDeleteNow={removeTrip}
          onBack={() => { history.back(); }}
          onError={onError}
        />
      );
    case "home":
      return (
        <>
          {trips.length === 0 ? (
            form()
          ) : (
            <TripList
              trips={trips}
              store={store}
              importError={importError}
              unopened={unopened}
              deletedCount={deleted.length}
              onRecentlyDeleted={showRecentlyDeleted}
              busy={importing}
              busyTrip={(id) => work.has(id)}
              trackTrip={trackTrip}
              services={services}
              onOpen={openFromList}
              onNew={() => {
                setUnopened(undefined);
                show({ kind: "new" });
              }}
              onImport={(zip) => { void importZip(zip); }}
              onDelete={deleteTrip}
              onRename={renameTrip}
              onError={onError}
              account={services.signIn === "update-app" ? services.signIn : account}
            />
          )}
          {importDialog}
        </>
      );
  }
}
