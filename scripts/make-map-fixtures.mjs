// Generates the vector tiles the built app's real base map is answered with in the end-to-end tests
// (tests/e2e/openfreemap-helpers.ts): a few labelled things in Kyoto and in Beijing, in
// OpenMapTiles' layers and fields as OpenFreeMap serves them, so the tests can see which of a
// thing's names a label shows (spec/features/map.md, "Map provider", "Labels in the local
// language"). Run with `npm run map-fixtures`; the output is committed.
//
// Beijing and Shanghai also get plain geometry, roads, water and a park, so a trip route shared on
// the map (spec/features/sharing.md, "Trip route"; tests/e2e/both-share-route-map.spec.ts) reads
// as a map, and Beijing one small square of a colour nothing else uses (the `park` of class
// "check"), where that spec looks for it to see the map stands where the route's dots say. None of
// it lies on a point built-local-labels.spec.ts looks at.
//
// Each thing carries its own name in `name` (Chinese or Japanese, as on the signs), and Latin
// names in `name:latin`, `name_en` and `name:en`. The fixture fonts are empty, so a label in Latin
// letters draws nothing, while one in Chinese or Japanese is drawn by the browser's own font
// (MapLibre's local ideograph font): pixels drawn at a thing's point show the label is its own name.
//
// Tiles are Mapbox Vector Tiles 2.1 (github.com/mapbox/vector-tile-spec), encoded here by hand,
// uncompressed, for zooms 6 to 14 around each city, as tests/fixtures/map/tiles/{z}/{x}/{y}.pbf.
// Every other tile is answered empty, which is a valid tile with no layers.

import { Buffer } from "node:buffer";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

const out = new URL("../tests/fixtures/map/tiles/", import.meta.url);
const EXTENT = 4096;
const ZOOMS = [6, 7, 8, 9, 10, 11, 12, 13, 14];

/** A thing's names: its own, then in Latin letters and English. */
const names = (own, latin, english) => ({ name: own, "name:latin": latin, name_en: english, "name:en": english });

