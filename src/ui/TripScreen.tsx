import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { canMerge, chosenCover, countsForNaming, groupCheck, groupCovers, groupMarks, groupsWithStops, localDate, makeGroup, removeFromGroup, renameGroup, ungroup, mergeCheck, mergeDefaultTime, mergeLogs, mergeOffered, mergePlaces, mergeSpread, mergeTimes, placeAtPoint, placesToName, routeSegments, timeline, type Group, type GroupCheck, type GroupId, type CoverTarget, type GroupStops, type ImportFrame, type Log, type LogEdit, type LogId, type MapView, type Place, type PhotoId, type PlaceChoice, type PlaceId, type TripContents, type PoiCandidate } from "../domain";
import type { ReadPhoto } from "../providers";
import type { CardSize } from "../storage";
import { DesktopCard, LargePhoto, useShownPhoto } from "./DesktopCard";
import type { DroppedItem } from "./dropped-files";
import { draftPlaceholder, hasChanges as draftHasChanges, pickedChoice, pixelsToWrite, startDraft, logEditOf, withPlace, type Draft } from "./edit-draft";
import type { PlaceServices } from "./PlaceSearchField";
import type { ErrorReport } from "./ErrorNotice";
import { GroupCard, GroupTitle, type GroupChanges } from "./GroupCard";
import { cardInMiddle, GroupHeadingControls, useNamedGroups } from "./GroupHeading";
import { GroupNameDialog } from "./GroupNameDialog";
import { GroupSheet } from "./GroupSheet";
import { GroupStops as ExpandedStops } from "./GroupStops";
import { daysWithGroups, groupRun, photosToSummarize, type GroupView } from "./group-views";
import { useBackLayers, type Layer, type PageLayer } from "./history-layers";
import { LogEditForm } from "./LogEditForm";
import type { LookupStatus } from "./lookup-schedule";
import { DeleteConfirm, DrawBar, MergeBar, MergeConfirm } from "./MergeLogs";
import { deleteQuestion } from "./delete-words";
import { longPress } from "./long-press";
import { apartWords, mergeReason, namesGoWords, timeChoiceWords } from "./merge-words";
import { Menu, menuIsOpen } from "./Menu";
import { coordinatesText, dayColor, formatDate, formatShortSpan, formatSpan, formatTime } from "./format";
import { useLanguage, useWords } from "./language-context";
import type { Words } from "./words";
import { cardTimes, ChoiceBox, coverOf, dayAndDate, EstimateRing, EstimateTag, estimatedCount, logTitle, markedDate, Marks, NoPoint, photoLabel, photoPosition, placeName, SetByYou, ShiftMark, thumbLabel, titleOf, type Card, type Choice } from "./log-parts";
import type { LatLng, MapPin, Picked, Preview } from "./map-parts";
import { PhotoViewer, type PhotoRun } from "./PhotoViewer";
import type { MoveTarget } from "./PlaceDialogs";
import { usePreferredPhotos } from "./preferred-photos";
import { coverIndex, coversFirst, type ShownPhoto } from "./shown-photos";
import { ChangeCover, CoverPicker, type CoverChoices, type CoverState } from "./CoverPicker";
import { Dialog } from "./TripDialogs";
import { TripMap, type MapFollow, type MapFrame } from "./TripMap";
import type { MapGroup } from "./group-layer";
import { useSheetDrag } from "./use-sheet-drag";
import { useFileDrop } from "./use-file-drop";
import { useLasso, type LoopChoice } from "./use-lasso";

/** How long the map stays still before the phone's "+" comes back. */
const HAND_MOVE_SETTLE_MS = 600;

/**
 * How long without a scroll event before the phone's row counts as stopped. Timed rather than
 * `scrollend`, which not every phone's browser has, and which also comes between a wheel's turns.
 */
const ROW_STILL_MS = 150;

/** What can be open under a card: a layer, or "Add a place", which is no layer yet. */
type Held = Layer | "add";

/**
 * The layers the trip page holds, each with a step of history among the screen's own
 * (spec/features/timeline.md, "Layout", the paragraphs on the back button).
 */
export interface PageLayers {
  /** Open under the screen's layers: the to-do list, also while what it opened stands in its place. */
  below: readonly PageLayer[];
  /** Open over the screen's layers, lowest first: a camera clock's dialog, an assistant's sheet. */
  above: readonly PageLayer[];
  /** Open over everything, a pin's card included: Settings, which closes nothing as it opens. */
  top: readonly PageLayer[];
  /** Closes one for the back button; false when it stays. */
  close: (layer: PageLayer) => boolean;
  /** The back button closed the screen's edit form, or its choosing of logs to merge. */
  onBackClosed: () => void;
}

/** The card a long press or a right click is on: a log's, or a group's. */
type Pressed = { log: LogId; group?: undefined } | { log?: undefined; group: GroupId };

function pressedCard(target: EventTarget): Pressed | undefined {
  const card = target instanceof Element ? target.closest<HTMLElement>("[data-log-id], [data-group-id]") : null;
  if (!card) return undefined;
  const { logId, groupId } = card.dataset;
  if (logId !== undefined) return { log: logId as LogId };
  return groupId === undefined ? undefined : { group: groupId as GroupId };
}

/** What the trip screen shows: each log's photos in time order. */
export interface TripView {
  name: string;
  places: Place[];
  logs: Log[];
  photos: Partial<Record<LogId, ShownPhoto[]>>;
  groups?: Group[] | undefined;
}

/** What something open over the trip, such as "Add a place", can ask of the screen. */
export interface ScreenControls {
  /** How the timeline is arranged: a phone's row, or a desktop's list beside the map. */
  arrangement: Arrangement;
  /** The current log. */
  current: LogId | undefined;
  /** Where the map is, as it last stopped; none on the plain drawing. */
  view: () => MapView | undefined;
  /** Shows a place being added on the map, or none. */
  setPreview: (preview: Preview | undefined) => void;
  /** Makes a log current from the timeline: its card scrolls into view and the map pans to it. */
  goTo: (id: LogId) => void;
  /** As `goTo`, with focus then on the log's card: for a to-do row's words, which close the list. */
  show: (id: LogId) => void;
  /** A point is being picked on the map, with its bar. */
  picking: boolean;
  /**
   * Whether a point can be picked on the map: only on the drawn base map, once it has loaded
   * (spec/features/map.md, "Adding a place on the map").
   */
  canPick: boolean;
  /**
   * While given a callback, a tap on the map picks a point or a place's marker for it; undefined
   * stops picking. With a prompt the screen shows its bar, "Tap the map to pick a point" with
   * Cancel, and a phone hides the sheet or list that asked until the pick ends; the callback is
   * told only once the user uses what was tapped (spec/features/map.md, "Picking a point").
   * Without one it is told at each tap.
   */
  pick: (onPick: ((picked: Picked) => void) | undefined, prompt?: PickPrompt) => void;
  /** Makes a log current and opens its edit form; the caller has closed whatever covered the timeline. */
  startEdit: (id: LogId) => void;
  /**
   * Opens the photo viewer on a run of photos that is not a log's, as the to-do list's rows do.
   * Closing it calls `returnFocus`, once the viewer is gone.
   */
  viewRun: (run: PhotoRun, returnFocus: () => void) => void;
}

/** The bar shown while a point is picked for a form or the to-do list. */
export interface PickPrompt {
  text: string;
  onCancel: () => void;
}

/** What editing a log needs from the page; absent where nothing can be saved (the demo). */
export interface EditActions {
  contents: TripContents;
  /** The trip has work running or "Add a place" is open: Edit and Save wait. */
  waiting: boolean;
  /**
   * Applies the form and saves the trip once, after writing the copies of the new photos from
   * `pixels` (by content); false when the save failed, which the page has reported.
   */
  onSave: (edit: LogEdit, pixels: Map<string, Blob>) => Promise<boolean>;
  /** Reads a file chosen for "Add photo" as an import reads one. */
  readPhoto: (file: File) => Promise<ReadPhoto>;
  /** A URL showing a new photo before it is saved, kept until the trip is left. */
  makeUrl: (blob: Blob) => string;
  /** Reports a file that could not be read, as itself. */
  onError: (report: ErrorReport) => void;
  /** Saves the choice of a cover, or with no photo the return to the automatic one. */
  onCover: (target: CoverTarget, photo: PhotoId | undefined) => void;
  /** Told when a form opens or closes, so the page can make what must wait wait. */
  onEditing: (editing: boolean) => void;
  /** Whether the cover picker is open, which holds sync as a form does (spec/features/sync.md, "Failure"). */
  onCovering: (open: boolean) => void;
  /** What is near a point, for "Nearby places" in the form. */
  nearby: (point: { lat: number; lng: number }, signal: AbortSignal) => Promise<PoiCandidate[]>;
  /** What the form's "To do" box does; absent where nothing can be saved or looked up. */
  todo?: TodoInEdit | undefined;
  /** The services "Choose a place"'s search field asks (spec/features/timeline.md, "Searching for the place to move to"). */
  places: PlaceServices;
}

/** What the "To do" box in a log's edit form needs of the page (spec/features/timeline.md, "Editing a log"). */
export interface TodoInEdit {
  /** Where looking up names stands, which the box says for a place owed a lookup. */
  lookup: LookupStatus;
  /** No lookup of the places owed one is running or due by itself, so the box may offer "Look up again". */
  offersLookUp: boolean;
  /** The trip page's to-do count. */
  count: number;
  /** The trip has work running: the candidates and "Look up again" wait. */
  working: boolean;
  /** Names the place after one of its candidates, as the list does. */
  onName: (placeId: PlaceId, providerId: string) => void;
  /** Looks up this one place again. */
  onLookUp: (placeId: PlaceId) => void;
  /** Says the place needs no name: off the list at once, with no note. */
  onNoNameNeeded: (placeId: PlaceId) => void;
  /** Puts a place marked so back on the list, owed no lookup. */
  onUndoNoName: (placeId: PlaceId) => void;
  /** Opens the to-do list; the form has been closed. */
  onSeeAll: () => void;
}

/** Renaming a place from its pin's card; absent where it is not offered. */
export interface PinRename {
  onRename: (id: PlaceId) => void;
  waiting: boolean;
}

/**
 * Choosing logs to merge or delete (spec/features/timeline.md, "Choosing logs"); absent where
 * nothing can be saved. The page holds the choice, so it outlives the screen's rearrangement.
 */
export interface MergeActions extends LoopChoice {
  contents: TripContents;
  /** The logs ticked while choosing; undefined when not choosing. */
  chosen: ReadonlySet<LogId> | undefined;
  /** Starts choosing, with a log ticked when given. */
  start: (first?: LogId) => void;
  /** Ends choosing, merged or not. */
  end: () => void;
  /** Merges the logs in one save, at the place `keep` and the time `time`; false when it failed, which the page has reported. */
  save: (ids: LogId[], keep: PlaceId, time: number) => Promise<boolean>;
  /** Deletes the logs and their photos in one save; false when it failed, which the page has reported. */
  delete: (ids: LogId[]) => Promise<boolean>;
  /** A long press or a right click on a card may start choosing: nothing else has the trip. */
  canStart: boolean;
  /** The trip has work running, such as an export: Merge waits. */
  working: boolean;
}

/**
 * Making and changing groups of logs (spec/features/timeline.md, "Groups"); absent where nothing
 * can be saved. Choosing the logs is `MergeActions`'.
 */
export interface GroupActions {
  newId: () => GroupId;
  /** What is near a point, for the names to pick from. */
  nearby: (point: { lat: number; lng: number }, signal: AbortSignal) => Promise<PoiCandidate[]>;
  /**
   * Saves the changed trip in one save; false when it failed, which the page has reported. With
   * `undo`, a note says what was done and its Undo puts the groups back, then calls `restoreView`.
   */
  save: (next: TripContents, undo?: { words: string; restoreView: () => void }) => Promise<boolean>;
}

type Arrangement = "row" | "list";

