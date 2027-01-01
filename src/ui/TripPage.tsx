import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { chooseCover,
  addLogToFind, addPlaceLog, applyFoundPoints, applyNames, cameraTodos, cameras, clearNoNameNeeded, confirmEstimates, joinPlaces, keepApart, placesToCheck, correctClock, deleteLogs, importFrame, confirmTime, editLog, logsAtPlace, markGroupNoNameNeeded, markNoNameNeeded, markPickedPoints, markToLookUpAgain, mergeLogs, nameFromCandidate, placeLog, placeRow, placesToFind, placesToName, regroupUnplaced, renamePlace, renameTrip, restoreGroups, runTap, timeline,
  setPlaceCity, type Group, type GroupId, type ImportFrame, type LogEdit, type LogId, type Photo, type PhotoId, type PlaceChoice, type PlaceCity, type PlaceId, type TripContents, type Zone, placesOwedLookup, type TripId } from "../domain";
import { promptInstall, type PhotoLocations } from "../platform";
import type { CityLookup, KeptPointsOfInterest, ReadPhoto } from "../providers";
import type { KeptRead, TripStore } from "../storage";
import { AddPlace, type AddedPlace, type AddedToFind } from "./AddPlace";
import type { PlaceServices } from "./PlaceSearchField";
import { CameraClocksDialog, CorrectClockDialog } from "./CameraClock";
import { cameraRows } from "./camera-rows";
import { useCardSize } from "./card-size-setting";
import { deletedNote } from "./delete-words";
import { createDropFlow } from "./drop-flow";
import type { DroppedFiles } from "./dropped-files";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { FindPoints, type AcceptedName, type AcceptedPoint } from "./FindPoints";
import { exportFileName, plural } from "./format";
import type { PageLayer } from "./history-layers";
import { useLanguageChooser } from "./language-chooser";
import { useLanguage, useWords } from "./language-context";
import { brands } from "./words";
import { HistorySummary } from "./HistorySummary";
import { ImportSummary } from "./ImportSummary";
import { InstallDialog, useInstallHint } from "./Install";
import { KeptHistoryDialog, keptLabel, type Forget } from "./KeptHistory";
import type { LatLng } from "./map-parts";
import { Menu, MoreIcon } from "./Menu";
import { looksUpNames, useNameLookupSetting } from "./name-lookup-setting";
import { downloadTrip, type OpenTrip, type SaveDownload, type TripUrls } from "./open-trip";
import { SamePlaceDialog } from "./SamePlaceDialog";
import { runHistoryImport, type HistoryOutcome } from "./run-history-import";
import { runImport, type ImportOutcome } from "./run-import";
import { ShareButton, sharingLayers, type Sharing } from "./ShareImage";
import { PreferPhotos } from "./preferred-photos";
import { photosByLog, type PhotoUrls } from "./shown-photos";
import { RenamePlace } from "./PlaceDialogs";
import { ImportProgress, type ImportStage } from "./ImportProgress";
import { TodoList, addsTodo, todoCount } from "./TodoList";
import { DeleteTripDialog, RenameTripDialog } from "./TripDialogs";
import { ShareContext } from "./share-context";
import type { Nearby } from "./NearbyPlaces";
import { TripScreen, type ScreenControls, type TodoInEdit } from "./TripScreen";
import type { Track } from "./UpdateNotice";
import type { DrawnLoop, Refused } from "./use-lasso";
import { useNameLookup } from "./use-name-lookup";
import { closesDialogFirst, escape, useTodoAway } from "./use-todo-away";
import { useTripPhotos } from "./use-trip-photos";

/** How long the note after a delete stays, as the note after finding names does. */
const DELETED_NOTE_MS = 5000;
/** How long the note "Removed from to do" stays, once no work is running. */
const REMOVED_NOTE_MS = 6000;

/** A point picked and saved without a name is owed a lookup only while the app looks names up on its own. */
const owePickedPoints = (before: TripContents, after: TripContents): TripContents => (looksUpNames() ? markPickedPoints(before, after) : after);

/** What working on a stored trip needs from the rest of the app; the composition root supplies it. */
export interface TripServices extends PlaceServices {
  /** New identifiers for a place and a log added by hand, and for a group. */
  newIds: () => { place: PlaceId; log: LogId; group: GroupId };
  store: TripStore;
  readPhoto: (file: File) => Promise<ReadPhoto>;
  writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob>;
  /** Why the background photo reader could not start, if it could not (spec/platform.md, "Work in the background"). */
  photoStartError: () => unknown;
  /** Saves an export where this device keeps downloads. */
  saveDownload: SaveDownload;
  /** What this device lets photo imports know of locations, for the summary's note. */
  photoLocations: () => Promise<PhotoLocations>;
  /**
   * The lookups of one stored trip, answered from what the device keeps where it can (spec/features/map.md,
   * "Lookups kept on the device"). Only a stored trip has them, so the demo neither reads nor keeps any.
   */
  lookups: (trip: TripId) => {
    /** Names the places an import makes (spec/features/photo-import.md, "Placing photos"). */
    pointsOfInterest: KeptPointsOfInterest;
    cityLookup: CityLookup;
  };
  /** Calls back each time the device comes back online, until the returned function is called. */
  onOnline: (callback: () => void) => () => void;
}

/**
 * A stored trip: the timeline, adding photos (spec/features/photo-import.md) and places
 * (spec/features/map.md, "Adding a place") from the add menu,
 * and the trip menu's export and delete (spec/features/trips.md). Both menus follow the shared
 * menu rules (spec/features/trips.md, "Menus").
 */