// Kept in step with tests/e2e/built-local-labels.spec.ts, which looks for each label at its point.
const cities = [
  {
    city: "kyoto",
    // The area tiles are made for: [west, south, east, north].
    box: [135.70, 34.95, 135.84, 35.03],
    things: [
      { layer: "place", point: [135.755, 34.999], properties: { ...names("京都市", "Kyoto-shi", "Kyoto"), class: "city" } },
      { layer: "poi", point: [135.7585, 34.9855], properties: { ...names("京都駅", "Kyōto-eki", "Kyoto Station"), class: "railway", subclass: "station" } },
      { layer: "poi", point: [135.785, 34.9949], properties: { ...names("清水寺", "Kiyomizu-dera", "Kiyomizu-dera"), class: "place_of_worship", subclass: "place_of_worship" } },
      { layer: "water_name", point: [135.772, 34.99], properties: { ...names("鴨川", "Kamogawa", "Kamo River"), class: "river" } },
      { layer: "transportation_name", line: [[135.74, 34.98], [135.80, 34.98]], properties: { ...names("七条通", "Shichijō-dōri", "Shichijo Street"), class: "secondary" } },
    ],
  },
  {
    city: "beijing",
    // Wide enough for chinaTrip()'s Beijing stops (tests/e2e/share-helpers.ts), with room around.
    box: [116.33, 39.85, 116.46, 39.98],
    things: [
      { layer: "place", point: [116.387, 39.925], properties: { ...names("北京市", "Běijīng Shì", "Beijing"), class: "city" } },
      { layer: "poi", point: [116.3972, 39.9163], properties: { ...names("故宫博物院", "Gùgōng Bówùyuàn", "Palace Museum"), class: "museum", subclass: "museum" } },
      { layer: "water_name", point: [116.407, 39.92], properties: { ...names("筒子河", "Tǒngzi Hé", "Forbidden City Moat"), class: "river" } },
      { layer: "transportation_name", line: [[116.382, 39.9075], [116.412, 39.9075]], properties: { ...names("长安街", "Cháng'ān Jiē", "Chang'an Avenue"), class: "primary" } },
      // Plain geometry, no names.
      { layer: "transportation", line: [[116.357, 39.85], [116.357, 39.98]], properties: { class: "primary" } },
      { layer: "transportation", line: [[116.435, 39.85], [116.435, 39.98]], properties: { class: "primary" } },
      { layer: "transportation", line: [[116.33, 39.955], [116.46, 39.955]], properties: { class: "primary" } },
      { layer: "transportation", line: [[116.33, 39.872], [116.46, 39.872]], properties: { class: "primary" } },
      { layer: "transportation", line: [[116.33, 39.893], [116.46, 39.893]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[116.425, 39.85], [116.425, 39.98]], properties: { class: "secondary" } },
      { layer: "water", polygon: [[116.34, 39.94], [116.365, 39.94], [116.365, 39.96], [116.34, 39.96]], properties: { class: "lake" } },
      { layer: "water", polygon: [[116.33, 39.862], [116.46, 39.862], [116.46, 39.866], [116.33, 39.866]], properties: { class: "river" } },
      { layer: "park", polygon: [[116.398, 39.874], [116.414, 39.874], [116.414, 39.889], [116.398, 39.889]], properties: { class: "park" } },
      // The square the trip route's map is checked by: about 150 m wide, centred on 39.935, 116.397.
      // Kept in step with tests/e2e/both-share-route-map.spec.ts.
      { layer: "park", polygon: [[116.39615, 39.934325], [116.39785, 39.934325], [116.39785, 39.935675], [116.39615, 39.935675]], properties: { class: "check" } },
    ],
  },
  {
    city: "shanghai",
    // chinaTrip()'s stops in Shanghai itself (not Zhujiajiao), with room around.
    box: [121.42, 31.18, 121.54, 31.27],
    things: [
      { layer: "transportation", line: [[121.46, 31.18], [121.46, 31.27]], properties: { class: "primary" } },
      { layer: "transportation", line: [[121.515, 31.18], [121.515, 31.27]], properties: { class: "primary" } },
      { layer: "transportation", line: [[121.42, 31.245], [121.54, 31.245]], properties: { class: "primary" } },
      { layer: "transportation", line: [[121.42, 31.205], [121.54, 31.205]], properties: { class: "primary" } },
      { layer: "transportation", line: [[121.42, 31.225], [121.54, 31.225]], properties: { class: "secondary" } },
      // The Huangpu, roughly.
      { layer: "water", polygon: [[121.488, 31.27], [121.5, 31.27], [121.503, 31.235], [121.515, 31.2], [121.505, 31.18], [121.495, 31.18], [121.503, 31.205], [121.492, 31.235]], properties: { class: "river" } },
      { layer: "park", polygon: [[121.468, 31.229], [121.476, 31.229], [121.476, 31.235], [121.468, 31.235]], properties: { class: "park" } },
    ],
  },
  {
    city: "nara",
    // The demo trip's first day (tests/demo-trip.ts), so the README's pictures (docs/images, made by
    // `npm run readme-shots`) show a map: roads, a river, ponds and the park, roughly where they are.
    box: [135.77, 34.64, 135.90, 34.73],
    things: [
      // Nara Park and the wooded hills behind Kasuga-taisha.
      { layer: "park", polygon: [[135.834, 34.6795], [135.846, 34.6785], [135.852, 34.682], [135.851, 34.6905], [135.842, 34.6925], [135.835, 34.6895]], properties: { class: "park" } },
      { layer: "park", polygon: [[135.849, 34.675], [135.868, 34.674], [135.87, 34.694], [135.856, 34.697], [135.851, 34.689]], properties: { class: "park" } },
      // Sarusawa pond and the pond before the Great Buddha Hall.
      { layer: "water", polygon: [[135.8305, 34.6800], [135.8325, 34.6800], [135.8325, 34.6812], [135.8305, 34.6812]], properties: { class: "lake" } },
      { layer: "water", polygon: [[135.8405, 34.6878], [135.8425, 34.6876], [135.8427, 34.6888], [135.8407, 34.6890]], properties: { class: "lake" } },
      // The Saho river, north and west of the town.
      { layer: "water", polygon: [[135.90, 34.7015], [135.84, 34.6975], [135.82, 34.693], [135.805, 34.683], [135.795, 34.64], [135.798, 34.64], [135.808, 34.6825], [135.8215, 34.6915], [135.8405, 34.6955], [135.90, 34.6993]], properties: { class: "river" } },
      // Roads, no names: the fixture fonts draw no Latin letters, and a name would be drawn in the test colour.
      { layer: "transportation", line: [[135.77, 34.6838], [135.90, 34.6838]], properties: { class: "primary" } },
      { layer: "transportation", line: [[135.829, 34.64], [135.829, 34.73]], properties: { class: "primary" } },
      { layer: "transportation", line: [[135.8195, 34.64], [135.8195, 34.73]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[135.77, 34.676], [135.90, 34.676]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[135.77, 34.6935], [135.90, 34.6935]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[135.8385, 34.676], [135.8385, 34.6935]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[135.8475, 34.64], [135.8475, 34.73]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[135.805, 34.64], [135.805, 34.73]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[135.77, 34.662], [135.90, 34.662]], properties: { class: "secondary" } },
      { layer: "transportation", line: [[135.77, 34.712], [135.90, 34.712]], properties: { class: "primary" } },
    ],
  },
];

// ---- Where a point falls: Web Mercator tiles, as MapLibre and OpenMapTiles number them.

const worldX = (lng, z) => ((lng + 180) / 360) * 2 ** z;
const worldY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};
/** A point's coordinates inside tile x, y at zoom z, in the tile's extent (may fall outside it). */
const inTile = ([lng, lat], z, x, y) => [Math.round((worldX(lng, z) - x) * EXTENT), Math.round((worldY(lat, z) - y) * EXTENT)];