/** How the trip is added to (spec/features/timeline.md, "Adding to a trip"); absent where nothing can be saved. */
export interface AddActions {
  onImport: () => void;
  onAddPlace: () => void;
  /** Work is running or "Add a place" is open: a phone hides the add control, a desktop disables it. */
  waiting: boolean;
  /**
   * Takes files dropped on the screen; undefined while something else has it (a dialog, work,
   * "Add a place"), when a drop is ignored.
   */
  onDrop: ((items: ArrayLike<DroppedItem>) => void) | undefined;
}

/**
 * Which arrangement of the timeline is shown (spec/features/timeline.md, "Layout"): a row of cards
 * under the map on a phone, a list of cards beside it on a desktop. The stylesheet decides, by the
 * window's width, and says so in `--arrangement` on the trip screen; this is the one place the code
 * reads it.
 */
const arrangementOf = (screen: Element | null): Arrangement =>
  screen && getComputedStyle(screen).getPropertyValue("--arrangement").trim() === "list" ? "list" : "row";

/**
 * The arrangement to render, read again whenever the screen changes size, since that is when it
 * can change.
 */
function useArrangement(screen: RefObject<HTMLElement | null>): Arrangement {
  const [arrangement, setArrangement] = useState<Arrangement>("row");
  useLayoutEffect(() => {
    const el = screen.current;
    if (!el) return;
    const read = () => { setArrangement(arrangementOf(el)); };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => { watch.disconnect(); };
  }, [screen]);
  return arrangement;
}

/**
 * Layout D (spec/features/timeline.md, "Layout"): the map with the day-grouped cards under it on a
 * phone, beside it on a desktop.
 *
 * `tools` are the trip's actions, shown over the map. `back`, the way to the trip list, and `menu` sit beside the trip's title. `panel`, such as the to-do list, takes the
 * timeline's place while it is open: beside the map on a desktop, over everything on a phone.
 */
