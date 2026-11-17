// Export from here when code outside src/domain first needs something; knip rejects unused exports.
export { classifyCoords } from "./photo-coords";
export type { Log, LogId, Place, PlaceId, TripId } from "./model";
export { wallClockAt, type LocalDate, type Zone } from "./time";
export { timeline, type Day, type Entry } from "./timeline";
