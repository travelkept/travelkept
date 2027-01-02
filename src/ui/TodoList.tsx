import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PhotoLocations } from "../platform";
import { cardTimeRange, countsForNaming, estimateRowPlaceToName, nameRowsByGroup, placeChoices, placesToCheck, placesToLookUpAgain, timeline, type Group, type Log, type LogId, type NameItem, type Photo, type PhotoId, type Place, type PlaceChoice, type PlaceId, type ToFindRow, type TodoReason, type TripContents } from "../domain";
import type { CameraRow } from "./camera-rows";
import { dayColor, formatDate, formatTime, formatTimes } from "./format";
import { gapHint, gapOptions } from "./gap-options";
import { placeName, titleOf } from "./log-parts";
import { earlierFirst } from "./place-pair";
import { CandidateChips } from "./CandidateChips";
import type { Language } from "./language";
import { useLanguage, useWords } from "./language-context";
import { LookupLine } from "./LookupLine";
import type { LookupStatus } from "./lookup-schedule";
import { nameStateWords } from "./name-state";
import { pickedChoice, searchedNewPlace } from "./edit-draft";
import { OpenInMaps } from "./OpenInMaps";
import { ChoosePlace } from "./PlaceDialogs";
import type { PlaceServices } from "./PlaceSearchField";
import type { PhotoRun } from "./PhotoViewer";
import { usePreferredPhotos } from "./preferred-photos";
import type { ShownPhoto } from "./shown-photos";
import { leftWords, type TodoLeft } from "./todo-words";
import type { TodoMemory } from "./use-todo-away";
import { visitLines } from "./visit-lines";
import type { ScreenControls } from "./TripScreen";
import { wordsFor, type Words } from "./words";

type PhotosByLog = Partial<Record<LogId, readonly ShownPhoto[]>>;

/** What the list's rows can do; absent where the list is only for reading. */
export interface TodoActions {
  contents: TripContents;
  controls: ScreenControls;
  /** The trip has work running: every action waits. */
  waiting: boolean;
  onGap: (minutes: number) => void;
  onPlace: (logId: LogId, choice: PlaceChoice) => void;
  /** Gives every log of a place to find's row the place (by the row's id). */
  onPlaceRow: (rowId: LogId, choice: PlaceChoice) => void;
  /** What "Give it a place"'s search field asks (spec/features/photo-import.md, "Dealing with the to-do list", "No place"). */
  places: PlaceServices;
  /** Closes the list and opens "Find points with an assistant". */
  onFindPoints: () => void;
  /** Opens the picker for a location history file, which places the photos without a place. */
  onImportHistory: () => void;
  onConfirmTime: (logId: LogId) => void;
  onConfirmEstimates: (logId: LogId) => void;
  /** Closes the list and opens the log's edit form: for its time, or to name its place by typing. */
  onEditLog: (logId: LogId) => void;
  /** "Look again now": looks up every place owed a lookup at once and starts the schedule again. */
  onLookAgain: () => void;
  /** No lookup of the places owed one is running or due by itself, so "Look up again" may be offered. */
  offersLookUp: boolean;
  /** Marks every place with no candidates as owed a lookup, then looks them up. */
  onLookUpAgain: () => void;
  /** Closes the list and opens "Name places with an assistant". */
  onNamePlaces: () => void;
  /** Names a place after one of its candidates, by the provider's identifier. */
  onNameFromCandidate: (placeId: PlaceId, providerId: string) => void;
  /** Says places need no name: one, or those of a group's row. They leave the list. */
  onNoNameNeeded: (placeIds: PlaceId[]) => void;
  /** Says a place kept apart is rightly apart: its row leaves the list. */
  onKeepApart: (placeId: PlaceId) => void;
  /** Asks which name to keep before joining a place kept apart with the other. */
  onSamePlace: (placeId: PlaceId) => void;
  /** Opens a camera's correction, at the suggestion. */
  onCorrectClock: (camera: string) => void;
  /** Records that a camera's clock is right, a correction of none. */
  onClockIsRight: (camera: string) => void;
}

/**
 * The groups of the list, in the order shown; a reason a newer app wrote goes in the plain one. The
 * "Estimated place" group is not a reason an import leaves but photos it placed by estimate that
 * the user has not confirmed.
 */