export function TripScreen({ trip, cardSize, tools, menu, panel, back, overlay, notes, onAddAt, add, edit, merge, groups, rename, frame, layers: pageLayers }: {
  trip: TripView;
  /** The size of the phone's cards, which a desktop's list does not use. */
  cardSize: CardSize;
  layers?: PageLayers | undefined;
  add?: AddActions | undefined;
  edit?: EditActions | undefined;
  merge?: MergeActions | undefined;
  groups?: GroupActions | undefined;
  rename?: PinRename | undefined;
  /** What an import just left: the map frames its places and its first log becomes current. */
  frame?: ImportFrame | undefined;
  tools?: ReactNode;
  /** Given what it may ask of the screen, as the trip menu's card sizes depend on the arrangement. */
  menu?: ReactNode | ((controls: ScreenControls) => ReactNode);
  panel?: ReactNode | ((controls: ScreenControls) => ReactNode);
  back?: ReactNode;
  /**
   * Open over the trip, given what it may ask of the screen. The timeline stays rendered under it,
   * so its scroll and current log are kept; the overlay's own styles place it, as "Add a place"
   * covers the list on a desktop and the lower part of the map on a phone.
   */
  overlay?: ((controls: ScreenControls) => ReactNode) | undefined;
  /** Short notes shown for a few seconds over the map: above the row of cards on a phone. */
  notes?: ReactNode;
  /** Offers the map's "Add a place here", which gives the point chosen; undefined where adding is not offered. */
  onAddAt?: ((at: LatLng) => void) | undefined;
}) {
  const language = useLanguage();
  const words = useWords();
  // Named apart from `words`, which the merge bar uses for a log's own.
  const groupWords = words.groups;
  const days = useMemo(() => timeline(trip.logs), [trip.logs]);
  const placeById = useMemo(() => new Map(trip.places.map((p) => [p.id, p])), [trip.places]);
  const cards = useMemo(
    () =>
      days.flatMap((day) =>
        day.entries.map((entry): Card => {
          const place = entry.log.placeId ? placeById.get(entry.log.placeId) : undefined;
          return {
            entry,
            day,
            place,
            photos: trip.photos[entry.log.id] ?? [],
            ...(place?.apartFrom !== undefined && placeById.has(place.apartFrom) && { toCheck: true as const }),
          };
        }),
      ),
    [days, placeById, trip.photos],
  );
  // One pin per place, showing the first log at it (spec/features/map.md, "Overview") and listing
  // every visit, in the timeline's order and words ("Map and timeline together").
  const pins = useMemo(() => {
    const byPlace = new Map<PlaceId, MapPin>();
    for (const card of cards) {
      if (!card.place) continue;
      const visit = { logId: card.entry.log.id, day: card.day.number, date: markedDate(card, language), time: cardTimes(card, language) };
      const pin = byPlace.get(card.place.id);
      if (pin) pin.visits.push(visit);
      else byPlace.set(card.place.id, { place: card.place, name: placeName(card.place, language), visits: [visit], cover: coverOf(card)?.url, day: card.day.number, date: formatDate(language, card.day.date, card.entry.dateShift) });
    }
    return [...byPlace.values()];
  }, [cards, language]);
  const segments = useMemo(() => routeSegments(days), [days]);
  const shownGroups = useMemo(() => groupsWithStops(trip.groups ?? [], trip.logs), [trip.groups, trip.logs]);
  const sections = useMemo(() => daysWithGroups(language, days, cards, shownGroups), [language, days, cards, shownGroups]);
  // The groups as the map draws them, each with its card's first photo for its marker.
  const mapGroups = useMemo((): MapGroup[] => {
    // As the cards count photos (group-views.ts), so the marker's cover is the card's first.
    const photos = photosToSummarize(cards);
    return groupMarks({ places: trip.places, logs: trip.logs, photos }, shownGroups)
      .map((mark) => ({ ...mark, logs: shownGroups.find((g) => g.group.id === mark.group.id)?.stops ?? [] }));
  }, [cards, trip.places, trip.logs, shownGroups]);
  // Which groups are open: collapsed when the trip opens, and never saved.
  const [expanded, setExpanded] = useState<ReadonlySet<GroupId>>(new Set());
  const expand = useCallback((id: GroupId) => { setExpanded((was) => new Set(was).add(id)); }, []);
  const collapse = (id: GroupId) => { setExpanded((was) => new Set([...was].filter((g) => g !== id))); };
  /** The group whose collapsed card stands for a log, so the log has no card of its own. */
  const hiddenIn = useCallback((id: LogId): GroupStops | undefined => shownGroups.find((g) => !expanded.has(g.group.id) && g.stops.some((s) => s.id === id)), [shownGroups, expanded]);

  const [currentId, setCurrentId] = useState<LogId | undefined>(cards[0]?.entry.log.id);
  // The log open in the phone's sheet. A desktop has nothing to open: its cards show everything.
  const [openId, setOpenId] = useState<LogId | undefined>();
  // The group open in the phone's sheet. A desktop's card shows all of it.
  const [openGroupId, setOpenGroupId] = useState<GroupId | undefined>();
  // The places of the group last opened, which the map frames until an import frames its own.
  const [groupFrame, setGroupFrame] = useState<MapFrame & { over: ImportFrame | undefined }>();
  const importFramed = useMemo(() => frame && { places: frame.places }, [frame]);
  // The place whose card is open on the map, with what was open over the trip when it opened.
  const [cardOpen, setCardOpen] = useState<{ id: PlaceId; under: readonly Held[] }>();
  // The desktop's photo viewer: whose photos, and which is shown.
  const [viewing, setViewing] = useState<{ id: LogId; index: number } | undefined>();
  // The viewer opened on a run that is no log's, from the to-do list. It keeps its photos whatever
  // happens to the row it came from, and says where focus goes when it closes.
  const [runViewing, setRunViewing] = useState<{ run: PhotoRun; index: number; returnFocus: () => void; group?: GroupId } | undefined>();
  // Whether the current log was last chosen from a pin, which leaves the map where it is, rather
  // than from the timeline, which flies the map to it (spec/features/map.md, "Map and timeline together").
  const [follow, setFollow] = useState<MapFollow>("keep");
  const screen = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  // While the row scrolls to a selected pin, the selection is the current log, not the cards
  // scrolled past, nor the card nearest the middle when that log cannot reach it. The hold ends
  // when that scroll ends or the user scrolls by hand.
  const holding = useRef(false);
  const release = () => { holding.current = false; };
  // After a loop the first ticked card stands first in the row, and its log stays current, not in
  // the middle, until the row is scrolled by hand (spec/features/timeline.md, "Drawing around
  // places"). A tap is no scroll, so only a moving finger, the wheel and a key end it.
  const [pinned, setPinned] = useState(false);
  const unpin = () => {
    release();
    setPinned(false);
  };
  // The first log a loop ticked, to be scrolled to the start of the timeline once rendered.
  const [loopStart, setLoopStart] = useState<LogId | undefined>();
  // Whether the user's own scroll of the row is still going: the map follows the current log only
  // once the row stops, not at every card that passes (spec/features/timeline.md, "Following the map").
  const [rowMoving, setRowMoving] = useState(false);
  const rowStill = useRef<number | undefined>(undefined);
  // Anything the app chooses itself is followed at once, also while the row still glides.
  const settle = useCallback(() => {
    window.clearTimeout(rowStill.current);
    setRowMoving(false);
  }, []);
  const hold = useCallback(() => {
    holding.current = true;
    settle();
  }, [settle]);
  // Waits for the row to be still. The row scrolls apart from the page's own work, so a busy page
  // can run the timer before the event of a scroll already made: a row that has moved since is
  // still moving, and is waited for again (the CI report, December 2026).
  const waitStill = useCallback(() => {
    const wait = () => {
      const at = strip.current?.scrollLeft;
      rowStill.current = window.setTimeout(() => {
        if (strip.current?.scrollLeft === at) settle();
        else wait();
      }, ROW_STILL_MS);
    };
    window.clearTimeout(rowStill.current);
    wait();
  }, [settle]);
  useEffect(() => () => { window.clearTimeout(rowStill.current); }, []);
  // Where the row was when a card was last tapped. A scroll's event can arrive after a tap that
  // followed the scroll, and the row, not snapped to the tapped card, may have another in its
  // middle: nothing that happened before the tap chooses over it.
  const tappedAt = useRef<number | undefined>(undefined);

  const [preview, setPreview] = useState<Preview | undefined>();
  const mapView = useRef<MapView | undefined>(undefined);
  const onView = useCallback((v: MapView) => { mapView.current = v; }, []);
  const [canPick, setCanPick] = useState(false);
  // The phone's "+" steps aside while a hand moves the map, and comes back a moment after it settles
  // (spec/features/timeline.md, "Adding to a trip").
  const [handMoved, setHandMoved] = useState(false);
  const handBack = useRef<number | undefined>(undefined);
  const handMove = useCallback((moving: boolean) => {
    window.clearTimeout(handBack.current);
    if (moving) setHandMoved(true);
    else handBack.current = window.setTimeout(() => { setHandMoved(false); }, HAND_MOVE_SETTLE_MS);
  }, []);
  useEffect(() => () => { window.clearTimeout(handBack.current); }, []);
  const onDrawn = useCallback((style: "base" | "plain") => { setCanPick(style === "base"); }, []);
  const [picking, setPicking] = useState<((picked: Picked) => void) | undefined>();
  // Held as a state's value, a function would be called as an updater, so it is wrapped.
  const [prompt, setPrompt] = useState<PickPrompt | undefined>();
  // Picking for the form or the to-do list stopped because the base map gave way to the plain background.
  const [pickLost, setPickLost] = useState(false);
  // What was tapped while the bar is up, shown by the red pin and not used until the user says so.
  const [pending, setPending] = useState<Picked>();
  // The bar, which the pending pin is kept clear of.
  const pickBar = useRef<HTMLDivElement>(null);
  const pick = useCallback((onPick: ((picked: Picked) => void) | undefined, asked?: PickPrompt) => {
    setPending(undefined);
    setPicking(() => onPick);
    setPrompt(onPick ? asked : undefined);
    if (onPick) setPickLost(false);
  }, []);
  // A point is not picked on the plain background: picking stops and says why (spec/features/map.md,
  // "Adding a place on the map"). "Add a place" watches for this itself.
  useEffect(() => {
    if (!prompt || canPick) return;
    pick(undefined);
    setPickLost(true);
  }, [prompt, canPick, pick]);
  useEffect(() => {
    if (!prompt) return;
    const stop = (e: KeyboardEvent) => { if (e.key === "Escape") prompt.onCancel(); };
    document.addEventListener("keydown", stop);
    return () => { document.removeEventListener("keydown", stop); };
  }, [prompt]);

  // The log being edited and what the form holds until Save. It is kept here, keyed by the log, so
  // it moves with the log between the phone's sheet and the desktop's card.
  // `form` tells one opening of a form from the next, so a photo still being read when a form
  // closes never lands in the next one.
  const [editing, setEditing] = useState<{ id: LogId; draft: Draft; form: number } | undefined>();
  const forms = useRef(0);
  const [saving, setSaving] = useState(false);
  // The back button is asking whether to discard the form's changes (spec/features/timeline.md, "Editing a log").
  const [discarding, setDiscarding] = useState(false);
  // The question was asked by the form's "See all to do", so Discard opens the list.
  const [seeingAll, setSeeingAll] = useState(false);
  const editingNow = useRef(editing);
  const savingNow = useRef(saving);
  useLayoutEffect(() => {
    editingNow.current = editing;
    savingNow.current = saving;
  });
  const isEditing = editing !== undefined;
  const onEditing = edit?.onEditing;
  useEffect(() => { onEditing?.(isEditing); }, [isEditing, onEditing]);
  const logs = trip.logs;
  const startEdit = useCallback((id: LogId) => {
    const log = logs.find((l) => l.id === id);
    if (!log) return;
    forms.current += 1;
    setOpenGroupId(undefined);
    setEditing({ id, draft: startDraft(log), form: forms.current });
    setCurrentId(id);
    setFollow("keep");
    setScrollTo(id);
  }, [logs]);
  const updateDraft = useCallback((change: (draft: Draft) => Draft, form?: number) => {
    setEditing((e) => e && (form === undefined || e.form === form) ? { ...e, draft: change(e.draft) } : e);
  }, []);
  const stopPicking = useCallback(() => { pick(undefined); }, [pick]);
  const stopAsking = () => {
    setDiscarding(false);
    setSeeingAll(false);
  };
  const endEdit = () => {
    stopPicking();
    stopAsking();
    setEditing(undefined);
  };
  const hasChanges = () => {
    const now = editingNow.current;
    const log = now && logs.find((l) => l.id === now.id);
    return now !== undefined && log !== undefined && draftHasChanges(now.draft, log);
  };
  // Set while the back button answers as Escape does, so Escape's cancel asks before discarding
  // changes, and whether the form went (spec/features/timeline.md, "Editing a log").
  const answeringBack = useRef(false);
  const formEnded = useRef(false);
  const escapeForm = () => {
    if (answeringBack.current && hasChanges()) {
      setDiscarding(true);
      return;
    }
    formEnded.current = true;
    endEdit();
  };
  /**
   * Back on the form: what Escape does, which is to close the form's own dialog first, or stop a
   * point being picked, or cancel; except that cancelling a form with changes asks first, and that
   * nothing happens while a save runs. False when the form stays.
   */
  const backOnForm = (): boolean => {
    if (savingNow.current) return false;
    stopAsking();
    // Back again while it asks keeps editing.
    if (discarding) return false;
    formEnded.current = false;
    answeringBack.current = true;
    try {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    } finally {
      answeringBack.current = false;
    }
    return formEnded.current;
  };
  // The log's place, unless the form asks for the point for something else (moved photos' new log).
  const pickForForm = (use: (choice: PlaceChoice) => (draft: Draft) => Draft = (choice) => (d) => withPlace(d, choice)) => {
    if (!edit) return;
    pick((picked) => {
      stopPicking();
      updateDraft(use(pickedChoice(edit.contents, picked)));
    }, { text: words.pick.prompt, onCancel: stopPicking });
  };
  const save = async () => {
    const log = editing && logs.find((l) => l.id === editing.id);
    const logEdit = editing && log && logEditOf(editing.draft, log);
    if (!edit || !logEdit) return;
    setSaving(true);
    try {
      if (await edit.onSave(logEdit, pixelsToWrite(editing.draft))) {
        endEdit();
        // A saved log goes back to its card in the row, which shows what changed.
        setOpenId(undefined);
      }
    } finally {
      setSaving(false);
    }
  };
  const canSave = editing !== undefined && !saving && edit?.waiting === false && editing.draft.reading === 0 && logs.some((l) => l.id === editing.id && logEditOf(editing.draft, l) !== undefined);
  // Choosing logs to group: the dialog is open.
  const [groupRequested, setGroupRequested] = useState(false);
  // The group being renamed, and the button that asked, which gets focus back.
  const [renaming, setRenaming] = useState<GroupId>();
  const renameOpener = useRef<HTMLElement>(undefined);
  const renameShown = useRef(false);
  // A group just made, or collapsed from its day's heading, whose card gets the view and focus
  // once it is there.
  const [cardToShow, setCardToShow] = useState<GroupId>();
  // The group whose card the row is to scroll to, after its marker was selected on the map.
  const [stopToScroll, setStopToScroll] = useState<LogId>();
  // Choosing logs to merge: only the ones that can still be merged count, so a trip that changed
  // under the choice never leaves a log chosen that cannot be.
  const mergeContents = merge?.contents;
  const mergeable = useMemo(
    () => new Set(mergeContents ? mergeContents.logs.filter((l) => canMerge(mergeContents, l.id)).map((l) => l.id) : []),
    [mergeContents],
  );
  const chosenSet = merge?.chosen;
  // Only logs the trip still has count, so a trip that changed under the choice never leaves a
  // log chosen that is gone.
  const chosenIds = useMemo(() => (chosenSet && mergeContents ? [...chosenSet].filter((id) => mergeContents.logs.some((l) => l.id === id)) : undefined), [chosenSet, mergeContents]);
  const merging = chosenIds !== undefined;
  const check = useMemo(() => (mergeContents && chosenIds ? mergeCheck(mergeContents, chosenIds) : undefined), [mergeContents, chosenIds]);
  const [confirmRequested, setConfirmRequested] = useState(false);
  const confirming = merging && confirmRequested && check?.kind === "ok";
  const [mergeSaving, setMergeSaving] = useState(false);
  const mergeSavingNow = useRef(mergeSaving);
  useLayoutEffect(() => { mergeSavingNow.current = mergeSaving; });
  // The logs a delete asks about, from the bar or from a log's form.
  const [deleteAsk, setDeleteAsk] = useState<LogId[] | undefined>();
  const toGroup = useMemo((): GroupCheck | undefined => (mergeContents && chosenIds ? groupCheck(mergeContents, chosenIds) : undefined), [mergeContents, chosenIds]);
  const grouping = groupRequested && toGroup?.ok === true;
  const endMerge = merge?.end;
  const stopMerging = () => {
    setGroupRequested(false);
    setConfirmRequested(false);
    setDeleteAsk(undefined);
    endMerge?.();
  };
  // A phone's sheet gives way to the row of cards when choosing starts.
  useEffect(() => {
    if (!merging) return;
    setOpenId(undefined);
    setOpenGroupId(undefined);
  }, [merging]);
  // A log to scroll the timeline to once it is rendered, as when it has just been added.
  const [scrollTo, setScrollTo] = useState<LogId | undefined>();
  const goTo = useCallback((id: LogId) => {
    // Held at once, not only once the scroll starts: a scroll of the row already on its way, as
    // when an import has just added cards, would otherwise make the card it reaches current
    // instead.
    hold();
    setPinned(false);
    setCurrentId(id);
    setFollow("keep");
    setOpenId(undefined);
    setOpenGroupId(undefined);
    setScrollTo(id);
  }, [hold]);

  /** A log's card, or the card of the collapsed group standing for it. */
  const elementFor = useCallback((id: LogId): HTMLElement | null | undefined => {
    const group = hiddenIn(id);
    return strip.current?.querySelector<HTMLElement>(group ? `[data-group-id="${group.group.id}"]` : `[data-log-id="${id}"]`);
  }, [hiddenIn]);

  // A card waiting for focus once it is on the screen: the one the viewer was opened from, when the
  // viewer closes, or the one a to-do row shows.
  const [returnTo, setReturnTo] = useState<LogId | undefined>();
  const show = useCallback((id: LogId) => {
    goTo(id);
    // A to-do row's words: the user's own choice of log.
    setFollow("centre");
    setReturnTo(id);
  }, [goTo]);
  const viewRun = useCallback((run: PhotoRun, returnFocus: () => void) => { setRunViewing({ run, index: 0, returnFocus }); }, []);
  // The cover picker: whose, and in which arrangement it opened, since it closes when that changes.
  const [coverAsk, setCoverAsk] = useState<{ target: CoverTarget; list: boolean }>();
  // How many covers have been chosen for each log and group, which their large photos follow.
  const [coverPicks, setCoverPicks] = useState<ReadonlyMap<string, number>>(new Map());
  // The "Change cover" button that opened the picker, which gets focus back, and whether the picker
  // has been open since.
  const coverOpener = useRef<HTMLElement>(undefined);
  const coverShown = useRef(false);
  const changeCover = useCallback((target: CoverTarget, button: HTMLElement) => {
    coverOpener.current = button;
    coverShown.current = false;
    setCoverAsk({ target, list: arrangementOf(screen.current) === "list" });
  }, []);
  const arrangement = useArrangement(screen);
  const isList = arrangement === "list";
  const { named, update: updateNamed } = useNamedGroups(strip, isList);
  // The place the pending choice is: the marker tapped, or the one a point is within a few meters of.
  const pendingPlace = pending?.kind === "place" ? placeById.get(pending.id) : pending && edit && placeAtPoint(edit.contents, pending);
  const pendingAt = pending?.kind === "point" ? pending : pendingPlace;
  // Its pin stands in for any preview shown before, which comes back once picking ends.
  const pendingPreview: Preview | undefined = pendingAt && {
    lat: pendingAt.lat,
    lng: pendingAt.lng,
    clearOf: pickBar.current,
    onMove: (to) => { setPending({ kind: "point", ...to }); },
    still: true,
  };
  const usePending = () => {
    if (pending) picking?.(pendingPlace ? { kind: "place", id: pendingPlace.id } : pending);
  };
  const pendingWords = pendingPlace
    ? pendingPlace.name ? words.pick.at(pendingPlace.name) : words.pick.atPlaceAt(placeName(pendingPlace, language))
    : pendingAt && coordinatesText(pendingAt.lat, pendingAt.lng);
  const controls: ScreenControls = { arrangement, current: currentId, view: () => mapView.current, setPreview, goTo, show, picking: prompt !== undefined, canPick, pick, startEdit, viewRun };
  const panelNode = typeof panel === "function" ? panel(controls) : panel;
  // A sheet open on a phone has no place on a desktop, whose card shows the same; its log, made
  // current when it opened, stays current. The viewer covers the window in both, so it stays.
  useEffect(() => {
    if (!isList) return;
    setOpenId(undefined);
    setOpenGroupId(undefined);
  }, [isList]);
  // The to-do list takes the cards' place, and a sheet open on one of them closes with them, so it
  // is not found open again when the list goes, as after back from a form the list opened. A pin's
  // card closes too as the list opens, also when its step was there before the card, as while the
  // list shows a log (spec/features/map.md, "Map and timeline together").
  const todoShown = Boolean(panelNode) && pageLayers?.below.includes("todo") === true;
  useEffect(() => {
    if (!todoShown) return;
    setOpenId(undefined);
    setOpenGroupId(undefined);
    setCardOpen(undefined);
  }, [todoShown]);
  // The form moves with its log: a phone opens the sheet on it, in edit mode.
  const editingId = editing?.id;
  useEffect(() => {
    if (editingId !== undefined && !isList) setOpenId(editingId);
  }, [editingId, isList]);

  // On a phone the current log is the card nearest the middle of the row. On a desktop the list
  // sits beside the map, so scrolling it leaves the current log alone; clicking a card or
  // selecting a pin changes it (spec/features/timeline.md, "Following the map").
  // The row's scroll events come faster than frames on some phones: the work is done once a frame,
  // reading where the cards are once.
  const scrollFrame = useRef<number | undefined>(undefined);
  useEffect(() => () => { if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current); }, []);
  // Whether the hold was on at the frame's last scroll event: one that ends the scroll can release
  // it before the frame's work runs.
  const heldAtScroll = useRef(false);
  const onScroll = () => {
    heldAtScroll.current = holding.current;
    const tapped = strip.current?.scrollLeft === tappedAt.current;
    if (!tapped) tappedAt.current = undefined;
    if (!tapped && !holding.current && !isList) {
      setRowMoving(true);
      waitStill();
    }
    if (scrollFrame.current !== undefined) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = undefined;
      scrolledNow.current();
    });
  };
  const scrolled = () => {
    const row = strip.current;
    const list = arrangementOf(screen.current) === "list";
    const middle = row && !list ? cardInMiddle(row) : undefined;
    updateNamed(middle);
    // Read afresh: a window widening past a phone's width scrolls the row as it turns into the
    // list, before the rendered arrangement has caught up, and that is no choice of the user's.
    if (!row || row.scrollLeft === tappedAt.current || heldAtScroll.current || holding.current || pinned || editingNow.current || list) return;
    if (!middle) return;
    // A group's card stands for its stops, open or not: the first becomes current, unless one is.
    const stops = shownGroups.find((g) => g.group.id === middle.dataset.groupId)?.stops;
    const id = stops ? (stops.some((s) => s.id === currentId) ? currentId : stops[0]?.id) : (middle.dataset.logId as LogId);
    if (id !== undefined && id !== currentId) {
      setCurrentId(id);
      // While logs are chosen the map stays still, so a loop is drawn over the view the user set
      // (spec/features/map.md, "Map and timeline together").
      setFollow(merging ? "none" : "centre");
    }
  };

  const scrolledNow = useRef(scrolled);
  useLayoutEffect(() => { scrolledNow.current = scrolled; });

  // A log chosen on the map, from its pin or from the pin's list of visits, becomes current and
  // the timeline scrolls to it; the map stays where it is.
  const showFromMap = (id: LogId) => {
    // The log being edited stays current (spec/features/timeline.md, "Editing a log").
    if (editingNow.current) return;
    hold();
    setPinned(false);
    setScrollTo(id);
    setCurrentId(id);
    setFollow("none");
    // With a log or a group open, the sheet shows the selected log, which the map highlights.
    if (openId !== undefined || openGroupId !== undefined) {
      setOpenId(id);
      setOpenGroupId(undefined);
    }
  };
  // Selecting a marker scrolls the timeline to the first log at that place, or keeps the current
  // log when it is one of the place's visits, so the user does not lose the visit they were on.
  const showPlace = (placeId: PlaceId) => {
    const visits = cards.filter((c) => c.place?.id === placeId);
    const shown = visits.find((c) => c.entry.log.id === currentId) ?? visits[0];
    if (shown) showFromMap(shown.entry.log.id);
  };

  // Stable, so a desktop card re-renders only when its own log or its being current changes.
  const select = useCallback((id: LogId, how: MapFollow = "centre") => {
    if (editingNow.current) return;
    tappedAt.current = strip.current?.scrollLeft;
    settle();
    setCurrentId(id);
    setFollow(how);
  }, [settle]);
  const openCard = useCallback((id: LogId) => {
    setOpenId(id);
    // Opening a log is not how a phone chooses one, which scrolling does: the map moves only to
    // keep its place in view, so a pin's card left open stays.
    select(id, "keep");
  }, [select]);
  const lasso = useLasso({
    choice: merge,
    chosen: chosenIds,
    cards,
    timeline: strip,
    isList,
    onStart: () => { setCardOpen(undefined); },
    onCaught: (ticked) => {
      for (const id of ticked) {
        const group = hiddenIn(id);
        if (group) expand(group.group.id);
      }
      setCurrentId(ticked[0]);
      setFollow("keep");
      setPinned(true);
      setLoopStart(ticked[0]);
    },
  });
  useEffect(() => {
    if (loopStart === undefined) return;
    setLoopStart(undefined);
    hold();
    strip.current
      ?.querySelector(`[data-log-id="${loopStart}"]`)
      ?.scrollIntoView(isList ? { behavior: "smooth", block: "start" } : { behavior: "smooth", inline: "start", block: "nearest" });
  }, [loopStart, isList, hold]);
  const toggleChoice = lasso.toggle;
  // Starting to choose, or ticking while choosing, from a long press or a right click on a card
  // (spec/features/timeline.md, "Choosing logs", "Starting"). Starting waits as "Select logs…" does,
  // bar that one log is enough.
  const canStartChoosing = merge?.canStart === true && !prompt && picking === undefined && !panelNode && cards.length > 0;
  const canPress = merge !== undefined && (merging ? !confirming && !grouping && deleteAsk === undefined : canStartChoosing);
  const pressCard = ({ log, group }: Pressed) => {
    if (!merge || !canPress) return;
    // On a desktop anything pressed in the list stops drawing first.
    lasso.stop();
    // A group's card starts choosing with none ticked, and opens so its stops can be chosen.
    if (group !== undefined) expand(group);
    if (merging) {
      if (log !== undefined) lasso.toggle(log);
      else lasso.forgetRefusal();
    } else merge.start(log);
  };
  const pressNow = useRef(pressCard);
  useLayoutEffect(() => { pressNow.current = pressCard; });
  const pressed = useRef<Pressed | undefined>(undefined);
  // The finger lifted after a long press makes a click, which must not untick what the press ticked.
  const swallowClick = useRef(false);
  const touching = useRef(false);
  const [holder] = useState(() => longPress(() => {
    const target = pressed.current;
    if (target === undefined) return;
    swallowClick.current = true;
    pressNow.current(target);
  }));
  useEffect(() => () => { holder.cancel(); }, [holder]);
  const stripGestures = merge && {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      swallowClick.current = false;
      // A held mouse button is a long press too; only the main button, as a right click is its own.
      if (e.pointerType === "mouse" && e.button !== 0) return;
      touching.current = e.pointerType !== "mouse";
      pressed.current = pressedCard(e.target);
      if (pressed.current !== undefined && canPress) holder.down(e.pointerId, e.clientX, e.clientY);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => { holder.move(e.pointerId, e.clientX, e.clientY); },
    onPointerUp: (e: PointerEvent<HTMLElement>) => { touching.current = false; holder.up(e.pointerId); },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => { touching.current = false; holder.up(e.pointerId); },
    onClickCapture: (e: MouseEvent<HTMLElement>) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      const target = pressedCard(e.target);
      if (target === undefined || !canPress) return;
      // The app's own: the browser's menu does not open. A touch's long press is the timer's.
      e.preventDefault();
      if (!touching.current) pressCard(target);
    },
  };
  const view = useCallback((id: LogId, index: number) => { setViewing({ id, index }); }, []);
  const showInViewer = useCallback((index: number) => { setViewing((v) => v && { ...v, index }); }, []);
  const showInRunViewer = useCallback((index: number) => { setRunViewing((v) => v && { ...v, index }); }, []);
  // Focus goes back once the viewer has left the page, so the viewer does not take it again.
  const runFocus = useRef<(() => void) | undefined>(undefined);
  const closeRunViewer = useCallback(() => {
    runFocus.current = runViewing?.returnFocus;
    setRunViewing(undefined);
  }, [runViewing]);
  const noRunViewer = runViewing === undefined;
  useEffect(() => {
    if (!noRunViewer) return;
    runFocus.current?.();
    runFocus.current = undefined;
  }, [noRunViewer]);
  const closeViewer = useCallback(() => {
    setReturnTo(viewing?.id);
    setViewing(undefined);
  }, [viewing]);
  // Back to its title on a desktop, or to the card itself if the window has narrowed to a phone's
  // row meanwhile (that card is the button). Waits while the rendered arrangement still lags the
  // stylesheet, since the card in the DOM then is about to be replaced.
  useEffect(() => {
    // A stop of a collapsed group has no card until the group has expanded.
    if (returnTo === undefined || (arrangementOf(screen.current) === "list") !== isList || hiddenIn(returnTo)) return;
    setReturnTo(undefined);
    // A phone's sheet follows the viewer and is still open under it: focus returns to its photo.
    const sheetPhoto = isList ? null : screen.current?.querySelector<HTMLElement>(".sheet .large-photo");
    const card = strip.current?.querySelector<HTMLElement>(`[data-log-id="${returnTo}"]`);
    (sheetPhoto ?? card?.querySelector<HTMLElement>("button.card-title") ?? card)?.focus();
  }, [returnTo, isList, hiddenIn]);

  // Held as a pin's selection is, so the row's scrolling past other cards leaves the log current.
  useEffect(() => {
    if (scrollTo === undefined) return;
    // Anything that shows a stop of a collapsed group expands it first; the scroll follows once
    // the stop's card is there.
    const group = hiddenIn(scrollTo);
    if (group) {
      expand(group.group.id);
      return;
    }
    setScrollTo(undefined);
    hold();
    strip.current
      ?.querySelector(`[data-log-id="${scrollTo}"]`)
      ?.scrollIntoView(isList ? { behavior: "smooth", block: "center" } : { behavior: "smooth", inline: "center", block: "nearest" });
  }, [scrollTo, isList, hiddenIn, expand, hold]);

  // The current log's photos load first, and on a phone its neighbours', nearest first.
  usePreferredPhotos(currentId === undefined ? "" : `${arrangement} ${currentId}`, () => {
    const at = cards.findIndex((c) => c.entry.log.id === currentId);
    const near = isList ? [0] : [0, 1, -1, 2, -2, 3, -3];
    const shown = near.flatMap((d) => cards[at + d] ?? []);
    return at < 0 ? [] : coversFirst(shown.map((c) => c.photos), new Set(shown.flatMap((c) => c.entry.log.cover ?? [])));
  });

  // The first log is current when the trip gains its first, as when a trip is opened with logs.
  const firstId = cards[0]?.entry.log.id;
  useEffect(() => {
    if (currentId === undefined && firstId !== undefined) setCurrentId(firstId);
  }, [currentId, firstId]);

  // A new frame makes its log current as from the timeline: the map is already fitted to it, so
  // it stays put (spec/features/timeline.md, "Following the map"). Declared after the effect above,
  // so when an import ends the empty state in the same render, the frame's log is the one kept.
  const framed = useRef<ImportFrame | undefined>(undefined);
  useEffect(() => {
    if (!frame || framed.current === frame) return;
    framed.current = frame;
    goTo(frame.log);
  }, [frame, goTo]);

  // What the map keeps its places clear of: at the bottom the cards, and while choosing the bar
  // over them, by their measured heights; at the top the picking bar while a point is picked
  // (spec/features/map.md, "Map and timeline together"). The map fits its places again when it
  // changes: a new card size, choosing or picking starting or ending, a bar gaining a line. Not
  // while a loop is drawn, which needs the map to stay where it is.
  // The row's own height is read by its observer, without a render, so that reads this again too.
  const [mapSpace, setMapSpace] = useState("");
  const readSpace = useCallback(() => {
    const root = screen.current;
    const area = root?.querySelector(":scope > .map");
    if (!area || root?.classList.contains("drawing")) return;
    const style = getComputedStyle(area);
    setMapSpace(`${style.getPropertyValue("--fit-top")} ${style.getPropertyValue("--fit-bottom")}`);
  }, []);
  // The phone's add control and the map's attribution float just above the row of cards, or the
  // empty trip's panel or an import's progress, whatever height it has. Looked for after each
  // render, since the panel in view changes without this component knowing which it is.
  const measured = useRef<{ row: HTMLElement; watch: ResizeObserver } | undefined>(undefined);
  useLayoutEffect(() => {
    const root = screen.current;
    const row = root?.querySelector<HTMLElement>(":scope > .strip, :scope > .empty-panel") ?? undefined;
    if (!root || measured.current?.row === row) return;
    measured.current?.watch.disconnect();
    measured.current = undefined;
    if (!row) return;
    const measure = () => {
      // The room the row leaves below its cards for the lifted one is not cards: what floats above
      // the cards stays just above them (spec/features/timeline.md, "The current card is lifted").
      const liftRoom = row.classList.contains("strip") ? parseFloat(getComputedStyle(root).getPropertyValue("--lift-room")) || 0 : 0;
      root.style.setProperty("--strip-height", `${String(row.offsetHeight - liftRoom)}px`);
      // What places keep clear of follows the row of cards alone: a panel in its place, such as an
      // import's summary, leaves the map where it is (spec/features/photo-import.md, "After import").
      if (row.classList.contains("strip")) root.style.setProperty("--cards-height", `${String(row.offsetHeight - liftRoom)}px`);
      readSpace();
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(row);
    measured.current = { row, watch };
  });
  // Forgotten as well as stopped: React's strict mode runs this and the effects again on the same
  // elements, and a row still remembered would not be watched again.
  useEffect(() => () => {
    measured.current?.watch.disconnect();
    measured.current = undefined;
  }, []);
  // The phone's "Draw" button sits just above the choosing bar, whose lines change its height.
  useLayoutEffect(() => {
    const root = screen.current;
    const bar = root?.querySelector<HTMLElement>(":scope > .merge-bar");
    if (root && bar) root.style.setProperty("--bar-height", `${String(bar.offsetHeight)}px`);
  });
  useLayoutEffect(readSpace);

  // The cards coming back after the panel took their place: the current one is brought into view
  // at once, in the middle of the row on a phone.
  const stripShown = panelNode === undefined && cards.length > 0;
  const stripWas = useRef(stripShown);
  useLayoutEffect(() => {
    const returned = stripShown && !stripWas.current;
    stripWas.current = stripShown;
    if (!returned) return;
    hold();
    if (currentId !== undefined) elementFor(currentId)?.scrollIntoView(isList ? { behavior: "instant", block: "center" } : { behavior: "instant", inline: "center", block: "nearest" });
  }, [stripShown, currentId, isList, elementFor, hold]);

  // A new size moves every card: the current one is put back in the middle of the row, held as a
  // pin's selection is so that no other card passing becomes current (spec/features/timeline.md,
  // "Layout", "On a phone", "Card size"). Before the browser paints, so no scroll comes first.
  const sizeWas = useRef(cardSize);
  useLayoutEffect(() => {
    if (sizeWas.current === cardSize) return;
    sizeWas.current = cardSize;
    if (isList || currentId === undefined) return;
    hold();
    elementFor(currentId)?.scrollIntoView({ behavior: "instant", inline: "center", block: "nearest" });
  }, [cardSize, currentId, isList, elementFor, hold]);

  // A drop is ignored while a dialog of the screen's own is open, as well as when the caller says so.
  const dragging = useFileDrop(viewing === undefined && runViewing === undefined && coverAsk === undefined && !grouping && renaming === undefined ? add?.onDrop : undefined);

  const current = cards.find((c) => c.entry.log.id === currentId);
  // As the timeline shows it, where a stop of a group is dated against the group's day.
  const inTimeline = (id: LogId) => sections.flatMap((s) => s.items.flatMap((i) => (i.kind === "log" ? [i.card] : i.view.cards))).find((c) => c.entry.log.id === id);
  const open = merging || openId === undefined ? undefined : inTimeline(openId);
  const openedGroup = merging ? undefined : sections.flatMap((s) => s.items).flatMap((i) => (i.kind === "group" && i.view.group.id === openGroupId ? [i.view] : []))[0];

  // Edit is offered where something can be saved; it waits while work runs, and while another
  // form is open (one at a time).
  const editState: EditState = !edit ? "none" : edit.waiting || editing || merging ? "wait" : "ready";
  const editingCard = editing && cards.find((c) => c.entry.log.id === editing.id);
  // The logs nearest in time to the one edited, in time order, which photos may move into.
  const moveTargets = useMemo((): MoveTarget[] => {
    const at = editingCard?.entry.log.time.instant;
    if (at === undefined) return [];
    return cards
      .flatMap((c, i) => (c === editingCard ? [] : [{ c, i, apart: Math.abs(c.entry.log.time.instant - at) }]))
      .sort((a, b) => a.apart - b.apart || a.i - b.i)
      .slice(0, 6)
      .sort((a, b) => a.i - b.i)
      .map(({ c }) => ({ id: c.entry.log.id, title: logTitle(c, language), date: formatDate(language, localDate(c.entry.log.time)), times: cardTimes(c, language), photos: c.photos.length }));
  }, [cards, editingCard, language]);
  // While the form is open the log is called what is typed in it (spec/features/timeline.md, "Editing a log", "Title").
  // A title cleared in the form gives back what the log will be called without one; an untitled log keeps the name it
  // has, so a place changed in the form does not rename the open sheet.
  const typed = editing?.draft.title.trim();
  const cleared = editing && editingCard?.entry.log.title !== undefined && edit ? draftPlaceholder(editing.draft, editingCard.entry.log, edit.contents, language) : undefined;
  const heading = typed || cleared;
  // The "To do" box: for a log that, as saved, counts for a place on "Name places", while the form
  // has changed neither the log's place nor its name (spec/features/timeline.md, "Editing a log"). A place the
  // user said needs no name is found directly, as it is no longer among the places to name.
  const boxPlace = editing && editingCard && edit?.todo && editing.draft.place.kind === "kept" && editing.draft.placeName === undefined && countsForNaming(editingCard.entry.log, editingCard.photos.length > 0)
    ? [...placesToName(edit.contents), ...edit.contents.places.filter((p) => p.noNameNeeded === true && !p.name)].find((p) => p.id === editingCard.entry.log.placeId)
    : undefined;
  // A name typed in the box goes with the box: once a candidate or a lookup names the place, Save
  // must not rename it to text no longer shown (spec/features/timeline.md, "Editing a log", "To do").
  const boxGone = editing !== undefined && boxPlace === undefined && editing.draft.boxText !== "";
  useEffect(() => {
    if (boxGone) updateDraft((d) => ({ ...d, boxText: "" }));
  }, [boxGone, updateDraft]);
  const seeAll = () => {
    if (savingNow.current) return;
    if (hasChanges()) {
      setSeeingAll(true);
      setDiscarding(true);
      return;
    }
    openList();
  };
  // The form closes without saving, and the list takes its place.
  const openList = () => {
    endEdit();
    setOpenId(undefined);
    edit?.todo?.onSeeAll();
  };
  const form = editing && editingCard && edit && (
    <LogEditForm
      card={editingCard}
      contents={edit.contents}
      draft={editing.draft}
      update={(change) => { updateDraft(change, editing.form); }}
      picking={prompt !== undefined}
      onPick={canPick ? pickForForm : undefined}
      moveTargets={moveTargets}
      reader={{ read: edit.readPhoto, makeUrl: edit.makeUrl, onError: edit.onError }}
      nearby={edit.nearby}
      search={{ contents: edit.contents, controls, services: edit.places }}
      actions={isList ? { saving, canSave, onSave: () => { void save(); } } : undefined}
      todoBox={boxPlace && edit.todo && {
        place: boxPlace,
        lookup: edit.todo.lookup,
        count: edit.todo.count,
        working: edit.todo.working,
        saving,
        // Only when the list's own button would show: no lookup is on its way.
        canLookUpAgain: edit.todo.offersLookUp && (boxPlace.candidates?.length ?? 0) === 0,
        onName: (providerId) => { edit.todo?.onName(boxPlace.id, providerId); },
        onLookUp: () => { edit.todo?.onLookUp(boxPlace.id); },
        onNoNameNeeded: () => { edit.todo?.onNoNameNeeded(boxPlace.id); },
        onUndoNoName: () => { edit.todo?.onUndoNoName(boxPlace.id); },
        onSeeAll: seeAll,
      }}
      remove={merge && { waiting: merge.working, onDelete: () => { setDeleteAsk([editing.id]); } }}
      merge={merge && mergeable.has(editing.id) && mergeContents !== undefined && mergeOffered(mergeContents) ? {
        waiting: edit.waiting || saving,
        changed: draftHasChanges(editing.draft, editingCard.entry.log),
        onMerge: () => {
          endEdit();
          merge.start(editing.id);
        },
      } : undefined}
      asking={discarding || deleteAsk !== undefined}
      saving={saving}
      onEscape={escapeForm}
      onCancel={endEdit}
    />
  );

  const viewed = cards.find((c) => c.entry.log.id === viewing?.id);
  const viewedRun: PhotoRun | undefined = viewed && { title: logTitle(viewed, language), subtitle: <>{dayAndDate(viewed, language)}<ShiftMark card={viewed} long /></>, photos: viewed.photos };
  // "Change cover" waits as Rename and Ungroup do (spec/features/timeline.md, "A log's own cover").
  const coverState: CoverState = !edit || merging ? "none" : edit.waiting || editing || mergeSaving ? "wait" : "ready";
  const picksOf = (target: CoverTarget) => coverPicks.get(JSON.stringify(target)) ?? 0;
  // What the open picker offers; nothing once its log or group has gone, or something has taken
  // the timeline's place.
  const coverChoices = (): CoverChoices | undefined => {
    if (!coverAsk || !edit || merging || panelNode || coverAsk.list !== isList) return undefined;
    const { target } = coverAsk;
    const chosen = chosenCover(edit.contents, target);
    if ("log" in target) {
      const own = cards.find((c) => c.entry.log.id === target.log);
      if (!own || own.photos.length === 0) return undefined;
      return { name: logTitle(own, language), photos: own.photos, label: (i) => photoLabel(own.photos, i, language), automatic: own.photos[coverIndex(own.photos)], chosen };
    }
    const view = sections.flatMap((s) => s.items).flatMap((i) => (i.kind === "group" && i.view.group.id === target.group ? [i.view] : []))[0];
    if (!view || view.photos.length === 0) return undefined;
    const { lead } = groupCovers(photosToSummarize(view.cards), view.cards.map((c) => c.entry.log), undefined);
    const label = (i: number) => {
      const stop = view.stopOf[i];
      const photo = view.photos[i];
      return words.cover.groupPhoto(i + 1, view.photos.length, stop ? logTitle(stop, language) : "", photo ? formatTime(language, photo) : "");
    };
    return { name: view.group.name, photos: view.photos, label, automatic: view.photos.find((p) => p.id === lead?.id), chosen };
  };
  const covering = coverChoices();
  if (coverAsk && !covering) setCoverAsk(undefined);
  const isCovering = covering !== undefined;
  const onCovering = edit?.onCovering;
  useEffect(() => { onCovering?.(isCovering); }, [isCovering, onCovering]);
  const closeCover = useCallback(() => { setCoverAsk(undefined); }, []);
  const pickCover = (photo: PhotoId | undefined) => {
    if (!edit || !coverAsk) return;
    const key = JSON.stringify(coverAsk.target);
    edit.onCover(coverAsk.target, photo);
    setCoverPicks((was) => new Map(was).set(key, (was.get(key) ?? 0) + 1));
    setCoverAsk(undefined);
  };
  // Focus goes back to "Change cover" once the picker has gone and the button no longer waits for
  // the save, unless the user has moved on meanwhile. Only once the picker has been open: on a busy
  // page the click can come while an earlier render's effects are still owed, and React runs them
  // first, with the button already set and the picker not yet open.
  useEffect(() => {
    const button = coverOpener.current;
    if (coverAsk !== undefined) {
      coverShown.current = true;
      return;
    }
    if (!coverShown.current || !button || button.matches(":disabled")) return;
    coverOpener.current = undefined;
    if (button.isConnected && document.activeElement === document.body) button.focus();
  });

  // An import can take photos away from the viewed log while the viewer is open.
  const viewedIndex = viewed && viewing ? Math.min(viewing.index, viewed.photos.length - 1) : undefined;

  // What is open over the trip, lowest first, each with a step of history (spec/features/timeline.md, "Layout").
  const layers: Layer[] = [...pageLayers?.below ?? []];
  if ((open || openedGroup) && !panelNode && !isList) layers.push("sheet");
  if (merging) layers.push("merge");
  if (editing) layers.push("form");
  if (confirming || deleteAsk !== undefined || grouping || renaming !== undefined) layers.push("confirm");
  if (covering) layers.push("cover");
  if ((viewed && viewedIndex !== undefined && viewedIndex >= 0) || runViewing) layers.push("viewer");
  layers.push(...pageLayers?.above ?? []);
  if (lasso.drawing) layers.push("draw");
  // A point picked for a form is the form's to stop, as Escape does.
  if (prompt && !editing) layers.push("pick");
  // A pin's card is the top layer while it is open, but for Settings above it, and closes as anything else opens over the trip
  // (spec/features/map.md, "Map and timeline together"): once a layer is open that was not when the
  // card opened. The layers are compared, never counted: one closing as another opens leaves the
  // count as it was. A phone's sheet is the exception: the card stays above its marker in the strip
  // of map left, and back closes the card first. "Add a place" takes the map over, so it counts as one. Its pin going takes it too.
  const under: Held[] = [...layers];
  if (overlay) under.push("add");
  // A point picked for a form is no layer of its own, but it takes the map over just the same.
  if (prompt) under.push("pick");
  const cardLive = cardOpen !== undefined && pins.some((p) => p.place.id === cardOpen.id) && under.every((l) => l === "sheet" || cardOpen.under.includes(l));
  const card = cardLive ? cardOpen.id : undefined;
  if (cardOpen && !cardLive) setCardOpen(undefined);
  // What was under the card and has closed is no longer under it, so opening it again is a new layer.
  else if (cardOpen && cardOpen.under.some((l) => !under.includes(l))) setCardOpen({ ...cardOpen, under: cardOpen.under.filter((l) => under.includes(l)) });
  if (card !== undefined) layers.push("card");
  layers.push(...pageLayers?.top ?? []);
  useBackLayers(layers, (layer) => {
    switch (layer) {
      case "todo":
      case "clock":
      case "same-place":
      case "assistant":
      case "share":
      case "share-layout":
      case "settings":
        return pageLayers?.close(layer) ?? true;
      case "draw":
        lasso.stop();
        return true;
      case "pick":
        prompt?.onCancel();
        return true;
      case "card":
        setCardOpen(undefined);
        return true;
      case "sheet":
        setOpenId(undefined);
        setOpenGroupId(undefined);
        return true;
      case "cover":
        closeCover();
        return true;
      case "viewer":
        if (runViewing) closeRunViewer();
        else closeViewer();
        return true;
      case "form": {
        const closed = backOnForm();
        if (closed) pageLayers?.onBackClosed();
        return closed;
      }
      case "merge":
        stopMerging();
        pageLayers?.onBackClosed();
        return true;
      case "confirm":
        // Nothing happens while the save runs; the step comes back.
        if (mergeSavingNow.current) return false;
        setConfirmRequested(false);
        setDeleteAsk(undefined);
        setGroupRequested(false);
        setRenaming(undefined);
        return true;
    }
  });
  // Escape ends choosing, unless the confirmation, the photo viewer, an open menu or a dialog such
  // as Settings has it to answer. Heard before the document's listeners, so a menu that closes on this Escape is still
  // open when asked.
  const viewerOpen = viewed !== undefined || runViewing !== undefined;
  useEffect(() => {
    if (!merging || confirming || grouping || deleteAsk !== undefined || viewerOpen) return;
    const stop = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || menuIsOpen() || document.querySelector("[role='dialog'][aria-modal='true']")) return;
      if (lasso.drawing) lasso.stop();
      else stopMerging();
    };
    window.addEventListener("keydown", stop, true);
    return () => { window.removeEventListener("keydown", stop, true); };
  });

  // The place and time the user picked to keep; the defaults until then. Forgotten when the dialog opens.
  const [keepPicked, setKeepPicked] = useState<PlaceId>();
  const [timePicked, setTimePicked] = useState<number>();
  const offered = confirming && mergeContents ? mergePlaces(mergeContents, chosenIds) : undefined;
  const keep = offered?.find((x) => x.place.id === keepPicked)?.place.id ?? offered?.[0]?.place.id;
  const times = confirming && mergeContents ? mergeTimes(mergeContents, chosenIds) : undefined;
  const time = times && mergeContents && chosenIds ? (times.find((t) => t.time.instant === timePicked)?.time.instant ?? mergeDefaultTime(mergeContents, chosenIds)) : undefined;
  const mergePreview = confirming && mergeContents ? mergeLogs(mergeContents, chosenIds, keep, time) : undefined;
  const openConfirm = () => {
    setKeepPicked(undefined);
    setTimePicked(undefined);
    setConfirmRequested(true);
  };
  const closeConfirm = () => { setConfirmRequested(false); };
  const confirmMerge = async () => {
    if (!merge || !chosenIds || keep === undefined || time === undefined) return;
    setMergeSaving(true);
    try {
      if (await merge.save(chosenIds, keep, time)) {
        closeConfirm();
        merge.end();
        if (mergePreview) goTo(mergePreview.log.id);
      }
    } finally {
      setMergeSaving(false);
    }
  };
  // Deleting: what it asks, and the log that is current once the chosen ones are gone.
  const confirmDelete = async () => {
    if (!merge || !deleteAsk) return;
    const gone = new Set(deleteAsk);
    const order = cards.map((c) => c.entry.log.id);
    const at = currentId === undefined ? -1 : order.indexOf(currentId);
    const left = order.filter((id) => !gone.has(id));
    const after = currentId !== undefined && !gone.has(currentId) ? currentId : (order.slice(at + 1).find((id) => !gone.has(id)) ?? left.at(-1));
    setMergeSaving(true);
    try {
      if (await merge.delete(deleteAsk)) {
        setDeleteAsk(undefined);
        setConfirmRequested(false);
        merge.end();
        if (editing) endEdit();
        setOpenId(undefined);
        if (after !== undefined) goTo(after);
        else setCurrentId(undefined);
      }
    } finally {
      setMergeSaving(false);
    }
  };
  // Grouping (spec/features/timeline.md, "Groups"). Each change is one save of the trip.
  const saveGroups = async (next: TripContents, undo?: { words: string; restoreView: () => void }) => {
    if (!groups) return false;
    setMergeSaving(true);
    try {
      return await groups.save(next, undo);
    } finally {
      setMergeSaving(false);
    }
  };
  /** Puts back which groups are open as they were before a change, for its Undo. */
  const restoreView = () => {
    const was = expanded;
    return () => { setExpanded(was); };
  };
  const confirmGroup = async (name: string) => {
    if (!merge || !groups || !chosenIds || !toGroup?.ok) return;
    const id = groups.newId();
    if (!(await saveGroups(makeGroup(merge.contents, chosenIds, name, id)))) return;
    setGroupRequested(false);
    // The row shrinks as the stops give way to the card: the scroll that makes is no choice of the
    // user's, so it does not change the current log.
    hold();
    merge.end();
    const stops = toGroup.stops.map((s) => s.id);
    if (currentId === undefined || !stops.includes(currentId)) setCurrentId(stops[0]);
    setFollow("keep");
    setCardToShow(id);
  };
  useEffect(() => {
    if (cardToShow === undefined) return;
    const card = strip.current?.querySelector<HTMLElement>(`[data-group-id="${cardToShow}"]`);
    if (!card) return;
    setCardToShow(undefined);
    hold();
    card.scrollIntoView(isList ? { behavior: "instant", block: "center" } : { behavior: "instant", inline: "center", block: "nearest" });
    card.focus({ preventScroll: true });
  }, [cardToShow, sections, isList, hold]);
  const removeStops = async (from: GroupStops) => {
    if (!merge || !groups || !chosenIds) return;
    const removed = from.stops.filter((s) => chosenIds.includes(s.id));
    const next = removeFromGroup(merge.contents, removed.map((s) => s.id), groups.newId);
    const note = groupWords.removedStops(removed.length, from.group.name);
    if (!(await saveGroups(next, { words: note, restoreView: restoreView() }))) return;
    // Groups left from an expanded group stay expanded.
    if (expanded.has(from.group.id)) {
      const before = new Set(merge.contents.groups?.map((g) => g.id));
      for (const g of next.groups ?? []) if (!before.has(g.id)) expand(g.id);
    }
    merge.end();
    setReturnTo(removed[0]?.id);
  };
  const ungroupNow = async ({ group, stops }: { group: Group; stops: LogId | undefined }) => {
    if (!merge) return;
    if (await saveGroups(ungroup(merge.contents, group.id), { words: groupWords.ungrouped(group.name), restoreView: restoreView() })) setReturnTo(stops);
  };
  const confirmRename = async (name: string) => {
    if (!merge || renaming === undefined) return;
    if (await saveGroups(renameGroup(merge.contents, renaming, name))) setRenaming(undefined);
  };
  // Focus goes back to "Rename" once its dialog has gone and the button no longer waits, and only
  // once the dialog has been open, as for "Change cover" above.
  useEffect(() => {
    const button = renameOpener.current;
    if (renaming !== undefined) {
      renameShown.current = true;
      return;
    }
    if (!renameShown.current || !button || button.matches(":disabled")) return;
    renameOpener.current = undefined;
    button.focus();
  });
  /** Opens a group as a log opens, and frames the places of its stops. */
  const openGroupView = (view: GroupView, fromMarker?: boolean) => {
    if (editingNow.current) return;
    const stops = view.cards.map((c) => c.entry.log.id);
    const [first] = stops;
    if (first !== undefined && (currentId === undefined || !stops.includes(currentId))) select(first, "keep");
    setGroupFrame({ places: view.cards.flatMap((c) => c.place?.id ?? []), held: true, group: true, ...(fromMarker && { opens: view.group.id }), over: frame });
    if (!isList) {
      setOpenId(undefined);
      setOpenGroupId(view.group.id);
    }
  };
  /**
   * A group's marker, or its tag, opens it as its card does, and also expands its card so its
   * stops' cards show, bringing the current stop's card into view (spec/features/map.md, "Selecting
   * a group's marker"). It does nothing where the card cannot be tapped to open: while editing or
   * choosing, or behind a panel.
   */
  const openGroupFromMap = (id: GroupId) => {
    const view = sections.flatMap((s) => s.items).flatMap((i) => (i.kind === "group" && i.view.group.id === id ? [i.view] : []))[0];
    if (!view || editingNow.current || merging || panelNode) return;
    const stops = view.cards.map((c) => c.entry.log.id);
    // The stop that is current once it opens: one already current, else its first.
    const shown = currentId !== undefined && stops.includes(currentId) ? currentId : stops[0];
    openGroupView(view, true);
    expand(id);
    // The row's scrolling past other cards leaves the current log alone, as after a pin.
    holding.current = true;
    setStopToScroll(shown);
  };
  // After the render, since the group's stops' cards appear only once it has expanded.
  useEffect(() => {
    if (stopToScroll === undefined) return;
    setStopToScroll(undefined);
    strip.current
      ?.querySelector(`[data-log-id="${stopToScroll}"]`)
      ?.scrollIntoView(isList ? { behavior: "smooth", block: "center" } : { behavior: "smooth", inline: "center", block: "nearest" });
  }, [stopToScroll, isList]);
  const viewGroup = (view: GroupView, index: number) => {
    const { id } = view.group;
    // Back to the open group's large photo, in the sheet or on its card.
    const returnFocus = () => { screen.current?.querySelector<HTMLElement>(`.sheet .large-photo, [data-group-id="${id}"] .large-photo`)?.focus(); };
    setRunViewing({ run: groupRun(language, view), index, returnFocus, group: id });
  };
  const viewedInGroup = (id: GroupId) => (runViewing?.group === id ? runViewing.index : undefined);
  const renamed = shownGroups.find((g) => g.group.id === renaming);
  const groupWaits = !edit || edit.waiting || merging || editing !== undefined || mergeSaving;
  // A stop's open form keeps its group open.
  const canCollapse = (view: GroupView) => !editing || !view.cards.some((c) => c.entry.log.id === editing.id);
  const changesOf = ({ group, cards: stops }: GroupView): GroupChanges | undefined => groups && {
    waiting: groupWaits,
    // The menu has put focus back on its "⋯" button, where the dialog returns it.
    onRename: () => {
      renameOpener.current = document.activeElement as HTMLElement;
      renameShown.current = false;
      setRenaming(group.id);
    },
    onUngroup: () => { void ungroupNow({ group, stops: stops[0]?.entry.log.id }); },
  };
  /** The heading's chevron goes with the name, so the card takes the view and the focus. */
  const collapseFromHeading = (id: GroupId) => {
    hold();
    collapse(id);
    setCardToShow(id);
  };
  const headingControls = (view: GroupView) => (
    <GroupHeadingControls name={view.group.name} list={isList} onCollapse={canCollapse(view) ? () => { collapseFromHeading(view.group.id); } : undefined} changes={changesOf(view)} />
  );
  const groupItem = (view: GroupView) => {
    const { group } = view;
    const stops = view.cards.map((c) => c.entry.log.id);
    return (
      <GroupCard
        view={view}
        list={isList}
        current={currentId !== undefined && stops.includes(currentId)}
        expanded={expanded.has(group.id)}
        choosing={merging}
        onExpand={() => {
          lasso.forgetRefusal();
          expand(group.id);
        }}
        onCollapse={canCollapse(view) ? () => { collapse(group.id); } : undefined}
        onOpen={() => { openGroupView(view); }}
        changes={changesOf(view)}
        viewedIndex={viewedInGroup(group.id)}
        onView={(index) => { viewGroup(view, index); }}
        coverState={coverState}
        coverPicks={picksOf({ group: group.id })}
        onChangeCover={(button) => { changeCover({ group: group.id }, button); }}
      />
    );
  };
  const logItem = (card: Card) => {
    const id = card.entry.log.id;
    const choice: Choice | undefined = !merging ? undefined : lasso.choiceOf(id);
    return isList
      ? <DesktopCard key={id} card={card} current={id === currentId} viewedIndex={id === viewing?.id ? viewedIndex : undefined} onSelect={select} onView={view} edit={editState} onEdit={startEdit} form={id === editing?.id ? form : undefined} heading={id === editing?.id ? heading : undefined} choice={choice} onToggle={toggleChoice} coverState={coverState} coverPicks={picksOf({ log: id })} onChangeCover={changeCover} />
      : <LogCard key={id} card={card} current={id === currentId} choice={choice} onToggle={toggleChoice} onOpen={openCard} />;
  };
  const mergeBar = merge && chosenIds && check && (() => {
    const cardOf = (id: LogId) => cards.find((c) => c.entry.log.id === id);
    const inTheWay = (id: LogId) => {
      const c = cardOf(id);
      if (!c) return [];
      const lacks = mergeContents?.photos.some((p) => p.logId === id) ? ("point" as const) : ("photos" as const);
      return [{ title: logTitle(c, language), time: formatTime(language, { time: c.entry.log.time }), day: c.day.number, ...(check.kind === "cannot" && { lacks }) }];
    };
    const way = check.kind === "between" || check.kind === "cannot" ? check.logs.flatMap(inTheWay) : [];
    const days = chosenIds.flatMap((id) => cardOf(id)?.day.number ?? []);
    const from = shownGroups.find((g) => chosenIds.length > 0 && chosenIds.every((id) => g.stops.some((s) => s.id === id)));
    const taken = toGroup && !toGroup.ok && toGroup.why === "in-group" ? toGroup : undefined;
    const takenCard = taken && cardOf(taken.log.id);
    const groupAction = from
      ? { label: groupWords.removeFromGroup, ready: !merge.working && !mergeSaving, onClick: () => { void removeStops(from); } }
      : {
        label: groupWords.group,
        ready: toGroup?.ok === true && !merge.working,
        reason: taken && takenCard ? groupWords.alreadyIn(logTitle(takenCard, language), formatTime(language, { time: taken.log.time }), taken.group.name) : undefined,
        onClick: () => { setGroupRequested(true); },
      };
    const reason = lasso.saysChooseMore && check.kind === "too-few" ? undefined : mergeReason(check, way, days, language);
    return <MergeBar group={groupAction} count={chosenIds.length} line={lasso.line} onClear={chosenIds.length > 0 ? lasso.clear : undefined} reason={reason} ready={check.kind === "ok" && !merge.working} canDelete={chosenIds.length > 0 && !merge.working} onMerge={openConfirm} onDelete={() => { setDeleteAsk(chosenIds); }} onCancel={stopMerging} />;
  })();

  return (
    <div ref={screen} className={`trip cards-${cardSize}${prompt ? " pick-away" : ""}${lasso.drawing ? " drawing" : ""}`}>
      <header className="trip-bar">
        {back}
        <div className="trip-title">
          <h1>{trip.name}</h1>
          <span>
            {/* Without weekdays on a phone, where the header has little room (timeline.md). */}
            {days.length > 0 ? (
              <>
                <span className="span-long">{formatSpan(language, days[0]?.date ?? "", days.at(-1)?.date ?? "")}</span>
                <span className="span-short">{formatShortSpan(language, days[0]?.date ?? "", days.at(-1)?.date ?? "")}</span>
              </>
            ) : words.list.noLogs}
            {` · ${words.counts.logs(trip.logs.length)}`}
          </span>
        </div>
        {/* On a desktop these stop drawing too. Not the back button: it leaves the trip, and its own
            stepping back over the history must not meet drawing's. */}
        <div className="trip-bar-actions" onClick={isList ? lasso.stop : undefined}>
          {isList && add && cards.length > 0 && (
            <Menu
              label={words.add.label}
              icon={<AddLabel />}
              disabled={add.waiting}
              className="add-bar"
              buttonClassName="add-bar-button"
              itemsClassName="add-menu add-bar-items"
              items={addItems(add, words)}
            />
          )}
          {typeof menu === "function" ? menu(controls) : menu}
        </div>
      </header>

      <TripMap
        pins={pins}
        cardSize={cardSize}
        space={mapSpace}
        frame={groupFrame && groupFrame.over === frame ? groupFrame : importFramed}
        segments={segments}
        groups={mapGroups}
        onOpenGroup={openGroupFromMap}
        current={(open ?? current)?.entry.log}
        follow={follow}
        wait={rowMoving}
        compact={(open !== undefined || openedGroup !== undefined) && !prompt}
        onSelect={showPlace}
        onChooseVisit={showFromMap}
        preview={pendingPreview ?? preview}
        onView={onView}
        onAddHere={editing ? undefined : onAddAt}
        rename={editing || merging ? undefined : rename}
        picking={prompt ? setPending : picking}
        onDrawn={onDrawn}
        empty={cards.length === 0}
        onHandMove={handMove}
        card={card}
        onCard={(id) => { setCardOpen(id === undefined ? undefined : { id, under }); }}
        lasso={lasso.onMap}
      />

      {tools && <div className="trip-tools">{tools}</div>}

      {panelNode ?? (cards.length === 0 ? <EmptyPanel add={add} /> : <div ref={strip} className={pinned ? "strip loop-pinned" : "strip"} role="region" aria-label={words.timeline.label} onScroll={onScroll} onScrollEnd={release} onWheel={unpin} onTouchStart={release} onTouchMove={() => { setPinned(false); }} onKeyDown={unpin} {...stripGestures}
        // Heard after the card or button pressed has answered, so that what it opens takes
        // drawing's step of history in the same render.
        onClick={isList ? lasso.stop : undefined}
      >
        {sections.map(({ day, items }) => {
          const open = items.flatMap((i) => (i.kind === "group" && expanded.has(i.view.group.id) ? [i.view] : []));
          const shown = open.find((v) => named.has(v.group.id));
          const inHead = !isList && shown;
          return (
            <section key={day.number} className="day" data-day-number={day.number} aria-labelledby={`day-${String(day.number)}`}>
              <div className="day-head">
                <span className="day-dot" style={{ background: dayColor(day.number) }} aria-hidden="true" />
                <h2 id={`day-${String(day.number)}`} data-day>{words.timeline.day(day.number)}</h2>
                <span>{formatDate(language, day.date)}</span>
                {inHead && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="head-name">{inHead.group.name}</span>
                    {headingControls(inHead)}
                  </>
                )}
              </div>
              {/* Kept while the day has an expanded group, named or not, so nothing moves as its
                  stops scroll in and out of view. */}
              {isList && open.length > 0 && (
                <div className="group-line">
                  {shown && (
                    <>
                      <span className="head-name"><GroupTitle view={shown} /></span>
                      {headingControls(shown)}
                    </>
                  )}
                </div>
              )}
              <div className="cards">
                {items.map((item) => (item.kind === "log" ? logItem(item.card) : (
                  <Fragment key={item.view.group.id}>
                    {groupItem(item.view)}
                    {expanded.has(item.view.group.id) && <ExpandedStops group={item.view.group.id}>{item.view.cards.map(logItem)}</ExpandedStops>}
                  </Fragment>
                )))}
              </div>
            </section>
          );
        })}
        {isList && mergeBar}
      </div>)}
      {!isList && !panelNode && (lasso.drawing ? <DrawBar className="merge-bar" hint={lasso.hint} onDone={lasso.stop} /> : mergeBar)}
      {isList && lasso.drawing && <DrawBar className="lasso-float" hint={lasso.hint} onDone={lasso.stop} />}

      {!isList && add && cards.length > 0 && !add.waiting && !merging && open === undefined && openedGroup === undefined && !panelNode && (
        <Menu
          label={words.add.label}
          icon={(isOpen) => (isOpen ? "×" : "+")}
          className={handMoved ? "add-fab away" : "add-fab"}
          buttonClassName="add-fab-button"
          itemsClassName="add-menu add-fab-items"
          items={addItems(add, words)}
        />
      )}

      {overlay?.(controls)}
      {notes}

      {prompt && (
        <div ref={pickBar} className="pick-bar">
          <p className="pick-words" aria-live="polite" title={pendingWords}>{pendingWords ?? prompt.text}</p>
          {pendingWords && <button type="button" className="primary" onClick={usePending}>{pendingPlace ? words.pick.usePlace : words.pick.usePoint}</button>}
          <button type="button" className="secondary" autoFocus onClick={prompt.onCancel}>{words.form.cancel}</button>
        </div>
      )}
      {pickLost && (
        <div className="pick-bar">
          <p>{words.pick.lost}</p>
          <button type="button" className="secondary" onClick={() => { setPickLost(false); }}>{words.form.ok}</button>
        </div>
      )}

      {open && !panelNode && (
        <LogSheet
          key={open.entry.log.id}
          card={open}
          edit={editState}
          onEdit={() => { startEdit(open.entry.log.id); }}
          form={editing?.id === open.entry.log.id ? { node: form, heading, saving, canSave, onSave: () => { void save(); }, onCancel: endEdit } : undefined}
          viewedIndex={open.entry.log.id === viewing?.id ? viewedIndex : undefined}
          onView={(index) => { view(open.entry.log.id, index); }}
          onClose={() => { setOpenId(undefined); }}
          coverState={coverState}
          coverPicks={picksOf({ log: open.entry.log.id })}
          onChangeCover={changeCover}
        />
      )}
      {openedGroup && !panelNode && !isList && (
        <GroupSheet
          key={openedGroup.group.id}
          view={openedGroup}
          viewedIndex={viewedInGroup(openedGroup.group.id)}
          onView={(index) => { viewGroup(openedGroup, index); }}
          onClose={() => { setOpenGroupId(undefined); }}
          coverState={coverState}
          coverPicks={picksOf({ group: openedGroup.group.id })}
          onChangeCover={(button) => { changeCover({ group: openedGroup.group.id }, button); }}
        />
      )}
      {viewedRun && viewedIndex !== undefined && viewedIndex >= 0 && <PhotoViewer run={viewedRun} index={viewedIndex} phone={!isList} onShow={showInViewer} onClose={closeViewer} />}
      {runViewing && <PhotoViewer run={runViewing.run} index={runViewing.index} phone={!isList} onShow={showInRunViewer} onClose={closeRunViewer} />}
      {covering && <CoverPicker choices={covering} waiting={coverState === "wait"} onPick={pickCover} onClose={closeCover} />}
      {grouping && merge && groups && (
        <GroupNameDialog
          title={groupWords.title(toGroup.stops.length)}
          action={groupWords.group}
          contents={merge.contents}
          stops={toGroup.stops}
          nearby={groups.nearby}
          waiting={merge.working}
          saving={mergeSaving}
          onSave={(name) => { void confirmGroup(name); }}
          onCancel={() => { setGroupRequested(false); }}
        >
          {toGroup.between.length > 0 && (
            <div className="group-between">
              <p className="summary-aside">{groupWords.alsoTakesIn(toGroup.between.length)}</p>
              <ul>
                {toGroup.between.map((log) => {
                  const between = cards.find((c) => c.entry.log.id === log.id);
                  return <li key={log.id}>{`${between ? logTitle(between, language) : ""} · ${formatTime(language, { time: log.time })}`}</li>;
                })}
              </ul>
            </div>
          )}
        </GroupNameDialog>
      )}
      {renamed && merge && groups && (
        <GroupNameDialog
          title={groupWords.renameTitle}
          action={groupWords.save}
          initial={renamed.group.name}
          contents={merge.contents}
          stops={renamed.stops}
          nearby={groups.nearby}
          waiting={merge.working}
          saving={mergeSaving}
          onSave={(name) => { void confirmRename(name); }}
          onCancel={() => { setRenaming(undefined); }}
        />
      )}
      {deleteAsk !== undefined && merge && (
        <DeleteConfirm
          question={deleteQuestion(deleteAsk.length, merge.contents.photos.filter((p) => deleteAsk.includes(p.logId)).length, language)}
          photos={merge.contents.photos.some((p) => deleteAsk.includes(p.logId))}
          saving={mergeSaving}
          working={merge.working}
          onDelete={() => { void confirmDelete(); }}
          onCancel={() => { setDeleteAsk(undefined); }}
        />
      )}
      {mergePreview && offered && times && mergeContents && chosenIds && (() => {
        const chosenLogs = mergeContents.logs.filter((l) => chosenIds.includes(l.id));
        const choices = offered.map((x) => {
          const first = chosenLogs.filter((l) => l.placeId === x.place.id).reduce((a, b) => (b.time.instant < a.time.instant ? b : a));
          return { place: x.place, photos: x.photos, from: formatTime(language, { time: first.time }) };
        });
        const acrossDays = new Set(times.map((t) => localDate(t.time))).size > 1;
        const timeOptions = times.map((t) => {
          const log = chosenLogs.find((l) => l.id === t.logs[0]);
          const title = log ? titleOf(log, mergeContents.places.find((p) => p.id === log.placeId), language) : "";
          return { instant: t.time.instant, label: timeChoiceWords(t, acrossDays, title, language) };
        });
        // A named place that goes while the one kept has no name: the name is lost with it.
        const kept = mergePreview.contents.places.find((p) => p.id === keep);
        const goes = kept && namesGoWords(choices.map((c) => c.place), kept, mergePreview.contents.places, language);
        const spread = mergeSpread(mergeContents, chosenIds);
        return (
          <MergeConfirm
            count={chosenIds.length}
            log={mergePreview.log}
            place={kept}
            photos={mergePreview.contents.photos.filter((p) => p.logId === mergePreview.log.id)}
            choices={choices}
            keep={keep}
            onKeep={setKeepPicked}
            times={timeOptions}
            time={time}
            onTime={setTimePicked}
            nameGoes={goes}
            apart={spread > 1000 ? apartWords(spread, language) : undefined}
            saving={mergeSaving}
            working={merge.working}
            onMerge={() => { void confirmMerge(); }}
            onCancel={closeConfirm}
          />
        );
      })()}
      {discarding && editing && (
        <Dialog
          title={words.edit.discardTitle}
          onClose={stopAsking}
          actions={
            <>
              <button type="button" className="secondary" autoFocus onClick={stopAsking}>{words.edit.keepEditing}</button>
              <button type="button" className="primary danger" onClick={() => {
                if (seeingAll) {
                  openList();
                } else {
                  endEdit();
                  pageLayers?.onBackClosed();
                }
              }}>{words.edit.discard}</button>
            </>
          }
        >
          <p className="summary-aside">{words.edit.discardText}</p>
        </Dialog>
      )}
      {dragging && <div className="drop-overlay"><span>{words.importSummary.dropToImport}</span></div>}
    </div>
  );
}

