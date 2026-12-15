import { inAndroidApp } from "./android-app";

/**
 * Where "Open in maps" goes for a point (spec/features/photo-import.md, "Dealing with the to-do
 * list"; spec/platform.md, "The Android app"). The link names the point alone, to six decimals,
 * so nothing else from the trip leaves the device. Inside the app a geo: link is handed on to
 * Android, which offers the map apps; a browser opens a map page in a new tab so the trip stays open.
 */
export function mapLink(point: { lat: number; lng: number }, geoLinks: boolean): { href: string; newTab: boolean } {
  const pair = `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
  if (geoLinks) return { href: `geo:${pair}?q=${pair}`, newTab: false };
  return { href: `https://www.google.com/maps/search/?api=1&query=${pair}`, newTab: true };
}

/** `mapLink` for the environment the page runs in. */
export function currentMapLink(point: { lat: number; lng: number }): { href: string; newTab: boolean } {
  return mapLink(point, inAndroidApp());
}
