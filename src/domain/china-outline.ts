/**
 * Where coordinates from a Chinese map app are in China's GCJ-02 system: mainland China, and not
 * Hong Kong, Macau or the islands Taiwan holds (spec/features/map.md, "What a map app shares, and
 * coordinates"). Each shape is a ring of [longitude, latitude] points.
 *
 * NOTE: drawn by hand in December 2026 from the borders and coasts as OpenStreetMap shows them,
 * simplified. Along the land borders and the coast the outline is rough, within about 30 km, and
 * keeps well out to sea, so a point on a beach or an island near the coast is inside. Where it
 * matters most, the border of Hong Kong with Shenzhen and of Macau with Zhuhai, and Kinmen and
 * Matsu off Fujian, it follows the border to within a few kilometres. A point wrongly inside is
 * moved a few hundred metres, so redraw it from real border data if a trip near another border
 * shows that.
 */

type Ring = readonly (readonly [lng: number, lat: number])[];

const mainland: Ring = [
  // Tajikistan, Kyrgyzstan and Kazakhstan, from the westernmost point north.
  [73.45, 39.45], [73.9, 39.75], [74.9, 40.45], [75.7, 40.3], [77.6, 41.0], [78.7, 41.55], [80.25, 42.2], [80.2, 43.0],
  [80.5, 44.2], [80.8, 45.1], [82.5, 45.2], [82.3, 45.6], [83.0, 47.2], [85.5, 47.05], [85.8, 48.4], [87.35, 49.15],
  // Mongolia, eastward, round its eastern end and back north to Russia.
  [88.0, 48.6], [90.0, 47.9], [91.0, 46.6], [90.9, 45.4], [93.5, 44.95], [95.4, 44.3], [96.4, 42.75], [100.0, 42.65],
  [101.8, 42.5], [103.8, 41.9], [105.0, 41.6], [106.8, 42.3], [109.3, 42.45], [111.0, 43.35], [111.95, 43.7], [113.6, 44.75],
  [114.5, 45.4], [116.6, 46.3], [117.4, 46.6], [119.0, 46.65], [119.9, 46.75], [119.7, 47.5], [118.5, 48.0], [117.3, 47.65],
  [115.9, 47.7], [116.1, 48.6], [116.7, 49.85],
  // Russia, along the Argun, the Amur and the Ussuri.
  [117.4, 49.63], [117.9, 49.5], [119.1, 50.35], [120.1, 51.7], [120.8, 52.6], [122.3, 53.5], [123.6, 53.6], [125.0, 53.25],
  [126.0, 52.6], [126.7, 51.6], [127.3, 50.7], [127.55, 50.24], [128.2, 49.55], [129.5, 49.4], [130.6, 48.85], [130.9, 47.9],
  [132.6, 47.75], [134.0, 48.35], [134.75, 48.3], [134.8, 47.7], [134.15, 47.25], [133.9, 46.2], [133.1, 45.1], [132.1, 45.0],
  [131.0, 44.9], [131.2, 44.3], [131.25, 43.5], [131.15, 42.9], [130.65, 42.42],
  // North Korea, along the Tumen and the Yalu.
  [130.35, 42.65], [129.9, 42.95], [129.6, 42.45], [129.0, 42.2], [128.1, 42.0], [128.2, 41.41], [127.3, 41.5], [126.9, 41.75],
  [126.2, 41.1], [125.3, 40.55], [124.38, 40.08], [124.1, 39.75],
  // The coast, out at sea, from the Yellow Sea to the Gulf of Tonkin, round Zhoushan and Hainan.
  [123.0, 39.3], [122.5, 38.7], [123.0, 37.4], [121.0, 36.0], [120.3, 34.6], [121.3, 33.2], [122.2, 32.0], [122.4, 31.3],
  [123.0, 30.8], [122.9, 30.0], [122.4, 29.0], [121.9, 28.3], [121.3, 27.4], [120.9, 27.0], [120.3, 25.6], [119.2, 24.6],
  [117.8, 23.3], [116.6, 22.6], [115.5, 22.5], [114.8, 22.2], [114.3, 21.9], [113.3, 21.6], [111.5, 21.3], [111.4, 19.8],
  [110.8, 18.3], [109.5, 17.9], [108.5, 18.4], [108.4, 19.4], [108.6, 20.6], [108.2, 21.45], [107.98, 21.54],
  // Vietnam and Laos.
  [107.35, 21.6], [106.7, 22.0], [106.65, 22.35], [105.85, 22.95], [105.3, 23.3], [104.5, 22.8], [103.95, 22.5], [103.3, 22.8],
  [102.4, 22.55], [102.15, 22.4], [101.8, 22.45], [101.75, 21.15], [101.15, 21.55],
  // Myanmar.
  [100.2, 21.45], [99.95, 22.05], [99.2, 22.15], [99.55, 22.95], [98.9, 23.2], [98.7, 23.95], [97.85, 23.98], [97.55, 24.75],
  [97.7, 25.5], [98.5, 25.9], [98.7, 27.5], [98.3, 27.6], [97.4, 28.25],
  // India, Bhutan, India again, Nepal, India, Pakistan and Afghanistan, westward along the lines each side holds.
  [96.6, 28.8], [96.0, 29.4], [95.4, 29.0], [94.6, 29.2], [93.6, 28.7], [92.6, 27.95], [91.65, 27.8], [90.4, 28.05],
  [89.6, 28.15], [89.0, 27.3], [88.8, 27.6], [88.85, 28.0], [88.1, 27.9], [86.9, 27.95], [86.0, 28.1], [85.1, 28.6],
  [84.1, 29.25], [83.5, 29.3], [82.8, 29.9], [81.6, 30.4], [81.0, 30.25], [80.2, 30.8], [79.0, 31.4], [78.7, 31.9],
  [78.5, 32.5], [79.3, 32.6], [79.0, 33.3], [78.5, 34.2], [78.0, 35.4], [76.5, 35.9], [75.4, 36.95], [74.6, 37.05],
  [75.1, 37.5], [74.85, 38.6], [73.8, 38.9],
];

