/**
 * China's GCJ-02 system, which Amap's coordinates inside mainland China are in, to WGS-84, the GPS
 * system the map and photos use (spec/features/map.md, "What a map app shares, and coordinates").
 * Without it a place from an Amap link lands a few hundred metres off.
 */
import { inMainlandChina } from "./china-outline";

const A = 6378245.0;
const EE = 0.006693421622965943;

/** The published WGS-84 to GCJ-02 offset: only this direction has a closed form. */
function toGcj02(lat: number, lng: number): { lat: number; lng: number } {
  const x = lng - 105;
  const y = lat - 35;
  const shared = ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  let dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) + shared;
  dLat += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3;
  dLat += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
  let dLng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) + shared;
  dLng += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  dLng += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
  const rad = (lat / 180) * Math.PI;
  const m = 1 - EE * Math.sin(rad) ** 2;
  const s = Math.sqrt(m);
  return {
    lat: lat + (dLat * 180) / (((A * (1 - EE)) / (m * s)) * Math.PI),
    lng: lng + (dLng * 180) / ((A / s) * Math.cos(rad) * Math.PI),
  };
}

/**
 * The GPS point a GCJ-02 point stands for, found by stepping back by the forward offset until it
 * no longer moves, well under a metre after a few steps. A point outside mainland China is
 * already GPS's, so it is returned as it is.
 */
export function gcj02ToWgs84(lat: number, lng: number): { lat: number; lng: number } {
  if (!inMainlandChina(lat, lng)) return { lat, lng };
  let wgs = { lat, lng };
  for (let i = 0; i < 5; i++) {
    const shifted = toGcj02(wgs.lat, wgs.lng);
    wgs = { lat: wgs.lat - (shifted.lat - lat), lng: wgs.lng - (shifted.lng - lng) };
  }
  return wgs;
}
