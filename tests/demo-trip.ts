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

/** What a stand-in photo shows: its sky, its land, and a shape on it. */
interface Scene {
  sky: [string, string];
  hills: [string, string];
  ground: string;
  water?: string;
  sun?: string;
  shape?: "trees" | "gate" | "hall" | "lanterns" | "roofs" | "awnings" | "tower" | "plane" | "palms";
}

/** The shape standing on the ground line at y 220, in a scene 400 by 300. */
function shape(kind: Scene["shape"]): string {
  switch (kind) {
    case "trees":
      return [60, 110, 300, 350].map((x, i) => `<rect x="${String(x - 3)}" y="${String(180 - i * 6)}" width="6" height="${String(40 + i * 6)}" fill="#4b3a2a"/><circle cx="${String(x)}" cy="${String(170 - i * 6)}" r="${String(26 + i * 3)}" fill="#3f6b3a"/>`).join("") +
        `<ellipse cx="200" cy="228" rx="14" ry="8" fill="#9b6b3d"/><rect x="190" y="212" width="4" height="14" fill="#9b6b3d"/><circle cx="212" cy="212" r="6" fill="#9b6b3d"/>`;
    case "gate":
      return `<rect x="110" y="120" width="180" height="100" fill="#7a3b2a"/><rect x="175" y="150" width="50" height="70" fill="#2d1c16"/><path d="M80 125 L200 80 L320 125 Z" fill="#3a2c27"/><path d="M95 150 L200 118 L305 150 Z" fill="#3a2c27"/>`;
    case "hall":
      return `<rect x="70" y="140" width="260" height="80" fill="#8a5a3c"/><path d="M40 145 Q200 70 360 145 Z" fill="#2f2a28"/><rect x="180" y="105" width="40" height="14" fill="#c9a14a"/><rect x="170" y="170" width="60" height="50" fill="#3a2a20"/>`;
    case "lanterns":
      return [70, 150, 230, 310].map((x) => `<rect x="${String(x)}" y="170" width="20" height="50" fill="#8f8a80"/><rect x="${String(x - 8)}" y="160" width="36" height="12" fill="#a39e93"/><rect x="${String(x + 4)}" y="176" width="12" height="10" fill="#e9c46a"/>`).join("");
    case "roofs":
      return [0, 90, 180, 270].map((x, i) => `<rect x="${String(x + 10)}" y="${String(165 + (i % 2) * 10)}" width="80" height="${String(55 - (i % 2) * 10)}" fill="#d8c8b0"/><path d="M${String(x)} ${String(170 + (i % 2) * 10)} L${String(x + 50)} ${String(140 + (i % 2) * 10)} L${String(x + 100)} ${String(170 + (i % 2) * 10)} Z" fill="#4a4340"/>`).join("");
    case "awnings":
      return [20, 140, 260].map((x, i) => `<rect x="${String(x)}" y="150" width="110" height="70" fill="#efe6d8"/><rect x="${String(x)}" y="140" width="110" height="22" fill="${["#c0392b", "#2a6f97", "#d08c2b"][i] ?? "#c0392b"}"/><circle cx="${String(x + 55)}" cy="185" r="9" fill="#e76f51"/>`).join("");
    case "tower":
      return `<rect x="170" y="110" width="60" height="110" fill="#d5d9de"/><rect x="155" y="95" width="90" height="22" fill="#5b6770"/><rect x="40" y="190" width="320" height="30" fill="#aab3bb"/>`;
    case "plane":
      return `<path d="M120 110 L300 95 L310 102 L130 122 Z" fill="#f4f4f4"/><path d="M210 102 L240 70 L252 72 L232 104 Z" fill="#e0e0e0"/><path d="M200 112 L232 140 L220 142 L190 116 Z" fill="#e0e0e0"/><path d="M128 112 L118 92 L126 92 L140 110 Z" fill="#e0e0e0"/>`;
    case undefined:
      return "";
    case "palms":
      return [80, 320].map((x, i) => `<path d="M${String(x)} 225 Q${String(x + (i ? -12 : 12))} 170 ${String(x + (i ? -6 : 6))} 120" stroke="#5a4632" stroke-width="7" fill="none"/>` +
        [-50, -20, 20, 50].map((d) => `<path d="M${String(x + (i ? -6 : 6))} 120 q${String(d / 2)} -20 ${String(d)} 8" stroke="#2f6b3f" stroke-width="9" fill="none" stroke-linecap="round"/>`).join("")).join("");
  }
}