// ---- Protocol buffers, by hand.

function varint(n) {
  const bytes = [];
  let v = BigInt(n);
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    bytes.push(b);
  } while (v > 0n);
  return bytes;
}
const zigzag = (n) => (n << 1) ^ (n >> 31);
const key = (field, wire) => varint((field << 3) | wire);
const lengthDelimited = (field, bytes) => [...key(field, 2), ...varint(bytes.length), ...bytes];
const utf8 = (s) => [...Buffer.from(s, "utf8")];
const uint = (field, n) => [...key(field, 0), ...varint(n)];
const packed = (field, numbers) => lengthDelimited(field, numbers.flatMap(varint));

/** Geometry commands for a point (type 1), a line (type 2) or a polygon's one ring (type 3), in tile coordinates. */
function geometry(coordinates, type) {
  const commands = [];
  let [cx, cy] = [0, 0];
  coordinates.forEach(([x, y], i) => {
    if (i === 0) commands.push((1 & 7) | (1 << 3));
    if (i === 1) commands.push((2 & 7) | ((coordinates.length - 1) << 3));
    commands.push(zigzag(x - cx), zigzag(y - cy));
    [cx, cy] = [x, y];
  });
  if (type === 3) commands.push((7 & 7) | (1 << 3));
  return commands;
}

/** A polygon's ring wound clockwise on the tile (y down), as an exterior ring must be. */
function exterior(ring) {
  const area = ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    return sum + x * ny - nx * y;
  }, 0);
  return area > 0 ? ring : [...ring].reverse();
}

/** One layer of a tile: its features, with their properties as keys and string values. */
function layer(name, features) {
  const keys = [];
  const values = [];
  const index = (list, item) => {
    const at = list.indexOf(item);
    if (at >= 0) return at;
    list.push(item);
    return list.length - 1;
  };
  const encoded = features.map((f, i) => {
    const tags = Object.entries(f.properties).flatMap(([k, v]) => [index(keys, k), index(values, v)]);
    return lengthDelimited(2, [...uint(1, i + 1), ...packed(2, tags), ...uint(3, f.type), ...packed(4, geometry(f.coordinates, f.type))]);
  });
  return lengthDelimited(3, [
    ...uint(15, 2),
    ...lengthDelimited(1, utf8(name)),
    ...encoded.flat(),
    ...keys.flatMap((k) => lengthDelimited(3, utf8(k))),
    ...values.flatMap((v) => lengthDelimited(4, lengthDelimited(1, utf8(v)))),
    ...uint(5, EXTENT),
  ]);
}

// ---- The tiles.

rmSync(out, { recursive: true, force: true });
// A tile at a low zoom can hold more than one city (Kyoto and Nara share them), so each tile's
// features are gathered from every city before it is written.
const tiles = new Map();
for (const { box, things } of cities) {
  const [west, south, east, north] = box;
  for (const z of ZOOMS) {
    for (let x = Math.floor(worldX(west, z)); x <= Math.floor(worldX(east, z)); x += 1) {
      for (let y = Math.floor(worldY(north, z)); y <= Math.floor(worldY(south, z)); y += 1) {
        const byLayer = tiles.get(`${String(z)}/${String(x)}/${String(y)}`) ?? new Map();
        for (const thing of things) {
          const type = thing.point ? 1 : thing.line ? 2 : 3;
          const raw = (thing.point ? [thing.point] : (thing.line ?? thing.polygon)).map((p) => inTile(p, z, x, y));
          const coordinates = type === 3 ? exterior(raw) : raw;
          const inside = coordinates.some(([px, py]) => px >= 0 && px < EXTENT && py >= 0 && py < EXTENT);
          // A line or polygon whose bounds overlap the tile: the renderer clips what lies outside.
          const xs = coordinates.map(([px]) => px);
          const ys = coordinates.map(([, py]) => py);
          const crosses = type !== 1 && Math.min(...xs) < EXTENT && Math.max(...xs) >= 0 && Math.min(...ys) < EXTENT && Math.max(...ys) >= 0;
          if (!inside && !crosses) continue;
          const list = byLayer.get(thing.layer) ?? [];
          list.push({ type, coordinates, properties: thing.properties });
          byLayer.set(thing.layer, list);
        }
        if (byLayer.size > 0) tiles.set(`${String(z)}/${String(x)}/${String(y)}`, byLayer);
      }
    }
  }
}
let written = 0;
for (const [at, byLayer] of tiles) {
  const [z, x, y] = at.split("/");
  const tile = Buffer.from([...byLayer].flatMap(([name, features]) => layer(name, features)));
  const dir = new URL(`${z}/${x}/`, out);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(`${y}.pbf`, dir), tile);
  written += 1;
}
console.log(`Wrote ${String(written)} tiles to ${out.pathname}`);