type GroupKey = TodoReason | "estimated";
const groups: { key: GroupKey; title: (words: Words["todo"]) => string }[] = [
  { key: "no-place", title: (words) => words.noPlace },
  { key: "time-from-file", title: (words) => words.timeMayBeWrong },
  { key: "estimated", title: (words) => words.estimatedPlace },
  { key: "other", title: (words) => words.title },
];

/**
 * Why a log is on the list, in words, never only as a badge: one line per reason its photos have.
 * Photos without a place say whether the device removed their location or they never had one.
 */
function why(language: Language, reason: TodoReason, photos: readonly ShownPhoto[], locations: PhotoLocations): string[] {
  const words = wordsFor(language).todo;
  switch (reason) {
    case "no-place": {
      const stripped = photos.some((p) => p.coords === "stripped");
      const absent = photos.length === 0 || photos.some((p) => p.coords !== "stripped");
      return [...(stripped ? [locations === "kept" ? words.removedOnTheWay : words.removedByPhone] : []), ...(absent ? [words.noLocation] : [])];
    }
    case "time-from-file":
      return [words.fileTime];
    case "other":
      return [words.newerVersion];
  }
}

/**
 * How a log's estimated photos were placed, one line per way, so a log estimated both ways says
 * both (spec/features/location-history.md, "Marks"); photos placed from a time the user set say
 * so too (photo-import.md, "Estimated place"). A mark a newer app wrote counts with the photos'
 * neighbours, as before.
 */
function estimateLines(language: Language, estimated: readonly ShownPhoto[], of: number, place: string): string[] {
  const words = wordsFor(language).todo;
  const fromHistory = estimated.filter((p) => p.estimated === "history").length;
  const fromSetTime = estimated.filter((p) => p.estimated === "set-time").length;
  const fromNeighbours = estimated.length - fromHistory - fromSetTime;
  return [
    ...(fromNeighbours > 0 ? [words.byNeighbours(fromNeighbours, of, place)] : []),
    ...(fromSetTime > 0 ? [words.bySetTime(fromSetTime, of, place)] : []),
    ...(fromHistory > 0 ? [words.byHistory(fromHistory, of, place)] : []),
  ];
}

/**
 * A row's time, as its log's card gives it (spec/features/timeline.md, "Logs in the timeline"): a
 * file's time never stretches it, and a time the user set stands alone.
 */
function rowTimes(language: Language, log: Log, own: readonly ShownPhoto[]): string {
  const { start, end } = cardTimeRange(log, own);
  return end ? formatTimes(language, start, end) : formatTime(language, { time: start });
}

/** Names the rows that back returns focus to; built here, since these are no words to translate. */
const rowKeys = {
  find: (id: LogId) => `find:${id}`,
  group: (id: Group["id"]) => `group:${id}`,
  name: (id: PlaceId) => `name:${id}`,
  camera: (camera: string) => `camera:${camera}`,
};

const onList = (log: Log) => (log.todo ?? []).length > 0;
/** A log with a place to find is on the list, in a group of its own, though it has no reason. */
const toFindLog = (log: Log) => log.toFind !== undefined && log.placeId === undefined;
const estimatedIn = (photos: readonly ShownPhoto[]) => photos.filter((p) => p.estimated !== undefined);

/** Whether an import put any of the photos it added, those `isNew` names, on the list. */
export function addsTodo(logs: readonly Log[], photos: readonly Photo[], isNew: (id: PhotoId) => boolean): boolean {
  const listed = new Set(logs.filter(onList).map((l) => l.id));
  return photos.some((p) => isNew(p.id) && listed.has(p.logId));
}

/**
 * Whether a log is at a place to name, holds photos and has no title of its own: only such logs count for a place's row, are
 * marked, and have their photos counted (spec/features/photo-import.md, "Dealing with the to-do
 * list", "Name places"). A log written by hand there never is.
 */
const atPlaceToName = (log: Log, toName: ReadonlySet<PlaceId>, photos: PhotosByLog) =>
  log.placeId !== undefined && toName.has(log.placeId) && countsForNaming(log, (photos[log.id]?.length ?? 0) > 0);

/**
 * How many photos `logs` put on the list: counts of things to do count photos
 * (spec/features/photo-import.md, "After import"). A listed log without photos counts once, so
 * the list stays reachable.
 */
function photoCount(logs: readonly Log[], photos: PhotosByLog): number {
  return logs.reduce((n, l) => n + Math.max(1, photos[l.id]?.length ?? 0), 0);
}