const addItems = (add: AddActions, words: Words) => [
  { label: words.add.importPhotos, onChoose: add.onImport },
  { label: words.add.addPlace, onChoose: add.onAddPlace },
];

/** The desktop's "+ Add ⌄"; its name for assistive technology is the button's label. */
function AddLabel() {
  const words = useWords();
  return (
    <>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      {words.add.button}
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </>
  );
}

/**
 * Where the timeline would be for a trip with no logs: the one place to start adding
 * (spec/features/timeline.md, "Adding to a trip").
 */
function EmptyPanel({ add }: { add: AddActions | undefined }) {
  const words = useWords();
  return (
    <section className="empty-panel">
      <h2>{words.add.noPhotos}</h2>
      {add && (
        <>
          <button type="button" className="primary" disabled={add.waiting} onClick={add.onImport}>
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            {words.add.importPhotos}
          </button>
          <button type="button" className="link" disabled={add.waiting} onClick={add.onAddPlace}>{words.add.addPlaceByHand}</button>
        </>
      )}
    </section>
  );
}

/**
 * A log's card in a phone's row. Kept from rendering again unless its own props change, since the
 * current log changes at every card the row scrolls past.
 */
const LogCard = memo(function LogCard({ card, current, choice, onToggle, onOpen }: { card: Card; current: boolean; choice: Choice | undefined; onToggle: ((id: LogId) => void) | undefined; onOpen: (id: LogId) => void }) {
  const language = useLanguage();
  const words = useWords();
  const cover = coverOf(card);
  const Tag = choice === undefined ? "button" : "div";
  return (
    <Tag
      {...(choice === undefined ? { type: "button" as const } : {})}
      // A cover still loading keeps the words' look over a photo, so they do not change when it arrives.
      className={`card${current ? " current lifted" : ""}${cover?.url || cover?.loading ? "" : " plain"}${choice === undefined ? "" : " choosing"}`}
      data-log-id={card.entry.log.id}
      style={{ backgroundImage: cover?.url ? `url("${cover.url}")` : undefined, borderColor: current ? dayColor(card.day.number) : undefined }}
      // A tap on the card ticks it; the checkbox itself does its own toggling.
      onClick={(e: MouseEvent) => {
        if (choice === undefined) onOpen(card.entry.log.id);
        else if (!(e.target instanceof HTMLInputElement)) onToggle?.(card.entry.log.id);
      }}
    >
      {choice !== undefined && <ChoiceBox card={card} choice={choice} onToggle={onToggle} />}
      <Marks card={card} />
      <span className="card-text">
        <span className="card-title">{logTitle(card, language)}</span>
        <span className="card-meta">
          <span>{cardTimes(card, language)}</span>
          <NoPoint card={card} />
          <SetByYou card={card} />
          <ShiftMark card={card} />
          {card.photos.length > 0 && <span className="photo-count">{words.counts.photos(card.photos.length)}</span>}
        </span>
      </span>
    </Tag>
  );
});

