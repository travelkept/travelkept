/**
 * Sharing a trip as an image (spec/features/sharing.md, "Sharing as an image"): what is picked, what
 * layouts it fits and which photo stands for what. The image itself is in share-image.ts.
 */
import type { GroupId, Log, LogId, PhotoId, Place, PlaceCity, PlaceId } from "./model";
import type { LocalTime } from "./time";
import { byTime } from "./timeline";

// ---- cities ----

/** The city looked up for the place, while the point it was looked up for is still the place's own. */
export function validCity(place: Place): string | undefined {
  const { city } = place;
  return city && city.lat === place.lat && city.lng === place.lng ? city.name : undefined;
}

export type KnownCities = ReadonlyMap<PlaceId, string>;

export function knownCities(places: readonly Place[]): Map<PlaceId, string> {
  return new Map(places.flatMap((p) => {
    const city = validCity(p);
    return city === undefined ? [] : [[p.id, city] as const];
  }));
}

/** The place with its city kept, the trip otherwise as it was. */
export function setPlaceCity<T extends { places: Place[] }>(contents: T, id: PlaceId, city: PlaceCity): T {
  return { ...contents, places: contents.places.map((p) => (p.id === id ? { ...p, city } : p)) };
}

// ---- choosing what to share ----

export interface SharePhoto {
  id: PhotoId;
  logId: LogId;
  time: LocalTime;
  onDevice: boolean;
}

/** A group as the dialog takes it: its stops in time order, as `groupsWithStops` gives them. */
export interface ShareGroup {
  id: GroupId;
  name: string;
  logIds: readonly LogId[];
  /** The group's cover by the timeline's rule: the one chosen for it, else its first stop's. */
  cover?: PhotoId;
}

export interface ShareTrip {
  name: string;
  places: readonly Place[];
  logs: readonly Log[];
  photos: readonly SharePhoto[];
  groups?: readonly ShareGroup[];
  /**
   * Each log's cover, chosen or by the timeline's rule, which needs what only the screen knows of a
   * photo.
   */
  covers?: ReadonlyMap<LogId, PhotoId>;
}

export interface ShareSelection {
  logs: ReadonlySet<LogId>;
  photos: ReadonlySet<PhotoId>;
}

export const noSelection: ShareSelection = { logs: new Set(), photos: new Set() };

/**
 * The trip as step 1 offers it. `isHidden` keeps items out of the choice altogether, so nothing
 * downstream can share one. Nothing is hidden unless asked.
 */
export function sharePickList(trip: ShareTrip, isHidden: (item: Log | SharePhoto) => boolean = () => false): { trip: ShareTrip; hidden: number } {
  const logs = trip.logs.filter((l) => !isHidden(l));
  const shown = new Set(logs.map((l) => l.id));
  const offered = trip.photos.filter((p) => shown.has(p.logId));
  const photos = offered.filter((p) => !isHidden(p));
  // A group is a block only while two of its stops are there to pick.
  const groups = (trip.groups ?? []).map((g) => ({ ...g, logIds: g.logIds.filter((id) => shown.has(id)) })).filter((g) => g.logIds.length >= 2);
  return { trip: { ...trip, logs, photos, ...(trip.groups && { groups }) }, hidden: trip.logs.length - logs.length + offered.length - photos.length };
}

export function canTickPhoto(trip: ShareTrip, id: PhotoId): boolean {
  return trip.photos.some((p) => p.id === id && p.onDevice);
}

/** Whether a photo's box shows ticked: only a photo that is here, as only those are counted and drawn. */
export function photoTicked(trip: ShareTrip, selection: ShareSelection, id: PhotoId): boolean {
  return selection.photos.has(id) && canTickPhoto(trip, id);
}

export function toggleShareLog(trip: ShareTrip, selection: ShareSelection, id: LogId): ShareSelection {
  const logs = new Set(selection.logs);
  const photos = new Set(selection.photos);
  const ticked = logs.delete(id);
  if (!ticked) logs.add(id);
  for (const p of trip.photos) {
    if (p.logId !== id) continue;
    if (ticked) photos.delete(p.id);
    else if (p.onDevice) photos.add(p.id);
  }
  return { logs, photos };
}

