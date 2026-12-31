// A made-up trip for developing and testing the screens: Nara, Kyoto, Tokyo, then a flight east
// across the date line to Honolulu, a day with no logs, and the North Shore. It exercises day
// numbering, the "-1" date shift, a log without photos, and a gap in days (spec/features/timeline.md).
import type { GroupId, Log, LogId, PhotoId, Place, PlaceId, TripId, Zone } from "../src/domain";
import type { ShownPhoto, TripView } from "../src/ui";

const trip = "demo-trip" as TripId;
const tokyo: Zone = { kind: "iana", name: "Asia/Tokyo" };
const honolulu: Zone = { kind: "iana", name: "Pacific/Honolulu" };

function place(id: string, name: string, lat: number, lng: number): Place {
  return { id: id as PlaceId, tripId: trip, name, lat, lng, source: "search" };
}

const places: Place[] = [
  place("nara-park", "Nara Park", 34.685, 135.843),
  place("nandaimon", "Tōdai-ji Nandaimon", 34.686, 135.84),
  place("daibutsuden", "Tōdai-ji Great Buddha Hall", 34.689, 135.84),
  place("kasuga", "Kasuga-taisha", 34.681, 135.848),
  place("uji", "Uji", 34.889, 135.807),
  place("tsukiji", "Tsukiji Outer Market", 35.665, 139.77),
  place("haneda", "Haneda Airport", 35.549, 139.78),
  place("hnl", "Honolulu Airport", 21.325, -157.925),
  place("waikiki", "Waikiki Beach", 21.276, -157.827),
  place("waimea", "Waimea Bay", 21.642, -158.066),
  // A point from photos that nothing nearby named, to be named from the to-do list (spec/features/photo-import.md, "Name places").
  // Owed a lookup, so the demo shows it looks nothing up (photo-import.md, "One status line").
  { id: "back-street" as PlaceId, tripId: trip, lat: 34.6837, lng: 135.8302, source: "inferred", lookUp: true },
];

// Times are written in UTC; each comment gives the local time the log was experienced at.
function log(id: string, utc: number, zone: Zone, placeId: string, description = ""): Log {
  return {
    id: id as LogId,
    tripId: trip,
    time: { instant: utc, zone, zoneSource: "metadata" },
    createdAt: utc,
    placeId: placeId as PlaceId,
    ...(description ? { description } : {}),
  };
}

const logs = [
  log("nara", Date.UTC(2026, 9, 20, 0, 40), tokyo, "nara-park", "Deer everywhere. Bought shika senbei."), // Tue 20 Oct 09:40
  log("nandaimon", Date.UTC(2026, 9, 20, 2, 0), tokyo, "nandaimon", "Two guardians, taller than the trees."), // 11:00
  log("daibutsuden", Date.UTC(2026, 9, 20, 2, 25), tokyo, "daibutsuden"), // 11:25
  log("back-street", Date.UTC(2026, 9, 20, 6, 50), tokyo, "back-street"), // 15:50
  log("kasuga", Date.UTC(2026, 9, 20, 4, 21), tokyo, "kasuga", "Stone lanterns all along the path."), // 13:21
  log("uji", Date.UTC(2026, 9, 21, 2, 24), tokyo, "uji", "Old wooden house above the river."), // Wed 21 Oct 11:24
  log("tsukiji", Date.UTC(2026, 9, 21, 23, 30), tokyo, "tsukiji", "Tamagoyaki for breakfast."), // Thu 22 Oct 08:30
  log("haneda", Date.UTC(2026, 9, 22, 1, 0), tokyo, "haneda"), // Thu 22 Oct 10:00
  log("arrive", Date.UTC(2026, 9, 22, 9, 0), honolulu, "hnl", "Landed the evening before we left Tokyo."), // Wed 21 Oct 23:00, -1
  log("waikiki", Date.UTC(2026, 9, 22, 20, 0), honolulu, "waikiki", "Jet lag, but worth it."), // Thu 22 Oct 10:00
  log("waimea", Date.UTC(2026, 9, 25, 3, 40), honolulu, "waimea"), // Sat 24 Oct 17:40
];

// A place a search could not find, written down by hand to find later (spec/features/map.md, "Places without a point").
logs.push({
  id: "taiyaki" as LogId,
  tripId: trip,
  time: { instant: Date.UTC(2026, 9, 21, 5, 10), zone: tokyo, zoneSource: "trip" }, // Wed 21 Oct 14:10
  createdAt: Date.UTC(2026, 9, 21, 5, 10),
  toFind: { name: "Taiyaki stall", area: "Uji" },
});

/** A plain colored image standing in for a photo; no real photos live in the repository. */
function swatch(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${color}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
const tones = ["#c9d3cc", "#d8cfc4", "#c7cfd9", "#d6d0dc"].map(swatch);
/** `n` photos taken at the log's own time and place. */
function shots(logId: string, n: number, offset = 0): ShownPhoto[] {
  const at = logs.find((l) => l.id === logId);
  if (!at) throw new Error(`no demo log ${logId}`);
  return Array.from({ length: n }, (_, i) => ({ id: `${logId}-${String(i)}` as PhotoId, url: tones[(i + offset) % tones.length] ?? "", loading: false, time: at.time, timeSource: "metadata", coords: "present" }));
}

export const demoTrip: TripView = {
  name: "Japan & Hawaii",
  places,
  logs,
  groups: [{ id: "todaiji" as GroupId, tripId: trip, name: "Tōdai-ji", logIds: ["nandaimon" as LogId, "daibutsuden" as LogId] }],
  photos: {
    ["nara" as LogId]: shots("nara", 2),
    ["nandaimon" as LogId]: shots("nandaimon", 2, 3),
    ["daibutsuden" as LogId]: shots("daibutsuden", 3),
    ["kasuga" as LogId]: shots("kasuga", 3, 1),
    // One photo placed from the photos around it, so its "Estimated place" row shows the place to
    // name for reading (spec/features/photo-import.md, "Estimated place", "Naming from the row").
    ["back-street" as LogId]: shots("back-street", 2, 2).map((p, i) => (i === 1 ? { ...p, coords: "absent" as const, estimated: "neighbours" as const } : p)),
    ["uji" as LogId]: shots("uji", 1, 2),
    ["tsukiji" as LogId]: shots("tsukiji", 2, 3),
    ["arrive" as LogId]: shots("arrive", 4, 2),
    ["waikiki" as LogId]: shots("waikiki", 2),
    ["waimea" as LogId]: shots("waimea", 3, 1),
  },
};
