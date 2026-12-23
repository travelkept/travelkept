// Generates the vector tiles the built app's real base map is answered with in the end-to-end tests
// (tests/e2e/openfreemap-helpers.ts): a few labelled things in Kyoto and in Beijing, in
// OpenMapTiles' layers and fields as OpenFreeMap serves them, so the tests can see which of a
// thing's names a label shows (spec/features/map.md, "Map provider", "Labels in the local
// language"). Run with `npm run map-fixtures`; the output is committed.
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
    box: [116.36, 39.89, 116.43, 39.94],
    things: [
      { layer: "place", point: [116.387, 39.925], properties: { ...names("北京市", "Běijīng Shì", "Beijing"), class: "city" } },
      { layer: "poi", point: [116.3972, 39.9163], properties: { ...names("故宫博物院", "Gùgōng Bówùyuàn", "Palace Museum"), class: "museum", subclass: "museum" } },
      { layer: "water_name", point: [116.407, 39.92], properties: { ...names("筒子河", "Tǒngzi Hé", "Forbidden City Moat"), class: "river" } },
      { layer: "transportation_name", line: [[116.382, 39.9075], [116.412, 39.9075]], properties: { ...names("长安街", "Cháng'ān Jiē", "Chang'an Avenue"), class: "primary" } },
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

/** Geometry commands for a point (type 1) or a line (type 2), in tile coordinates. */
function geometry(coordinates) {
  const commands = [];
  let [cx, cy] = [0, 0];
  coordinates.forEach(([x, y], i) => {
    if (i === 0) commands.push((1 & 7) | (1 << 3));
    if (i === 1) commands.push((2 & 7) | ((coordinates.length - 1) << 3));
    commands.push(zigzag(x - cx), zigzag(y - cy));
    [cx, cy] = [x, y];
  });
  return commands;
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
    return lengthDelimited(2, [...uint(1, i + 1), ...packed(2, tags), ...uint(3, f.type), ...packed(4, geometry(f.coordinates))]);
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
let written = 0;
for (const { box, things } of cities) {
  const [west, south, east, north] = box;
  for (const z of ZOOMS) {
    for (let x = Math.floor(worldX(west, z)); x <= Math.floor(worldX(east, z)); x += 1) {
      for (let y = Math.floor(worldY(north, z)); y <= Math.floor(worldY(south, z)); y += 1) {
        const byLayer = new Map();
        for (const thing of things) {
          const coordinates = (thing.point ? [thing.point] : thing.line).map((p) => inTile(p, z, x, y));
          const inside = coordinates.some(([px, py]) => px >= 0 && px < EXTENT && py >= 0 && py < EXTENT);
          const crosses = thing.line && coordinates.some(([, py]) => py >= 0 && py < EXTENT) && Math.min(...coordinates.map(([px]) => px)) < EXTENT && Math.max(...coordinates.map(([px]) => px)) >= 0;
          if (!inside && !crosses) continue;
          const list = byLayer.get(thing.layer) ?? [];
          list.push({ type: thing.point ? 1 : 2, coordinates, properties: thing.properties });
          byLayer.set(thing.layer, list);
        }
        if (byLayer.size === 0) continue;
        const tile = Buffer.from([...byLayer].flatMap(([name, features]) => layer(name, features)));
        const dir = new URL(`${String(z)}/${String(x)}/`, out);
        mkdirSync(dir, { recursive: true });
        writeFileSync(new URL(`${String(y)}.pbf`, dir), tile);
        written += 1;
      }
    }
  }
}
console.log(`Wrote ${String(written)} tiles to ${out.pathname}`);