/**
 * How many photos are on the to-do list: those, the estimated ones not yet confirmed, those at
 * places to name, those at places to check, `toCheck`, and the photos of the cameras whose clock may
 * be wrong, `cameraPhotos`. A photo counts once, whatever else it is listed for.
 */
export function todoCount(logs: readonly Log[], photos: PhotosByLog, toName: ReadonlySet<PlaceId>, cameraPhotos: ReadonlySet<PhotoId>, toCheck: ReadonlySet<PlaceId> = new Set()): number {
  const left = todoLeft(logs, photos, toName, cameraPhotos, toCheck);
  return left.photos + left.places;
}

/** What `todoCount` counts, apart: the photos, and the logs on the list without photos, each a place. */
function todoLeft(logs: readonly Log[], photos: PhotosByLog, toName: ReadonlySet<PlaceId>, cameraPhotos: ReadonlySet<PhotoId>, toCheck: ReadonlySet<PlaceId>): TodoLeft {
  const counted = new Set<PhotoId>(cameraPhotos);
  let withoutPhotos = 0;
  for (const l of logs) {
    const own = photos[l.id] ?? [];
    // A log on the list with no photos (one a newer app wrote) counts as one.
    if ((onList(l) || toFindLog(l)) && own.length === 0) withoutPhotos += 1;
    const atCheck = l.placeId !== undefined && toCheck.has(l.placeId);
    for (const p of atCheck || atPlaceToName(l, toName, photos) || onList(l) || toFindLog(l) ? own : estimatedIn(own)) counted.add(p.id);
  }
  return { photos: counted.size, places: withoutPhotos };
}

/**
 * The to-do list (spec/features/photo-import.md, "After import", "Dealing with the to-do list"):
 * what the import left for the user, one row per log with all its photos, grouped by reason, each
 * group in time order, and the photos it placed by estimate. With `actions` each row has what to
 * do about it; without, the list is for reading.
 */
