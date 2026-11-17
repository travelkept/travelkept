/**
 * The domain model (spec/concepts.md). Only what current code uses is defined here; trips,
 * places and photos get their types with the features that create them.
 */
import type { LocalTime } from "./time";

declare const brand: unique symbol;
/** An identifier that cannot be mixed up with another kind's identifier. */
type Id<Kind extends string> = string & { readonly [brand]: Kind };

export type TripId = Id<"Trip">;
export type PlaceId = Id<"Place">;
export type LogId = Id<"Log">;

/** One moment of a trip. It always has a time; that is what the timeline depends on. */
export interface Log {
  id: LogId;
  tripId: TripId;
  time: LocalTime;
  /** When the log was created, to order logs at the same instant (spec/concepts.md, "Time"). */
  createdAt: number;
  placeId?: PlaceId;
  description?: string;
}