/** Hong Kong: Deep Bay and the Shenzhen River on the north, Mirs Bay on the east, its waters to the south and west. */
const hongKong: Ring = [
  [113.82, 22.43], [113.9, 22.44], [113.97, 22.49], [114.02, 22.512], [114.06, 22.512], [114.09, 22.523], [114.113, 22.533],
  [114.13, 22.545], [114.175, 22.556], [114.225, 22.545], [114.28, 22.56], [114.42, 22.57], [114.45, 22.555], [114.47, 22.45],
  [114.5, 22.15], [113.83, 22.15],
];

/** Macau: the peninsula north to the Border Gate, Taipa, Cotai and Coloane, Hengqin to the west. */
const macau: Ring = [
  [113.528, 22.217], [113.556, 22.217], [113.575, 22.215], [113.6, 22.17], [113.6, 22.11], [113.55, 22.105], [113.548, 22.15],
  [113.548, 22.17], [113.535, 22.18], [113.528, 22.19],
];

/** Kinmen and Lieyu, between Xiamen and the Weitou peninsula, south of Dadeng. */
const kinmen: Ring = [[118.205, 24.37], [118.205, 24.465], [118.26, 24.5], [118.33, 24.535], [118.5, 24.535], [118.5, 24.37]];

/** Matsu's island groups off the mouth of the Min: Nangan and Beigan, Juguang, Dongyin. */
const matsu: Ring[] = [
  [[119.89, 26.12], [119.89, 26.27], [120.05, 26.27], [120.05, 26.12]],
  [[119.9, 25.93], [119.9, 26.0], [120.01, 26.0], [120.01, 25.93]],
  [[120.45, 26.34], [120.45, 26.4], [120.53, 26.4], [120.53, 26.34]],
];

/** Whether the point is inside the ring: an even number of crossings of a ray to the east is outside. */
function inside(ring: Ring, lat: number, lng: number): boolean {
  let crossings = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i] ?? [0, 0];
    const [x2, y2] = ring[j] ?? [0, 0];
    if (y1 > lat !== y2 > lat && lng < x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1)) crossings++;
  }
  return crossings % 2 === 1;
}

const outside = [hongKong, macau, kinmen, ...matsu];

export function inMainlandChina(lat: number, lng: number): boolean {
  return inside(mainland, lat, lng) && !outside.some((ring) => inside(ring, lat, lng));
}