export function TripPage({ opened, urls, services, busy, synced, keptFrom, onHeld, onError, track, onBack, onDelete }: {
  opened: OpenTrip;
  /** Where the trip's photo URLs are made, so they are revoked together when the trip is left. */
  urls: TripUrls;
  services: TripServices;
  /**
   * The trip has photos, an export, an import or a delete running, started here or on an earlier
   * visit to it, so Delete and a second photo import wait (spec/features/trips.md, "Deleting a trip").
   */
  busy: boolean;
  /** The device has synced, which the delete confirm's words go by. */
  synced: boolean;
  /** The other account whose Drive has the trip, undefined for none. */
  keptFrom: string | undefined;
  /** Told while a form, a sheet or a selection is open on the trip, so sync leaves its files alone. */
  onHeld: (held: boolean) => void;
  onError: (report: ErrorReport) => void;
  /** Counts work on this trip toward `busy`, and holds the update notice's Reload while it runs. */
  track: Track;
  /** Back to the trip list. */
  onBack: () => void;
  /** Deletes the trip and leaves it; failures are reported by the caller. */
  onDelete: () => Promise<void>;
}) {
  const language = useLanguage();
  const words = useWords();
  const [trip, setTrip] = useState(opened);
  // Read again from the device, as when a sync changed it.
  const [seen, setSeen] = useState(opened);
  if (seen !== opened) {
    setSeen(opened);
    // What was imported or added in this visit keeps showing, without being read again.
    const photos: PhotoUrls = {};
    for (const { id } of opened.file.contents.photos) {
      const url = opened.photos[id] ?? trip.photos[id];
      if (url !== undefined) photos[id] = url;
    }
    setTrip({ file: opened.file, photos });
  }
  const [progress, setProgress] = useState<ImportStage | undefined>();
  const [outcome, setOutcome] = useState<ImportOutcome | undefined>();
  // What the location history import did, shown in its own sheet.
  const [historyOutcome, setHistoryOutcome] = useState<HistoryOutcome | undefined>();
  // What the device keeps of a location history for the trip, and whether its dialog is open.
  const [kept, setKept] = useState<KeptRead>();
  const [showKept, setShowKept] = useState(false);
  // What the map shows while the summary is open; one object per import, so it applies once.
  const [frame, setFrame] = useState<ImportFrame | undefined>();
  // What this device lets an import know of locations: asked at each import and each opening of
  // the to-do list, never remembered, so a change in Android's settings shows at once.
  const [locations, setLocations] = useState<PhotoLocations | undefined>();
  const [showTodo, setShowTodo] = useState(false);
  const [renamingTrip, setRenamingTrip] = useState(false);
  const installHint = useInstallHint();
  const [installSteps, setInstallSteps] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // A drop's folders are being walked: work running, so adding waits as it does for an import.
  const [reading, setReading] = useState(false);
  // "Add a place" while open, and the point it opened on when chosen on the map.
  const [addingPlace, setAddingPlace] = useState<{ at?: LatLng } | undefined>();
  // "Find points with an assistant" or "Name places with an assistant" while its sheet is open.
  const [sheet, setSheet] = useState<"find" | "name" | undefined>();
  const finding = sheet !== undefined;
  // The dialog that shares the trip as an image, while open.
  const [shareStage, setShareStage] = useState<Sharing>();
  const sharing = shareStage !== undefined;
  // What the app fills in by itself, names and cities, can arrive at any moment, also while the
  // other is being saved. Each write takes its turn, onto the trip the one before it left.
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = <T,>(write: () => Promise<T>): Promise<T> => {
    const done = writes.current.then(write);
    writes.current = done.catch(() => undefined);
    return done;
  };
  // A form for editing a log is open on the screen: adding and the to-do list wait for it.
  const [editing, setEditing] = useState(false);
  const [covering, setCovering] = useState(false);
  // The logs ticked while choosing logs to merge, with the loop drawn to tick them; undefined when
  // not choosing.
  const [merging, setMerging] = useState<{ chosen: ReadonlySet<LogId>; drawn?: DrawnLoop | undefined } | undefined>();
  const choosing = merging !== undefined;
  // How many logs a delete just removed, said for a few seconds.
  const [deleted, setDeleted] = useState<{ logs: number } | undefined>();
  useEffect(() => {
    if (!deleted) return;
    const timer = setTimeout(() => { setDeleted(undefined); }, DELETED_NOTE_MS);
    return () => { clearTimeout(timer); };
  }, [deleted]);
  // The place whose name is being changed from its pin's card.
  const [renaming, setRenaming] = useState<PlaceId>();
  // "Camera clocks…" while its list is open, or the correction of one camera.
  const [clocks, setClocks] = useState<{ kind: "list" } | { kind: "correct"; camera: string } | undefined>();
  // The import's summary opens the to-do list for a camera that was not on it before the import.
  const [newCamera, setNewCamera] = useState(false);
  // What the to-do list opened in its place (an edit form, an assistant's sheet) is open, and the
  // list waits behind it, its step of history kept: back from it returns to the list, any other
  // way of closing it leaves the list closed (spec/features/timeline.md, "Layout").
  const [todoBehind, setTodoBehind] = useState(false);
  const inFront = editing || choosing || finding;
  const seenInFront = useRef(false);
  const closedByBack = useRef(false);
  useEffect(() => {
    if (!todoBehind) return;
    // The form opens a render after the list hides, so the list waits until it has been seen.
    if (inFront) {
      seenInFront.current = true;
      return;
    }
    if (!seenInFront.current) return;
    setTodoBehind(false);
    if (closedByBack.current) setShowTodo(true);
    else setLocations(undefined);
  }, [todoBehind, inFront]);
  const putTodoBehind = () => {
    seenInFront.current = false;
    closedByBack.current = false;
    setShowTodo(false);
    setTodoBehind(true);
  };
  // The assistant's sheet closed itself while the back button asked it to, as its Escape would.
  const sheetClosed = useRef(false);
  const closeSheet = useCallback(() => {
    sheetClosed.current = true;
    setSheet(undefined);
  }, []);
  const picker = useRef<HTMLInputElement>(null);
  const historyPicker = useRef<HTMLInputElement>(null);

  // The trip as last known, for work that finishes later than the render that started it: a
  // lookup's answer is applied to what the trip is by then, not to what it was when asked.
  const latest = useRef(trip);
  latest.current = trip;

  const { contents } = trip.file;
  // Built from the trip's photo records each time, since an import can move photos between logs.
  // Every record is in it, loaded or not, so counts are of the trip's photos.
  const photos = useTripPhotos(services.store, contents, trip.photos, urls, onError);
  const shown = useMemo(() => photosByLog(contents.photos, photos.urls, photos.loading), [contents.photos, photos.urls, photos.loading]);
  const view = useMemo(() => ({ name: contents.trip.name, places: contents.places, logs: contents.logs, groups: contents.groups, photos: shown }), [contents, shown]);
  const toName = useMemo(() => placesToName(contents), [contents]);
  const toFind = useMemo(() => placesToFind(contents), [contents]);
  const toNameIds = useMemo(() => new Set(toName.map((p) => p.id)), [toName]);
  // Worked out once per version of the trip: finding a camera's clock error compares photos with photos.
  const clockTodos = useMemo(() => cameraTodos(contents), [contents]);
  const clockRows = useMemo(() => cameraRows(contents, clockTodos, shown), [contents, clockTodos, shown]);
  const clockPhotoIds = useMemo(() => new Set(clockRows.flatMap((r) => r.photos.map((p) => p.id))), [clockRows]);
  const toCheck = useMemo(() => placesToCheck(contents), [contents]);
  const toCheckIds = useMemo(() => new Set(toCheck.map((r) => r.place.id)), [toCheck]);
  const todo = todoCount(contents.logs, shown, toNameIds, clockPhotoIds, toCheckIds);
  // The pair "Same place" is asking about, while its dialog is open; gone with its row.
  const [joining, setJoining] = useState<PlaceId>();
  const joined = toCheck.find((r) => r.place.id === joining);
  const cameraList = useMemo(() => cameras(contents), [contents]);

  const tripId = contents.trip.id;
  const { pointsOfInterest, cityLookup } = useMemo(() => services.lookups(tripId), [services, tripId]);
  const share = useContext(ShareContext);
  const keptShare = useMemo(() => share && { ...share, cityLookup }, [share, cityLookup]);
  const loadKept = useCallback(async () => { setKept(await services.store.keptHistory(tripId)); }, [services, tripId]);
  useEffect(() => { void loadKept(); }, [loadKept]);
  const forgetHistory: Forget = async () => {
    try {
      await track(services.store.forgetHistory(tripId));
    } catch (e) {
      // In plain words, as a failed lookup is: the storage's own message is for the details.
      return errorReport("Couldn't forget the location history", e, "Couldn't forget the location history: its file could not be removed from this device, so it is still kept.");
    }
    setKept(undefined);
    return undefined;
  };

  useEffect(() => {
    if (!showTodo) return;
    void services.photoLocations().then(setLocations);
  }, [showTodo, services]);

  const importFiles = async (files: File[], readErrors: unknown[] = []) => {
    // A drop with no files goes straight to the summary, with no count to show.
    // An import closes the to-do list, which is not offered until the summary opens.
    if (files.length > 0) {
      setShowTodo(false);
      setLocations(undefined);
      setProgress({ kind: "reading", done: 0, total: files.length });
    }
    try {
      const result = await runImport(files, {
        contents,
        unknown: trip.file.unknown,
        store: services.store,
        readPhoto: services.readPhoto,
        writeCopy: services.writeCopy,
        startError: services.photoStartError,
        now: Date.now(),
        readErrors,
        onProgress: (done, total) => { setProgress({ kind: "reading", done, total }); },
        onPlacing: () => { setProgress({ kind: "placing" }); },
        onNaming: () => { setProgress({ kind: "naming" }); },
        pointsOfInterest,
        isOnline: services.isOnline,
        names: services.names,
        lookUpAutomatically: looksUpNames,
        keptHistory: await services.store.keptHistory(tripId),
      });
      const photos = { ...trip.photos };
      for (const [id, copy] of result.copies) photos[id] = urls.make(copy);
      setTrip({ file: { ...trip.file, contents: result.contents }, photos });
      // An import takes far longer than the app's answer, so this does not hold the summary back.
      setLocations(await services.photoLocations());
      setFrame(importFrame(contents, result.contents, result.newPhotoIds));
      const listed = new Set(clockTodos.map((t) => t.camera));
      setNewCamera(cameraTodos(result.contents).some((t) => !listed.has(t.camera)));
      setOutcome(result);
      lookup.afterNaming(result.naming, result.contents);
    } catch (e) {
      // The trip as saved is unchanged, so the screen keeps showing it as it was.
      onError(errorReport("Couldn't save the imported photos", e));
    } finally {
      setProgress(undefined);
    }
  };

  // spec/features/location-history.md: a history places the photos already in the trip that are
  // still without a place, and its part covering the trip is kept for later photo imports. A file
  // that cannot be read leaves the trip as it was, and is reported as itself.
  const importHistory = async (file: File) => {
    setShowTodo(false);
    setLocations(undefined);
    setOutcome(undefined);
    setFrame(undefined);
    setProgress({ kind: "history" });
    try {
      const result = await runHistoryImport(file, {
        contents,
        unknown: trip.file.unknown,
        store: services.store,
        now: Date.now(),
        onNaming: () => { setProgress({ kind: "naming" }); },
        pointsOfInterest,
        isOnline: services.isOnline,
        names: services.names,
        lookUpAutomatically: looksUpNames,
        keptHistory: await services.store.keptHistory(tripId),
      });
      await loadKept();
      setTrip({ ...trip, file: { ...trip.file, contents: result.contents } });
      // The places it placed photos at are framed, as after a photo import: its photos moved into logs.
      setFrame(importFrame(contents, result.contents, []));
      setHistoryOutcome(result);
      lookup.afterNaming(result.naming, result.contents);
    } catch (e) {
      onError(errorReport("Couldn't import the location history", e));
    } finally {
      setProgress(undefined);
    }
  };

  // The save is work the update notice waits for; the open panel is not. A failed save leaves the
  // trip, on screen and as saved, as it was, and the panel open to try again.
  const addPlace = async (added: AddedPlace, controls: ScreenControls) => {
    const made = addPlaceLog(contents, added, services.newIds(), Date.now());
    // A point picked on the map and saved without a name is owed a lookup (photo-import.md, "Looking up names"); one read from a link or coordinates is not.
    const result = added.picked ? { ...made, contents: owePickedPoints(contents, made.contents) } : made;
    let saved: TripContents;
    try {
      saved = await track(services.store.save({ contents: result.contents, unknown: trip.file.unknown }, contents));
    } catch (e) {
      onError(errorReport("Couldn't save the place", e));
      return;
    }
    setTrip({ ...trip, file: { ...trip.file, contents: saved } });
    setAddingPlace(undefined);
    controls.goTo(result.log.id);
  };

  // The same one save as any add: nothing else can change the trip while the sheet is open, so the
  // points checked are applied to the trip as it is now.
  const addToFind = async (added: AddedToFind, controls: ScreenControls) => {
    const result = addLogToFind(contents, added, services.newIds().log, Date.now());
    let saved: TripContents;
    try {
      saved = await track(services.store.save({ contents: result.contents, unknown: trip.file.unknown }, contents));
    } catch (e) {
      onError(errorReport("Couldn't save the place", e));
      return;
    }
    setTrip({ ...trip, file: { ...trip.file, contents: saved } });
    setAddingPlace(undefined);
    controls.goTo(result.log.id);
  };

  // The accepted points, each with the zone at its point so a time typed in the home zone is read there.
  const applyPoints = (accepted: AcceptedPoint[]) =>
    persisted(
      (c) => applyFoundPoints(c, accepted.map((a) => ({ ...a, ...zoneField(services.zoneAt(a.lat, a.lng)) })), () => services.newIds().place),
      "Couldn't save the places",
    );

  const applyNamed = (accepted: AcceptedName[]) => persisted((c) => applyNames(c, accepted), "Couldn't save the names");

  // spec/features/trips.md, "Exporting a trip": the device's way of saving downloads saves the file,
  // and the export is work until it says the file is saved.
  // One save of the trip for an edit: the work is tracked as any save of the trip is, and a failed
  // save leaves the trip, on screen and as saved, as it was, reported as itself. Gives the trip as
  // saved, or undefined when it failed.
  const persist = async (change: (contents: TripContents) => TripContents, what: string, photoFiles?: PhotoId[]): Promise<TripContents | undefined> => {
    try {
      const file = { contents: change(contents), unknown: trip.file.unknown };
      const saved = await track(photoFiles ? services.store.saveWithPhotoTimes(file, photoFiles, services.writeCopy, contents) : services.store.save(file, contents));
      setTrip({ ...trip, file: { ...trip.file, contents: saved } });
      return saved;
    } catch (e) {
      onError(errorReport(what, e));
      return undefined;
    }
  };
  /** `persist` for what only asks whether the save worked. */
  const persisted = async (change: (contents: TripContents) => TripContents, what: string) => (await persist(change, what)) !== undefined;
  // The lookup reads `latest`, which `persist` leaves stale until the next render, so it is set
  // here, and only once the marks are saved: a failed save asks nothing.
  const lookUpAgain = async (only?: ReadonlySet<PlaceId>) => {
    const marked = await persist((c) => markToLookUpAgain(c, only), "Couldn't save the change");
    if (!marked) return;
    latest.current = { ...trip, file: { ...trip.file, contents: marked } };
    setTrip(latest.current);
    // The user asks afresh, so what was kept for these places goes first.
    await pointsOfInterest.forget(placesOwedLookup(marked).filter((p) => only?.has(p.id) ?? true));
    lookup.lookAgain(only);
  };
  const newIds = { newPlace: () => services.newIds().place, newLog: () => services.newIds().log };
  // The copies of photos the edit adds are written before trip.json, as an import's are, so a save
  // that fails leaves the trip as it was; copies already written are reused when saving again,
  // their names coming from their content.
  const saveEdit = async (edit: LogEdit, pixels: Map<string, Blob>): Promise<boolean> => {
    try {
      const next = owePickedPoints(contents, editLog(contents, edit, newIds, Date.now()));
      const before = new Set(contents.photos.map((p) => p.id));
      const copies = new Map<PhotoId, Blob>();
      const saved = await track((async () => {
        for (const photo of next.photos) {
          if (before.has(photo.id)) continue;
          const source = pixels.get(photo.contentHash);
          if (!source) throw new Error(`no pixels read for photo ${photo.id}`);
          const copy = await services.writeCopy(source, photo);
          await services.store.savePhoto(photo, copy);
          copies.set(photo.id, copy);
        }
        // Photos the edit removed go with the same save, their files once trip.json is written.
        const kept = new Set(next.photos.map((p) => p.id));
        return services.store.saveRemovingPhotos({ contents: next, unknown: trip.file.unknown }, contents.photos.filter((p) => !kept.has(p.id)), contents);
      })());
      const photos = { ...trip.photos };
      for (const [id, copy] of copies) photos[id] = urls.make(copy);
      setTrip({ file: { ...trip.file, contents: saved }, photos });
      return true;
    } catch (e) {
      onError(errorReport("Couldn't save the log", e));
      return false;
    }
  };

  // Every photo of the camera with a time from the photo moves, so its file's name and copy follow.
  const moveClock = async (camera: string, offsetMinutes: number) => {
    const moved = contents.photos.filter((p) => p.camera === camera && p.timeSource === "metadata").map((p) => p.id);
    if (await persist((c) => correctClock(c, camera, offsetMinutes, Date.now()), "Couldn't save the correction", moved)) setClocks(undefined);
  };

  const exportTrip = async () => {
    try {
      await downloadTrip(services.store, contents.trip.id, exportFileName(contents.trip.name, timeline(contents.logs)[0]?.date), services.saveDownload);
    } catch (e) {
      onError(errorReport("Couldn't export the trip", e));
    }
  };

  // Work is running on the trip: what saves it waits.
  const working = busy || progress !== undefined || reading;
  const waiting = working || addingPlace !== undefined || editing || finding || choosing;
  const held = sharing || covering || addingPlace !== undefined || editing || finding || choosing || renamingTrip || renaming !== undefined || clocks !== undefined || joined !== undefined;
  useEffect(() => {
    onHeld(held);
    return () => { onHeld(false); };
  }, [held]);
  // Looks up names for the places owed a lookup while this trip is open (photo-import.md, "Looking up names").
  const lookup = useNameLookup({ latest, setTrip, services: { ...services, pointsOfInterest }, lookUpAutomatically: looksUpNames, working, track, inTurn, onError }, contents);

  // A city the app fills in is saved with its place, and is no edit of it (spec/features/sync.md, "Conflicts").
  const saveCity = (placeId: PlaceId, city: PlaceCity) => {
    inTurn(async () => {
      const current = latest.current;
      const before = current.file.contents;
      const written = await track(services.store.save({ contents: setPlaceCity(before, placeId, city), unknown: current.file.unknown }, before));
      latest.current = { ...current, file: { ...current.file, contents: written } };
      setTrip(latest.current);
    }).catch((e: unknown) => { onError(errorReport("Couldn't save the city", e)); });
  };

  // The note "Removed from to do", with its Undo, for the places last dismissed from the list: one,
  // or those of a group's row. Its seconds count from when work ends, so it is not gone before
  // Undo, which waits for the work, can be used. A later dismissal replaces it.
  const [removed, setRemoved] = useState<{ placeId: PlaceId; lookUp: boolean }[]>();
  useEffect(() => {
    if (removed === undefined || working) return;
    const timer = setTimeout(() => { setRemoved(undefined); }, REMOVED_NOTE_MS);
    return () => { clearTimeout(timer); };
  }, [removed, working]);
  const dismiss = async (placeIds: PlaceId[]) => {
    const places = placeIds.map((placeId) => ({ placeId, lookUp: contents.places.find((p) => p.id === placeId)?.lookUp === true }));
    if (!(await persist((c) => markGroupNoNameNeeded(c, placeIds), "Couldn't save the change"))) return;
    setGrouped(undefined);
    setRemoved(places);
  };
  // Puts the places back as they were. One that was owed a lookup is asked about at once; the lookup
  // reads `latest`, which `persist` leaves stale until the next render, so it is set here.
  const undoRemoved = async () => {
    if (removed === undefined) return;
    const restored = await persist(
      (before) => removed.reduce((c, { placeId, lookUp }) => clearNoNameNeeded(c, placeId, lookUp ? { lookUp: true } : undefined), before),
      "Couldn't save the change",
    );
    if (!restored) return;
    setRemoved(undefined);
    // Undo is no request to look anything up, so with automatic lookups Off it only restores the mark.
    if (!looksUpNames() || !removed.some((r) => r.lookUp)) return;
    latest.current = { ...trip, file: { ...trip.file, contents: restored } };
    setTrip(latest.current);
    lookup.lookAgain();
  };

  // The note after Ungroup or "Remove from group", with the groups its Undo puts back. It is the
  // trip page's note, so it and the others replace each other, and it goes when choosing starts, so
  // a stop cannot be grouped again before Undo.
  const [grouped, setGrouped] = useState<{ words: string; previous: Group[] | undefined; restoreView: () => void }>();
  useEffect(() => {
    if (grouped === undefined || working) return;
    const timer = setTimeout(() => { setGrouped(undefined); }, REMOVED_NOTE_MS);
    return () => { clearTimeout(timer); };
  }, [grouped, working]);
  const found = lookup.foundNote !== undefined;
  useEffect(() => {
    if (found) setGrouped(undefined);
  }, [found]);
  const saveGroups = async (next: TripContents, undo?: { words: string; restoreView: () => void }) => {
    if (!(await persist(() => next, "Couldn't save the group"))) return false;
    if (undo) {
      setDeleted(undefined);
      setRemoved(undefined);
      setGrouped({ ...undo, previous: contents.groups });
    }
    return true;
  };
  const undoGroups = async () => {
    if (grouped === undefined) return;
    if (!(await persist((c) => restoreGroups(c, grouped.previous), "Couldn't save the group"))) return;
    grouped.restoreView();
    setGrouped(undefined);
  };
  const startChoosing = (first?: LogId) => {
    setGrouped(undefined);
    setMerging({ chosen: new Set(first === undefined ? [] : [first]) });
  };
  const toggleChosen = (id: LogId): Refused | undefined => {
    if (!merging) return undefined;
    const { chosen, drawn } = merging;
    if (!drawn) {
      const next = new Set(chosen);
      if (!next.delete(id)) next.add(id);
      setMerging({ chosen: next });
      return undefined;
    }
    const order = timeline(contents.logs).flatMap((day) => day.entries.map((e) => e.log.id));
    const tap = runTap(order, order.filter((x) => chosen.has(x)), id);
    if ("refused" in tap) return tap.refused;
    // A log ticked by hand has no tag, also one that carried it before.
    const between = new Set(drawn.between);
    if (!chosen.has(id)) between.delete(id);
    setMerging({ chosen: new Set(tap.ticked), drawn: tap.ticked.length > 0 ? { ...drawn, between } : undefined });
    return undefined;
  };

  const languageChooser = useLanguageChooser(onError);

  // The list closed to show a row's log. Its step goes when nothing is left on it, when an import
  // starts, and when something that is not a layer opens (spec/features/timeline.md, "Layout").
  const { away, setAway, memory } = useTodoAway(
    showTodo || todoBehind,
    todo === 0 || progress !== undefined || addingPlace !== undefined || renamingTrip || renaming !== undefined
      || confirmDelete || showKept || installSteps || languageChooser.open || outcome !== undefined || historyOutcome !== undefined,
  );
  // Also how the list comes back from a log it showed, in the step it kept.
  const openTodoList = () => {
    setAway(false);
    setShowTodo(true);
  };

  const cardSize = useCardSize(onError);
  const nameLookup = useNameLookupSetting(onError);
  const menu = ({ arrangement }: ScreenControls) => (<>
    {/* Gone while logs are chosen to merge, like To do: the map keeps only Draw (map.md, "Lasso"). */}
    {!choosing && <ShareButton trip={view} onCity={saveCity} onError={onError} sharing={shareStage} onSharing={setShareStage} />}
    <Menu
      label={words.trip.menu}
      icon={<MoreIcon />}
      className="trip-menu"
      buttonClassName="trip-menu-button"
      itemsClassName="add-menu trip-menu-items"
      items={[
        // Choosing logs also deletes and groups them, so one log is enough (timeline.md, "Choosing logs", "Starting").
        { label: words.trip.selectLogs, disabled: waiting || showTodo || contents.logs.length === 0, onChoose: () => { startChoosing(); } },
        { label: words.trip.cameraClocks, disabled: choosing, onChoose: () => { setClocks({ kind: "list" }); } },
        { label: words.trip.importHistory, disabled: waiting, onChoose: () => { historyPicker.current?.click(); } },
        ...(kept ? [{ label: keptLabel(kept, language), onChoose: () => { setShowKept(true); } }] : []),
        // Beside the card size row, which stays just before "Rename trip".
        languageChooser.item,
        ...cardSize.items(arrangement),
        ...nameLookup.items,
        { label: words.trip.rename, disabled: waiting || showTodo, onChoose: () => { setRenamingTrip(true); } },
        { label: words.trip.export, onChoose: () => { void track(exportTrip()); } },
        { label: words.trip.delete, disabled: busy || choosing, onChoose: () => { setConfirmDelete(true); } },
        ...(installHint
          ? [{ label: installHint === "get-android-app" ? words.install.getApp(brands.android) : words.install.install, onChoose: () => { if (installHint === "prompt") void promptInstall(); else setInstallSteps(true); } }]
          : []),
      ]}
    />
    {languageChooser.dialog}
  </>);

  const tools = (
    <>
      {todo > 0 && progress === undefined && !choosing && (
        <button type="button" className="todo-button" disabled={editing || finding} onClick={openTodoList}>{words.trip.toDoCount(todo)}</button>
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          // Cleared so choosing the same files again still starts an import.
          e.target.value = "";
          if (files.length > 0) void track(importFiles(files));
        }}
      />
      {/* No `accept`: a phone's picker hides GPX files when asked for them by type (spec/features/location-history.md). */}
      <input
        ref={historyPicker}
        type="file"
        hidden
        onChange={(e) => {
          const [file] = e.target.files ?? [];
          // Cleared so choosing the same file again still starts an import.
          e.target.value = "";
          if (file) void track(importHistory(file));
        }}
      />
    </>
  );

  // Nothing is dropped while work runs, "Add a place" is open or a dialog covers the screen.
  const dialogOpen = sharing || outcome !== undefined || historyOutcome !== undefined || confirmDelete || renamingTrip || showKept || installSteps || languageChooser.open || clocks !== undefined;
  // Asked again once a drop's folders are read, by when the screen may have changed.
  const accepting = useRef(false);
  accepting.current = !(busy || progress !== undefined || addingPlace !== undefined || editing || finding || choosing || dialogOpen);
  const flow = useRef<ReturnType<typeof createDropFlow>>(undefined);
  const start = useRef<(found: DroppedFiles) => void>(() => undefined);
  start.current = ({ files, errors }) => { void track(importFiles(files, errors)); };
  flow.current ??= createDropFlow({ canTake: () => accepting.current, setReading, start: (found) => { start.current(found); } });
  const dropFlow = flow.current;
  const add = {
    onImport: () => { picker.current?.click(); },
    onAddPlace: () => { setAddingPlace({}); },
    // While a place is being added nothing else is, so the two never save over each other.
    waiting,
    onDrop: waiting || dialogOpen ? undefined : dropFlow,
  };

  const back = (
    <button type="button" className="back-button" aria-label={words.trip.back} onClick={onBack}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
  );

  // The back button on the page's own layers (spec/features/timeline.md, "Layout").
  const closeLayer = (layer: PageLayer): boolean => {
    switch (layer) {
      case "todo":
        if (closesDialogFirst()) return false;
        // Back from a shown log returns to the list, which then needs its step again.
        if (away) {
          openTodoList();
          return false;
        }
        setShowTodo(false);
        setTodoBehind(false);
        setLocations(undefined);
        return true;
      case "clock":
        setClocks(undefined);
        return true;
      case "same-place":
        setJoining(undefined);
        return true;
      case "share":
        setShareStage(undefined);
        return true;
      case "share-layout":
        setShareStage({});
        return true;
      case "assistant": {
        const closed = escapeCloses(sheetClosed);
        if (closed) closedByBack.current = true;
        return closed;
      }
    }
  };

  // What a log's edit form does about its place's "To do" box.
  const todoInEdit: TodoInEdit = {
    lookup: lookup.status,
    offersLookUp: lookup.offersLookUp,
    count: todo,
    // Not `waiting`, which holds for the open form itself.
    working,
    onName: (placeId, providerId) => { void persist((c) => nameFromCandidate(c, placeId, providerId), "Couldn't save the name"); },
    onLookUp: (placeId) => { void lookUpAgain(new Set([placeId])); },
    // Unlike the list's, the box shows its own state and no note; its Undo owes no lookup.
    onNoNameNeeded: (placeId) => { void persist((c) => markNoNameNeeded(c, placeId), "Couldn't save the change"); },
    onUndoNoName: (placeId) => { void persist((c) => clearNoNameNeeded(c, placeId), "Couldn't save the change"); },
    // The form has closed. As after back from what the list opened, a list put behind comes back
    // with its step; otherwise the list opens with one of its own.
    onSeeAll: () => {
      closedByBack.current = true;
      openTodoList();
    },
  };

  // Shown once the device has said what it lets the import know, since the list's words for a
  // removed location depend on it.
  const panel = progress ? <ImportProgress stage={progress} /> : showTodo && locations ? (controls: ScreenControls) => (
    <TodoList
      tripName={contents.trip.name}
      logs={contents.logs}
      places={contents.places}
      toName={toName}
      toFind={toFind}
      photos={shown}
      cameraRows={clockRows}
      locations={locations}
      lookup={lookup.status}
      onView={controls.viewRun}
      memory={memory}
      picking={controls.picking}
      onShow={(logId) => {
        // `locations` is kept, so the list is there at once on the way back.
        setShowTodo(false);
        setAway(true);
        controls.show(logId);
      }}
      actions={{
        contents,
        controls,
        waiting: working,
        onGap: (minutes) => { void persist((c) => regroupUnplaced(c, minutes, Date.now()), "Couldn't save the change"); },
        onPlace: (logId: LogId, choice: PlaceChoice) => { void persist((c) => owePickedPoints(c, placeLog(c, logId, choice, services.newIds().place)), "Couldn't save the place"); },
        places: services,
        onPlaceRow: (rowId: LogId, choice: PlaceChoice) => { void persist((c) => owePickedPoints(c, placeRow(c, rowId, choice, services.newIds().place)), "Couldn't save the place"); },
        onLookAgain: () => { lookup.lookAgain(); },
        offersLookUp: lookup.offersLookUp,
        onLookUpAgain: () => { void lookUpAgain(); },
        onNamePlaces: () => {
          putTodoBehind();
          setSheet("name");
        },
        onFindPoints: () => {
          putTodoBehind();
          setSheet("find");
        },
        onConfirmTime: (logId) => { void persist((c) => confirmTime(c, logId), "Couldn't save the change"); },
        onConfirmEstimates: (logId) => { void persist((c) => confirmEstimates(c, logId), "Couldn't save the change"); },
        onNameFromCandidate: (placeId, providerId) => { void persist((c) => nameFromCandidate(c, placeId, providerId), "Couldn't save the name"); },
        onNoNameNeeded: (placeIds) => { void dismiss(placeIds); },
        onKeepApart: (placeId) => { void persist((c) => keepApart(c, placeId), "Couldn't save the change"); },
        onSamePlace: setJoining,
        onCorrectClock: (camera) => { setClocks({ kind: "correct", camera }); },
        onClockIsRight: (camera) => { void persist((c) => correctClock(c, camera, 0, Date.now()), "Couldn't save the change"); },
        onImportHistory: () => { historyPicker.current?.click(); },
        onEditLog: (logId) => {
          putTodoBehind();
          controls.startEdit(logId);
        },
      }}
      onBack={() => { setShowTodo(false); setLocations(undefined); }}
    />
  ) : undefined;

  // One point, asked as the to-do list asks, with its longer wait (spec/features/map.md, "A service that does not answer").
  const nearby: Nearby = async (point, signal, afresh) => {
    if (afresh) await pointsOfInterest.forget([point]);
    return (await pointsOfInterest.nearEach([point], { names: services.names }, signal))[0] ?? [];
  };

  return (
    <ShareContext value={keptShare}>
      <PreferPhotos.Provider value={photos.prefer}>
        <TripScreen
          trip={view}
          cardSize={cardSize.size}
          tools={tools}
          menu={menu}
          panel={panel}
          back={back}
          layers={{
            below: showTodo || todoBehind || away ? ["todo"] : [],
            above: [...clocks ? ["clock" as const] : [], ...joined ? ["same-place" as const] : [], ...sheet ? ["assistant" as const] : [], ...sharingLayers(shareStage)],
            close: closeLayer,
            onBackClosed: () => { closedByBack.current = true; },
          }}
          add={add}
          edit={{ contents, waiting: working || addingPlace !== undefined || finding, onSave: saveEdit, onCover: (target, photo) => { void persisted((c) => chooseCover(c, target, photo, Date.now()), "Couldn't save the cover"); }, readPhoto: services.readPhoto, makeUrl: (blob) => urls.make(blob), onError, onEditing: setEditing, onCovering: setCovering, nearby, todo: todoInEdit, places: services }}
          rename={{ onRename: setRenaming, waiting: working || finding }}
          merge={{
            contents,
            chosen: merging?.chosen,
            drawn: merging?.drawn,
            start: startChoosing,
            toggle: toggleChosen,
            take: (ticked, drawn) => { setMerging({ chosen: new Set(ticked), drawn }); },
            clear: () => { setMerging({ chosen: new Set() }); },
            end: () => { setMerging(undefined); },
            // One plain save: photo files keep their names, which follow each photo's own time.
            save: (ids, keep, time) => {
              const merged = mergeLogs(contents, ids, keep, time).contents;
              return persisted(() => merged, "Couldn't merge the logs");
            },
            // Logs and their photos go in one save; the files go once trip.json is written.
            delete: async (ids) => {
              try {
                const result = deleteLogs(contents, ids);
                const saved = await track(services.store.saveRemovingPhotos({ contents: result.contents, unknown: trip.file.unknown }, result.photos, contents));
                setTrip({ ...trip, file: { ...trip.file, contents: saved } });
                setGrouped(undefined);
                setDeleted({ logs: ids.length });
                return true;
              } catch (e) {
                onError(errorReport("Couldn't delete the logs", e));
                return false;
              }
            },
            // As "Select logs…" waits.
            canStart: !waiting && !showTodo && !todoBehind,
            working,
          }}
          groups={{ newId: () => services.newIds().group, nearby, save: saveGroups }}
          frame={frame}
          overlay={addingPlace ? (controls) => (
            <AddPlace
              contents={contents}
              controls={controls}
              services={services}
              at={addingPlace.at}
              onAdd={(added) => addPlace(added, controls)}
              onAddToFind={(added) => addToFind(added, controls)}
              onClose={() => { setAddingPlace(undefined); }}
            />
          ) : sheet === "find" ? (controls) => (
            <FindPoints mode="find" contents={contents} controls={controls} working={working} onApply={applyPoints} onClose={closeSheet} />
          ) : sheet === "name" ? (controls) => (
            <FindPoints mode="name" contents={contents} controls={controls} working={working} onApply={applyNamed} onClose={closeSheet} />
          ) : undefined}
          // As "Add a place" from the add menu: not while other work runs or the panel is open, where
          // the preview is dragged instead (spec/features/map.md, "Adding a place on the map").
          onAddAt={busy || addingPlace || editing || finding || choosing ? undefined : (at) => { setAddingPlace({ at }); }}
          notes={<>
            {deleted !== undefined && <p className="found-note" role="status">{deletedNote(deleted.logs)}</p>}
            {lookup.foundNote !== undefined && (
              <p className="found-note" role="status">{`Found names for ${String(lookup.foundNote)} ${plural(lookup.foundNote, "place", "places")}`}</p>
            )}
            {grouped !== undefined && (
              <p className={lookup.foundNote === undefined ? "found-note undo-note" : "found-note undo-note above-found"} role="status">
                <span>{grouped.words}</span>
                <button type="button" className="link-button" disabled={working} onClick={() => { void undoGroups(); }}>Undo</button>
              </p>
            )}
            {removed !== undefined && (
              <p className={lookup.foundNote === undefined ? "found-note undo-note" : "found-note undo-note above-found"} role="status">
                <span className="undo-note-text">Removed from to do</span>
                <button type="button" className="link-button" disabled={working} onClick={() => { void undoRemoved(); }}>Undo</button>
              </p>
            )}
          </>}
        />
        {renamingTrip && (
          <RenameTripDialog
            name={contents.trip.name}
            busy={working}
            onCancel={() => { setRenamingTrip(false); }}
            onSave={(name) => {
              void persist((c) => renameTrip(c, name), "Couldn't rename the trip").then((saved) => { if (saved) setRenamingTrip(false); });
            }}
          />
        )}
        {renaming !== undefined && (
          <RenamePlace
            name={contents.places.find((p) => p.id === renaming)?.name ?? ""}
            logs={logsAtPlace(contents, renaming)}
            onRename={(name) => {
              const id = renaming;
              setRenaming(undefined);
              void persist((c) => renamePlace(c, id, name), "Couldn't rename the place");
            }}
            onClose={() => { setRenaming(undefined); }}
          />
        )}
        {clocks?.kind === "list" && (
          <CameraClocksDialog
            cameras={cameraList}
            onChoose={waiting ? undefined : (camera) => { setClocks({ kind: "correct", camera }); }}
            onClose={() => { setClocks(undefined); }}
          />
        )}
        {clocks?.kind === "correct" && (
          <CorrectClockDialog
            contents={contents}
            camera={clocks.camera}
            waiting={waiting}
            onMove={(offset) => { void moveClock(clocks.camera, offset); }}
            onClose={() => { setClocks(undefined); }}
          />
        )}
        {joined && (
          <SamePlaceDialog
            row={joined}
            logs={contents.logs}
            working={working}
            onCancel={() => { setJoining(undefined); }}
            onConfirm={(keep) => {
              setJoining(undefined);
              void persist((c) => joinPlaces(c, joined.place.id, keep), "Couldn't save the change");
            }}
          />
        )}
        {confirmDelete && (
          <DeleteTripDialog
            name={contents.trip.name}
            synced={synced}
            from={keptFrom}
            busy={busy}
            onCancel={() => { setConfirmDelete(false); }}
            onExport={() => { void track(exportTrip()); }}
            onDelete={() => { void onDelete(); }}
          />
        )}
        {showKept && kept && <KeptHistoryDialog kept={kept} busy={working} onForget={forgetHistory} onClose={() => { setShowKept(false); }} />}
        {installSteps && installHint && installHint !== "prompt" && <InstallDialog hint={installHint} onClose={() => { setInstallSteps(false); }} />}
        {outcome && (
          <ImportSummary
            outcome={outcome}
            locations={locations ?? "lost-on-this-device"}
            todo={addsTodo(outcome.contents.logs, outcome.contents.photos, (id) => outcome.copies.has(id)) || outcome.naming.toName > 0 || (outcome.naming.toCheck ?? 0) > 0 || newCamera ? todo : 0}
            onClose={() => { setOutcome(undefined); setFrame(undefined); }}
            onOpenTodo={() => {
              setOutcome(undefined);
              setFrame(undefined);
              setShowTodo(true);
            }}
            onImportHistory={outcome.summary.toPlace > 0 && !working ? () => { historyPicker.current?.click(); } : undefined}
          />
        )}
        {historyOutcome && (
          <HistorySummary
            outcome={historyOutcome}
            todo={todo}
            busy={working}
            onForget={forgetHistory}
            onClose={() => { setHistoryOutcome(undefined); setFrame(undefined); }}
            onOpenTodo={() => {
              setHistoryOutcome(undefined);
              setFrame(undefined);
              setShowTodo(true);
            }}
          />
        )}
      </PreferPhotos.Provider>
    </ShareContext>
  );
}

/** Presses Escape and says whether that closed what sets `closed` when it closes. */
function escapeCloses(closed: { current: boolean }): boolean {
  closed.current = false;
  escape();
  return closed.current;
}

/** A zone as the optional field of an accepted point: nothing when the browser does not know the zone. */
const zoneField = (zone: Zone | undefined) => (zone ? { zone } : {});