export function toggleSharePhoto(trip: ShareTrip, selection: ShareSelection, id: PhotoId): ShareSelection {
  const photo = trip.photos.find((p) => p.id === id);
  if (!photo?.onDevice) return selection;
  const logs = new Set(selection.logs);
  const photos = new Set(selection.photos);
  if (photos.delete(id)) {
    if (!trip.photos.some((p) => p.logId === photo.logId && photos.has(p.id))) logs.delete(photo.logId);
  } else {
    photos.add(id);
    logs.add(photo.logId);
  }
  return { logs, photos };
}

export function selectAllToShare(trip: ShareTrip): ShareSelection {
  return { logs: new Set(trip.logs.map((l) => l.id)), photos: new Set(trip.photos.filter((p) => p.onDevice).map((p) => p.id)) };
}

export function shareCounts(trip: ShareTrip, selection: ShareSelection): { logs: number; photos: number } {
  // A photo ticked while it was still being read, that turned out not to be here, is not counted.
  return { logs: selection.logs.size, photos: trip.photos.filter((p) => p.onDevice && selection.photos.has(p.id)).length };
}

export const tickedLogs = (trip: ShareTrip, selection: ShareSelection): Log[] => trip.logs.filter((l) => selection.logs.has(l.id)).sort(byTime);

const byPhotoTime = (a: SharePhoto, b: SharePhoto) => a.time.instant - b.time.instant || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const tickedPhotos = (trip: ShareTrip, selection: ShareSelection): SharePhoto[] => trip.photos.filter((p) => p.onDevice && selection.photos.has(p.id)).sort(byPhotoTime);

/** The places of the ticked logs, each once, in time order. */
function tickedPlaces(trip: ShareTrip, selection: ShareSelection): Place[] {
  const byId = new Map(trip.places.map((p) => [p.id, p]));
  const places = tickedLogs(trip, selection).flatMap((l) => (l.placeId === undefined ? [] : (byId.get(l.placeId) ?? [])));
  return [...new Set(places)];
}

export function placesToLookUpCity(trip: ShareTrip, selection: ShareSelection, known: KnownCities): Place[] {
  return tickedPlaces(trip, selection).filter((p) => !known.has(p.id));
}

export function unknownCityCount(trip: ShareTrip, selection: ShareSelection, known: KnownCities): number {
  return placesToLookUpCity(trip, selection, known).length;
}

// ---- groups ----

const groupOfTrip = (trip: ShareTrip, id: GroupId): ShareGroup => {
  const group = trip.groups?.find((g) => g.id === id);
  if (!group) throw new Error(`No group ${id}`);
  return group;
};

/** By stops alone: a stop counts once ticked, whichever of its photos are. */
export function groupState(trip: ShareTrip, selection: ShareSelection, id: GroupId): "none" | "some" | "all" {
  const { logIds } = groupOfTrip(trip, id);
  const ticked = logIds.filter((l) => selection.logs.has(l)).length;
  return ticked === 0 ? "none" : ticked === logIds.length ? "all" : "some";
}

export function toggleShareGroup(trip: ShareTrip, selection: ShareSelection, id: GroupId): ShareSelection {
  const stops = new Set(groupOfTrip(trip, id).logIds);
  const untick = groupState(trip, selection, id) === "all";
  const logs = new Set(selection.logs);
  const photos = new Set(selection.photos);
  for (const stop of stops) {
    if (untick) logs.delete(stop);
    else logs.add(stop);
  }
  for (const p of trip.photos) {
    if (!stops.has(p.logId)) continue;
    if (untick) photos.delete(p.id);
    else if (p.onDevice) photos.add(p.id);
  }
  return { logs, photos };
}

/** The log's cover while it is here, else its first photo that is. */
function stopCover(trip: ShareTrip, logId: LogId): PhotoId | undefined {
  const here = trip.photos.filter((p) => p.logId === logId && p.onDevice);
  const cover = trip.covers?.get(logId);
  return here.find((p) => p.id === cover)?.id ?? here.sort(byPhotoTime)[0]?.id;
}

const stopCovers = (trip: ShareTrip, id: GroupId): PhotoId[] => groupOfTrip(trip, id).logIds.flatMap((stop) => stopCover(trip, stop) ?? []);

/** How many photos a group's block shows, as its card in the timeline does. */
const MOSAIC = 4;

