/** The domain model (spec/concepts.md). */
import type { PhotoCoords } from "./photo-coords";
import type { LocalTime, Zone } from "./time";

declare const brand: unique symbol;
/** An identifier that cannot be mixed up with another kind's identifier. */
type Id<Kind extends string> = string & { readonly [brand]: Kind };

export type TripId = Id<"Trip">;
export type PlaceId = Id<"Place">;
export type LogId = Id<"Log">;
export type PhotoId = Id<"Photo">;
export type GroupId = Id<"Group">;

declare const stamped: unique symbol;
/**
 * When an item was last changed, in milliseconds since the Unix epoch: what sync compares to keep
 * the last edit (spec/features/sync.md, "Conflicts"). Branded so no other time passes for one.
 */
export type ChangeTime = number & { readonly [stamped]: true };
export const changeTime = (ms: number): ChangeTime => ms as ChangeTime;

/** A record that an item was deleted and when, so that sync deletes it on the other devices too. */
export interface Removal {
  kind: "place" | "log" | "photo" | "group";
  id: string;
  at: ChangeTime;
}

/** One journey and the workspace that holds it. */
export interface Trip {
  /** Absent in files from before change times, which reads as never changed. */
  changedAt?: ChangeTime;
  id: TripId;
  name: string;
  /** Fills in the zone of a time that carries none (spec/concepts.md, "Time"). */
  homeZone: Zone;
  /**
   * Minutes within which photos with no place share one row on the to-do list; 0 is off, one row
   * per photo. Absent until the user chooses, which means five (spec/trip-format.md, "trip.json").
   */
  unplacedGapMinutes?: number;
  /**
   * The cameras whose clock the user corrected or said was right, each at most once: its
   * correction in whole minutes, positive when the camera was behind, 0 when its clock is right
   * (spec/features/photo-import.md, "Correcting a camera's clock").
   */
  cameraClocks?: CameraClock[];
}

/** A camera's clock correction, the camera named as its photos name it ("SONY ILCE-6000"). */
export interface CameraClock {
  camera: string;
  offsetMinutes: number;
  /**
   * Its own, apart from the trip's: corrections of different cameras made apart both last, and
   * renaming the trip elsewhere neither loses nor brings back one.
   */
  changedAt?: ChangeTime;
}

/** Where a place came from, so a confirmed place can be told from a guessed one (spec/concepts.md). */
export type PlaceSource = "search" | "manual" | "inferred";

/** A named point on the map. It has no time of its own. */
export interface Place {
  /** Absent in files from before change times, which reads as never changed. */
  changedAt?: ChangeTime;
  id: PlaceId;
  tripId: TripId;
  lat: number;
  lng: number;
  /** Absent for a place dropped on the map and never named; the map shows its coordinates. */
  name?: string;
  /**
   * The search provider's identifier for the place, naming the provider and the object
   * ("osm:W336641107"), so one provider's identifiers are never compared with another's.
   */
  providerId?: string;
  source: PlaceSource;
  /**
   * For an unnamed place an import made: the nearest points of interest to choose a name from
   * (spec/features/photo-import.md, "Placing photos"). Ignored once the place has a name, and
   * dropped when the app next saves it.
   */
  candidates?: PoiCandidate[];
  /**
   * An unnamed place the app still owes a lookup of points of interest (spec/features/photo-import.md,
   * "Looking up names"). Written only when true; cleared once a lookup answers for the place,
   * whatever it found, or the place gets a name.
   */
  lookUp?: true;
  /**
   * The user said this unnamed place needs no name (spec/features/photo-import.md, "Name places",
   * "No name needed"). Written only when true; ignored once the place has a name, and dropped when
   * the place is named or its name is cleared.
   */
  noNameNeeded?: true;
  /**
   * The city the app looked up for the image a trip is shared as (spec/features/sharing.md). Like
   * the offered names it is filled in by the app, so it is no edit. Kept with the point it was looked
   * up for, so that moving the place makes it stale (`validCity`).
   */
  city?: PlaceCity;
  /**
   * For a place an import kept apart from a place a short walk away and not yet checked: that
   * place (spec/features/photo-import.md, "Places to check"). It may name a place no longer there.
   */
  apartFrom?: PlaceId;
}

export interface PlaceCity {
  name: string;
  lat: number;
  lng: number;
}

