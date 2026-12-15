import { describe, expect, it } from "vitest";
import { inMainlandChina } from "./china-outline";

// Mainland China, not Hong Kong, Macau or the islands Taiwan holds: where Amap's coordinates are
// converted (spec/features/map.md, "What a map app shares, and coordinates") and where "Open in
// maps" opens Amap (spec/features/photo-import.md, "Name places"). The edges that matter most sit
// a few kilometres apart across a border or a strait.
describe("inMainlandChina", () => {
  it.each([
    ["Shanghai, Jing'an", 31.2155, 121.456],
    ["Beijing, Tiananmen", 39.9087, 116.3975],
    ["Urumqi", 43.8256, 87.6168],
    ["Harbin", 45.8038, 126.535],
    ["Lhasa", 29.65, 91.1],
    ["Sanya, Hainan", 18.2528, 109.512],
    ["Shenzhen, Futian, across the border from Hong Kong", 22.541, 114.058],
    ["Shenzhen, Luohu, by the Lo Wu crossing", 22.535, 114.115],
    ["Zhuhai, Gongbei, across the border from Macau", 22.222, 113.548],
    ["Xiamen, across the water from Kinmen", 24.4798, 118.0894],
    ["Fuzhou, across the water from Matsu", 26.0745, 119.2965],
  ])("is true in %s", (_, lat, lng) => {
    expect(inMainlandChina(lat, lng)).toBe(true);
  });

  it.each([
    ["Hong Kong, Tsim Sha Tsui", 22.2953, 114.1722],
    ["Hong Kong, Yuen Long", 22.4445, 114.0222],
    ["Hong Kong, Sheung Shui, by the Lo Wu crossing", 22.5013, 114.128],
    ["Macau, Senado Square", 22.1935, 113.5397],
    ["Macau, Taipa", 22.157, 113.556],
    ["Kinmen", 24.4325, 118.3171],
    ["Matsu, Nangan", 26.1597, 119.9497],
    ["Taipei", 25.033, 121.5654],
    ["Seoul", 37.5665, 126.978],
    ["Hanoi", 21.0278, 105.8342],
    ["Ulaanbaatar", 47.8864, 106.9057],
    ["Tokyo", 35.6762, 139.6503],
    ["Sydney", -33.8688, 151.2093],
  ])("is false in %s", (_, lat, lng) => {
    expect(inMainlandChina(lat, lng)).toBe(false);
  });
});