/** The group's cover, then the stops' covers, spread evenly to the last, as its card picks them. */
export function shareGroupMosaic(trip: ShareTrip, id: GroupId): PhotoId[] {
  const lead = shareGroupCover(trip, id);
  const covers = lead === undefined ? [] : [lead, ...stopCovers(trip, id).filter((p) => p !== lead)];
  const count = Math.min(MOSAIC, covers.length);
  return Array.from({ length: count }, (_, i) => covers[count === 1 ? 0 : Math.round((i * (covers.length - 1)) / (count - 1))]).filter((p) => p !== undefined);
}

/**
 * The one photo that stands for a whole group, wherever a layout picks one: its cover while that is
 * a photo of a stop offered here, else the first stop's.
 */
export function shareGroupCover(trip: ShareTrip, id: GroupId): PhotoId | undefined {
  const { cover, logIds } = groupOfTrip(trip, id);
  const offered = trip.photos.some((p) => p.id === cover && p.onDevice && logIds.includes(p.logId));
  return offered ? cover : stopCovers(trip, id)[0];
}

// ---- layouts ----

export type ShareLayoutKind = "postcard" | "route" | "collage";
export type LayoutFit = { fits: true } | { fits: false; why: "photos"; need: number; have: number } | { fits: false; why: "places"; need: 2; have: number };

const COLLAGE_MIN = 3;
const COLLAGE_MAX = 9;

export function layoutFits(trip: ShareTrip, selection: ShareSelection): Record<ShareLayoutKind, LayoutFit> {
  const have = tickedPhotos(trip, selection).length;
  const needs = (need: number): LayoutFit => (have >= need ? { fits: true } : { fits: false, why: "photos", need, have });
  const places = new Set(trip.places.map((p) => p.id));
  const pointed = tickedLogs(trip, selection).filter((l) => l.placeId !== undefined && places.has(l.placeId)).length;
  return {
    postcard: needs(1),
    route: pointed >= 2 ? { fits: true } : { fits: false, why: "places", need: 2, have: pointed },
    collage: needs(COLLAGE_MIN),
  };
}

/** The layout step 2 opens with; undefined when none fits what is ticked. */
export function defaultLayout(trip: ShareTrip, selection: ShareSelection): ShareLayoutKind | undefined {
  const fits = layoutFits(trip, selection);
  if (selection.logs.size > 1 && fits.route.fits) return "route";
  return (["postcard", "route", "collage"] as const).find((kind) => fits[kind].fits);
}

// ---- which photos ----

export function postcardChoices(trip: ShareTrip, selection: ShareSelection): PhotoId[] {
  return tickedPhotos(trip, selection).map((p) => p.id);
}

export function postcardPhoto(trip: ShareTrip, selection: ShareSelection, chosen?: PhotoId): PhotoId | undefined {
  const ticked = postcardChoices(trip, selection);
  const has = (id: PhotoId | undefined): id is PhotoId => id !== undefined && ticked.includes(id);
  if (has(chosen)) return chosen;
  const logs = tickedLogs(trip, selection);
  const group = trip.groups?.find((g) => logs.every((l) => g.logIds.includes(l.id)));
  const groups = group && logs.length > 0 ? shareGroupCover(trip, group.id) : undefined;
  if (has(groups)) return groups;
  const first = logs[0] && trip.covers?.get(logs[0].id);
  // A cover is a photo of its own log or none at all.
  const own = trip.photos.some((p) => p.id === first && p.logId === logs[0]?.id);
  return own && has(first) ? first : ticked[0];
}

export function collagePhotos(trip: ShareTrip, selection: ShareSelection): PhotoId[] {
  return postcardChoices(trip, selection).slice(0, COLLAGE_MAX);
}

// ---- places as the image writes them ----

export type PlaceMode = "city" | "exact" | "hidden";

/** A route is a picture of where one went, so it names places; the others say only the city. */
export const defaultPlace = (layout: ShareLayoutKind): PlaceMode => (layout === "route" ? "exact" : "city");

/** A log's place as the image writes it. Never the coordinates an unnamed place is shown by on screen. */
export function placeLabel(log: Log, place: Place | undefined, mode: PlaceMode, known: KnownCities): string | undefined {
  switch (mode) {
    case "city":
      return place && known.get(place.id);
    case "exact":
      return log.title ?? (place ? place.name : log.toFind?.name);
    case "hidden":
      return undefined;
  }
}