/** A named point of interest near a place, as a provider found it. */
export interface PoiCandidate {
  name: string;
  /** What kind it is, as the provider's tag ("amenity=cafe"); the screens put it into words. */
  tag: string;
  /** From the place's point to the nearest edge of the point of interest; 0 inside its area. */
  distanceMeters: number;
  /** The provider's identifier, naming the provider and the object ("osm:N123"). */
  providerId: string;
}

/** One moment of a trip. It always has a time; that is what the timeline depends on. */
export interface Log {
  /** Absent in files from before change times, which reads as never changed. */
  changedAt?: ChangeTime;
  id: LogId;
  tripId: TripId;
  time: LocalTime;
  /** When the log was created, to order logs at the same instant (spec/concepts.md, "Time"). */
  createdAt: number;
  placeId?: PlaceId;
  /**
   * A place whose point is not known yet, for a log with no place; never both
   * (spec/concepts.md, "Invariants"). Giving the log a place drops it.
   */
  toFind?: PlaceToFind;
  /** The log's own title, shown instead of its place's name (spec/features/timeline.md, "Logs in the timeline"); absent when empty. */
  title?: string;
  description?: string;
  /**
   * The photo the user chose as its cover; read as none once the photo leaves the log
   * (spec/features/timeline.md, "A log's own cover").
   */
  cover?: PhotoId;
  /** Why the import left the log for the user to look at; absent when nothing is left. */
  todo?: TodoReason[];
  /**
   * What the user decided by hand, each written only when true. Later imports never undo these
   * (spec/concepts.md, "Invariants"): a set time stays, a set place vouches at the log's own time,
   * and a log whose photos the user moved gives up none.
   */
  timeSetByUser?: true;
  placeSetByUser?: true;
  photosSetByUser?: true;
}

/** The name, and the area to look in, of a place written down without a point (spec/features/map.md). */
export interface PlaceToFind {
  name: string;
  area?: string;
}

/**
 * "other" stands for a value a newer version of the app wrote, which this one cannot name
 * (spec/trip-format.md, "Changing the format"). The screens show it as a plain mark.
 */
export type EstimateKind = "neighbours" | "history" | "set-time" | "other";
export type TodoReason = "no-place" | "time-from-file" | "other";

/** An image attached to a log. Time and coordinates are what its metadata said at import. */
export interface Photo {
  /** Absent in files from before change times, which reads as never changed. */
  changedAt?: ChangeTime;
  id: PhotoId;
  tripId: TripId;
  logId: LogId;
  /** Identifies the content, so the same photo imported twice is recognised. */
  contentHash: string;
  time: LocalTime;
  /** "file" when the photo had no capture time and the file's modification time stood in. */
  timeSource: "metadata" | "file";
  coords: PhotoCoords;
  /**
   * How the import placed the photo when it had no coordinates of its own. It is the photo's, not
   * its log's: one visit's log can hold photos placed both ways (spec/features/photo-import.md).
   */
  estimated?: EstimateKind;
  /** The camera that took it, its make and model as one text, when its metadata named one. */
  camera?: string;
  /**
   * The correction of its camera's clock that `time` has, in whole minutes; absent is none. It
   * stays with the photo, so that a merge pairing it with another device's correction knows what
   * to move (spec/features/sync.md, "Conflicts"). Only on a photo `onCameraClock` accepts. Never
   * stored: a file's photos have its own corrections (spec/trip-format.md, "trip.json").
   */
  clockApplied?: number;
}

/**
 * Whether the photo's time is its camera's clock: only then is it corrected. A time from the file
 * is not the camera's (spec/features/photo-import.md, "Correcting a camera's clock").
 */
export const onCameraClock = (p: Pick<Photo, "camera" | "timeSource">): boolean => p.camera !== undefined && p.timeSource === "metadata";

/** What a trip holds. */
export interface TripContents {
  trip: Trip;
  places: Place[];
  logs: Log[];
  photos: Photo[];
  /** The groups of logs; absent, or undefined, when there are none. */
  groups?: Group[] | undefined;
  /** What was deleted from the trip; absent when nothing was. */
  removed?: Removal[];
}

/**
 * A run of logs that are parts of one big site, under one name (spec/concepts.md, "Group"). It has
 * no point: its logs keep their own places.
 */
export interface Group {
  /** Absent in files from before change times, which reads as never changed. */
  changedAt?: ChangeTime;
  id: GroupId;
  tripId: TripId;
  name: string;
  /** Its recorded stops (spec/features/timeline.md, "When stops change"), in time order when written. */
  logIds: LogId[];
  /** The photo the user chose as its cover; read as none while no stop holds it. */
  cover?: PhotoId;
}