export function TodoList({ tripName, logs, places, toName, toFind, photos, cameraRows, locations, lookup = { kind: "idle" }, actions, onView, onShow, memory, picking, onBack }: {
  tripName: string;
  logs: Log[];
  places: readonly Place[];
  /** The places that wait for a name, in the order of their first visits. */
  toName: readonly Place[];
  /** The places to find, one row each, in the order of their first logs. */
  toFind: readonly ToFindRow[];
  photos: PhotosByLog;
  /** The cameras whose clock may be wrong, in the order of their first photos. */
  cameraRows: readonly CameraRow[];
  /** What this device lets an import know of locations, which words the reason for a removed one. */
  locations: PhotoLocations;
  /** Where looking up names stands, which the "Name places" group says; none in the demo and the read-only view. */
  lookup?: LookupStatus;
  actions?: TodoActions | undefined;
  /**
   * Opens the photo viewer on a row's photos; closing it calls the function given, which returns
   * focus to the row's photos. Opening photos changes nothing, so the demo's list has it too.
   */
  onView?: ((run: PhotoRun, returnFocus: () => void) => void) | undefined;
  /**
   * Closes the list and shows a row's log in the trip. Showing changes nothing, so it is offered
   * with or without `actions`, and never waits for work running.
   */
  onShow: (logId: LogId) => void;
  /** Where the list was scrolled and the row it was left from, kept while its step is. */
  memory: { current: TodoMemory };
  /** A point is being picked for the list: the rows' words wait. */
  picking: boolean;
  onBack: () => void;
}) {
  const language = useLanguage();
  const app = useWords();
  const words = app.todo;
  /** "Day 3 · Wed 21 Oct", as a row and the viewer on its photos say it. */
  const dayLine = ({ day, date }: { day: number; date: string }) => `${app.timeline.day(day)} · ${date}`;
  const title = (log: Log, place: Place | undefined) => titleOf(log, place, language);
  const nameOf = (place: Place | undefined) => placeName(place, language);
  // Days are numbered over the whole trip, so a row says the same day as the timeline.
  const rows = useMemo(
    () => timeline(logs).flatMap((day) => day.entries.map(({ log, dateShift }) => ({ log, day: day.number, date: formatDate(language, day.date, dateShift) }))),
    [logs, language],
  );
  const placeById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const toNameIds = useMemo(() => new Set(toName.map((p) => p.id)), [toName]);
  // The trip as the domain's naming rules ask for it; the list holds its photos by log.
  const namingTrip = useMemo(
    () => ({ places: [...places], logs, photos: logs.flatMap((l) => (photos[l.id] ?? []).map(() => ({ logId: l.id }))) }),
    [places, logs, photos],
  );
  const cameraPhotoIds = useMemo(() => new Set(cameraRows.flatMap((r) => r.photos.map((p) => p.id))), [cameraRows]);
  // Shown for reading too, as every group is; only the buttons need the list to act.
  const checks = useMemo(() => placesToCheck(namingTrip), [namingTrip]);
  const left = todoLeft(logs, photos, toNameIds, cameraPhotoIds, new Set(checks.map((c) => c.place.id)));
  // Each row's two places, the earlier first, with their first three photos and first log.
  const checkRows = checks.map((check) => ({
    ...check,
    pair: earlierFirst(check, logs),
    sides: earlierFirst(check, logs).map((place) => {
      const visits = rows.filter((r) => r.log.placeId === place.id);
      const shown = visits.flatMap((r) => photos[r.log.id] ?? []).sort((a, b) => a.time.instant - b.time.instant);
      return { place, first: visits[0]?.log, shown: shown.slice(0, 3) };
    }),
  }));
  // One row per place, with the photos of every log at it and its first visit's day and time.
  const nameRows = toName.flatMap((place) => {
    const visits = rows.filter((r) => r.log.placeId === place.id && countsForNaming(r.log, (photos[r.log.id]?.length ?? 0) > 0));
    const [first] = visits;
    if (!first) return [];
    const shown = visits.flatMap((r) => photos[r.log.id] ?? []).sort((a, b) => a.time.instant - b.time.instant);
    return [{ place, first, shown, visits: visits.map((v) => v.log) }];
  });
  // Rows of one group's stops show as one until "Name them" (spec/features/photo-import.md,
  // "Stops of a group"). The read-only list, which has no actions, shows the usual rows.
  const [named, setNamed] = useState(memory.current.named);
  const together = useMemo(() => (actions ? nameRowsByGroup(actions.contents).flatMap((item: NameItem) => (item.kind === "group" ? [item] : [])) : []), [actions]);
  const listed: ({ group?: undefined; row: (typeof nameRows)[number] } | { group: Group; logs: Log[]; places: PlaceId[] })[] = [];
  for (const row of nameRows) {
    const item = together.find((g) => !named.has(g.group.id) && g.rows.some((r) => r.id === row.place.id));
    if (!item) listed.push({ row });
    else if (!listed.some((l) => l.group === item.group)) listed.push({ group: item.group, logs: item.logs, places: item.rows.map((r) => r.id) });
  }
  const rowsIn = (key: (typeof groups)[number]["key"]) => rows.filter((r) => (key === "estimated" ? estimatedIn(photos[r.log.id] ?? []).length > 0 : onList(r.log) && r.log.todo?.includes(key)));
  // While the list is open its photos load first: every row's tiles, then what the tiles stand for.
  usePreferredPhotos("open", () => {
    const runs = [
      ...groups.flatMap(({ key }) => rowsIn(key).map((r) => (key === "estimated" ? estimatedIn(photos[r.log.id] ?? []) : photos[r.log.id] ?? []))),
      ...nameRows.map((r) => r.shown),
      ...checkRows.flatMap((r) => r.sides.map((side) => side.shown)),
      ...cameraRows.map((r) => r.photos),
    ];
    return [...runs.flatMap((run) => run.slice(0, 4)), ...runs.flat()].map((p) => p.id);
  });
  // The log, or the row of a place to find, a place is being chosen for, from "Give it a place".
  // Where focus goes when the viewer closes over a row that has left the list.
  const heading = useRef<HTMLHeadingElement>(null);
  /** The row's photos as a button opening the viewer on `photos`; none when there is nothing to open or no viewer. */
  const photosOf = (photos: readonly ShownPhoto[], title: string, subtitle?: ReactNode, caption?: PhotoRun["caption"]) => (
    <PhotoMosaic
      photos={photos}
      {...(onView && photos.length > 0 && {
        onOpen: (button: HTMLElement) => {
          onView({ title, ...(subtitle !== undefined && { subtitle }), photos, ...(caption && { caption }) }, () => { (button.isConnected ? button : heading.current)?.focus(); });
        },
      })}
    />
  );
  const groupsBox = useRef<HTMLDivElement>(null);
  // Back from a shown log, the list is as it was: its scroll, and focus on the words it was left
  // from, or on the heading when that row has left.
  useLayoutEffect(() => {
    const box = groupsBox.current;
    if (!box) return;
    box.scrollTop = memory.current.scrollTop;
    const from = memory.current.row;
    if (from === undefined) return;
    memory.current.row = undefined;
    const target = [...box.querySelectorAll<HTMLElement>("[data-row]")].find((el) => el.dataset.row === from);
    (target ?? heading.current)?.focus({ preventScroll: true });
  }, [memory]);
  /** The button laid over a row's words, which stay text of their own rather than its name. */
  const showOver = (row: string, logId: LogId, shownTitle: string, onMap: boolean) => (
    <button
      type="button"
      className="todo-show"
      data-row={row}
      aria-label={onMap ? words.showOnMap(shownTitle) : words.showInTrip(shownTitle)}
      disabled={picking}
      onClick={() => {
        memory.current.row = row;
        onShow(logId);
      }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
    </button>
  );
  const [placing, setPlacing] = useState<{ id: LogId; row: boolean }>();
  const pick = actions?.controls.pick;
  // Closing the list while picking for it stops the pick.
  useEffect(() => () => { pick?.(undefined); }, [pick]);

  const startPick = ({ id, row }: { id: LogId; row: boolean }) => {
    if (!actions || !pick) return;
    setPlacing(undefined);
    pick((picked) => {
      pick(undefined);
      (row ? actions.onPlaceRow : actions.onPlace)(id, pickedChoice(actions.contents, picked));
    }, { text: words.pickPrompt, onCancel: () => { pick(undefined); } });
  };

  return (
    <section className="todo" aria-labelledby="todo-title">
      {/* The button and the title sit side by side in the section's grid, not in a box of their
          own, so the section is the list's one container holding both. */}
      <button type="button" className="back" aria-label={words.back} onClick={onBack}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <div className="todo-title">
        <h2 id="todo-title" ref={heading} tabIndex={-1}>{words.title}</h2>
        <p>{`${leftWords(language, left)} · ${tripName}`}</p>
      </div>
      <div ref={groupsBox} className="todo-groups" onScroll={(e) => { memory.current.scrollTop = e.currentTarget.scrollTop; }}>
        {groups.map(({ key, title: heading }) => {
          const inGroup = rowsIn(key);
          if (inGroup.length === 0) return null;
          const count = key === "estimated"
            ? inGroup.reduce((n, r) => n + estimatedIn(photos[r.log.id] ?? []).length, 0)
            : photoCount(inGroup.map((r) => r.log), photos);
          return (
            <section key={key} className="todo-group">
              <h3>{`${heading(words)} · ${String(count)}`}</h3>
              {key === "no-place" && actions && <GapControl minutes={actions.contents.trip.unplacedGapMinutes} waiting={actions.waiting} onGap={actions.onGap} />}
              {key === "no-place" && actions && <button type="button" className="secondary group-button" disabled={actions.waiting} onClick={actions.onImportHistory}>{words.importHistory}</button>}
              <ul>
                {inGroup.map(({ log, day, date }) => {
                  const own = photos[log.id] ?? [];
                  const shown = key === "estimated" ? estimatedIn(own) : own;
                  const place = log.placeId ? placeById.get(log.placeId) : undefined;
                  // Only this group's reason: each group answers why the row is in it, and a log on
                  // the list for two reasons already shows in both groups.
                  const reasons = key === "estimated" ? estimateLines(language, shown, own.length, nameOf(place)) : why(language, key, own, locations);
                  const naming = key === "estimated" ? estimateRowPlaceToName(namingTrip, log.id) : undefined;
                  return (
                    <li key={log.id} className="todo-row">
                      {photosOf(shown, title(log, place), dayLine({ day, date }))}
                      <span className="todo-text">
                        <span className="todo-day">
                          <span className="day-dot" style={{ background: dayColor(day) }} aria-hidden="true" />
                          {dayLine({ day, date })}
                        </span>
                        <span className="todo-time">{rowTimes(language, log, own)}</span>
                        {reasons.map((line) => (
                          <span key={line} className="todo-why">{line}</span>
                        ))}
                        {naming && <span className="todo-why">{nameStateWords(language, naming, lookup)}</span>}
                        {showOver(`${key}:${log.id}`, log.id, title(log, place), place !== undefined)}
                      </span>
                      {actions && (
                        <span className="todo-actions">
                          {key === "no-place" && (
                            <button type="button" className="primary" disabled={actions.waiting} onClick={() => { setPlacing({ id: log.id, row: false }); }}>{words.giveItAPlace}</button>
                          )}
                          {key === "time-from-file" && (
                            <>
                              <button type="button" className="primary" disabled={actions.waiting} onClick={() => { actions.onConfirmTime(log.id); }}>{words.timeIsRight}</button>
                              <button type="button" className="secondary" disabled={actions.waiting} onClick={() => { actions.onEditLog(log.id); }}>{words.editTime}</button>
                            </>
                          )}
                          {key === "estimated" && (
                            <>
                              {naming && <CandidateChips candidates={naming.candidates ?? []} disabled={actions.waiting} onChoose={(providerId) => { actions.onNameFromCandidate(naming.id, providerId); }} />}
                              {/* The link and Confirm move as a pair, as the link and "Type a name" do on "Name places". */}
                              <span className="todo-actions-pair">
                                {naming && <OpenInMaps point={naming} className="secondary" />}
                                <button type="button" className="primary" disabled={actions.waiting} onClick={() => { actions.onConfirmEstimates(log.id); }}>{words.confirm(nameOf(place))}</button>
                              </span>
                            </>
                          )}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {toFind.length > 0 && (
          <section className="todo-group">
            {/* Counts its rows, which are places; their logs count in the to-do count (spec/features/map.md, "Places without a point"). */}
            <h3>{words.placesToFind(toFind.length)}</h3>
            <p className="todo-intro">{words.placesToFindIntro}</p>
            {actions && <button type="button" className="secondary find-points" disabled={actions.waiting} onClick={actions.onFindPoints}>{words.findPoints}</button>}
            <ul>
              {toFind.map((row) => {
                const first = rows.find((r) => r.log.id === row.id);
                const own = photos[row.id] ?? [];
                const shown = row.logs.flatMap((l) => photos[l.id] ?? []).sort((a, b) => a.time.instant - b.time.instant);
                return (
                  <li key={row.id} className="todo-row">
                    {photosOf(shown, row.name, first && dayLine(first))}
                    <span className="todo-text">
                      {first && (
                        <span className="todo-day">
                          <span className="day-dot" style={{ background: dayColor(first.day) }} aria-hidden="true" />
                          {dayLine(first)}
                        </span>
                      )}
                      <span className="todo-time">{row.logs[0] && rowTimes(language, row.logs[0], own)}</span>
                      <span className="todo-find-name">{row.name}</span>
                      {row.area && <span className="todo-why">{row.area}</span>}
                      <span className="todo-why">{app.card.noPoint}</span>
                      {showOver(rowKeys.find(row.id), row.id, row.name, false)}
                    </span>
                    {actions && (
                      <span className="todo-actions">
                        <button type="button" className="primary" disabled={actions.waiting} onClick={() => { setPlacing({ id: row.id, row: true }); }}>{words.giveItAPlace}</button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {nameRows.length > 0 && (
          <section className="todo-group">
            {/* Counts its rows, which are places; their photos count in the to-do count (spec/features/photo-import.md, "Name places"). */}
            <h3>{words.namePlaces(nameRows.length)}</h3>
            <LookupLine status={lookup} {...(actions && { onLookAgain: actions.onLookAgain, disabled: actions.waiting })} />
            {/* Not while a lookup is on its way; places merely owed one are reason to offer it. */}
            {actions && placesToLookUpAgain(actions.contents).length > 0 && actions.offersLookUp && (
              <button type="button" className="secondary group-button" disabled={actions.waiting} onClick={actions.onLookUpAgain}>{words.lookUpAgain}</button>
            )}
            {actions && <button type="button" className="secondary find-points" disabled={actions.waiting} onClick={actions.onNamePlaces}>{words.nameWithAssistant}</button>}
            <ul>
              {listed.map((entry) => {
                if (entry.group) {
                  const { group, logs: stops, places: ids } = entry;
                  const first = rows.find((r) => r.log.id === stops[0]?.id);
                  if (!first) return null;
                  const owned = stops.flatMap((l) => (photos[l.id] ?? []).map((photo) => ({ photo, log: l }))).sort((a, b) => a.photo.time.instant - b.photo.time.instant);
                  const shown = owned.map((o) => o.photo);
                  const caption = (i: number) => {
                    const at = rows.find((r) => r.log.id === owned[i]?.log.id);
                    return at && { stop: title(at.log, at.log.placeId ? placeById.get(at.log.placeId) : undefined), day: dayLine(at) };
                  };
                  const firstTitle = title(first.log, first.log.placeId ? placeById.get(first.log.placeId) : undefined);
                  return (
                    <li key={group.id} className="todo-row">
                      {photosOf(shown, group.name, undefined, caption)}
                      <span className="todo-text">
                        <span className="todo-day">
                          <span className="day-dot" style={{ background: dayColor(first.day) }} aria-hidden="true" />
                          {dayLine(first)}
                        </span>
                        <span className="todo-time">{rowTimes(language, first.log, photos[first.log.id] ?? [])}</span>
                        <span className="todo-find-name">{words.unnamedStops(group.name, stops.length)}</span>
                        {showOver(rowKeys.group(group.id), first.log.id, firstTitle, true)}
                      </span>
                      {actions && (
                        <span className="todo-actions">
                          <button type="button" className="secondary" disabled={actions.waiting} onClick={() => { actions.onNoNameNeeded(ids); }}>{words.fineAsIs}</button>
                          <button type="button" className="primary" onClick={() => { memory.current.named = new Set(named).add(group.id); setNamed(memory.current.named); }}>{words.nameThem}</button>
                        </span>
                      )}
                    </li>
                  );
                }
                const { place, first, shown, visits } = entry.row;
                const own = photos[first.log.id] ?? [];
                const candidates = place.candidates ?? [];
                return (
                  <li key={place.id} className="todo-row">
                    {photosOf(shown, nameOf(place), dayLine(first))}
                    <span className="todo-text">
                      <span className="todo-day">
                        <span className="day-dot" style={{ background: dayColor(first.day) }} aria-hidden="true" />
                        {dayLine(first)}
                      </span>
                      <span className="todo-time">{rowTimes(language, first.log, own)}</span>
                      {visitLines(language, visits, shown.length).map((line) => (
                        <span key={line} className="todo-why">{line}</span>
                      ))}
                      {/* Shown by its coordinates, as on its card, until it has a name (spec/features/photo-import.md, "After import"). */}
                      <span className="todo-why todo-where">{nameOf(place)}</span>
                      <span className="todo-why">{nameStateWords(language, place, lookup)}</span>
                      {showOver(rowKeys.name(place.id), first.log.id, nameOf(place), true)}
                    </span>
                    {actions && (
                      <span className="todo-actions">
                        <CandidateChips candidates={candidates} disabled={actions.waiting} onChoose={(providerId) => { actions.onNameFromCandidate(place.id, providerId); }} />
                        {/* The two ways to act on the place itself move as a pair, so the link is always beside "Type a name". */}
                        <span className="todo-actions-pair">
                          <OpenInMaps point={place} className="secondary" />
                          <button type="button" className="primary" disabled={actions.waiting} onClick={() => { actions.onEditLog(first.log.id); }}>{words.typeName}</button>
                        </span>
                        <button type="button" className="link-button" disabled={actions.waiting} onClick={() => { actions.onNoNameNeeded([place.id]); }}>{words.noNameNeeded}</button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {checkRows.length > 0 && (
          <section className="todo-group">
            {/* Counts its rows, which are pairs of places (spec/features/photo-import.md, "Places to check"). */}
            <h3>{words.placesToCheck(checkRows.length)}</h3>
            <ul>
              {checkRows.map(({ place, meters, pair, sides }) => (
                <li key={place.id} className="todo-row">
                  <span className="todo-find-name todo-pair-words">{words.pairApart(nameOf(pair[0]), nameOf(pair[1]), meters)}</span>
                  <div className="todo-pair">
                    {sides.map((side) => (
                      <div key={side.place.id} className="todo-side">
                        {photosOf(side.shown, nameOf(side.place))}
                        <span className="todo-time">{side.first && rowTimes(language, side.first, photos[side.first.id] ?? [])}</span>
                        <span className="todo-why">{nameOf(side.place)}</span>
                      </div>
                    ))}
                  </div>
                  {actions && (
                    <span className="todo-actions">
                      <button type="button" className="primary" disabled={actions.waiting} onClick={() => { actions.onKeepApart(place.id); }}>{words.keepApart}</button>
                      <button type="button" className="secondary" disabled={actions.waiting} onClick={() => { actions.onSamePlace(place.id); }}>{words.samePlace}</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {cameraRows.length > 0 && (
          <section className="todo-group">
            {/* Counts its rows, which are cameras; their photos count in the to-do count (spec/features/photo-import.md, "Correcting a camera's clock"). */}
            <h3>{words.cameraClocks(cameraRows.length)}</h3>
            <ul>
              {cameraRows.map((row) => (
                <li key={row.camera} className="todo-row">
                  {photosOf(row.photos, row.camera)}
                  <span className="todo-text">
                    <span className="todo-time">{row.camera}</span>
                    <span className="todo-day">{app.counts.photos(row.photos.length)}</span>
                    <span className="todo-why">{row.reason}</span>
                    {row.logId !== undefined && showOver(rowKeys.camera(row.camera), row.logId, words.firstLogOf(row.camera), logs.some((l) => l.id === row.logId && l.placeId !== undefined))}
                  </span>
                  {actions && (
                    <span className="todo-actions">
                      <button type="button" className="primary" disabled={actions.waiting} onClick={() => { actions.onCorrectClock(row.camera); }}>{words.correctClock}</button>
                      <button type="button" className="secondary" disabled={actions.waiting} onClick={() => { actions.onClockIsRight(row.camera); }}>{words.clockIsRight}</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {actions && placing !== undefined && (
        <ChoosePlace
          choices={placeChoices(actions.contents, placing.id)}
          current={undefined}
          onChoose={(id) => {
            setPlacing(undefined);
            (placing.row ? actions.onPlaceRow : actions.onPlace)(placing.id, { kind: "existing", id });
          }}
          search={{
            contents: actions.contents,
            controls: actions.controls,
            services: actions.places,
            log: placing.id,
            onChoose: ({ candidate }) => {
              setPlacing(undefined);
              (placing.row ? actions.onPlaceRow : actions.onPlace)(placing.id, searchedNewPlace(actions.contents, candidate));
            },
          }}
          onPick={actions.controls.canPick ? () => { startPick(placing); } : undefined}
          onClose={() => { setPlacing(undefined); }}
        />
      )}
    </section>
  );
}

/** "Group photos taken within": Off, 5 min, 30 min, chosen for the trip, with what that does. */
function GapControl({ minutes, waiting, onGap }: { minutes: number | undefined; waiting: boolean; onGap: (minutes: number) => void }) {
  const name = useId();
  const language = useLanguage();
  const words = useWords().todo;
  const options = gapOptions(language, minutes);
  const chosen = options.find((o) => o.selected)?.minutes ?? 5;
  return (
    <div className="gap-box">
      <span className="gap-label" id={`${name}-label`}>{words.gapLabel}</span>
      <div className="segmented" role="radiogroup" aria-labelledby={`${name}-label`}>
        {options.map((o) => (
          <label key={o.minutes} className={o.selected ? "segment on" : "segment"}>
            <input type="radio" name={name} checked={o.selected} disabled={waiting} onChange={() => { onGap(o.minutes); }} />
            {o.label}
          </label>
        ))}
      </div>
      <p className="gap-hint">{gapHint(language, chosen)}</p>
    </div>
  );
}

/**
 * Up to four tiles in one fixed square, so every row is the same height: one photo fills it, two
 * sit side by side, three put the first on the left, four make a grid, and more turn the last
 * tile into "+N".
 */
function PhotoMosaic({ photos, onOpen }: { photos: readonly { url?: string | undefined }[]; onOpen?: (button: HTMLElement) => void }) {
  const words = useWords().todo;
  const shown = photos.length > 4 ? photos.slice(0, 4) : photos;
  const more = photos.length - 3;
  const tiles = (
    <>
      {shown.length === 0 && <span className="todo-tile" aria-hidden="true" />}
      {shown.map((p, i) => {
        const last = photos.length > 4 && i === 3;
        return (
          <span key={String(i)} className="todo-tile">
            {p.url ? <img src={p.url} alt="" /> : null}
            {last && <span className="todo-more" aria-label={words.morePhotos(more)}>{`+${String(more)}`}</span>}
          </span>
        );
      })}
    </>
  );
  const className = `todo-photos tiles-${String(Math.max(1, shown.length))}`;
  // With photos and a viewer to open them in, the tiles are one button: it names what it opens.
  return onOpen ? (
    <button type="button" className={className} aria-label={photos.length === 1 ? words.showPhoto : words.showPhotos(photos.length)} onClick={(e) => { onOpen(e.currentTarget); }}>{tiles}</button>
  ) : (
    <span className={className}>{tiles}</span>
  );
}