/** Whether a log can be edited now: not at all, wait, or yes. */
export type EditState = "none" | "wait" | "ready";

function LogSheet({ card, edit, onEdit, form, viewedIndex, onView, onClose, coverState, coverPicks, onChangeCover }: {
  card: Card;
  edit: EditState;
  onEdit: () => void;
  /** The open edit form and what its Save and Cancel do, in the sheet's head in place of Close. */
  form: { node: ReactNode; heading: string | undefined; saving: boolean; canSave: boolean; onSave: () => void; onCancel: () => void } | undefined;
  /** The photo the viewer shows while it is open on this log, which the sheet follows. */
  viewedIndex: number | undefined;
  /** Opens the viewer on the photo shown. */
  onView: (index: number) => void;
  onClose: () => void;
  coverState: CoverState;
  coverPicks: number;
  onChangeCover: (target: CoverTarget, button: HTMLElement) => void;
}) {
  // It opens on the cover, the photo the card showed.
  const [shown, setShown] = useShownPhoto(card.photos, viewedIndex, card.entry.log.cover, coverPicks);
  const language = useLanguage();
  const words = useWords();
  const titleId = `log-${card.entry.log.id}`;
  const sheet = useRef<HTMLElement>(null);

  // While a form is open Escape is the form's to answer, and while the viewer is open, the viewer's.
  const editing = form !== undefined;
  useSheetDrag(sheet, !editing, onClose);
  const viewing = viewedIndex !== undefined;
  useEffect(() => {
    if (editing || viewing) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose, editing, viewing]);

  const photo = card.photos[shown];
  const estimated = estimatedCount(card, language);
  return (
    <section ref={sheet} className={editing ? "sheet editing" : "sheet"} role="dialog" aria-labelledby={titleId}>
      <div className="sheet-handle" aria-hidden="true" />
      <div className="sheet-body">
        {photo && !editing && (
          <div className="cover">
            <LargePhoto photos={card.photos} index={shown} onOpen={() => { onView(shown); }} />
            {photo.estimated !== undefined && <EstimateTag key={shown} kind={photo.estimated} />}
            <span className="day-tag" style={{ background: dayColor(card.day.number) }}>{words.timeline.day(card.day.number)}</span>
            <span className="count">{photoPosition(card.photos, shown, language)}</span>
            <ChangeCover state={coverState} onOpen={(button) => { onChangeCover({ log: card.entry.log.id }, button); }} />
          </div>
        )}
        <div className="sheet-head">
          <div>
            <h2 id={titleId}>{form?.heading ?? logTitle(card, language)}</h2>
            <p className="when">
              {`${cardTimes(card, language)} · ${formatDate(language, card.day.date, card.entry.dateShift)}${estimated ? ` · ${estimated}` : ""}`}
              <NoPoint card={card} />
              <SetByYou card={card} />
              <ShiftMark card={card} long />
            </p>
          </div>
          {form ? (
            <div className="sheet-actions">
              <button type="button" className="close" disabled={form.saving} onClick={form.onCancel}>{words.form.cancel}</button>
              <button type="button" className="close save" disabled={!form.canSave} onClick={form.onSave}>{words.form.save}</button>
            </div>
          ) : (
            <div className="sheet-actions">
              {edit !== "none" && <button type="button" className="close" disabled={edit === "wait"} onClick={onEdit}>{words.card.edit}</button>}
              <button type="button" className="close" onClick={onClose}>{words.card.close}</button>
            </div>
          )}
        </div>
        {form?.node}
        {!editing && card.entry.log.description && <p className="note">{card.entry.log.description}</p>}
        {!editing && card.photos.length > 1 && (
          <div className="thumbs">
            {card.photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className={i === shown ? "thumb on" : "thumb"}
                style={{ backgroundImage: p.url ? `url("${p.url}")` : undefined }}
                aria-label={thumbLabel(p, i, language)}
                aria-pressed={i === shown}
                onClick={() => { setShown(i); }}
              >
                {p.estimated !== undefined && (
                  <span className="thumb-mark">
                    <EstimateRing />
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