/** A drawn scene standing in for a photo; no real photos live in the repository. */
function picture(scene: Scene): string {
  const { sky, hills, ground, water, sun } = scene;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">` +
    `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>` +
    `<rect width="400" height="300" fill="url(#s)"/>` +
    (sun ? `<circle cx="300" cy="70" r="28" fill="${sun}"/>` : "") +
    `<path d="M0 170 Q80 110 160 150 T320 135 T400 150 V300 H0 Z" fill="${hills[0]}"/>` +
    `<path d="M0 200 Q100 160 200 190 T400 185 V300 H0 Z" fill="${hills[1]}"/>` +
    (water ? `<rect y="200" width="400" height="100" fill="${water}"/>` : `<rect y="220" width="400" height="80" fill="${ground}"/>`) +
    (water ? `<rect y="245" width="400" height="55" fill="${ground}"/>` : "") +
    shape(scene.shape) +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const day: Pick<Scene, "sky" | "hills"> = { sky: ["#8ec5e8", "#dcf0f7"], hills: ["#9cb89a", "#7fa37c"] };
const scenes: Record<string, Scene[]> = {
  nara: [{ ...day, ground: "#b9c98f", shape: "trees", sun: "#fff3c4" }, { ...day, ground: "#c4cf96", shape: "trees" }],
  nandaimon: [{ ...day, ground: "#d9cdb4", shape: "gate" }, { ...day, ground: "#d2c6ac", shape: "gate", sun: "#fff3c4" }],
  daibutsuden: [{ ...day, ground: "#d9cdb4", shape: "hall" }, { ...day, ground: "#cfc2a8", shape: "hall", sun: "#fff3c4" }, { ...day, ground: "#b9c98f", shape: "trees" }],
  kasuga: [{ sky: ["#a7c7d8", "#e3eee9"], hills: ["#6f8f68", "#557a50"], ground: "#a8a196", shape: "lanterns" }, { sky: ["#a7c7d8", "#e3eee9"], hills: ["#6f8f68", "#557a50"], ground: "#9c958a", shape: "lanterns" }, { ...day, ground: "#a8b98a", shape: "trees" }],
  "back-street": [{ sky: ["#f2c6a0", "#f8e6d2"], hills: ["#b5a89a", "#a3968a"], ground: "#c9bcaa", shape: "roofs" }, { sky: ["#f2c6a0", "#f8e6d2"], hills: ["#b5a89a", "#a3968a"], ground: "#c2b5a2", shape: "roofs" }],
  uji: [{ ...day, ground: "#b7c493", water: "#7fb0c9", shape: "roofs" }],
  tsukiji: [{ sky: ["#d9e4ec", "#f4f1ea"], hills: ["#b8c1c8", "#a9b2b9"], ground: "#cfc8bd", shape: "awnings" }, { sky: ["#d9e4ec", "#f4f1ea"], hills: ["#b8c1c8", "#a9b2b9"], ground: "#c8c1b6", shape: "awnings" }],
  haneda: [{ sky: ["#7fb3dd", "#d6e9f5"], hills: ["#a9b5bf", "#97a4ae"], ground: "#8d979f", shape: "tower" }],
  arrive: [
    { sky: ["#2b2f5a", "#c06c84"], hills: ["#3f3a5c", "#2e2a48"], ground: "#25223c", shape: "plane" },
    { sky: ["#2b2f5a", "#c06c84"], hills: ["#3f3a5c", "#2e2a48"], ground: "#25223c", shape: "tower" },
    { sky: ["#31366a", "#d9859a"], hills: ["#3f3a5c", "#2e2a48"], ground: "#25223c", shape: "palms" },
    { sky: ["#31366a", "#d9859a"], hills: ["#3f3a5c", "#2e2a48"], ground: "#25223c", water: "#3c4f7a" },
  ],
  waikiki: [{ sky: ["#5fb4e6", "#d3f0fb"], hills: ["#5f9a6a", "#4f8a5c"], ground: "#f1dfb0", water: "#2fa4c7", sun: "#fff6c9", shape: "palms" }, { sky: ["#5fb4e6", "#d3f0fb"], hills: ["#5f9a6a", "#4f8a5c"], ground: "#efd9a6", water: "#34a9cc", shape: "palms" }],
  waimea: [
    { sky: ["#f29e6d", "#fbd6a4"], hills: ["#6b7f5e", "#56694a"], ground: "#e9cf9b", water: "#3d8fb5", sun: "#ffd27a" },
    { sky: ["#ef8f63", "#fbd09b"], hills: ["#6b7f5e", "#56694a"], ground: "#e6c993", water: "#3a88ad", sun: "#ffcc6e", shape: "palms" },
    { sky: ["#e9805a", "#f8c48e"], hills: ["#5f7353", "#4b5e40"], ground: "#e0c28b", water: "#367fa3" },
  ],
};
/** `n` photos taken at the log's own time and place. */
function shots(logId: string, n: number): ShownPhoto[] {
  const at = logs.find((l) => l.id === logId);
  if (!at) throw new Error(`no demo log ${logId}`);
  const own = scenes[logId] ?? [];
  return Array.from({ length: n }, (_, i) => ({ id: `${logId}-${String(i)}` as PhotoId, url: picture(own[i % own.length] ?? { ...day, ground: "#b9c98f" }), loading: false, time: at.time, timeSource: "metadata", coords: "present" }));
}

export const demoTrip: TripView = {
  name: "Japan & Hawaii",
  places,
  logs,
  groups: [{ id: "todaiji" as GroupId, tripId: trip, name: "Tōdai-ji", logIds: ["nandaimon" as LogId, "daibutsuden" as LogId] }],
  photos: {
    ["nara" as LogId]: shots("nara", 2),
    ["nandaimon" as LogId]: shots("nandaimon", 2),
    ["daibutsuden" as LogId]: shots("daibutsuden", 3),
    ["kasuga" as LogId]: shots("kasuga", 3),
    // One photo placed from the photos around it, so its "Estimated place" row shows the place to
    // name for reading (spec/features/photo-import.md, "Estimated place", "Naming from the row").
    ["back-street" as LogId]: shots("back-street", 2).map((p, i) => (i === 1 ? { ...p, coords: "absent" as const, estimated: "neighbours" as const } : p)),
    ["uji" as LogId]: shots("uji", 1),
    ["tsukiji" as LogId]: shots("tsukiji", 2),
    ["arrive" as LogId]: shots("arrive", 4),
    ["waikiki" as LogId]: shots("waikiki", 2),
    ["waimea" as LogId]: shots("waimea", 3),
  },
};
